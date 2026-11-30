/**
 * 交接信封（Phase 7.3）
 *
 * 为组件间交接生成可校验的信封：来源、去向、类型、载荷哈希、nonce、时间。
 * 纯计算：不发送、不落盘；哈希用于接收方核对载荷未被改写。
 */

import { createHash, randomBytes } from 'node:crypto'

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}'
}

function digest(payload) {
  return createHash('sha256').update(stableStringify(payload), 'utf8').digest('hex')
}

/**
 * @param {{from?: string, to?: string, kind?: string, payload?: object, nonce?: string, at?: string}} [input]
 */
export function createHandoff(input = {}) {
  const from = String(input.from || '')
  const to = String(input.to || '')
  if (!from) throw new Error('from required')
  if (!to) throw new Error('to required')
  const kind = input.kind === undefined ? 'generic' : String(input.kind)
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(kind)) throw new Error('invalid kind: ' + kind)
  const payload = isPlainObject(input.payload) ? input.payload : {}
  const nonce = typeof input.nonce === 'string' && input.nonce
    ? input.nonce
    : randomBytes(8).toString('hex')
  const at = input.at === undefined ? new Date().toISOString() : String(input.at)
  if (Number.isNaN(Date.parse(at))) throw new Error('invalid at')

  return {
    schemaVersion: 1,
    from,
    to,
    kind,
    at,
    nonce,
    payloadHash: digest(payload),
    payload,
  }
}

/**
 * 校验信封与载荷是否一致。
 * @param {object} envelope
 * @param {object} payload
 */
export function verifyHandoff(envelope, payload) {
  if (!isPlainObject(envelope)) return { valid: false, reason: 'envelope-required' }
  if (envelope.schemaVersion !== 1) return { valid: false, reason: 'unsupported-schema' }
  if (!envelope.from || !envelope.to) return { valid: false, reason: 'missing-endpoints' }
  if (typeof envelope.payloadHash !== 'string' || !/^[0-9a-f]{64}$/.test(envelope.payloadHash)) {
    return { valid: false, reason: 'invalid-hash' }
  }
  const actual = digest(isPlainObject(payload) ? payload : {})
  if (actual !== envelope.payloadHash) return { valid: false, reason: 'payload-mismatch' }
  return { valid: true, reason: 'ok' }
}
