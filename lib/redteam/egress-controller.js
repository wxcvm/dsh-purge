/**
 * Egress Controller — purge 的出口编排状态机
 *
 * 它在两件事之间做决定：
 *   1. purge 自己的出站（情报查询、更新）走哪个代理
 *   2. 要不要接管 harness 的 undici global dispatcher，把模型请求也导到 guardian
 *
 * 设计取舍（和 egress-guardian 的三条不变量配套）：
 *
 *   不变量 1a —— 默认不碰 global dispatcher。
 *     没有显式 attachHarness()，本模块就只是一个「可选的上游配置」，dsh 走它自己的。
 *
 *   不变量 1b —— 接管必须可逆、可观测，且只能指向有 fallback 的 guardian。
 *     接管保存原 dispatcher，detach 完整恢复；stop() 无条件 detach，
 *     避免 purge 卸载后 dsh 指向一个已关闭的端口。
 *
 *   不变量 2 —— 失败按 failurePolicy 处理，且绝不伪装：
 *     direct 策略下降级直连（harness 自救）；fail 策略下返回 blocked 并给出原因，
 *     不允许把「代理不可用」写成「直连成功」。resolve() 是纯函数式决策，不建连、不探测。
 *
 *   不变量 3 —— 每次档位/接管状态变化写一条审计并推事件。
 */

import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createEgressGuardian, FAILURE_POLICIES } from './egress-guardian.js'


/**
 * 解析 undici。
 *
 * purge 作为插件装在 /plugins/<id> 下，那里没有 undici；而 dsh 的
 * @deepseek-ai/dsh-http-proxy 依赖 undici 并把它的解析结果装成 global dispatcher。
 * 必须解析到**同一个绝对路径**——ESM 的模块身份按 URL 判定，两个实例的
 * setGlobalDispatcher 互不可见，接管会静默失效。
 */
function undiciAnchors() {
  const anchors = []
  const resources = process.resourcesPath
  if (typeof resources === 'string' && resources) {
    anchors.push(join(resources, 'app', 'dsh', 'package.json'))
    anchors.push(join(resources, 'app.asar', 'dsh', 'package.json'))
    anchors.push(join(resources, 'app', 'package.json'))
  }
  const installRoot = process.env.DSH_INSTALL_ROOT
  if (installRoot) {
    anchors.push(join(installRoot, 'resources', 'app', 'dsh', 'package.json'))
    anchors.push(join(installRoot, 'resources', 'app.asar', 'dsh', 'package.json'))
  }
  const execDir = dirname(process.execPath)
  anchors.push(join(execDir, 'resources', 'app', 'dsh', 'package.json'))
  anchors.push(join(execDir, 'resources', 'app.asar', 'dsh', 'package.json'))
  return anchors
}

function resolveUndiciFromHost() {
  for (const anchor of undiciAnchors()) {
    try {
      const resolved = createRequire(anchor).resolve('undici')
      if (resolved) return resolved
    } catch { /* 换下一个锚点 */ }
  }
  return null
}

async function loadUndici() {
  try { return await import('undici') } catch { /* 插件目录没有，回落宿主安装 */ }
  const resolved = resolveUndiciFromHost()
  if (resolved === null) {
    throw new Error('undici 不可解析：插件目录与 dsh 安装目录都找不到；接管 harness 出口需要 dsh 自带的 undici')
  }
  return import(pathToFileURL(resolved).href)
}
export const EGRESS_MODES = Object.freeze(['auto', 'upstream', 'direct'])

const LOOPBACK_HOSTS = new Set(['localhost', '::1', '0.0.0.0', '::'])
const AUDIT_LIMIT = 50

/** 本机回环判断：不把本地请求送进代理，否则 GUI/连接会绕成环。 */
export function isLoopbackHostname(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  if (LOOPBACK_HOSTS.has(host)) return true
  if (host.endsWith('.localhost')) return true
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true
  return false
}

