#!/usr/bin/env node
/**
 * 预设同步：把"仓库 → 安装副本"和"上游 → 仓库"的漂移收敛成一条命令。
 *
 * 三层漂移：
 *   上游 dsh-purge-safe ──人工移植──▶ 本仓库 presets/redteam ──installPreset──▶
 *   $DSH_HOME/.agent-presets/redteam
 *
 * installPreset（lib/redteam/index.js）**刻意不覆盖已安装正文**，只自愈技能
 * 路径与锚点块，所以仓库改完人设后，机器上那份会永远停在旧版。第二层用
 * `--installed --write` 对齐：以仓库为源，补缺段、替换"已不符合基线"的段、
 * 同步锚点块；写前备份 .bak-<时间戳>，用户自己加的段不动。
 *
 * 第一层（默认模式）只做提示与补缺：从 `git show <ref>` 取上游正文，按
 * baseline 的 upstream 段列出本地缺的段；`--write` 会把它们从上游原文插进
 * 仓库模板——插进来的是上游原文，**需要人工过一遍本地化**
 * （dsh-purge-safe → dsh-purge、上游独有的 prompts.stale_count 等）。
 *
 * 用法：
 *   node scripts/sync-upstream-preset.mjs                     # 上游→仓库，dry-run
 *   node scripts/sync-upstream-preset.mjs --write             # 真写入仓库模板
 *   node scripts/sync-upstream-preset.mjs --installed         # 仓库→安装副本，dry-run
 *   node scripts/sync-upstream-preset.mjs --installed --write # 真写入安装副本（带备份）
 *   node scripts/sync-upstream-preset.mjs --installed --home "C:\\Users\\me\\.dsh"
 *
 * 退出码：0 已一致 / 1 有差异（dry-run） / 2 出错。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  comparePresetWithBaseline,
  measurePreset,
  personaRangeOf,
  splitSections,
  sectionBodyOf,
} from '../lib/redteam/preset-parity.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REPO_PRESET = path.join(root, 'presets', 'redteam', 'agent.cordis.yml')
const BASELINE_PATH = path.join(root, 'presets', 'redteam', 'preset-baseline.json')
const args = process.argv.slice(2)
const has = (name) => args.includes(name)
const valueOf = (name) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}

const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
const installed = has('--installed')
const write = has('--write')

const repoText = fs.readFileSync(REPO_PRESET, 'utf8')
const upstreamRef = valueOf('--upstream-ref') || baseline?.upstream?.ref || 'upstream/main'

function readUpstream() {
  try {
    return execFileSync('git', ['show', `${upstreamRef}:presets/redteam/agent.cordis.yml`], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    })
  } catch {
    console.error(`取不到上游正文（${upstreamRef}）。先 git fetch upstream，或加 --upstream-ref <ref>。`)
    process.exit(2)
  }
}

function targetPath() {
  if (!installed) return REPO_PRESET
  const home = valueOf('--home') || process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, '.agent-presets', 'redteam', 'agent.cordis.yml')
}

/** 在 persona 内容区里找某段标题所在行。 */
function titleLineIndex(lines, range, title) {
  const wanted = '## ' + title
  for (let i = range.contentStart; i < range.contentEnd; i += 1) {
    if (lines[i].slice(range.indent).trimEnd() === wanted.trimEnd()) return i
  }
  return -1
}

/** 段的行范围：从标题行到下一个段标题（或内容区末）。 */
function sectionRange(lines, range, title) {
  const start = titleLineIndex(lines, range, title)
  if (start < 0) return null
  let end = range.contentEnd
  for (let i = start + 1; i < range.contentEnd; i += 1) {
    if (/^##[ \t]+/.test(lines[i].slice(range.indent))) {
      end = i
      break
    }
  }
  return { start, end }
}

function renderSection(range, title, body) {
  const indent = ' '.repeat(range.indent)
  const block = [indent + '## ' + title]
  for (const line of String(body).split('\n')) block.push(line === '' ? '' : indent + line)
  block.push('')
  return block
}

/** 从源正文摘段：优先精确标题，其次 alias 指向的标题。 */
function sourceBody(sourceText, title) {
  const direct = sectionBodyOf(sourceText, title)
  if (direct !== null) return direct
  const aliases = baseline.upstreamAliases && typeof baseline.upstreamAliases === 'object' ? baseline.upstreamAliases : {}
  for (const [upstreamTitle, localTitle] of Object.entries(aliases)) {
    if (localTitle !== title) continue
    const aliased = sectionBodyOf(sourceText, upstreamTitle)
    if (aliased !== null) return aliased
  }
  return null
}

const target = targetPath()
console.log('模式   :', installed ? '仓库 → 安装副本' : '上游 → 仓库')
console.log('目标   :', installed ? target : path.relative(root, target))
console.log('源     :', installed ? path.relative(root, REPO_PRESET) : upstreamRef)

if (!fs.existsSync(target)) {
  console.error('目标不存在。安装副本只有插件落地过一次才有；先启用插件并重启宿主。')
  process.exit(2)
}

const targetText = fs.readFileSync(target, 'utf8')
const targetMeasured = measurePreset(targetText)
const sourceText = installed ? repoText : readUpstream()

/** 需要处理的段：安装副本按基线全量；上游→仓库只看 upstream 段。 */
const segments = installed
  ? baseline.segments
  : baseline.segments.filter((segment) => segment.source === 'upstream')
