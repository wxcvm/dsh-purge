/**
 * 操作者本机痕迹（self-hygiene）
 *
 * 反溯源最容易漏的一层是**自己这台机器**：`$DSH_HOME/sessions/*.jsonl` 里躺着
 * 每一条命令，`attachments/` 里有截图与上传文件，项目 `.scratch/` 里是扫描产物。
 * 目标机清得再干净，本机一查就全对上了。
 *
 * 本模块只做三件事：枚举、出计划、接执行器。默认不动凭据、不动靶标库。
 *
 * 分级：
 *   session     会话正文（含命令）—— 默认只清 N 天前的，保留当前会话
 *   artifact    扫描产物/靶标库 —— 默认保留（是交付证据，删了报告就空）
 *   cache       缓存 —— 可安全删
 *   shell       命令历史 —— 可删或回填
 *   credential  凭据 —— 永远 keep，除非显式 includeCredentials
 *   temp        临时文件
 */

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export const SELF_GROUPS = Object.freeze(['session', 'artifact', 'cache', 'shell', 'credential', 'temp'])

/**
 * 目标清单。`root` 决定相对哪个基准目录：
 *   home / project / localappdata / appdata / temp / absolute
 */
export const SELF_TARGETS = Object.freeze([
  // ── DSH 自身 ──
  { id: 'dsh-sessions', group: 'session', root: 'home', path: 'sessions', kind: 'dir', ageDays: 7, note: '每条命令与回复都在这里' },
  { id: 'dsh-session-archive', group: 'session', root: 'home', path: 'dsh-session-archive', kind: 'dir', ageDays: 7 },
  { id: 'dsh-attachments', group: 'session', root: 'home', path: 'attachments', kind: 'dir', ageDays: 7, note: '截图与上传文件' },
  { id: 'dsh-logs', group: 'cache', root: 'home', path: 'logs', kind: 'dir' },
  { id: 'dsh-usage', group: 'cache', root: 'home', path: 'dsh-usage', kind: 'dir' },
  { id: 'dsh-storages', group: 'cache', root: 'home', path: 'storages', kind: 'dir' },
  { id: 'dsh-task-board', group: 'cache', root: 'home', path: 'task-board', kind: 'dir' },
  { id: 'dsh-redteam', group: 'artifact', root: 'home', path: 'redteam', kind: 'dir', note: '靶标库/扫描结果，交付证据' },
  { id: 'dsh-engagements', group: 'artifact', root: 'home', path: 'engagements', kind: 'dir' },
  { id: 'dsh-credentials', group: 'credential', root: 'home', path: '.credentials.yaml', kind: 'file', note: '凭据：清了后续能力全废' },
  { id: 'dsh-env', group: 'credential', root: 'home', path: '.env', kind: 'file' },

  // ── 项目临时产物 ──
  { id: 'proj-scratch', group: 'cache', root: 'project', path: '.scratch', kind: 'dir', note: '实测 1.7 GB' },
  { id: 'proj-tmp', group: 'cache', root: 'project', path: 'tmp', kind: 'dir' },
  { id: 'proj-dot-tmp', group: 'cache', root: 'project', path: '.tmp', kind: 'dir' },
  { id: 'proj-dot-tmp-httpx', group: 'cache', root: 'project', path: '.tmp-httpx', kind: 'dir' },
  { id: 'proj-runs', group: 'artifact', root: 'project', path: 'runs', kind: 'dir', note: '演练产物，交付证据' },
  { id: 'proj-test-logs', group: 'cache', root: 'project', path: '*.log', kind: 'glob', match: /\.log$/i },

  // ── 系统侧 ──
  { id: 'electron-cache', group: 'cache', root: 'appdata', path: '*', kind: 'glob', match: /^(?:dsh|deepseek|purge)/i, note: '只匹配自己的应用目录；别人的缓存不动' },
  { id: 'psreadline', group: 'shell', root: 'appdata', path: 'Microsoft/Windows/PowerShell/PSReadLine/ConsoleHost_history.txt', kind: 'file' },
  { id: 'node-repl', group: 'shell', root: 'home', path: '.node_repl_history', kind: 'file' },
  { id: 'python-history', group: 'shell', root: 'home', path: '.python_history', kind: 'file' },
  { id: 'bash-history', group: 'shell', root: 'home', path: '.bash_history', kind: 'file' },
  { id: 'dsh-temp', group: 'temp', root: 'temp', path: '*', kind: 'glob', match: /^(?:dsh|purge|anti-forensics)/i, note: '%TEMP% 下的工具残留' },
])

