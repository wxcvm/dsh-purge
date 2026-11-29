/**
 * 密码喷洒与多协议弱口令自动化
 *
 * 核心设计：
 *   · 先分两阶段：(1) 探活 + (2) 认证
 *   · 认证走 cred-check.js 的真实 Python 客户端（确保凭据可用而非只是口令猜对）
 *   · HTTP 爆破支持自定义成功/失败判据，支持代理与限速
 *   · 结果自动落库，标注来源与时间戳
 */

import { probeTcp, runPython, explainDbError, PY_SOURCES } from './cred-check.js'

/**
 * 限速控制：均匀分布请求到指定 RPS
 */
export class RateLimiter {
  constructor(rps = 1) {
    this.rps = Math.max(0.1, rps)
    this.interval = 1000 / this.rps
    this.lastCall = Date.now()
  }

  async wait() {
    const now = Date.now()
    const elapsed = now - this.lastCall
    if (elapsed < this.interval) {
      await new Promise(r => setTimeout(r, this.interval - elapsed))
    }
    this.lastCall = Date.now()
  }
}

/**
 * HTTP 表单爆破
 * @param {string} url - 目标 URL (POST)
 * @param {string} userField - 用户名字段名
 * @param {string} passField - 密码字段名
 * @param {string[]} users - 用户名列表
 * @param {string[]} passwords - 密码列表
 * @param {Object} options - { successPattern, failPattern, rateLimit, proxy, timeoutMs, extraHeaders }
 * @returns {{ valid: Array, checked: number, duration: number, errors: Array }}
 */
export async function sprayHTTP(url, userField, passField, users = [], passwords = [], options = {}) {
  const {
    successPattern = null,
    failPattern = /fail|失败|密码错|用户不存在|invalid|unauthorized/i,
    rateLimit = 1,
    proxy = null,
    dispatcher = null,
    timeoutMs = 10000,
    extraHeaders = {},
    maxAttempts = 1000,
    maxFailuresPerUser = 5,
    fetchFn = globalThis.fetch,
  } = options

  const limiter = new RateLimiter(rateLimit)
  const valid = []
  const errors = []
  let checked = 0
  const attempts = Math.min(users.length * passwords.length, Math.max(1, Math.min(maxAttempts, 10000)))
  const start = Date.now()

  for (const user of users) {
    let consecutiveFailures = 0
    for (const pass of passwords) {
      if (checked >= attempts || consecutiveFailures >= maxFailuresPerUser) break
      await limiter.wait()

      try {
        const body = new URLSearchParams()
        body.append(userField, user)
        body.append(passField, pass)

        const fetchOptions = {
          method: 'POST',
          body: body.toString(),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            ...extraHeaders,
          },
          signal: AbortSignal.timeout(Math.max(100, Math.min(timeoutMs, 120000))),
          ...(dispatcher || proxy ? { dispatcher: dispatcher || proxy } : {}),
          redirect: 'manual',
        }

        const response = await fetchFn(url, fetchOptions)
        const text = await response.text()

        checked++

        const success = successPattern
          ? successPattern.test(text) && !failPattern.test(text)
          : [301, 302, 303, 307, 308].includes(response.status) && Boolean(response.headers?.get?.('location')) && !failPattern.test(text)
        if (success) {
          valid.push({
            user,
            pass,
            status: response.status,
            timestamp: new Date().toISOString(),
          })
        } else {
          if ([401, 403, 429].includes(response.status) || failPattern.test(text)) consecutiveFailures++
        }
      } catch (e) {
        consecutiveFailures++
        errors.push({
          user,
          pass,
          error: String(e.message || e).slice(0, 100),
        })
      }
    }
  }

  const duration = Date.now() - start
  return { valid, checked, duration, errors, truncated: users.length * passwords.length > attempts }
}

/**
 * SSH 弱口令检测
 * @param {string[]} hosts - 目标主机列表
 * @param {string[]} users - 用户名列表
 * @param {string[]} passwords - 密码列表
 * @param {Object} options - { rateLimit, timeoutMs, port }
 * @returns {{ valid: Array, checked: number, errors: Array }}
 */