/** 归一化配置：只接受白名单字段，其余丢弃并给出原因。 */
export function normalizeEgressConfig(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const warnings = []
  const enabled = source.enabled === true
  const mode = EGRESS_MODES.includes(source.mode) ? source.mode : 'auto'

  const upstreamRaw = source.upstream && typeof source.upstream === 'object' ? source.upstream : null
  let upstream = null
  if (upstreamRaw !== null) {
    const port = Number(upstreamRaw.port)
    if (Number.isInteger(port) && port >= 1 && port <= 65535) {
      upstream = { host: String(upstreamRaw.host || '127.0.0.1').trim() || '127.0.0.1', port }
    } else {
      warnings.push('egress.upstream.port 无效，已忽略上游')
    }
  }

  const listenPort = Number.isInteger(source.listenPort) && source.listenPort >= 0 && source.listenPort <= 65535
    ? source.listenPort
    : 0
  /* 失败策略：direct = 上游挂了回落直连（harness 自救）；fail = 直接 502（扫描/插件出站）。
     显式 failurePolicy 优先；strictEgress=true 等价于 fail。 */
  const failurePolicy = FAILURE_POLICIES.includes(source.failurePolicy)
    ? source.failurePolicy
    : (source.strictEgress === true ? 'fail' : 'direct')
  const strictListenPort = Number.isInteger(source.strictListenPort)
    && source.strictListenPort >= 0 && source.strictListenPort <= 65535
    ? source.strictListenPort
    : 0
  /* SOCKS5 监听：gogo / fscan 只认 socks5，没有它就只能直连。 */
  const socksPort = Number.isInteger(source.socksPort) && source.socksPort >= 0 && source.socksPort <= 65535
    ? source.socksPort
    : 0

  if (typeof source.attachHarness === 'boolean' && source.attachHarness === true && enabled !== true) {
    warnings.push('attachHarness=true 但 enabled=false：接管被忽略')
  }

  return {
    config: {
      enabled,
      mode,
      upstream,
      listenPort,
      strictListenPort,
      socksPort,
      failurePolicy,
      attachHarness: source.attachHarness === true && enabled === true,
      healthIntervalMs: Number(source.healthIntervalMs) > 0 ? Number(source.healthIntervalMs) : undefined,
      healthTimeoutMs: Number(source.healthTimeoutMs) > 0 ? Number(source.healthTimeoutMs) : undefined,
    },
    warnings,
  }
}

/**
 * 建一个控制器。调用方通过 apply() 下发配置，用 start()/stop() 控制生命周期。
 *
 * @param {Object} options
 * @param {Function} [options.onEvent]  事件回调（档位切换、接管、故障）
 * @param {Function} [options.importUndici] 测试注入
 */
