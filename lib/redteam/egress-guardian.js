/**
 * Egress Guardian — purge 自控的本地 HTTP 出口代理
 *
 * 为什么需要它：
 *   harness 的 `@deepseek-ai/dsh-http-proxy` 在启动时把 launch environment 解析成
 *   undici 的 **global dispatcher**，且只接受 `http:`/`https:` 代理（SOCKS 会被
 *   拒绝并回落直连）。一旦这个 dispatcher 指向的上游挂掉，整个进程的 `fetch`
 *   全部失败——包括模型 API。这就是「FlClash 一崩，dsh 就断网」的机制。
 *
 *   本模块在 dsh 与上游之间插一层由 purge 自己控制的本地 HTTP 代理：
 *
 *     dsh --HTTPS_PROXY--> guardian(127.0.0.1:port) --CONNECT--> upstream
 *                                          \--fallback--------> 目标直连
 *
 *   上游探测失败或 CONNECT 被拒时，本次请求自动改为直连；dsh 的请求继续成功。
 *   所以在「接管 harness 出口」打开的情况下，上游故障的后果是**失去匿名性**，
 *   而不是**失去连通性**。
 *
 * 硬约束（与 egress-controller 共享的三条不变量）：
 *   · 只监听 127.0.0.1，永不绑定外部地址
 *   · 不修改 process.env，不碰 undici 的 global dispatcher
 *   · 不写系统代理、不碰 TUN
 *
 * 两种失败策略（failurePolicy）：
 *   · direct —— 上游失败时本次请求回落直连。给 harness 自救用：宁可失去匿名，
 *               也不能让模型 API 断网。主监听端口固定使用这一策略。
 *   · fail   —— 上游失败时直接 502，绝不直连。给扫描/插件出站用：一次「代理失败
 *               所以直连了」的静默回落，会让全部结果带上错误的出口归属。
 *               strictPort 监听与每请求覆盖走这一策略。
 *
 * 本模块自身不决定「要不要被使用」——那由 egress-controller 决定。
 */

import http from 'node:http'
import net from 'node:net'

const LOOPBACK = '127.0.0.1'
const DEFAULT_CONNECT_TIMEOUT_MS = 6000
const DEFAULT_HEAD_TIMEOUT_MS = 6000
const DEFAULT_HEALTH_TIMEOUT_MS = 1500
const DEFAULT_HEALTH_INTERVAL_MS = 15000
const MAX_HEAD_BYTES = 16 * 1024

/**
 * 代价评估的默认探针与预算。
 * 基线必须**直连可达**才有意义；1.1.1.1 这类地址在内地网络常常直连不通，
 * 所以给一组候选，取第一个连得上的。实际调用方应优先传真实扫描目标。
 */
const DEFAULT_COST_PROBES = Object.freeze([
  { host: 'www.baidu.com', port: 443 },
  { host: 'www.qq.com', port: 443 },
  { host: 'github.com', port: 443 },
])
const DEFAULT_OVERHEAD_BUDGET_MS = 1200

export const GUARDIAN_MODES = Object.freeze(['auto', 'upstream', 'direct'])
export const FAILURE_POLICIES = Object.freeze(['direct', 'fail'])

/**
 * 解析 HTTP 代理请求里的 authority（`host:port` / `[v6]:port`）。
 * @param {string} raw
 * @returns {{host: string, port: number}|null}
 */
export function authorityOf(raw) {
  const value = String(raw || '').trim()
  if (!value || value.length > 260) return null
  let host
  let portText
  if (value.startsWith('[')) {
    const close = value.indexOf(']')
    if (close < 0) return null
    host = value.slice(1, close)
    const rest = value.slice(close + 1)
    if (!rest.startsWith(':')) return null
    portText = rest.slice(1)
  } else {
    const colon = value.lastIndexOf(':')
    if (colon <= 0) return null
    host = value.slice(0, colon)
    portText = value.slice(colon + 1)
  }
  if (!host || host.length > 255 || /[\s/]/.test(host)) return null
  const port = Number(portText)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host, port }
}

/**
 * 建立一个原始 TCP 连接；失败或超时返回 null，不抛。
 * @param {string} host
 * @param {number} port
 * @param {number} timeoutMs
 * @returns {Promise<import('node:net').Socket|null>}
 */