export async function spraySSH(hosts = [], users = [], passwords = [], options = {}) {
  const { rateLimit = 2, timeoutMs = 8000, port = 22 } = options
  const limiter = new RateLimiter(rateLimit)
  const valid = []
  const errors = []

  for (const host of hosts) {
    // 探活
    const probe = await (options.probe || probeTcp)(host, port, timeoutMs)
    if (!probe.reachable) {
      errors.push({ host, error: `TCP ${port} unreachable: ${probe.error}` })
      continue
    }

    for (const user of users) {
      for (const pass of passwords) {
        await limiter.wait()

        if (typeof options.authenticate !== 'function') {
          errors.push({ host, user, error: 'authentication_backend_required' })
          continue
        }
        const auth = await options.authenticate({ host, port, user, pass, timeoutMs })
        if (auth?.verified === true) valid.push({ host, user, pass, protocol: 'ssh', port, verified: true, timestamp: new Date().toISOString() })
      }
    }
  }

  return { valid, checked: users.length * passwords.length * hosts.length, errors }
}

/**
 * SMB 密码喷洒
 * @param {string[]} hosts - 目标主机列表
 * @param {string[]} users - 用户名列表
 * @param {string[]} passwords - 密码列表
 * @param {string} [domain] - 域名 (可选)
 * @param {Object} options - { rateLimit, port }
 * @returns {{ valid: Array, checked: number, errors: Array }}
 */
export async function spraySMB(hosts = [], users = [], passwords = [], domain = '', options = {}) {
  const { rateLimit = 1, port = 445, probe = probeTcp } = options
  const limiter = new RateLimiter(rateLimit)
  const valid = []
  const errors = []

  for (const host of hosts) {
    // 探活（probe 可注入：宿主机若启用 TUN，真实 TCP 会对任意地址伪造成功）
    const result = await probe(host, port, 5000)
    if (!result.reachable) {
      errors.push({ host, error: `SMB ${port} unreachable` })
      continue
    }

    for (const user of users) {
      for (const pass of passwords) {
        await limiter.wait()

        if (typeof options.authenticate !== 'function') {
          errors.push({ host, user, error: 'authentication_backend_required' })
          continue
        }
        const auth = await options.authenticate({ host, port, user, pass, domain })
        if (auth?.verified === true) valid.push({ host, user, pass, domain: domain || null, protocol: 'smb', port, verified: true, timestamp: new Date().toISOString() })
      }
    }
  }

  return { valid, checked: users.length * passwords.length * hosts.length, errors }
}

/**
 * 数据库默认凭据检测
 * @param {'mysql'|'mssql'|'redis'|'mongodb'} type - 数据库类型
 * @param {string[]} hosts - 目标主机列表
 * @param {Array} credentials - [{ user, pass, db }, ...] 凭据列表
 * @param {Object} options - { rateLimit, port, timeoutMs }
 * @returns {{ valid: Array, checked: number, errors: Array }}
 */
