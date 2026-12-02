/**
 * 红队运行时铺装：把数据目录、知识库目录、工具箱目录准备好。
 *
 * 移植自 CallMeGuLab/dsh-purge-safe v2.0.2 `lib/redteam/bootstrap-runtime.js`，
 * 但**只保留铺目录这一半**，并且默认 dry-run。上游那份还会联网拉 nuclei 模板、
 * 用 `execFileSync` 调外部命令、用 `node:sqlite` 建库——三件事都有代价：
 *   · 联网下载没有校验就等于把任意文件写进 kb/；
 *   · `execFileSync` 在 Windows 上会闪控制台窗口；
 *   · `node:sqlite` 要求 Node 22+，而本仓库 `engines.node >= 18` 且已依赖
 *     `better-sqlite3`，两套 SQLite 运行时并存只会制造版本地狱。
 *
 * 所以这里的边界是：**只创建目录，不下载、不执行、不建库**。
 * 需要模板时由用户显式触发，走单独的、带校验的路径。
 */
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

/** 运行时需要的目录（相对靶标数据根）。 */
export const RUNTIME_DIRS = Object.freeze([
  'kb',
  'skills',
  'tools',
  'engagements',
  'exports',
])

/** 靶标数据根：`<DSH_HOME>/redteam`。 */
export function redteamRuntimeRoot(home) {
  return join(String(home ?? ''), 'redteam')
}

/** 目标路径是否落在根目录内（防 `../` 与绝对路径逃逸）。 */
export function isInsideRoot(root, target) {
  const base = resolve(String(root ?? ''))
  const full = resolve(String(target ?? ''))
  if (full === base) return true
  return full.startsWith(base.endsWith(sep) ? base : base + sep)
}

/**
 * 算出要建哪些目录，不落盘。
 * @returns {{ dir: string, exists: boolean }[]}
 */
export function runtimePlan(root) {
  const base = String(root ?? '')
  return RUNTIME_DIRS.map((name) => {
    const dir = join(base, name)
    return { dir, exists: existsSync(dir) }
  })
}

/**
 * 铺装运行时目录。
 *
 * @param {{ root: string, dryRun?: boolean }} options
 *   `dryRun` 默认 **true**：只返回计划，不写盘。要真建必须显式传 false。
 * @returns {{ ok: boolean, dryRun: boolean, root: string, created: string[], kept: string[], plan: object[], error?: string }}
 */
export function ensureRedteamRuntime(options = {}) {
  const root = String(options.root ?? '')
  const dryRun = options.dryRun !== false
  if (!root) {
    return { ok: false, dryRun, root, created: [], kept: [], plan: [], error: 'missing root' }
  }
  const plan = runtimePlan(root)
  const escaped = plan.filter((row) => !isInsideRoot(root, row.dir))
  if (escaped.length > 0) {
    return { ok: false, dryRun, root, created: [], kept: [], plan, error: 'path escapes root: ' + escaped[0].dir }
  }
  if (dryRun) {
    return { ok: true, dryRun: true, root, created: [], kept: plan.filter((row) => row.exists).map((row) => row.dir), plan }
  }
  const created = []
  const kept = []
  try {
    for (const row of plan) {
      if (row.exists) { kept.push(row.dir); continue }
      mkdirSync(row.dir, { recursive: true })
      created.push(row.dir)
    }
  } catch (error) {
    return { ok: false, dryRun: false, root, created, kept, plan, error: String(error?.message ?? error) }
  }
  return { ok: true, dryRun: false, root, created, kept, plan }
}

/** nuclei 模板目录状态（只读，不下载）。 */
export function templatesStatus(root) {
  // 全仓约定是 <root>/toolkit（platform-config.defaultToolkitDir、store-core.pocsDirOf），
  // 早期这里写的是 tools/，于是 toolkit/nuclei-templates 明明存在却报 present:false。
  const base = String(root ?? '')
  const preferred = join(base, 'toolkit', 'nuclei-templates')
  const legacy = join(base, 'tools', 'nuclei-templates')
  const dir = existsSync(preferred) || !existsSync(legacy) ? preferred : legacy
  if (!existsSync(dir)) return { present: false, path: dir, files: 0, bytes: 0 }
  let files = 0
  let bytes = 0
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) { walk(full); continue }
      files += 1
      try { bytes += statSync(full).size } catch { /* 读不到就不计 */ }
    }
  }
  try { walk(dir) } catch { return { present: true, path: dir, files, bytes, error: 'unreadable' } }
  return { present: true, path: dir, files, bytes }
}

/**
 * 模板刷新：**默认拒绝**。
 *
 * 上游在这里直接下载并解压。本仓库不这么做：没有校验的下载等于把任意内容写进
 * 运行时目录。要启用必须同时满足「显式开关 + 校验源」，由调用方实现并传入校验器；
 * 本函数只负责把"没配好"这件事说清楚。
 */
export function refreshTemplatesIfStale(options = {}) {
  const enabled = options.enabled === true
  const verify = typeof options.verify === 'function'
  if (!enabled || !verify) {
    return {
      ok: false,
      code: 'DISABLED',
      reason: enabled ? '缺少校验器：拒绝无校验下载' : '模板刷新默认关闭（需显式 enabled + verify）',
    }
  }
  return { ok: false, code: 'NOT_IMPLEMENTED', reason: '下载与解压不在本模块职责内' }
}