const aliases = baseline.upstreamAliases && typeof baseline.upstreamAliases === 'object' ? baseline.upstreamAliases : {}

const plan = []
for (const segment of segments) {
  // 上游→仓库：alias 已知（映射或明确不搬）的段不处理。
  if (!installed && Object.hasOwn(aliases, segment.title)) continue
  const body = sourceBody(sourceText, segment.title)
  if (body === null) continue
  const existing = targetMeasured.byTitle.get(segment.title)
  if (existing === undefined) {
    plan.push({ kind: 'insert', title: segment.title, body, segment })
    continue
  }
  if (installed && existing.trim() !== body.trim()) {
    plan.push({ kind: 'replace', title: segment.title, body, segment })
  }
}

/** 旧版才有的软化段：装过的机器上会残留，与新的硬约束打架，sync 时删掉。 */
const obsolete = (Array.isArray(baseline.obsoleteTitles) ? baseline.obsoleteTitles : [])
  .filter((title) => targetMeasured.byTitle.has(title))

if (plan.length === 0 && obsolete.length === 0) {
  console.log('差异   : 无待同步段')
} else {
  for (const item of plan) console.log(`将${item.kind === 'insert' ? '插入' : '替换'}  : ${item.title}`)
  for (const title of obsolete) console.log('将删除  : ' + title + '（旧版软化段）')
}

if (!installed && plan.length > 0) {
  console.log('\n注意   : 插入的是上游原文，入仓前要人工本地化（dsh-purge-safe → dsh-purge、去掉本地没有的 prompts.stale_count 等）。')
}

/** 锚点块：从 `# 锚点门` 到 `- id: redteam-tools` 之前的整段。 */
function anchorBlockOf(text) {
  const start = text.indexOf('# 锚点门')
  const end = text.indexOf('- id: redteam-tools')
  if (start < 0 || end < 0 || start >= end) return null
  return { start, end, block: text.slice(start, end) }
}

const wantAnchor = baseline.anchorGate
const needAnchor = Object.entries(wantAnchor).some(([field, want]) => (targetMeasured.anchorGate?.[field] ?? null) !== want)
console.log('锚点门 :', needAnchor ? '需要同步（' + JSON.stringify(wantAnchor) + '）' : '一致')

if (!write) {
  if (plan.length > 0 || obsolete.length > 0 || needAnchor) {
    console.log('\n结果: DRY-RUN —— 有差异；加 --write 才会写入。')
    process.exit(1)
  }
  console.log('\n结果: 一致，无需写入。')
  process.exit(0)
}

let lines = targetText.replace(/\r\n/g, '\n').split('\n')
let changed = 0

// 先删旧版软化段（它和新的「开工前必须…」语义冲突）。
for (const title of obsolete) {
  const range = personaRangeOf(lines.join('\n'))
  if (range === null) break
  const span = sectionRange(lines, range, title)
  if (span === null) continue
  lines.splice(span.start, span.end - span.start)
  changed += 1
}

// 先替换（保持位置），再插入（按源顺序找后继段）。
for (const item of plan.filter((entry) => entry.kind === 'replace')) {
  let range = personaRangeOf(lines.join('\n'))
  if (range === null) break
  const span = sectionRange(lines, range, item.title)
  if (span === null) continue
  lines.splice(span.start, span.end - span.start, ...renderSection(range, item.title, item.body))
  changed += 1
}

// 插入位置按**源文档的实际段序**找后继，而不是基线登记顺序：
// 基线里的本地段是追加登记的，顺序与正文不同，照着找会把段插到开头。
const sourceOrder = splitSections(measurePreset(sourceText).persona).map((section) => section.title)
for (const item of plan.filter((entry) => entry.kind === 'insert')) {
  let range = personaRangeOf(lines.join('\n'))
  if (range === null) break
  // 找源顺序里紧随其后、且目标已存在的段，插在它前面；否则插到内容区末。
  const from = sourceOrder.indexOf(item.title)
  let at = -1
  for (let i = from + 1; i < sourceOrder.length; i += 1) {
    const candidate = titleLineIndex(lines, range, sourceOrder[i])
    if (candidate >= 0) {
      at = candidate
      break
    }
  }
  if (at < 0) at = range.contentEnd
  lines.splice(at, 0, ...renderSection(range, item.title, item.body))
  changed += 1
}

let next = lines.join('\n')
const sourceAnchor = anchorBlockOf(repoText)
const targetAnchor = anchorBlockOf(next)
if (needAnchor && sourceAnchor !== null && targetAnchor !== null) {
  next = next.slice(0, targetAnchor.start) + sourceAnchor.block + next.slice(targetAnchor.end)
  changed += 1
}

if (changed === 0) {
  console.log('\n结果: 没有可写入的差异。')
  process.exit(0)
}

if (installed) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backup = target + '.bak-' + stamp
  fs.copyFileSync(target, backup)
  console.log('备份     :', backup)
}
fs.writeFileSync(target, next, 'utf8')
console.log(`\n结果: 已写入 ${changed} 处 → ${installed ? target : path.relative(root, target)}`)

const after = measurePreset(fs.readFileSync(target, 'utf8'))
const remaining = comparePresetWithBaseline(after, baseline)
console.log(remaining.length === 0 ? '复检   : PASS' : '复检   : 仍有 ' + remaining.length + ' 处差异（多半是段内关键词要人工改写）')
for (const v of remaining) console.log('  -', JSON.stringify(v))
process.exit(remaining.length === 0 ? 0 : 1)
