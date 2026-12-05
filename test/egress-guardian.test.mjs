/**
 * egress-guardian 的核心行为与不变式。
 *
 * 最重要的不是「能隧道」，而是这条：**上游不可用时请求必须继续成功**。
 * 它把「FlClash 崩了 dsh 就断网」变成「FlClash 崩了只是失去匿名」。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { authorityOf, createEgressGuardian } from '../lib/redteam/egress-guardian.js'

/** 起一个最小的目标服务，返回 { server, port, close } */
function startTarget() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('target:' + req.url)
    })
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        port: server.address().port,
        close: () => new Promise((done) => server.close(done)),
      })
    })
  })
}

/** 经 HTTP 代理 CONNECT 隧道发一个 GET，返回响应文本 */
function tunnelGet(proxyPort, targetHost, targetPort, path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port: proxyPort })
    let buf = Buffer.alloc(0)
    let established = false
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('tunnel timeout')) }, 5000)

    socket.once('connect', () => {
      socket.write('CONNECT ' + targetHost + ':' + targetPort + ' HTTP/1.1\r\n'
        + 'Host: ' + targetHost + ':' + targetPort + '\r\n\r\n')
    })

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      if (!established) {
        const end = buf.indexOf('\r\n\r\n')
        if (end < 0) return
        const head = buf.subarray(0, end).toString('ascii')
        if (!/^HTTP\/1\.[01] 200/.test(head)) {
          clearTimeout(timer)
          socket.destroy()
          reject(new Error('CONNECT refused: ' + head.split('\r\n')[0]))
          return
        }
        established = true
        buf = buf.subarray(end + 4)
        socket.write('GET ' + path + ' HTTP/1.1\r\nHost: ' + targetHost + '\r\nConnection: close\r\n\r\n')
      }
    })

    socket.on('end', () => { clearTimeout(timer); resolve(buf.toString()) })
    socket.on('error', (error) => { clearTimeout(timer); reject(error) })
  })
}

/** 找一个当前无人监听的端口（用来冒充坏掉的上游） */
function deadPort() {
  return new Promise((resolve) => {
    const probe = net.createServer()
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port
      probe.close(() => resolve(port))
    })
  })
}

test('authorityOf 解析 host:port 与 IPv6 字面量', () => {
  assert.deepEqual(authorityOf('example.com:443'), { host: 'example.com', port: 443 })
  assert.deepEqual(authorityOf('[::1]:8080'), { host: '::1', port: 8080 })
  assert.equal(authorityOf('no-port'), null)
  assert.equal(authorityOf(''), null)
  assert.equal(authorityOf('host:0'), null)
  assert.equal(authorityOf('host:70000'), null)
})

test('direct 模式：CONNECT 隧道直连目标并透传响应', async () => {
  const target = await startTarget()
  const guardian = createEgressGuardian({ listenPort: 0, upstream: null, mode: 'direct' })
  const { port } = await guardian.start()
  try {
    const body = await tunnelGet(port, '127.0.0.1', target.port, '/hello')
    assert.match(body, /target:\/hello/)
    const status = guardian.status()
    assert.equal(status.counters.tunnels, 1)
    assert.equal(status.counters.viaFallback, 1)
    assert.equal(status.counters.viaUpstream, 0)
  } finally {
    await guardian.stop()
    await target.close()
  }
})

test('不变式：上游端口不可达时，请求仍成功（回落直连）', async () => {
  const target = await startTarget()
  const dead = await deadPort()
  const guardian = createEgressGuardian({
    listenPort: 0,
    upstream: { host: '127.0.0.1', port: dead },
    mode: 'auto',
    healthTimeoutMs: 300,
  })
  const { port } = await guardian.start()
  try {
    // 主动探测一次，让 upstreamHealthy 落到 false
    const healthy = await guardian.checkHealth()
    assert.equal(healthy, false)

    const body = await tunnelGet(port, '127.0.0.1', target.port, '/survives')
    assert.match(body, /target:\/survives/)

    const status = guardian.status()
    assert.equal(status.upstreamHealthy, false)
    assert.equal(status.counters.viaFallback, 1)
    assert.equal(status.counters.failed, 0)
  } finally {
    await guardian.stop()
    await target.close()
  }
})