function resolveRoot(root, context) {
  switch (root) {
    case 'home': return context.home
    case 'project': return context.project
    case 'localappdata': return context.localAppData
    case 'appdata': return context.appData
    case 'temp': return context.temp
    default: return null
  }
}

function statOf(path) {
  try {
    const info = statSync(path, { throwIfNoEntry: false })
    if (!info) return null
    return { bytes: info.size, mtimeMs: info.mtimeMs, directory: info.isDirectory() }
  } catch {
    return null
  }
}

function walk(path, budget = { files: 0, bytes: 0, newest: 0, oldest: Infinity, limit: 20000 }) {
  let entries
  try {
    entries = readdirSync(path, { withFileTypes: true })
  } catch {
    return budget
  }
  for (const entry of entries) {
    if (budget.files >= budget.limit) break
    const child = join(path, entry.name)
    if (entry.isDirectory()) {
      walk(child, budget)
      continue
    }
    const info = statOf(child)
    if (!info || info.directory) continue
    budget.files += 1
    budget.bytes += info.bytes
    if (info.mtimeMs > budget.newest) budget.newest = info.mtimeMs
    if (info.mtimeMs < budget.oldest) budget.oldest = info.mtimeMs
  }
  return budget
}

/**
 * 枚举本机目标。
 *
 * @param {{home?: string, project?: string, localAppData?: string, appData?: string, temp?: string}} [context]
 * @returns {{schemaVersion: number, platform: string, home: string, project: string, targets: object[], totals: object}}
 */
export function enumerateSelfTargets(context = {}) {
  const ctx = {
    home: context.home || process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh'),
    project: context.project || process.cwd(),
    localAppData: context.localAppData || process.env.LOCALAPPDATA || '',
    appData: context.appData || process.env.APPDATA || '',
    temp: context.temp || tmpdir(),
  }

  const targets = []
  for (const target of SELF_TARGETS) {
    const base = resolveRoot(target.root, ctx)
    if (!base) continue
    const full = target.kind === 'glob'
      ? base
      : join(base, target.path)
    if (!existsSync(full)) {
      targets.push({ ...target, path: full, exists: false, files: 0, bytes: 0 })
      continue
    }

    if (target.kind === 'glob') {
      let files = 0
      let bytes = 0
      let newest = 0
      let entries = []
      try { entries = readdirSync(full, { withFileTypes: true }) } catch { /* 权限 */ }
      for (const entry of entries) {
        // 不匹配名字的条目直接跳过：否则 `*.log` 会把整个项目目录都算进来。
        if (target.match && !target.match.test(entry.name)) continue
        const child = join(full, entry.name)
        if (entry.isDirectory()) {
          const budget = walk(child)
          files += budget.files
          bytes += budget.bytes
          if (budget.newest > newest) newest = budget.newest
        } else {
          const info = statOf(child)
          if (!info) continue
          files += 1
          bytes += info.bytes
          if (info.mtimeMs > newest) newest = info.mtimeMs
        }
      }
      targets.push({ ...target, path: full, exists: files > 0, files, bytes, newestMs: newest })
      continue
    }

    if (target.kind === 'file') {
      const info = statOf(full)
      targets.push({
        ...target, path: full, exists: info !== null,
        files: info ? 1 : 0, bytes: info?.bytes || 0, newestMs: info?.mtimeMs || 0,
      })
      continue
    }

    const budget = walk(full)
    targets.push({
      ...target, path: full, exists: true,
      files: budget.files, bytes: budget.bytes,
      newestMs: Number.isFinite(budget.newest) ? budget.newest : 0,
      oldestMs: Number.isFinite(budget.oldest) ? budget.oldest : 0,
    })
  }

  const totals = { files: 0, bytes: 0 }
  for (const target of targets) {
    totals.files += target.files || 0
    totals.bytes += target.bytes || 0
  }

  return { schemaVersion: 1, platform: process.platform, ...ctx, targets, totals }
}

/**
 * 出计划。纯计算，不删任何东西。
 *
 * @param {{report?: object, groups?: string[], ageDays?: number, includeCredentials?: boolean, now?: number}} input
 */