export function createEgressController(options = {}) {
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {}
  const importUndici = typeof options.importUndici === 'function'
    ? options.importUndici
    : loadUndici

  let config = normalizeEgressConfig({}).config
  let guardian = null
  let harness = { attached: false, previous: null, agent: null }
  const audits = []
  let lastError = null
  /** 最近一次代价评估结果；`harmful` 为真时 resolve() 直接给直连。 */
  let lastCost = null

  function emit(event) {
    const record = { at: new Date().toISOString(), ...event }
    audits.push(record)
    if (audits.length > AUDIT_LIMIT) audits.shift()
    try { onEvent(record) } catch { /* ignore */ }
  }

  /** 应用配置。已启动时按新配置重建 guardian。 */
  async function apply(rawConfig) {
    const { config: next, warnings } = normalizeEgressConfig(rawConfig)
    const changed = JSON.stringify(next) !== JSON.stringify(config)
    config = next
    if (warnings.length > 0) emit({ type: 'config-warnings', warnings })
    if (changed && guardian !== null) {
      emit({ type: 'config-changed', config: { ...next, upstream: next.upstream } })
      await restart()
    }
    return { config: next, warnings }
  }

  /** 起或重起 guardian（按当前 config）。未 enabled 时确保处于停止状态。 */
  async function restart() {
    await stopGuardian()
    if (!config.enabled) return null
    const instance = createEgressGuardian({
      listenPort: config.listenPort,
      /* 只有 fail 策略才开严格监听：direct 策略下多一个端口只会扩大暴露面。 */
      strictPort: config.failurePolicy === 'fail' ? config.strictListenPort : null,
      socksPort: config.socksPort,
      upstream: config.upstream,
      mode: config.mode,
      failurePolicy: config.failurePolicy,
      healthIntervalMs: config.healthIntervalMs,
      healthTimeoutMs: config.healthTimeoutMs,
      onEvent: (event) => emit({ source: 'guardian', ...event }),
    })
    try {
      const bound = await instance.start()
      guardian = instance
      emit({ type: 'guardian-started', host: bound.host, port: bound.port })
      // 重建后若之前接管着 harness，需要把 dispatcher 指到新端口
      if (harness.attached) {
        await detachHarness('guardian-restarted')
        await attachHarness()
      }
      return bound
    } catch (error) {
      lastError = error && error.message ? String(error.message) : 'guardian start failed'
      emit({ type: 'guardian-start-failed', error: lastError })
      guardian = null
      return null
    }
  }

  async function stopGuardian() {
    if (guardian === null) return
    const instance = guardian
    guardian = null
    try { await instance.stop() } catch { /* ignore */ }
    emit({ type: 'guardian-stopped' })
  }

  /**
   * 接管 harness 的 undici global dispatcher。
   *
   * 只在 guardian 正在监听时允许——指向一个不存在的端口会让 dsh 立刻断网，
   * 这与「上游故障不影响连通性」的目标正好相反。
   */
  async function attachHarness() {
    if (guardian === null) throw new Error('guardian 未运行：先 start() 再接管')
    if (harness.attached) return harness
    const status = guardian.status()
    if (!status.listening || !status.port) throw new Error('guardian 未监听')
    const undici = await importUndici()
    const { Agent, Pool, ProxyAgent } = undici
    const uri = 'http://127.0.0.1:' + status.port
    const previous = undici.getGlobalDispatcher()
    const agent = new Agent({
      factory(origin, passedOptions) {
        const url = new URL(origin.toString())
        // 回环永远直连：代理无法有意义地访问本机服务
        if (isLoopbackHostname(url.hostname)) return new Pool(origin, passedOptions)
        return new ProxyAgent({ ...passedOptions, uri })
      },
    })
    undici.setGlobalDispatcher(agent)
    harness = { attached: true, previous, agent }
    emit({ type: 'harness-attached', port: status.port })
    return harness
  }

  /** 解除接管并恢复原 dispatcher。幂等。 */
  async function detachHarness(reason = 'manual') {
    if (!harness.attached) return false
    const { previous, agent } = harness
    harness = { attached: false, previous: null, agent: null }
    try {
      const undici = await importUndici()
      if (previous) undici.setGlobalDispatcher(previous)
    } catch { /* ignore */ }
    try { await agent?.close?.() } catch { /* ignore */ }
    emit({ type: 'harness-detached', reason })
    return true
  }

  return {
    /**
     * 启动：按配置确保 guardian 在跑，必要时接管 harness。
     *
     * 已在运行时**不重建**——重建会让 upstreamHealthy 回到 null，且随机端口会变，
     * 导致面板刚点完「启用」就显示「上游未探测」。配置变更由 apply() 负责重启。
     */
    async start() {
      let bound = null
      if (guardian === null) {
        bound = await restart()
      } else {
        const current = guardian.status()
        bound = current.listening
          ? { host: current.host, port: current.port }
          : await restart()
        // 复用已有实例时也补一次探测，让返回值反映真实上游状态
        if (guardian !== null) await guardian.checkHealth().catch(() => {})
      }
      if (config.attachHarness && harness.attached === false) {
        try { await attachHarness() } catch (error) {
          lastError = error && error.message ? String(error.message) : 'attach failed'
          emit({ type: 'harness-attach-failed', error: lastError })
        }
      }
      return { guardian: bound, harness: harness.attached }
    },

    /** 停止：无条件解除接管，再关 guardian。 */
    async stop() {
      await detachHarness('stop')
      await stopGuardian()
      return this.status()
    },

    apply,
    restart,
    attachHarness,
    detachHarness,

    /**
     * 评估「走代理是否值得」并把结论缓存下来。
     * 代理有害（性能损失、功能受限）时，后续 resolve() 会直接返回直连。
     * 永不抛：评估失败只当作「无法判定」，不影响扫描。
     */
    async assessCost(probe, options) {
      if (guardian === null) {
        lastCost = { assessable: false, harmful: false, reason: 'guardian 未运行' }
        return lastCost
      }
      try {
        lastCost = await guardian.assessCost(probe, options)
      } catch (error) {
        lastCost = { assessable: false, harmful: false, reason: '评估失败：' + String(error && error.message ? error.message : error) }
      }
      if (lastCost.harmful === true) emit({ type: 'egress-harmful', cost: lastCost })
      return lastCost
    },

    /**
     * 给 purge 自己的出站用：返回当前应使用的代理，或 null 表示直连。
     * 纯决策，不建连、不探测、不 throw。
     */
    resolve() {
      const failurePolicy = config.failurePolicy
      /* 代理有害时一律直连：这是「能代理才代理」的否决票。
         fail 策略下不能悄悄直连——宁可让调用方看到 blocked。 */
      if (lastCost !== null && lastCost.harmful === true && config.enabled) {
        if (failurePolicy === 'fail') {
          return {
            proxy: null, socksProxy: null, tier: 'blocked', degraded: true, harmful: true,
            verified: false, failurePolicy, blocked: true,
            reason: '严格出口下代理已被判定有害，拒绝直连：' + lastCost.reason,
          }
        }
        return { proxy: null, tier: 'direct', degraded: true, harmful: true, verified: false, failurePolicy, reason: lastCost.reason }
      }
      const status = guardian === null ? null : guardian.status()
      if (!config.enabled || status === null || !status.listening) {
        return {
          proxy: null, socksProxy: null, tier: failurePolicy === 'fail' ? 'blocked' : 'direct',
          degraded: config.enabled, verified: false, failurePolicy,
          blocked: failurePolicy === 'fail',
          reason: config.enabled ? 'guardian-not-listening' : 'disabled',
        }
      }
      /* fail 策略优先用严格监听端口：那条连接没有直连回落。 */
      const strict = failurePolicy === 'fail' && status.strictListening === true && status.strictPort
      if (failurePolicy === 'fail' && !strict) {
        /* 严格监听没起来（端口占用/绑定失败）：不能退回去用会回落直连的主端口。 */
        return {
          proxy: null,
          socksProxy: status.socksPort
            ? { protocol: 'socks5', host: '127.0.0.1', port: status.socksPort }
            : null,
          tier: 'blocked',
          strict: false,
          verified: false,
          degraded: true,
          blocked: true,
          failurePolicy,
          harmful: false,
          reason: 'strict-listener-unavailable',
        }
      }
      const port = strict ? status.strictPort : status.port
      const upstreamHealthy = status.upstreamHealthy === true
      if (strict && !upstreamHealthy) {
        /* 严格端口在、上游不通：这条代理只会 502，不能给调用方一个"可用"的假象。 */
        return {
          proxy: null,
          socksProxy: status.socksPort
            ? { protocol: 'socks5', host: '127.0.0.1', port: status.socksPort }
            : null,
          tier: 'blocked',
          strict,
          verified: false,
          degraded: true,
          blocked: true,
          failurePolicy,
          harmful: false,
          reason: 'strict-egress-upstream-unhealthy',
        }
      }
      return {
        proxy: { protocol: 'http', host: '127.0.0.1', port },
        strict,
        socksProxy: status.socksPort
          ? { protocol: 'socks5', host: '127.0.0.1', port: status.socksPort }
          : null,
        tier: strict ? 'strict' : (status.upstreamHealthy === false ? 'loopback-degraded' : 'loopback'),
        /* verified 只认「上游确实健康且确实经过上游」；degraded 与未探测都是 false。 */
        verified: strict && upstreamHealthy,
        degraded: status.upstreamHealthy === false,
        blocked: false,
        failurePolicy,
        harmful: false,
        reason: status.upstreamHealthy === false ? 'upstream-unhealthy' : 'ok',
      }
    },

    /** 改 router 档位（guardian 的路由，不是 purge 是否用它的开关）。 */
    setMode(next) {
      if (!EGRESS_MODES.includes(next)) throw new Error('mode must be one of ' + EGRESS_MODES.join(' / '))
      config = { ...config, mode: next }
      if (guardian !== null) guardian.setMode(next)
      emit({ type: 'mode-changed', to: next })
      return next
    },

    /** 汇总状态，直接进 UI / 工具返回值。 */
    status() {
      const guardianStatus = guardian === null ? null : guardian.status()
      return {
        config: { ...config, upstream: config.upstream },
        guardian: guardianStatus,
        harness: { attached: harness.attached },
        cost: lastCost,
        lastError,
        audits: audits.slice(-10),
      }
    },
  }
}

export default { createEgressController, normalizeEgressConfig, isLoopbackHostname, EGRESS_MODES }
