/**
 * 封禁规避规划（Phase 6.1 / M6.1.4）
 *
 * 两件事：
 *   1. `planRotation`：把请求按身份（出口 IP / UA）轮换，给出确定性的分配表；
 *   2. `backoffSeconds`：失败后的指数退避（可加确定性抖动）。
 *
 * 纯规划：不发起请求、不切换代理、不判定"绕过成功"。
 */

function hashSeed(seed) {
  const text = String(seed == null ? '' : seed)
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function mulberry32(state) {
  let value = state >>> 0
  return function next() {
    value = (value + 0x6d2b79f5) >>> 0
    let t = value
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 轮换分配。
 *
 * @param {{identities: {id: string}[], totalRequests: number, requestsPerIdentity?: number}} input
 * @returns {{schemaVersion: number, assignments: {request: number, identityId: string, cycle: number}[], cycles: number, note: string}}
 */
export function planRotation(input = {}) {
  const identities = Array.isArray(input.identities) ? input.identities.filter((item) => item && typeof item === 'object') : []
  if (!identities.length) throw new Error('identities required')
  for (const identity of identities) {
    if (typeof identity.id !== 'string' || !identity.id.trim()) throw new Error('identity.id required')
  }
  const totalRequests = Number(input.totalRequests)
  if (!Number.isInteger(totalRequests) || totalRequests < 1 || totalRequests > 100000) throw new Error('totalRequests must be 1..100000')
  const perIdentity = input.requestsPerIdentity === undefined ? 10 : Number(input.requestsPerIdentity)
  if (!Number.isInteger(perIdentity) || perIdentity < 1 || perIdentity > 100000) throw new Error('requestsPerIdentity must be 1..100000')

  const assignments = []
  let cycles = 0
  for (let request = 0; request < totalRequests; request += 1) {
    const cycle = Math.floor(request / perIdentity)
    cycles = Math.max(cycles, cycle)
    // 每个身份处理 perIdentity 次请求；轮满后按顺序换下一个身份
    const identity = identities[cycle % identities.length]
    assignments.push({ request: request + 1, identityId: identity.id, cycle })
  }

  return {
    schemaVersion: 1,
    assignments,
    cycles: cycles + 1,
    note: '轮换计划：不发送请求、不切换真实出口；封禁阈值与冷却窗口以目标实测为准',
  }
}

/**
 * 指数退避。
 *
 * @param {{failures: number, baseSeconds?: number, maxSeconds?: number, jitterPct?: number, seed?: string}} input
 * @returns {{seconds: number, reason: string}}
 */
export function backoffSeconds(input = {}) {
  const failures = Number(input.failures)
  if (!Number.isInteger(failures) || failures < 0) throw new Error('failures must be a non-negative integer')
  const base = input.baseSeconds === undefined ? 2 : Number(input.baseSeconds)
  const max = input.maxSeconds === undefined ? 60 : Number(input.maxSeconds)
  if (!Number.isFinite(base) || base <= 0) throw new Error('baseSeconds must be > 0')
  if (!Number.isFinite(max) || max <= 0) throw new Error('maxSeconds must be > 0')
  const jitterPct = input.jitterPct === undefined ? 0 : Number(input.jitterPct)
  if (!Number.isFinite(jitterPct) || jitterPct < 0 || jitterPct > 100) throw new Error('jitterPct must be 0..100')

  const raw = Math.min(max, base * Math.pow(2, Math.min(failures, 16)))
  const random = mulberry32(hashSeed(input.seed === undefined ? 'backoff' : input.seed))
  const jitter = jitterPct ? raw * (jitterPct / 100) * random() : 0
  return {
    seconds: Number(Math.min(max, raw + jitter).toFixed(2)),
    reason: 'failures=' + failures + ', base=' + base + ', max=' + max,
  }
}