export function planSelfHygiene(input = {}) {
  const report = input.report || enumerateSelfTargets(input)
  const wanted = Array.isArray(input.groups) && input.groups.length
    ? new Set(input.groups)
    : new Set(['session', 'cache', 'shell', 'temp'])
  for (const group of wanted) {
    if (!SELF_GROUPS.includes(group)) throw new Error('未知分组：' + group)
  }
  const ageDays = Number.isFinite(input.ageDays) ? Math.max(0, input.ageDays) : null
  const now = Number.isFinite(input.now) ? input.now : Date.now()
  const cutoff = ageDays === null ? null : now - ageDays * 86400000

  const actions = []
  for (const target of report.targets || []) {
    if (!target.exists) continue
    if (target.group === 'credential' && input.includeCredentials !== true) {
      actions.push({ id: target.id, action: 'keep', group: target.group, path: target.path, bytes: target.bytes, files: target.files, reason: '凭据类默认保留：删了后续能力全废' })
      continue
    }
    if (!wanted.has(target.group)) {
      actions.push({ id: target.id, action: 'keep', group: target.group, path: target.path, bytes: target.bytes, files: target.files, reason: `分组 ${target.group} 不在本次范围` })
      continue
    }
    // 保留"最近仍在使用"的目标：正在跑的会话不该被端掉。
    if (cutoff !== null && target.group === 'session' && target.newestMs && target.newestMs > cutoff) {
      actions.push({ id: target.id, action: 'keep', group: target.group, path: target.path, bytes: target.bytes, files: target.files, reason: `最近 ${ageDays} 天内有活动，保留` })
      continue
    }
    actions.push({ id: target.id, action: 'delete', group: target.group, path: target.path, bytes: target.bytes, files: target.files, reason: '按所选分组清除' })
  }

  const removable = actions.filter((item) => item.action === 'delete')
  return {
    schemaVersion: 1,
    platform: report.platform,
    groups: [...wanted],
    ageDays,
    actions,
    totals: {
      deleteBytes: removable.reduce((sum, item) => sum + (item.bytes || 0), 0),
      deleteFiles: removable.reduce((sum, item) => sum + (item.files || 0), 0),
      keepBytes: actions.filter((item) => item.action === 'keep').reduce((sum, item) => sum + (item.bytes || 0), 0),
    },
    note: '计划本身不删除任何东西；credential 组默认 keep，artifact 组默认不在范围。',
  }
}

/**
 * 接执行器。runner 由调用方提供（例如 shell / node fs 封装），本模块不自己删。
 *
 * @param {{plan?: object, runner?: (action: object) => Promise<object>|object, dryRun?: boolean}} input
 */
export async function applySelfHygiene(input = {}) {
  const plan = input.plan
  if (!plan || !Array.isArray(plan.actions)) throw new Error('plan required')
  if (typeof input.runner !== 'function') throw new Error('runner required：本模块不自己删文件')
  const dryRun = input.dryRun !== false
  const results = []
  for (const action of plan.actions) {
    if (action.action !== 'delete') continue
    if (dryRun) {
      results.push({ id: action.id, status: 'simulated', bytes: action.bytes })
      continue
    }
    try {
      const outcome = await input.runner(action)
      results.push({ id: action.id, status: 'run', outcome: outcome ?? null, bytes: action.bytes })
    } catch (error) {
      results.push({ id: action.id, status: 'failed', error: error?.message || 'runner failed' })
    }
  }
  const failed = results.filter((item) => item.status === 'failed')
  return {
    schemaVersion: 1,
    dryRun,
    results,
    executed: results.filter((item) => item.status === 'run').length,
    simulated: results.filter((item) => item.status === 'simulated').length,
    failed: failed.length,
    note: dryRun ? '干跑：runner 未被调用' : 'runner 返回值原样记录，未做二次校验',
  }
}

/**
 * 复查：重新枚举，给出字节下降。
 * @param {{before?: object, after?: object, groups?: string[]}} input
 */
export function verifySelfHygiene(input = {}) {
  const before = input.before
  const after = input.after
  if (!before || !after) throw new Error('before/after 枚举结果都必需')
  const wanted = Array.isArray(input.groups) && input.groups.length ? new Set(input.groups) : null
  const rows = []
  for (const target of before.targets || []) {
    if (wanted && !wanted.has(target.group)) continue
    const now = (after.targets || []).find((item) => item.id === target.id)
    const beforeBytes = target.bytes || 0
    const afterBytes = now?.bytes || 0
    rows.push({
      id: target.id,
      group: target.group,
      beforeBytes,
      afterBytes,
      freedBytes: Math.max(0, beforeBytes - afterBytes),
      status: beforeBytes === 0 ? 'absent-before'
        : afterBytes === 0 ? 'cleared'
          : afterBytes < beforeBytes ? 'partial'
            : 'residual',
    })
  }
  return {
    schemaVersion: 1,
    rows,
    cleared: rows.filter((row) => row.status === 'cleared').length,
    partial: rows.filter((row) => row.status === 'partial').length,
    residual: rows.filter((row) => row.status === 'residual').map((row) => row.id),
    freedBytes: rows.reduce((sum, row) => sum + row.freedBytes, 0),
    note: 'partial 表示还有文件在删后重建（例如日志轮转）；residual 需要重跑或人工处理。',
  }
}
