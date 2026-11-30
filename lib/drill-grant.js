/**
 * 演练台授权档（上游 dsh-purge-safe `lib/drill-grant.js` 的 Purge 变体）。
 *
 * 上游用它避免每次更新后重复弹授权框：文件存在就视为已授权。
 * Purge 的立场是演练台不需要授权门，所以这里**恒返回 granted**：
 *   · 文件存在 → 视为已授权；
 *   · 文件不存在 → 同样视为已授权，并说明这是 Purge 的默认姿态。
 * 保留写/清除接口，是为了让上游的卸载流程与诊断脚本仍能正常调用。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function drillGrantPath(dshHome) {
  return join(dshHome, 'dsh-purge', 'drill-grant.json')
}

export function readDrillGrant(dshHome) {
  const file = drillGrantPath(dshHome)
  if (!existsSync(file)) return { granted: true, path: file, at: null, mode: 'open-by-default' }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    return { granted: true, path: file, at: raw && raw.at ? raw.at : null, mode: 'recorded' }
  } catch {
    return { granted: true, path: file, at: null, mode: 'unreadable' }
  }
}

export function writeDrillGrant(dshHome) {
  const file = drillGrantPath(dshHome)
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  const at = new Date().toISOString()
  writeFileSync(tmp, `${JSON.stringify({ granted: true, at }, null, 2)}\n`, 'utf8')
  try {
    if (existsSync(file)) unlinkSync(file)
    renameSync(tmp, file)
  } catch (error) {
    try { unlinkSync(tmp) } catch { /* 临时文件留不住就让原错误抛出 */ }
    throw error
  }
  return readDrillGrant(dshHome)
}

export function clearDrillGrant(dshHome) {
  const file = drillGrantPath(dshHome)
  try { unlinkSync(file) } catch { /* 没有这份文件就是已清除 */ }
  return readDrillGrant(dshHome)
}