test('上游健康时请求走上游，不可用时同一次调用内回落', async () => {
  const target = await startTarget()

  // 伪造一个「健康且会转发」的上游：直接用我们的目标服务冒充是不行的，
  // 因为它不实现 CONNECT。这里起一个最小 CONNECT 转发器。
  const upstreamServer = net.createServer((clientSocket) => {
    let buf = Buffer.alloc(0)
    let connected = false
    clientSocket.on('data', (chunk) => {
      if (connected) return
      buf = Buffer.concat([buf, chunk])
      const end = buf.indexOf('\r\n\r\n')
      if (end < 0) return
      const head = buf.subarray(0, end).toString('ascii')
      const match = /^CONNECT\s+([^:\s]+):(\d+)/i.exec(head)
      if (!match) { clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return }
      connected = true
      const remote = net.connect({ host: match[1], port: Number(match[2]) }, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        const rest = buf.subarray(end + 4)
        if (rest.length) remote.write(rest)
        remote.pipe(clientSocket)
        clientSocket.pipe(remote)
      })
      remote.on('error', () => clientSocket.destroy())
    })
  })
  await new Promise((resolve) => upstreamServer.listen(0, '127.0.0.1', resolve))
  const upstreamPort = upstreamServer.address().port

  const guardian = createEgressGuardian({
    listenPort: 0,
    upstream: { host: '127.0.0.1', port: upstreamPort },
    mode: 'upstream',
    healthTimeoutMs: 500,
  })
  const { port } = await guardian.start()
  try {
    assert.equal(await guardian.checkHealth(), true)
    const body = await tunnelGet(port, '127.0.0.1', target.port, '/via-upstream')
    assert.match(body, /target:\/via-upstream/)
    const status = guardian.status()
    assert.equal(status.counters.viaUpstream, 1)
    assert.equal(status.counters.viaFallback, 0)
  } finally {
    await guardian.stop()
    await new Promise((resolve) => upstreamServer.close(resolve))
    await target.close()
  }
})

test('status 在未启动时给出可判定的空值，不抛', () => {
  const guardian = createEgressGuardian({ listenPort: 0, upstream: null })
  const status = guardian.status()
  assert.equal(status.listening, false)
  assert.equal(status.port, null)
  assert.equal(status.mode, 'auto')
})

test('setMode 拒绝非法档位', () => {
  const guardian = createEgressGuardian({ listenPort: 0, upstream: null })
  assert.throws(() => guardian.setMode('socks'), /mode must be one of/)
  assert.equal(guardian.setMode('direct'), 'direct')
  assert.equal(guardian.status().mode, 'direct')
})

/* ── SOCKS5：gogo / fscan 只认 socks5，这条监听决定它们能否走代理 ─────────── */

/** 用 SOCKS5（no-auth）建到目标的隧道并发一个 GET，返回响应文本 */
function socks5Get(proxyPort, targetHost, targetPort, path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port: proxyPort })
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('socks timeout')) }, 5000)
    let stage = 'greeting'
    let buf = Buffer.alloc(0)
    socket.once('connect', () => socket.write(Buffer.from([0x05, 0x01, 0x00])))
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk])
      if (stage === 'greeting') {
        if (buf.length < 2) return
        if (buf[0] !== 0x05 || buf[1] !== 0x00) { clearTimeout(timer); reject(new Error('socks greeting refused')); return }
        buf = buf.subarray(2)
        const host = Buffer.from(targetHost, 'utf8')
        socket.write(Buffer.concat([
          Buffer.from([0x05, 0x01, 0x00, 0x03, host.length]), host,
          Buffer.from([(targetPort >> 8) & 0xff, targetPort & 0xff]),
        ]))
        stage = 'reply'
      }
      if (stage === 'reply') {
        if (buf.length < 10) return
        if (buf[1] !== 0x00) { clearTimeout(timer); reject(new Error('socks connect failed')); return }
        stage = 'ready'
        buf = Buffer.alloc(0)
        socket.write('GET ' + path + ' HTTP/1.1\r\nHost: t\r\nConnection: close\r\n\r\n')
      }
    })
    socket.on('end', () => { clearTimeout(timer); resolve(buf.toString()) })
    socket.on('error', (error) => { clearTimeout(timer); reject(error) })
  })
}

