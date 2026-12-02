/**
 * 混合加密请求封装（RSA-OAEP-256 + AES-256-GCM）
 *
 * 很多业务前端用「RSA 包裹 AES 会话密钥 + AES-GCM 加密请求体」做防重放与防篡改。
 * 这类方案全部在浏览器里实现，密钥与算法都随前端下发，因此可被还原：
 * 拿到公钥元数据后即可本地重新封装任意请求。
 *
 * 本模块只做数学运算，不发起请求：
 *   - `seal`：按给定 AAD 约定封装一个 JSON 载荷；
 *   - `open`：解密同样格式的响应；
 *   - `normalizePath`：按常见约定归一化参与签名的路径。
 *
 * 用法上，调用方需要先确认目标的 AAD 拼接规则（常见是 `kid|METHOD|path|ts`）。
 */

import {
  constants,
  createCipheriv,
  createDecipheriv,
  createPublicKey,
  publicEncrypt,
  randomBytes,
} from 'node:crypto'

/**
 * 归一化参与签名的路径：去掉 scheme+host、查询串、固定前缀与尾部斜杠。
 *
 * @param {string} input
 * @param {{prefix?: string}} [options]
 */
export function normalizePath(input, options = {}) {
  const prefix = typeof options.prefix === 'string' ? options.prefix : ''
  let path = String(input || '').replace(/^https?:\/\/[^/]+/, '').split('?')[0]
  if (prefix) {
    const withSlash = prefix.endsWith('/') ? prefix : prefix + '/'
    if (path.startsWith(withSlash)) path = path.slice(withSlash.length)
  }
  if (!path.startsWith('/')) path = '/' + path
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  return path
}

/**
 * 构造 AAD（附加认证数据）。
 *
 * @param {{kid: string, method: string, path: string, ts: string|number, separator?: string}} input
 */
export function buildAad(input) {
  const separator = typeof input.separator === 'string' ? input.separator : '|'
  const parts = [input.kid, String(input.method || 'post').toUpperCase(), input.path, String(input.ts)]
  return Buffer.from(parts.join(separator), 'utf8')
}

/**
 * 封装一个请求。
 *
 * @param {object} input
 * @param {string} input.spki   公钥（base64 DER，SubjectPublicKeyInfo）
 * @param {string} input.kid    密钥标识
 * @param {number} input.serverTs 服务端时间戳（毫秒）
 * @param {string} [input.method] 默认 post
 * @param {string} input.path   请求路径（会按 prefix 归一化）
 * @param {object} [input.payload]
 * @param {string} [input.prefix] 参与签名的路径前缀，默认 ''
 * @param {number} [input.tsOffsetMs] 时间戳偏移，默认 +1ms
 * @returns {{headers: object, body: object, aesKey: Buffer, ts: string, path: string}}
 */
export function seal(input) {
  const spki = String(input.spki || '')
  const kid = String(input.kid || '')
  if (!spki) throw new Error('spki required')
  if (!kid) throw new Error('kid required')
  if (!Number.isFinite(Number(input.serverTs))) throw new Error('serverTs required')
  const method = String(input.method || 'post')
  const path = normalizePath(input.path, { prefix: input.prefix })
  const offset = Number.isFinite(input.tsOffsetMs) ? Number(input.tsOffsetMs) : 1
  const ts = String(Math.floor(Number(input.serverTs) + offset))

  const aesKey = randomBytes(32)
  const iv = randomBytes(12)
  const aad = buildAad({ kid, method, path, ts, separator: input.separator })

  const cipher = createCipheriv('aes-256-gcm', aesKey, iv)
  cipher.setAAD(aad)
  const sealedBody = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(input.payload || {}), 'utf8')),
    cipher.final(),
  ])
  const ct = Buffer.concat([sealedBody, cipher.getAuthTag()])

  const publicKey = createPublicKey({ key: Buffer.from(spki, 'base64'), format: 'der', type: 'spki' })
  const ek = publicEncrypt(
    { key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    aesKey,
  )

  return {
    headers: { 'X-Crypto': 'v1', 'X-Crypto-Kid': kid, 'X-Crypto-Ts': ts },
    body: {
      v: 1,
      alg: 'RSA-OAEP-256+AES-256-GCM',
      kid,
      ek: ek.toString('base64'),
      iv: iv.toString('base64'),
      ct: ct.toString('base64'),
    },
    aesKey,
    ts,
    path,
  }
}

/**
 * 解密同样格式的响应体。响应若不是加密信封则原样返回。
 *
 * @param {object} input
 * @param {object|string} input.body     响应体（对象或 JSON 字符串）
 * @param {Buffer} input.aesKey          seal() 返回的 aesKey
 * @param {string} input.kid
 * @param {string} input.method
 * @param {string} input.path
 * @param {string|number} input.ts
 * @param {string} [input.prefix]
 * @param {string} [input.separator]
 */
export function open(input) {
  let envelope = input.body
  if (typeof envelope === 'string') {
    try {
      envelope = JSON.parse(envelope)
    } catch {
      return { encrypted: false, body: input.body }
    }
  }
  if (!envelope || typeof envelope !== 'object' || envelope.v !== 1 || envelope.ct == null) {
    return { encrypted: false, body: envelope }
  }
  if (!Buffer.isBuffer(input.aesKey)) throw new Error('aesKey required for encrypted body')

  const iv = Buffer.from(String(envelope.iv || ''), 'base64')
  const ct = Buffer.from(String(envelope.ct || ''), 'base64')
  if (ct.length <= 16) throw new Error('ciphertext too short')
  const tag = ct.subarray(ct.length - 16)
  const data = ct.subarray(0, ct.length - 16)
  const path = normalizePath(input.path, { prefix: input.prefix })
  const aad = buildAad({
    kid: envelope.kid || input.kid,
    method: input.method,
    path,
    ts: input.ts,
    separator: input.separator,
  })

  const decipher = createDecipheriv('aes-256-gcm', input.aesKey, iv)
  decipher.setAAD(aad)
  decipher.setAuthTag(tag)
  const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  try {
    return { encrypted: true, body: JSON.parse(plain) }
  } catch {
    return { encrypted: true, body: plain }
  }
}

/** 判断一段响应是否为混合加密信封。 */
export function isSealedEnvelope(body) {
  let value = body
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return false
    }
  }
  return Boolean(value && typeof value === 'object' && value.v === 1 && value.ct != null)
}