function openTcp(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    let settled = false
    const settle = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (value === null) {
        try { socket.destroy() } catch { /* ignore */ }
      }
      resolve(value)
    }
    const timer = setTimeout(() => settle(null), timeoutMs)
    socket.once('connect', () => {
      try { socket.setTimeout(0) } catch { /* ignore */ }
      settle(socket)
    })
    socket.once('error', () => settle(null))
  })
}

/**
 * 经上游 HTTP 代理建立到目标的隧道。
 *
 * 上游（mihomo/FlClash 的 mixed-port）本身就是 HTTP 代理，因此这里只需要
 * 级联一个 CONNECT，不必实现 SOCKS5 客户端。
 *
 * @param {{host: string, port: number}} upstream
 * @param {{host: string, port: number}} target
 * @param {number} timeoutMs
 * @returns {Promise<import('node:net').Socket|null>}
 */
export function connectThroughUpstream(upstream, target, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: upstream.host, port: upstream.port })
    const authority = target.host.includes(':') ? '[' + target.host + ']:' + target.port : target.host + ':' + target.port
    let head = Buffer.alloc(0)
    let settled = false
    const settle = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (value === null) {
        try { socket.destroy() } catch { /* ignore */ }
      }
      resolve(value)
    }
    const timer = setTimeout(() => settle(null), timeoutMs)

    socket.once('connect', () => {
      socket.write('CONNECT ' + authority + ' HTTP/1.1\r\nHost: ' + authority + '\r\n\r\n')
    })

    const onData = (chunk) => {
      head = Buffer.concat([head, chunk])
      if (head.length > MAX_HEAD_BYTES) return settle(null)
      const end = head.indexOf('\r\n\r\n')
      if (end < 0) return
      const statusLine = head.subarray(0, head.indexOf('\r\n')).toString('ascii')
      const match = /^HTTP\/1\.[01] (\d{3})/.exec(statusLine)
      if (!match || Number(match[1]) !== 200) return settle(null)
      socket.removeListener('data', onData)
      try { socket.setTimeout(0) } catch { /* ignore */ }
      // 200 之后到达的字节属于隧道内容，塞回流里交给上层转发
      const rest = head.subarray(end + 4)
      if (rest.length > 0) {
        try { socket.unshift(rest) } catch { /* ignore */ }
      }
      settle(socket)
    }

    socket.on('data', onData)
    socket.once('error', () => settle(null))
  })
}

/**
 * 归一化上游描述。
 * @param {object|undefined|null} raw
 * @returns {{host: string, port: number}|null}
 */
function normalizeUpstream(raw) {
  if (!raw || typeof raw !== 'object') return null
  const host = String(raw.host || LOOPBACK).trim()
  const port = Number(raw.port)
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host, port }
}

/** 把 SOCKS5 的 16 字节 IPv6 地址格式化成可读形式。 */
function formatIpv6(buf) {
  const parts = []
  for (let i = 0; i < 16; i += 2) parts.push(buf.readUInt16BE(i).toString(16))
  return parts.join(':')
}

/**
 * SOCKS5 服务端（仅 no-auth + CONNECT）。
 *
 * 为什么需要：gogo / fscan 只认 `--proxy socks5://` / `-socks5`，
 * 不接受 HTTP 代理。没有这条监听，它们就只能直连。
 *
 * 复用与 HTTP 侧完全相同的 `dial()`，所以上游健康度、回落直连、计数全部一致。
 *
 * @param {(target: {host: string, port: number}) => Promise<{socket: import('node:net').Socket|null, route: string}>} dial
 * @param {(event: object) => void} emit
 */
