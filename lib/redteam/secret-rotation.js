/**
 * 凭据密钥轮换
 *
 * 为什么需要它：密钥一旦泄露或要换机，旧密钥加密的数据就永远是旧密钥的。
 * 没有轮换，唯一的选择是「删库重录」——那才是真正的数据损坏。
 *
 * 做法：
 *   每一行 `dshp:vault:v1:` 密文 → 用旧密钥解密 → 用新密钥加密 → 原行更新，
 *   整个过程在 `BEGIN IMMEDIATE` 事务里；写之前先把库文件复制一份
 *   `.pre-rotate-<时间戳>`，事务失败回滚，文件仍在。
 *
 * 不做的事：
 *   · 不改字段名、不改表结构、不碰明文行（明文行只校验不重写）；
 *   · 不删旧备份（由调用方决定何时清理）；
 *   · 不做部分轮换——一个库里有一行失败就整库回滚。
 */

import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SecretVault, SECRET_VAULT_PREFIX } from './secret-vault.js'

const FIELDS = Object.freeze([
  ['credential', 'secret_value', 'credential.secret_value'],
  ['webshell', 'pass_key', 'webshell.pass_key'],
])

function assertKey(key, name) {
  const text = String(key || '').trim()
  if (!/^[0-9a-fA-F]{64}$/.test(text)) throw new Error(name + ' 必须是 64 位十六进制（32 字节）')
  return text
}

/** 列出所有靶标库文件；目录不存在返回空数组。 */
export function engagementDbFiles(redteamRoot) {
  // 布局：engagements/<靶标>/assets.db（不是平铺的 *.db）。
  const dir = join(String(redteamRoot || ''), 'engagements')
  if (!dir || !existsSync(dir)) return []
  const out = []
  try {
    for (const name of readdirSync(dir)) {
      const file = join(dir, name, 'assets.db')
      try { if (statSync(file).isFile()) out.push(file) } catch { /* 不是靶标目录 */ }
    }
  } catch {
    return []
  }
  return out.sort()
}

/**
 * 统计一个库里有多少加密行、多少明文行。只读。
 * @param {string} file
 */
export function inspectSecrets(file) {
  const db = new DatabaseSync(file)
  try {
    const out = { file, encrypted: 0, plaintext: 0, total: 0 }
    for (const [table, field] of FIELDS) {
      let rows = []
      try {
        rows = db.prepare(`SELECT ${field} AS value FROM ${table} WHERE ${field} IS NOT NULL AND ${field} <> ''`).all()
      } catch { continue }
      for (const row of rows) {
        out.total += 1
        if (typeof row.value === 'string' && row.value.startsWith(SECRET_VAULT_PREFIX)) out.encrypted += 1
        else out.plaintext += 1
      }
    }
    return out
  } finally {
    db.close()
  }
}

/**
 * 轮换单个库的密钥。
 *
 * @param {string} file
 * @param {{oldKey: string, newKey: string, dryRun?: boolean, backup?: boolean}} options
 * @returns {{file: string, rotated: number, plaintext: number, backup: string|null, dryRun: boolean}}
 */
export function rotateDbSecretKey(file, options = {}) {
  const oldKey = assertKey(options.oldKey, 'oldKey')
  const newKey = assertKey(options.newKey, 'newKey')
  if (oldKey === newKey) throw new Error('新旧密钥相同，无需轮换')
  const oldVault = new SecretVault(oldKey)
  const newVault = new SecretVault(newKey)
  const dryRun = options.dryRun === true

  const db = new DatabaseSync(file)
  let rotated = 0
  let plaintext = 0
  let backup = null
  try {
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const [table, field, context] of FIELDS) {
        let rows = []
        try {
          rows = db.prepare(`SELECT id, ${field} AS value FROM ${table} WHERE ${field} IS NOT NULL AND ${field} <> ''`).all()
        } catch { continue }
        const update = db.prepare(`UPDATE ${table} SET ${field} = ? WHERE id = ?`)
        for (const row of rows) {
          const value = row.value
          if (typeof value !== 'string' || !value.startsWith(SECRET_VAULT_PREFIX)) { plaintext += 1; continue }
          const clear = oldVault.decrypt(value, context) // 旧密钥不对就在这里抛错，整库回滚
          if (dryRun) { rotated += 1; continue }
          update.run(newVault.encrypt(clear, context), row.id)
          rotated += 1
        }
      }
      if (dryRun) {
        db.exec('ROLLBACK')
      } else {
        // 备份放在提交之前：写盘的瞬间断电也能拿到轮换前的副本。
        if (options.backup !== false) {
          backup = file + '.pre-rotate-' + new Date().toISOString().replace(/[:.]/g, '-')
          copyFileSync(file, backup)
        }
        db.exec('COMMIT')
      }
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* 已经回滚或连接已坏 */ }
      throw error
    }
  } finally {
    db.close()
  }
  return { file, rotated, plaintext, backup, dryRun }
}

/**
 * 轮换整个 home 下所有靶标库。
 *
 * 一个库失败不阻断其它库；汇总里带每库结果与错误。
 *
 * @param {{redteamRoot: string, oldKey: string, newKey: string, dryRun?: boolean, backup?: boolean}} options
 */
export function rotateAllSecretKeys(options = {}) {
  const redteamRoot = String(options.redteamRoot || '')
  const results = []
  for (const file of engagementDbFiles(redteamRoot)) {
    try {
      results.push(rotateDbSecretKey(file, options))
    } catch (error) {
      results.push({ file, error: String(error?.message || error) })
    }
  }
  const failed = results.filter((row) => row.error)
  return {
    ok: failed.length === 0,
    redteamRoot,
    dryRun: options.dryRun === true,
    files: results.length,
    rotated: results.reduce((sum, row) => sum + (row.rotated || 0), 0),
    plaintext: results.reduce((sum, row) => sum + (row.plaintext || 0), 0),
    failed: failed.length,
    results,
  }
}