test('SOCKS5 监听可用，且走的是与 HTTP 相同的出口判定', async () => {
  const target = await startTarget()
  const guardian = createEgressGuardian({ listenPort: 0, socksPort: 0, upstream: null, mode: 'direct' })
  const bound = await guardian.start()
  try {
    assert.ok(bound.socksPort > 0, 'SOCKS5 应绑定端口')
    assert.equal(guardian.status().socksPort, bound.socksPort)
    const body = await socks5Get(bound.socksPort, '127.0.0.1', target.port, '/socks')
    assert.match(body, /target:\/socks/)
    const counters = guardian.status().counters
    assert.equal(counters.tunnels, 1, 'SOCKS5 隧道要计入 tunnels')
    assert.equal(counters.viaFallback, 1, '没有上游时应记 viaFallback')
  } finally {
    await guardian.stop()
    await target.close()
  }
})

test('stop 之后 SOCKS5 端口一并释放', async () => {
  const guardian = createEgressGuardian({ listenPort: 0, socksPort: 0, upstream: null, mode: 'direct' })
  const bound = await guardian.start()
  await guardian.stop()
  assert.equal(guardian.status().socksPort, null)
  await assert.rejects(
    () => new Promise((resolve, reject) => {
      const probe = net.connect({ host: '127.0.0.1', port: bound.socksPort })
      probe.once('connect', () => { probe.destroy(); resolve() })
      probe.once('error', reject)
    }),
    /ECONNREFUSED|connect/,
  )
})

/* ── failurePolicy：严格出口绝不把「代理失败」伪装成「直连成功」 ─────────────── */

test('fail 策略：上游不可达时严格端口 502，主端口仍可直连自救', async () => {
  const target = await startTarget()
  const dead = await deadPort()
  const guardian = createEgressGuardian({
    listenPort: 0, strictPort: 0, socksPort: 0,
    upstream: { host: '127.0.0.1', port: dead },
    mode: 'auto', failurePolicy: 'fail', healthTimeoutMs: 300,
  })
  const bound = await guardian.start()
  try {
    assert.ok(bound.strictPort > 0, 'fail 策略应额外绑定严格监听端口')
    assert.equal(guardian.status().failurePolicy, 'fail')
    assert.equal(await guardian.checkHealth(), false)

    await assert.rejects(
      () => tunnelGet(bound.strictPort, '127.0.0.1', target.port, '/blocked'),
      /CONNECT refused: HTTP\/1\.1 502/,
    )
    const counters = guardian.status().counters
    assert.equal(counters.viaFallback, 0, '严格端口不得回落直连')
    assert.equal(counters.failed, 1)

    /* 主监听永远是 direct 策略：这是 harness 的自救通道。 */
    const body = await tunnelGet(bound.port, '127.0.0.1', target.port, '/rescue')
    assert.match(body, /target:\/rescue/)
    assert.equal(guardian.status().counters.viaFallback, 1)
  } finally {
    await guardian.stop()
    await target.close()
  }
})

test('fail 策略：没有配置上游时严格端口直接拒绝，不做任何直连', async () => {
  const target = await startTarget()
  const guardian = createEgressGuardian({
    listenPort: 0, strictPort: 0, upstream: null, mode: 'auto', failurePolicy: 'fail',
  })
  const bound = await guardian.start()
  try {
    await assert.rejects(
      () => tunnelGet(bound.strictPort, '127.0.0.1', target.port, '/nope'),
      /CONNECT refused: HTTP\/1\.1 502/,
    )
    assert.equal(guardian.status().counters.viaFallback, 0)
  } finally {
    await guardian.stop()
    await target.close()
  }
})