function createSocks5Server(dial, emit, counters) {
  return net.createServer((client) => {
    let stage = 'greeting'
    let buf = Buffer.alloc(0)
    let done = false
    const fail = (code) => {
      if (done) return
      done = true
      try { client.end(Buffer.from([0x05, code, 0x00, 0x01, 0, 0, 0, 0, 0, 0])) } catch { /* ignore */ }
    }

    client.on('error', () => { try { client.destroy() } catch { /* ignore */ } })
    client.on('data', onData)

    async function onData(chunk) {
      if (done) return
      buf = Buffer.concat([buf, chunk])
      if (stage === 'greeting') {
        if (buf.length < 2) return
        if (buf[0] !== 0x05) return fail(0x01)
        const methods = buf[1]
        if (buf.length < 2 + methods) return
        /* 只支持 no-auth；客户端没提供 0x00 就拒绝。 */
        const offered = buf.subarray(2, 2 + methods)
        if (!offered.includes(0x00)) return fail(0x01)
        client.write(Buffer.from([0x05, 0x00]))
        buf = buf.subarray(2 + methods)
        stage = 'request'
      }
      if (stage === 'request') {
        if (buf.length < 4) return
        if (buf[0] !== 0x05 || buf[1] !== 0x01) return fail(0x07)
        const atyp = buf[3]
        let host
        let offset
        if (atyp === 0x01) {
          if (buf.length < 8) return
          host = Array.from(buf.subarray(4, 8)).join('.')
          offset = 8
        } else if (atyp === 0x03) {
          if (buf.length < 5) return
          const len = buf[4]
          if (buf.length < 5 + len + 2) return
          host = buf.subarray(5, 5 + len).toString('utf8')
          offset = 5 + len
        } else if (atyp === 0x04) {
          if (buf.length < 20) return
          host = formatIpv6(buf.subarray(4, 20))
          offset = 20
        } else return fail(0x08)
        const port = buf.readUInt16BE(offset)
        const rest = buf.subarray(offset + 2)
        stage = 'ready'
        client.removeListener('data', onData)

        let dialed
        try { dialed = await dial({ host, port }) } catch (error) {
          emit({ type: 'socks5-dial-error', host, port, error: String(error && error.message ? error.message : error) })
          dialed = { socket: null }
        }
        if (dialed.socket === null) { fail(0x05); return }
        done = true
        const remote = dialed.socket
        /* 与 HTTP 侧口径一致：隧道数 + 走上游/直连分别计数。 */
        if (counters) {
          counters.tunnels += 1
          if (dialed.route === 'upstream') counters.viaUpstream += 1
          else counters.viaFallback += 1
        }
        client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]))
        if (rest.length > 0) { try { remote.write(rest) } catch { /* ignore */ } }
        const teardown = () => {
          try { remote.destroy() } catch { /* ignore */ }
          try { client.destroy() } catch { /* ignore */ }
        }
        remote.on('error', teardown)
        client.on('error', teardown)
        remote.on('close', () => { try { client.end() } catch { /* ignore */ } })
        client.on('close', () => { try { remote.end() } catch { /* ignore */ } })
        remote.pipe(client)
        client.pipe(remote)
        emit({ type: 'socks5-tunnel', host, port, route: dialed.route })
      }
    }
  })
}

/**
 * 创建一个守护代理实例。调用方负责 start()/stop()。
 *
 * @param {Object} options
 * @param {number} options.listenPort                本地监听端口；0 表示随机
 * @param {number|null} [options.strictPort]         严格出口监听端口；null 表示不提供
 * @param {{host?: string, port: number}|null} options.upstream  上游 HTTP 代理（FlClash mixed-port）
 * @param {'auto'|'upstream'|'direct'} [options.mode]
 * @param {'direct'|'fail'} [options.failurePolicy]  SOCKS5 与严格监听之外的默认失败策略
 * @param {number} [options.connectTimeoutMs]
 * @param {number} [options.healthIntervalMs]
 * @param {number} [options.healthTimeoutMs]
 * @param {Function} [options.netConnectFn]          测试注入
 * @param {Function} [options.onEvent]               状态变化回调（切换、故障）
 */
