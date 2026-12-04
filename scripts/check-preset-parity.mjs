#!/usr/bin/env node
/**
 * 预设正文的回归体检：确认关键段落、关键词与锚点门配置都在。
 *
 * 为什么需要它：`scripts/check-redteam-preset.mjs` 只验包解析与导入图，
 * `test/tool-surface.test.mjs` 只验工具名与文档同步；预设正文被裁（例如上游
 * 的「作战优先级」「资产准入」「开工前必须做技能与资源预检」）此前没有任何
 * 断言。这里按 `presets/redteam/preset-baseline.json` 逐段比对。
 *
 * 用法：
 *   node scripts/check-preset-parity.mjs
 *   node scripts/check-preset-parity.mjs --installed
 *   node scripts/check-preset-parity.mjs --installed --home "C:\\Users\\me\\.dsh"
 *   node scripts/check-preset-parity.mjs --upstream
 *   node scripts/check-preset-parity.mjs --upstream --strict
 *   node scripts/check-preset-parity.mjs --write-baseline
 *
 * 退出码：0 PASS / 2 FAIL。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { comparePresetWithBaseline, listUpstreamSections, measurePreset } from '../lib/redteam/preset-parity.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_BASELINE = path.join(root, 'presets', 'redteam', 'preset-baseline.json')
const args = process.argv.slice(2)
const has = (name) => args.includes(name)
const valueOf = (name) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}

const baselinePath = valueOf('--baseline') || DEFAULT_BASELINE
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'))

/** 被测文件：默认仓库模板，`--installed` 换成宿主里落地的那份。 */
function presetPath() {
  const explicit = valueOf('--preset')
  if (explicit) return path.resolve(explicit)
  if (has('--installed')) {
    const home = valueOf('--home') || process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    return path.join(home, '.agent-presets', 'redteam', 'agent.cordis.yml')
  }
  return path.join(root, 'presets', 'redteam', 'agent.cordis.yml')
}

const target = presetPath()
console.log('基线   :', path.relative(root, baselinePath))
console.log('被测   :', has('--installed') ? target + '（已安装副本）' : path.relative(root, target))

if (!fs.existsSync(target)) {
  console.error('\n结果: FAIL —— 被测文件不存在。装过插件才有 .agent-presets/redteam，或改用默认模式。')
  process.exit(2)
}

const text = fs.readFileSync(target, 'utf8')
const measured = measurePreset(text)
const violations = comparePresetWithBaseline(measured, baseline)

console.log('段数   :', measured.titles.length, '（基线登记', baseline.segments.length, '段）')
if (violations.length === 0) {
  console.log('差异   : 无')
} else {
  for (const v of violations) {
    if (v.metric === 'anchorGate') {
      console.log(`差异   : [anchor-gate] ${v.field} 期望 ${JSON.stringify(v.expected)} 实际 ${JSON.stringify(v.actual)}`)
    } else if (v.metric === 'token-missing') {
      console.log(`差异   : [${v.id}] 段内缺少「${v.expected}」`)
    } else if (v.metric === 'segment-missing') {
      console.log(`差异   : [${v.id}] 缺段「${v.expected}」`)
    } else {
      console.log(`差异   : [${v.id}] ${v.metric} 期望 ${JSON.stringify(v.expected)}`)
    }
  }
}

/** 上游新增段（只提示）：git 取上游正文，列出基线未登记的标题。 */
function upstreamReport() {
  const ref = valueOf('--upstream-ref') || baseline?.upstream?.ref || 'upstream/main'
  try {
    const upstreamText = execFileSync('git', ['show', `${ref}:presets/redteam/agent.cordis.yml`], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    })
    const known = new Set(baseline.segments.map((segment) => segment.title))
    // 标题不同但语义已覆盖（或明确不搬）的上游段记在 upstreamAliases 里：
    // 值是本地标题表示已映射，null 表示有意不搬（例如共享任务板本地未启用）。
    const aliases = baseline.upstreamAliases && typeof baseline.upstreamAliases === 'object' ? baseline.upstreamAliases : {}
    const added = listUpstreamSections(upstreamText).filter((title) => !known.has(title) && !Object.hasOwn(aliases, title))
    console.log('\n上游   :', ref)
    console.log(added.length === 0 ? '新增段: 无' : '新增段: ' + added.join(' / '))
    return added
  } catch {
    console.log('\n上游   : 取不到（先 git fetch upstream；或加 --upstream-ref <ref>）')
    return []
  }
}

let added = []
if (has('--upstream') || has('--strict')) added = upstreamReport()

if (has('--write-baseline')) {
  // 只登记当前正文里出现、基线还没登记的段；必须显式指定，避免悄悄换基准。
  const known = new Set(baseline.segments.map((segment) => segment.title))
  const appended = measured.titles
    .filter((title) => !known.has(title))
    .map((title) => ({ id: title, title, source: 'local', mustInclude: [] }))
  baseline.segments.push(...appended)
  try {
    const commit = execFileSync('git', ['rev-parse', '--short', baseline?.upstream?.ref || 'upstream/main'], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    }).trim()
    baseline.upstream.commit = commit
  } catch { /* 没有远端时保留原值 */ }
  fs.writeFileSync(baselinePath, JSON.stringify(baseline, null, 2) + '\n', 'utf8')
  console.log('\n基线已写入:', path.relative(root, baselinePath), '新增', appended.length, '段')
}

if (violations.length > 0) {
  console.log('\n结果: FAIL —— 关键段被删、关键词丢失或锚点门被关；先补齐再提交。')
  process.exit(2)
}
if (has('--strict') && added.length > 0) {
  console.log('\n结果: FAIL（--strict）—— 上游有新段未纳入基线。')
  process.exit(2)
}
console.log('\n结果: PASS —— 关键段、关键词与锚点门都在。')