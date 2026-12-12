/**
 * 审计存储（反取证自洽版）
 *
 * 旧实现的默认位置是 `%TEMP%/anti-forensics-audits/<auditId>.jsonl`，并把
 * `wevtutil cl Security` 这种原文整条写进去——反取证工具自己留下了最直接的
 * 证据。这里改掉两件事：
 *   1. 默认纯内存（环形缓冲），不落盘；
 *   2. 落盘必须显式给 32 字节密钥，AES-256-GCM 逐行加密，字段只存类别与摘要，
 *      不存命令原文、不存绝对路径。
 *
 * 目录与文件名刻意中性（`vault.bin`），不含 anti-forensics / purge 字样。
 */

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const VAULT_FILE_NAME = 'vault.bin'
const NONCE_BYTES = 12
const TAG_BYTES = 16
const DEFAULT_CAPACITY = 512

function sha256(value) {
  return createHash('sha256').update(String(value ?? '')).digest('hex')
}

/**
 * 判断/生成存储密钥。优先显式传入，其次环境变量。
 * @param {string} [input]
 * @returns {Buffer|null}
 */
export function resolveVaultKey(input) {
  const raw = String(input || process.env.DSH_PURGE_AUDIT_KEY || '').trim()
  if (!raw) return null
  if (!/^[\da-fA-F]{64}$/.test(raw)) {
    throw new Error('审计密钥必须是 64 位十六进制（32 字节）')
  }
  return Buffer.from(raw, 'hex')
}

export class AuditVault {
  #key = null
  #entries = []
  #seq = 0

  constructor(options = {}) {
    this.capacity = Number.isInteger(options.capacity) ? Math.max(16, options.capacity) : DEFAULT_CAPACITY
    this.dir = options.dir ? String(options.dir) : null
    this.file = options.file ? String(options.file) : (this.dir ? join(this.dir, VAULT_FILE_NAME) : null)
    this.#key = resolveVaultKey(options.key)
    // persist 依赖密钥：无密钥时本实例只保留内存副本。
    this.persist = options.persist === true && Boolean(this.file) && this.#key !== null
    if (this.persist) mkdirSync(dirname(this.file), { recursive: true })
  }

  get keyed() { return this.#key !== null }
  get size() { return this.#entries.length }

  #seal(plain) {
    const nonce = randomBytes(NONCE_BYTES)
    const cipher = createCipheriv('aes-256-gcm', this.#key, nonce)
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
    return [nonce.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')].join(':')
  }

  #open(line) {
    const parts = String(line || '').split(':')
    if (parts.length !== 3) throw new Error('vault line malformed')
    const [nonce, tag, body] = parts.map((part) => Buffer.from(part, 'base64'))
    const decipher = createDecipheriv('aes-256-gcm', this.#key, nonce)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
  }

  /**
   * 记录一条。命令原文不会被保存：只留类别 + 摘要。
   * @param {{type: string, capabilityId?: string, command?: string, commandClass?: string, status?: string, duration?: number, fields?: object}} input
   * @returns {object} 脱敏后的条目
   */
  record(input = {}) {
    const fields = {}
    const source = input.fields && typeof input.fields === 'object' ? input.fields : {}
    for (const [name, value] of Object.entries(source)) {
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) fields[name] = value
    }
    const command = input.command === undefined ? '' : String(input.command)
    const entry = {
      seq: ++this.#seq,
      at: input.at || new Date().toISOString(),
      type: String(input.type || 'event'),
      capabilityId: input.capabilityId ? String(input.capabilityId) : undefined,
      status: input.status ? String(input.status) : undefined,
      commandClass: input.commandClass ? String(input.commandClass) : undefined,
      commandDigest: command ? (this.#key
        ? createHmac('sha256', this.#key).update(command).digest('hex').slice(0, 32)
        : sha256(command).slice(0, 32)) : undefined,
      duration: Number.isFinite(input.duration) ? input.duration : undefined,
      fields: Object.keys(fields).length ? fields : undefined,
    }
    this.#entries.push(entry)
    if (this.#entries.length > this.capacity) this.#entries.shift()
    if (this.persist) {
      try {
        appendFileSync(this.file, this.#seal(JSON.stringify(entry)) + '\n')
      } catch {
        // 落盘失败不能打断清除流程；内存副本仍然可用。
        this.persist = false
      }
    }
    return entry
  }

  /** 内存条目（浅拷贝）。 */
  list() {
    return this.#entries.map((entry) => ({ ...entry }))
  }

  byAudit(auditId) {
    const needle = String(auditId || '')
    if (!needle) return []
    return this.#entries.filter((entry) => String(entry.fields?.auditId || '') === needle)
  }

  /** 从加密文件整份读回（需要密钥）。 */
  readAll() {
    if (!this.file || !existsSync(this.file) || !this.#key) return []
    const text = readFileSync(this.file, 'utf8')
    const rows = []
    for (const line of text.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try { rows.push(JSON.parse(this.#open(trimmed))) } catch { /* 跳过损坏行 */ }
    }
    return rows
  }

  /**
   * 自毁：内存清空；文件按原长度随机覆写三遍后删除。
   * @returns {{ wiped: boolean, bytes: number }}
   */
  destroy() {
    this.#entries = []
    this.#seq = 0
    if (!this.file || !existsSync(this.file)) return { wiped: false, bytes: 0 }
    const bytes = statSync(this.file).size
    try {
      const fd = openSync(this.file, 'r+')
      try {
        for (let pass = 0; pass < 3; pass++) {
          const chunk = randomBytes(64 * 1024)
          let written = 0
          while (written < bytes) {
            const slice = chunk.subarray(0, Math.min(chunk.length, bytes - written))
            writeSync(fd, slice, 0, slice.length, written)
            written += slice.length
          }
        }
      } finally {
        closeSync(fd)
      }
      unlinkSync(this.file)
      return { wiped: true, bytes }
    } catch {
      return { wiped: false, bytes }
    }
  }

  /** 导出（不含明文命令）。 */
  export() {
    return {
      schemaVersion: 1,
      keyed: this.#key !== null,
      persisted: this.persist,
      count: this.#entries.length,
      entries: this.list(),
      note: '只保存命令类别与摘要；不含命令原文、不含绝对路径。',
    }
  }
}

/** 便捷构造：给一个审计目录就走加密落盘，否则纯内存。 */
export function createVault(options = {}) {
  return new AuditVault(options)
}