export function createEgressGuardian(options = {}) {
  const listenPort = Number.isInteger(options.listenPort) ? options.listenPort : 0
  const strictPort = Number.isInteger(options.strictPort) ? options.strictPort : null
  /* SOCKS5 监听：gogo / fscan 只认 socks5，没有它就只能直连。 */
  const socksPort = Number.isInteger(options.socksPort) ? options.socksPort : 0
  const upstream = normalizeUpstream(options.upstream)
  const failurePolicy = FAILURE_POLICIES.includes(options.failurePolicy) ? options.failurePolicy : 'direct'
  const connectTimeoutMs = Number(options.connectTimeoutMs) > 0 ? Number(options.connectTimeoutMs) : DEFAULT_CONNECT_TIMEOUT_MS
  const healthIntervalMs = Number(options.healthIntervalMs) > 0 ? Number(options.healthIntervalMs) : DEFAULT_HEALTH_INTERVAL_MS
  const healthTimeoutMs = Number(options.healthTimeoutMs) > 0 ? Number(options.healthTimeoutMs) : DEFAULT_HEALTH_TIMEOUT_MS
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {}
  const openTcpImpl = typeof options.netConnectFn === 'function'
    ? (host, port, timeout) => openTcpWith(options.netConnectFn, host, port, timeout)
    : openTcp
  const connectUpstreamImpl = typeof options.netConnectFn === 'function'
    ? (target, timeout) => connectThroughUpstreamWith(options.netConnectFn, upstream, target, timeout)
    : (target, timeout) => connectThroughUpstream(upstream, target, timeout)

  let mode = GUARDIAN_MODES.includes(options.mode) ? options.mode : 'auto'
  let server = null
  let strictServer = null
  let socksServer = null
  let heartbeat = null
  let startedAt = null
  let lastError = null
  let lastRoute = null
  const liveSockets = new Set()

  const state = {
    mode,
    failurePolicy,
    upstream,
    upstreamHealthy: upstream === null ? false : null,
    lastCheckedAt: null,
    counters: { tunnels: 0, viaUpstream: 0, viaFallback: 0, failed: 0, plainHttp: 0 },
  }

  function emit(event) {
    try { onEvent({ at: new Date().toISOString(), ...event }) } catch { /* ignore */ }
  }

  async function checkHealth() {
    if (upstream === null) {
      state.upstreamHealthy = false
      return false
    }
    const socket = await openTcpImpl(upstream.host, upstream.port, healthTimeoutMs)
    const next = socket !== null
    const changed = state.upstreamHealthy !== next
    state.upstreamHealthy = next
    state.lastCheckedAt = new Date().toISOString()
    if (socket !== null) { try { socket.destroy() } catch { /* ignore */ } }
    if (changed) {
      emit({ type: next ? 'upstream-healthy' : 'upstream-unhealthy', upstream })
    }
    return next
  }

  /**
   * 为一次 CONNECT 选路：按 mode 与健康状态决定走上游还是直连。
   * policy=direct 时任何异常都回落直连；policy=fail 时只走上游，失败即拒绝。
   * 永不抛。
   * @param {{host: string, port: number}} target
   * @param {'direct'|'fail'} [policy]
   * @returns {Promise<{socket: import('node:net').Socket|null, route: 'upstream'|'fallback'|'blocked'}>}
   */
  async function dial(target, policy = failurePolicy) {
    const strict = policy === 'fail'
    if (strict && (upstream === null || mode === 'direct')) {
      state.lastError = upstream === null
        ? '严格出口没有配置上游，已拒绝直连'
        : '严格出口与 mode=direct 冲突，已拒绝直连'
      return { socket: null, route: 'blocked' }
    }
    if (mode !== 'direct' && upstream !== null && state.upstreamHealthy !== false) {
      const socket = await connectUpstreamImpl(target, connectTimeoutMs)
      if (socket !== null) return { socket, route: 'upstream' }
      // 上游拒绝了这次 CONNECT：标记不健康，交给心跳复检，本次立即回落
      if (state.upstreamHealthy !== false) {
        state.upstreamHealthy = false
        state.lastError = 'upstream refused CONNECT'
        emit({ type: 'upstream-refused', target })
      }
    }
    if (strict) {
      state.lastError = state.lastError || 'strict-egress: upstream unavailable, direct fallback refused'
      emit({ type: 'strict-blocked', target, upstreamHealthy: state.upstreamHealthy })
      return { socket: null, route: 'blocked' }
    }
    if (mode === 'upstream' && upstream === null) {
      state.lastError = 'mode=upstream 但没有配置上游'
      return { socket: null, route: 'fallback' }
    }
    const socket = await openTcpImpl(target.host, target.port, connectTimeoutMs)
    return { socket, route: 'fallback' }
  }

  function rejectClient(socket, code, reason) {
    try {
      socket.end('HTTP/1.1 ' + code + ' ' + reason + '\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
    } catch { /* ignore */ }
  }

  async function handleConnect(req, clientSocket, head, policy = 'direct') {
    clientSocket.pause()
    const target = authorityOf(req.url)
    if (target === null) {
      rejectClient(clientSocket, 400, 'Bad Request')
      return
    }
    let dialed
    try {
      dialed = await dial(target, policy)
    } catch (error) {
      state.lastError = error && error.message ? String(error.message) : 'dial failed'
      dialed = { socket: null, route: policy === 'fail' ? 'blocked' : 'fallback' }
    }
    if (dialed.socket === null) {
      state.counters.failed += 1
      rejectClient(clientSocket, 502, 'Bad Gateway')
      return
    }
    const remote = dialed.socket
    lastRoute = dialed.route
    state.counters.tunnels += 1
    if (dialed.route === 'upstream') state.counters.viaUpstream += 1
    else state.counters.viaFallback += 1

    try {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    } catch {
      remote.destroy()
      return
    }
    if (head && head.length > 0) {
      try { remote.write(head) } catch { /* ignore */ }
    }
    clientSocket.resume()

    const teardown = () => {
      try { remote.destroy() } catch { /* ignore */ }
      try { clientSocket.destroy() } catch { /* ignore */ }
    }
    remote.on('error', teardown)
    clientSocket.on('error', teardown)
    remote.on('close', () => { try { clientSocket.end() } catch { /* ignore */ } })
    clientSocket.on('close', () => { try { remote.end() } catch { /* ignore */ } })
    remote.pipe(clientSocket)
    clientSocket.pipe(remote)
  }

  /**
   * 普通 HTTP 代理请求（绝对 URI 形式）。HTTPS 走 CONNECT，这里只处理 http://。
   * 上游失败时立即重试一次直连。
   */
  function handlePlainHttp(req, res, policy = 'direct') {
    let target
    try { target = new URL(String(req.url)) } catch { target = null }
    if (target === null || target.protocol !== 'http:') {
      res.writeHead(400, { 'content-type': 'text/plain' })
      res.end('egress-guardian: only absolute http:// URLs are supported here')
      return
    }
    state.counters.plainHttp += 1
    const viaUpstream = mode !== 'direct' && upstream !== null && state.upstreamHealthy !== false
    if (policy === 'fail' && !viaUpstream) {
      state.lastError = 'strict-egress: upstream unavailable, direct plain-http refused'
      state.counters.failed += 1
      emit({ type: 'strict-blocked', target: { host: target.hostname, port: Number(target.port || 80) } })
      res.writeHead(502, { 'content-type': 'text/plain' })
      res.end('egress-guardian: strict egress refused direct')
      return
    }
    const attempt = (useUpstream, retry) => {
      const requestOptions = useUpstream
        ? {
            host: upstream.host,
            port: upstream.port,
            method: req.method,
            path: String(req.url),
            headers: req.headers,
          }
        : {
            host: target.hostname,
            port: Number(target.port || 80),
            method: req.method,
            path: target.pathname + target.search,
            headers: req.headers,
          }
      const proxyReq = http.request(requestOptions, (proxyRes) => {
        /* 明文路径原先只记 plainHttp，分不清走上游还是直连；补上以便观测回落。 */
        if (useUpstream) state.counters.viaUpstream += 1
        else state.counters.viaFallback += 1
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers)
        proxyRes.pipe(res)
      })
      proxyReq.on('error', () => {
        if (useUpstream && retry && policy !== 'fail') {
          state.lastError = 'upstream plain-http failed, retrying direct'
          attempt(false, false)
          return
        }
        if (useUpstream && retry && policy === 'fail') {
          state.lastError = 'strict-egress: upstream plain-http failed, direct fallback refused'
          emit({ type: 'strict-blocked', target: { host: target.hostname, port: Number(target.port || 80) } })
        }
        state.counters.failed += 1
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'text/plain' })
          res.end('egress-guardian: upstream and direct both failed')
        } else {
          try { res.destroy() } catch { /* ignore */ }
        }
      })
      req.pipe(proxyReq)
    }
    attempt(viaUpstream, viaUpstream)
  }

  return {
    /**
     * 启动监听。端口被占用时 reject。
     * @returns {Promise<{host: string, port: number}>}
     */
    start() {
      return new Promise((resolve, reject) => {
        if (server !== null) {
          resolve({ host: LOOPBACK, port: server.address().port })
          return
        }
        const instance = http.createServer((req, res) => {
          try { handlePlainHttp(req, res) } catch (error) {
            state.lastError = error && error.message ? String(error.message) : 'plain http failed'
            try { res.writeHead(500); res.end() } catch { /* ignore */ }
          }
        })
        instance.on('connect', (req, socket, head) => {
          handleConnect(req, socket, head).catch(() => {
            try { socket.destroy() } catch { /* ignore */ }
          })
        })
        instance.on('connection', (socket) => {
          liveSockets.add(socket)
          socket.once('close', () => liveSockets.delete(socket))
        })
        instance.once('error', (error) => {
          if (server === null) reject(error)
          else state.lastError = error && error.message ? String(error.message) : 'server error'
        })
        instance.listen(listenPort, LOOPBACK, async () => {
          server = instance
          startedAt = new Date().toISOString()
          const port = instance.address().port
          emit({ type: 'listening', host: LOOPBACK, port })
          /* 严格监听：同一份 dial()，但 policy=fail —— 上游不可用时直接 502。
             主监听始终是 direct 策略，保证 harness 的模型出口永不断网。 */
          let boundStrict = null
          if (strictPort !== null) {
            const strictInstance = http.createServer((req, res) => {
              try { handlePlainHttp(req, res, 'fail') } catch (error) {
                state.lastError = error && error.message ? String(error.message) : 'plain http failed'
                try { res.writeHead(500); res.end() } catch { /* ignore */ }
              }
            })
            strictInstance.on('connect', (req, socket, head) => {
              handleConnect(req, socket, head, 'fail').catch(() => {
                try { socket.destroy() } catch { /* ignore */ }
              })
            })
            strictInstance.on('connection', (socket) => {
              liveSockets.add(socket)
              socket.once('close', () => liveSockets.delete(socket))
            })
            await new Promise((done) => {
              strictInstance.once('error', (error) => {
                state.lastError = 'strict listen failed: ' + String(error && error.message ? error.message : error)
                done()
              })
              strictInstance.listen(strictPort, LOOPBACK, () => {
                strictServer = strictInstance
                boundStrict = strictInstance.address().port
                emit({ type: 'strict-listening', host: LOOPBACK, port: boundStrict })
                done()
              })
            })
          }
          /* 先探一次再返回：否则调用方拿到的 status 里 upstreamHealthy 还是 null，
             面板会显示「上游未探测」，要等心跳或手动刷新才更新。 */
          await checkHealth().catch(() => {})
          heartbeat = setInterval(() => { checkHealth().catch(() => {}) }, healthIntervalMs)
          if (typeof heartbeat.unref === 'function') heartbeat.unref()
          /* SOCKS5 与 HTTP 共用同一个 dial()：上游健康度、回落与计数完全一致。 */
          let boundSocks = null
          await new Promise((done) => {
            const socks = createSocks5Server(dial, (event) => emit({ source: 'socks5', ...event }), state.counters)
            socks.once('error', (error) => {
              state.lastError = 'socks5 listen failed: ' + String(error && error.message ? error.message : error)
              done()
            })
            socks.listen(socksPort, LOOPBACK, () => {
              socksServer = socks
              boundSocks = socks.address().port
              emit({ type: 'socks5-listening', host: LOOPBACK, port: boundSocks })
              done()
            })
          })
          resolve({ host: LOOPBACK, port, strictPort: boundStrict, socksPort: boundSocks })
        })
      })
    },

    /** 停止监听并断开所有活动隧道。幂等。 */
    stop() {
      return new Promise((resolve) => {
        if (heartbeat !== null) { clearInterval(heartbeat); heartbeat = null }
        for (const socket of liveSockets) {
          try { socket.destroy() } catch { /* ignore */ }
        }
        liveSockets.clear()
        if (socksServer !== null) {
          const socks = socksServer
          socksServer = null
          try { socks.close() } catch { /* ignore */ }
        }
        if (strictServer !== null) {
          const strict = strictServer
          strictServer = null
          try { strict.close() } catch { /* ignore */ }
        }
        if (server === null) { resolve(); return }
        const instance = server
        server = null
        instance.close(() => {
          emit({ type: 'stopped' })
          resolve()
        })
      })
    },

    /** 当前状态快照（纯数据，可直接进 UI / 工具返回值）。 */
    status() {
      return {
        listening: server !== null,
        host: LOOPBACK,
        port: server !== null ? server.address().port : null,
        strictListening: strictServer !== null,
        strictPort: strictServer !== null ? strictServer.address().port : null,
        socksPort: socksServer !== null ? socksServer.address().port : null,
        mode,
        failurePolicy,
        lastRoute,
        startedAt,
        upstream: upstream === null ? null : { host: upstream.host, port: upstream.port },
        upstreamHealthy: state.upstreamHealthy,
        lastCheckedAt: state.lastCheckedAt,
        lastError,
        counters: { ...state.counters },
      }
    },

    /** 手动改路由档位：auto / upstream / direct。 */
    setMode(next) {
      if (!GUARDIAN_MODES.includes(next)) throw new Error('mode must be one of ' + GUARDIAN_MODES.join(' / '))
      const previous = mode
      mode = next
      state.mode = next
      if (previous !== next) emit({ type: 'mode-changed', from: previous, to: next })
      return mode
    },

    /** 立即做一次上游健康探测，返回是否健康。 */
    checkHealth,

    /**
     * 评估「走代理是否值得」。
     *
     * 代理有害的定义（按操作者的说法）：损失性能、功能受限。
     * 这里量的是**建立连接的代价**：同一目标，直连 vs 经 guardian 各采样若干次。
     *   · 直连基线都打不通 → 不下结论（assessable:false），不因此停用代理；
     *   · 经代理失败 → 有害；
     *   · 经代理比直连多花超过 budget → 有害。
     * 注意：上游不可用时 dial() 本身会回落直连，此时两条路径等价，结论自然是「无害」，
     * 因为请求本来就已经在直连了。
     *
     * @param {{host: string, port: number}} [probe]
     * @param {{samples?: number, overheadBudgetMs?: number}} [options]
     */
    async assessCost(probe, options = {}) {
      const explicit = probe && probe.host && probe.port ? probe : null
      const samples = Number.isInteger(options.samples) && options.samples > 0 ? Math.min(options.samples, 5) : 2
      const budget = Number(options.overheadBudgetMs) > 0 ? Number(options.overheadBudgetMs) : DEFAULT_OVERHEAD_BUDGET_MS

      /* 先找到一个「直连真的可达」的基线目标；否则任何比较都没有意义。 */
      const candidates = explicit ? [explicit] : DEFAULT_COST_PROBES
      let target = null
      let directMs = null
      for (const candidate of candidates) {
        let reachable = true
        let measured = null
        for (let i = 0; i < samples; i += 1) {
          const started = Date.now()
          const socket = await openTcpImpl(candidate.host, candidate.port, connectTimeoutMs)
          if (socket === null) { reachable = false; break }
          measured = Date.now() - started
          try { socket.destroy() } catch { /* ignore */ }
        }
        if (reachable) { target = candidate; directMs = measured; break }
      }
      if (target === null) {
        return { assessable: false, harmful: false, directMs: null, proxiedMs: null, overheadMs: null,
          reason: '找不到直连可达的基线，不据此停用代理' }
      }

      let proxiedMs = null
      for (let i = 0; i < samples; i += 1) {
        const started = Date.now()
        const dialed = await dial(target)
        const elapsed = Date.now() - started
        if (dialed.socket === null) {
          return { assessable: true, harmful: true, directMs, proxiedMs: null, overheadMs: null,
            reason: '经代理无法建立连接（功能受限）' }
        }
        try { dialed.socket.destroy() } catch { /* ignore */ }
        proxiedMs = elapsed
      }

      const overheadMs = proxiedMs - directMs
      const harmful = overheadMs > budget
      return {
        assessable: true,
        harmful,
        directMs,
        proxiedMs,
        overheadMs,
        reason: harmful
          ? '经代理多花 ' + overheadMs + 'ms（预算 ' + budget + 'ms），性能损失过大'
          : 'ok',
      }
    },
  }
}

/** 测试注入版 openTcp：允许外部提供 connect 实现。 */
function openTcpWith(connectFn, host, port, timeoutMs) {
  return new Promise((resolve) => {
    let socket
    try { socket = connectFn({ host, port }) } catch { resolve(null); return }
    let settled = false
    const settle = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (value === null) { try { socket.destroy() } catch { /* ignore */ } }
      resolve(value)
    }
    const timer = setTimeout(() => settle(null), timeoutMs)
    socket.once('connect', () => settle(socket))
    socket.once('error', () => settle(null))
  })
}

/** 测试注入版 connectThroughUpstream。 */
function connectThroughUpstreamWith(connectFn, upstream, target, timeoutMs) {
  if (upstream === null) return Promise.resolve(null)
  return connectThroughUpstream(upstream, target, timeoutMs)
}

export default {
  GUARDIAN_MODES,
  FAILURE_POLICIES,
  authorityOf,
  connectThroughUpstream,
  createEgressGuardian,
}