export async function sprayDatabase(type, hosts = [], credentials = [], options = {}) {
  const { rateLimit = 1, port = null, timeoutMs = 6000 } = options

  const portMap = { mysql: 3306, mssql: 1433, redis: 6379, mongodb: 27017 }
  const targetPort = port || portMap[type]

  if (!targetPort) {
    return { valid: [], checked: 0, errors: [{ error: `Unknown database type: ${type}` }] }
  }

  const limiter = new RateLimiter(rateLimit)
  const valid = []
  const errors = []
  let checked = 0

  for (const host of hosts) {
    // 探活
    const probe = await probeTcp(host, targetPort, timeoutMs)
    if (!probe.reachable) {
      errors.push({ host, error: `${type}:${targetPort} unreachable` })
      continue
    }

    for (const cred of credentials) {
      await limiter.wait()
      checked++

      try {
        const { user = '', pass = '', db = '' } = cred

        // MySQL 校验
        if (type === 'mysql') {
          const result = await runPython(PY_SOURCES.mysql, [host, targetPort, user, pass, db], timeoutMs)
          if (result.ok) {
            valid.push({
              host,
              port: targetPort,
              user,
              pass,
              db,
              version: result.version,
              authenticated_as: result.user,
              timestamp: new Date().toISOString(),
            })
          } else if (result.error) {
            const explanation = explainDbError('mysql', result.errno, result.error)
            errors.push({ host, user, error: explanation })
          }
        }

        // Redis 校验
        if (type === 'redis') {
          const result = await runPython(PY_SOURCES.redis, [host, targetPort, pass], timeoutMs)
          if (result.ok) {
            valid.push({
              host,
              port: targetPort,
              password: pass,
              version: result.version,
              ping_ok: result.pong,
              timestamp: new Date().toISOString(),
            })
          } else if (result.error) {
            const explanation = explainDbError('redis', null, result.error)
            errors.push({ host, error: explanation })
          }
        }
      } catch (e) {
        errors.push({ host, user: cred.user, error: String(e.message || e).slice(0, 150) })
      }
    }
  }

  return { valid, checked, errors }
}

/**
 * 通用限速包装
 * @param {Function} fn - 异步函数
 * @param {number} rps - 每秒请求数
 * @returns {Promise}
 */
export async function withRateLimit(fn, rps = 1) {
  const limiter = new RateLimiter(rps)
  await limiter.wait()
  return fn()
}

/**
 * 代理包装（简化示例）
 * @param {string} proxy - 代理地址 (http://host:port)
 * @param {Function} fn - 异步函数
 * @returns {Promise}
 */
export async function withProxy(proxy, fn) {
  if (!proxy) return fn()

  // 对于 HTTP 请求，可设置 HTTP_PROXY 环境变量
  const oldProxy = process.env.HTTP_PROXY
  try {
    process.env.HTTP_PROXY = proxy
    return await fn()
  } finally {
    process.env.HTTP_PROXY = oldProxy
  }
}

/**
 * 记录有效凭据到靶标库
 * @param {Object} store - RedteamStore 实例
 * @param {string} engagement - 参与记录 ID
 * @param {Array} credentials - 有效凭据数组
 * @param {Object} metadata - { protocol, source_tool, timestamp }
 * @returns {Promise<{ recorded: number, errors: Array }>}
 */
export async function recordValidCredentials(store, engagement, credentials = [], metadata = {}) {
  const { protocol = 'unknown', source_tool = 'password-spray', timestamp = new Date().toISOString() } = metadata

  const recorded = []
  const errors = []

  for (const cred of credentials) {
    try {
      // 写入靶标库中的凭据记录
      // 假设 store 提供 recordCredential 或类似接口
      const result = await store.recordCredential(engagement, {
        ...cred,
        protocol,
        source_tool,
        discovered_at: timestamp,
      })

      if (result.id) {
        recorded.push({ id: result.id, host: cred.host, user: cred.user })
      } else {
        errors.push({ cred, reason: 'Failed to record' })
      }
    } catch (e) {
      errors.push({ cred, error: String(e.message || e) })
    }
  }

  return { recorded: recorded.length, errors }
}

/**
 * 高级流程：密码喷洒 + 自动验证 + 落库
 */
export async function sprayAndValidate(store, engagement, targets = [], passwords = [], options = {}) {
  const { protocol = 'ssh', rateLimit = 1 } = options

  if (protocol === 'ssh') {
    const hosts = targets.filter(t => typeof t === 'string')
    const users = targets.filter(t => t.user).map(t => t.user)
    const result = await spraySSH(hosts, users || ['root', 'admin'], passwords, { rateLimit })

    if (result.valid.length > 0) {
      await recordValidCredentials(store, engagement, result.valid, { protocol, source_tool: 'spray-ssh' })
    }

    return result
  }

  return { valid: [], checked: 0, errors: [{ error: 'Unsupported protocol' }] }
}
