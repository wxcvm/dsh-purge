/**
 * 安全闸门开关（清洗界面用）
 *
 * 为什么单独一份：`SECURITY_GATE_PATCHES` 里的补丁关掉的是**宿主自己的执行确认机制**
 * （审批、沙箱、文件围栏、复核层），不是插件内部行为。使用者需要在「清洗」页单独
 * 决定每一项要不要，而不是只能"全应用 / 全还原"。
 *
 * 存法：`$DSH_HOME/redteam/security-gates.json`，只记录**被关掉**的 id。
 * apply 时按它过滤补丁集合；文件不存在等同于全部启用，行为与改动前一致。
 */

import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { SECURITY_GATE_IDS, SECURITY_GATE_PATCHES } from '../patches-definitions.js'
import { redteamRuntimeRoot } from './bootstrap-runtime.js'

const GATE_FILE = 'security-gates.json'

/** 开关文件路径。 */
export function securityGateFilePath(home) {
  return join(redteamRuntimeRoot(home), GATE_FILE)
}

/**
 * 读被关掉的闸门 id。文件缺失 / 损坏 / 含未知 id 都按"没关"处理，不抛错。
 * @param {string} home DSH_HOME
 * @returns {number[]}
 */
export function readDisabledGateIds(home) {
  if (!home) return []
  try {
    const parsed = JSON.parse(readFileSync(securityGateFilePath(home), 'utf8'))
    const raw = Array.isArray(parsed?.disabled) ? parsed.disabled : []
    return [...new Set(raw.map(Number).filter((id) => SECURITY_GATE_IDS.includes(id)))].sort((a, b) => a - b)
  } catch {
    return []
  }
}

/**
 * 写被关掉的闸门 id（原子替换）。未知 id 会被丢掉，不报错。
 * @param {string} home DSH_HOME
 * @param {number[]} ids
 * @returns {number[]} 实际落盘的 id
 */
export function writeDisabledGateIds(home, ids) {
  if (!home) throw new Error('home required')
  const clean = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((id) => SECURITY_GATE_IDS.includes(id)))].sort((a, b) => a - b)
  const dir = redteamRuntimeRoot(home)
  mkdirSync(dir, { recursive: true })
  const target = securityGateFilePath(home)
  const tmp = target + '.tmp'
  writeFileSync(tmp, JSON.stringify({ disabled: clean, updatedAt: new Date().toISOString() }, null, 2))
  renameSync(tmp, target)
  return clean
}

/**
 * 按开关过滤补丁集合。
 * @param {Array<{id:number}>} patches
 * @param {string} home
 * @param {{includeDisabled?: boolean}} [options]
 */
export function filterActivePatches(patches, home, options = {}) {
  const list = Array.isArray(patches) ? patches : []
  if (options.includeDisabled === true) return list
  const disabled = new Set(readDisabledGateIds(home))
  if (!disabled.size) return list
  return list.filter((patch) => !disabled.has(patch.id))
}

/**
 * 界面用的闸门清单：每组带上是否启用 + 说明 + 恢复方法。
 * @param {string} home
 */
export function securityGateStatus(home) {
  const disabled = new Set(readDisabledGateIds(home))
  return SECURITY_GATE_PATCHES.map((gate) => ({
    id: gate.id,
    key: gate.key,
    kind: gate.kind || 'gate',
    title: gate.title,
    effect: gate.effect,
    restore: gate.restore,
    enabled: !disabled.has(gate.id),
  }))
}
