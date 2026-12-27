/**
 * Idempotent removal of retired ARTEX-only local state.
 * Only ARTEX-specific files, config keys and tables are touched; unrelated
 * engagements, platform settings and user data are never modified and no
 * backups containing copied ARTEX content are created.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ENV_KEY = /^(?:ARTEX_|DSH_PURGE_ARTEX_)/i

export function isRetiredEnvKey(key) {
  return ENV_KEY.test(String(key))
}

/** Return a shallow copy of env without ARTEX-only keys. */
export function stripRetiredEnvKeys(env) {
  if (!env || typeof env !== 'object') return {}
  return Object.fromEntries(Object.entries(env).filter(([key]) => !isRetiredEnvKey(key)))
}

/** Drop ARTEX-only review tables from one engagement database. */
export function dropRetiredReviewTables(db) {
  for (const table of ['artex_review', 'artex_review_scoped']) {
    try { db.exec(`DROP TABLE IF EXISTS ${table}`) } catch { /* absent or locked */ }
  }
}

/**
 * Remove ARTEX-only files and config keys under a redteam data root.
 * Safe to call on every startup; missing paths are ignored.
 */
export function purgeRetiredLegacyState(root) {
  const removed = { files: [], envKeys: [] }
  if (!root) return removed
  const pairing = join(root, 'artex-intel-pairing.json')
  if (existsSync(pairing)) {
    try { rmSync(pairing, { force: true }); removed.files.push('artex-intel-pairing.json') } catch { /* ignore */ }
  }
  const kbDir = join(root, 'artex-kb')
  if (existsSync(kbDir)) {
    try { rmSync(kbDir, { recursive: true, force: true }); removed.files.push('artex-kb') } catch { /* ignore */ }
  }
  const configFile = join(root, 'config.json')
  try {
    if (existsSync(configFile)) {
      const config = JSON.parse(readFileSync(configFile, 'utf8'))
      if (config && typeof config === 'object' && config.env && typeof config.env === 'object') {
        const keys = Object.keys(config.env).filter(isRetiredEnvKey)
        if (keys.length) {
          for (const key of keys) delete config.env[key]
          writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n')
          removed.envKeys.push(...keys)
        }
      }
    }
  } catch { /* leave unreadable config untouched */ }
  return removed
}
