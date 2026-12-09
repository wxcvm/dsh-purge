/**
 * 凭据库密钥的来源解析。
 *
 * 为什么要有这一层：`DSH_PURGE_SECRET_KEY` 如果只能靠启动环境变量传，
 * 用户每次都要 export，重启宿主就丢——「方便」和「稳定」在这里是同一件事。
 *
 * 解析顺序（先到先用）：
 *   1. `process.env.DSH_PURGE_SECRET_KEY`（显式覆盖，CI/脚本用）
 *   2. `$DSH_HOME/.env` 里的 `DSH_PURGE_SECRET_KEY=`（用户写一次，长期生效）
 *
 * 只认第一处出现的键；值两侧的引号会剥掉；不做变量展开——密钥就该是字面量。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const SECRET_KEY_ENV = 'DSH_PURGE_SECRET_KEY'
export const ENV_FILE_NAME = '.env'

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

  const home = options.home || env?.DSH_HOME || ''
  if (!home) return { key: null, source: 'none' }
  const file = join(home, ENV_FILE_NAME)
  if (!existsSync(file)) return { key: null, source: 'none', file }
  try {
    const value = readDotenvValue(readFileSync(file, 'utf8'), SECRET_KEY_ENV)
    if (value) return { key: value, source: 'file', file }
    return { key: null, source: 'none', file, problem: '文件里没有 ' + SECRET_KEY_ENV }
  } catch (error) {
    return { key: null, source: 'none', file, problem: String(error?.message || error) }
  }
}