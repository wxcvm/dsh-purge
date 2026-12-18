/**
 * 凭据库密钥的来源解析。
 *
 * 为什么要有这一层：`DSH_PURGE_SECRET_KEY` 如果只能靠启动环境变量传，
 * 用户每次都要 export，重启宿主就丢——「方便」和「稳定」在这里是同一件事。
 *
 * 解析顺序（先到先用）：
 *   1. `process.env.DSH_PURGE_SECRET_KEY`（显式覆盖，CI/脚本用）
 *   2. `process.env.DSH_PURGE_SECRET_KEY_FILE` 指向的文件（便携：U 盘/密钥管理器）
 *   3. `$DSH_HOME/.env` 里的 `DSH_PURGE_SECRET_KEY=`（用户写一次，长期生效）
 *
 * 文件形式两种都认：纯密钥一行，或 `DSH_PURGE_SECRET_KEY=...` 一行。
 *
 * 只认第一处出现的键；值两侧的引号会剥掉；不做变量展开——密钥就该是字面量。
 */

import { randomBytes } from 'node:crypto'
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'

export const SECRET_KEY_ENV = 'DSH_PURGE_SECRET_KEY'
/** 密钥文件路径（便携场景：USB / 密码管理器导出的单行文件）。 */
export const SECRET_KEY_FILE_ENV = 'DSH_PURGE_SECRET_KEY_FILE'
export const ENV_FILE_NAME = '.env'
/** 自动自举密钥的文件名；位于 DSH_HOME 根部，不在靶标库/备份/仓库内。 */
export const AUTO_KEY_FILE_NAME = '.redteam-vault.key'

/**
 * 从 dotenv 文本里取一个键。只做最小解析：`KEY=VALUE`、`#` 注释、引号剥离。
 * @param {string} text
 * @param {string} key
 * @returns {string|null}
 */
export function readDotenvValue(text, key) {
  if (typeof text !== 'string' || !text) return null
  const pattern = new RegExp('^\\s*(?:export\\s+)?' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*=\\s*(.*)$')
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/^\uFEFF/, '')
    if (!line.trim() || line.trim().startsWith('#')) continue
    const match = pattern.exec(line)
    if (!match) continue
    let value = match[1].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    // 行尾注释只在无引号且前面有空白时剥（`KEY=abc # 说明`）。
    value = value.replace(/\s+#.*$/, '').trim()
    return value || null
  }
  return null
}

/**
 * 解析当前生效的密钥。
 *
 * @param {{home?: string, env?: object}} [options]
 * @returns {{key: string|null, source: 'env'|'file'|'none', file?: string, problem?: string}}
 */
export function resolveSecretKey(options = {}) {
  const env = options.env || process.env
  const fromEnv = String(env?.[SECRET_KEY_ENV] || '').trim()
  if (fromEnv) return { key: fromEnv, source: 'env' }

  /* 便携路径：密钥放 U 盘或密码管理器导出的文件里，不写进 .env。 */
  const keyFile = String(env?.[SECRET_KEY_FILE_ENV] || '').trim()
  if (keyFile) {
    if (!existsSync(keyFile)) return { key: null, source: 'none', file: keyFile, problem: '密钥文件不存在' }
    try {
      const text = readFileSync(keyFile, 'utf8')
      const inline = readDotenvValue(text, SECRET_KEY_ENV)
      const bare = String(text || '').trim().split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))[0] || ''
      const value = inline || bare
      if (!value) return { key: null, source: 'none', file: keyFile, problem: '密钥文件为空' }
      return { key: value, source: 'file-env', file: keyFile }
    } catch (error) {
      return { key: null, source: 'none', file: keyFile, problem: String(error?.message || error) }
    }
  }

  const home = options.home || env?.DSH_HOME || ''
  if (!home) return { key: null, source: 'none' }
  /* 显式写进 .env 的密钥优先于自动生成的密钥文件。自动文件只是“未配置时”
     的兜底；一旦已有自动密钥后用户再补 .env，不能默默忽略显式配置。
     .env 存在但读不了/没有该键时，若自动密钥存在则仍可回退；读错误本身
     标记 blocked，供 ensureSecretKey 判断不得另生成新钥。 */
  const file = join(home, ENV_FILE_NAME)
  let envMissingKey = false
  let envProblem = ''
  if (existsSync(file)) {
    try {
      const value = readDotenvValue(readFileSync(file, 'utf8'), SECRET_KEY_ENV)
      if (value) return { key: value, source: 'file', file }
      envMissingKey = true
    } catch (error) {
      // A broken .env must not disable an already-working generated key.
      envProblem = String(error?.message || error)
    }
  }
  const autoFile = join(home, AUTO_KEY_FILE_NAME)
  if (existsSync(autoFile)) {
    try {
      const value = String(readFileSync(autoFile, 'utf8') || '').trim().split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))[0] || ''
      if (!value) return { key: null, source: 'none', file: autoFile, problem: '自动密钥文件为空', blocked: true }
      if (!/^[\da-fA-F]{64}$/.test(value)) return { key: null, source: 'none', file: autoFile, problem: '自动密钥文件不是 64 位十六进制', blocked: true }
      return { key: value, source: 'keyfile', file: autoFile }
    } catch (error) {
      return { key: null, source: 'none', file: autoFile, problem: String(error?.message || error), blocked: true }
    }
  }
  if (envProblem) return { key: null, source: 'none', file, problem: envProblem, blocked: true }
  if (envMissingKey) return { key: null, source: 'none', file, problem: '文件里没有 ' + SECRET_KEY_ENV }
  return { key: null, source: 'none', file }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * 读取密钥；只有所有来源都不存在时才生成一把并独占写入 DSH_HOME 根部。
 * 显式指向的文件缺失/损坏、自动密钥文件损坏、或没有 home 时不生成、不回退。
 * @param {{home?: string, env?: object}} [options]
 */
export function ensureSecretKey(options = {}) {
  const env = options.env || process.env
  const existing = resolveSecretKey(options)
  if (existing.key) return existing
  const autoHome = options.home || env?.DSH_HOME || ''
  if (!autoHome) return existing
  const autoPath = join(autoHome, AUTO_KEY_FILE_NAME)
  if (String(env?.[SECRET_KEY_FILE_ENV] || '').trim() || existsSync(autoPath) || existing.blocked) return existing
  const key = randomBytes(32).toString('hex')
  try {
    mkdirSync(autoHome, { recursive: true, mode: 0o700 })
    const fd = openSync(autoPath, 'wx', 0o600)
    try {
      writeSync(fd, key + '\n', 0, 'utf8')
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    try { chmodSync(autoPath, 0o600) } catch { /* Windows 使用用户目录继承 ACL */ }
    return { key, source: 'keyfile-generated', file: autoPath }
  } catch (error) {
    if (error?.code === 'EEXIST') {
      /* Another process won the exclusive create. It may still be between
         open and write; retry briefly instead of caching a disabled vault. */
      let last = resolveSecretKey(options)
      for (let i = 0; i < 50 && !last.key && !last.blocked; i += 1) {
        sleepSync(10)
        last = resolveSecretKey(options)
      }
      for (let i = 0; i < 50 && !last.key && String(last.problem || '').includes('为空'); i += 1) {
        sleepSync(10)
        last = resolveSecretKey(options)
      }
      return last
    }
    return { key: null, source: 'none', file: autoPath, problem: String(error?.message || error) }
  }
}
