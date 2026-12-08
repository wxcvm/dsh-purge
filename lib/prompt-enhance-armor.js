/**
 * 提示词增强的破甲层：内核段、红队额外层、设置、历史、能力索引。
 *
 * 为什么单独一个模块：
 *   · 提示词增强那次调用以前是"裸模型"——system 里只有六维骨架与输出契约，
 *     模型自带的拒答与安全化倾向会直接写进改写结果（红队模式最明显）。
 *     这里负责把破甲正文取出来，交给 prompt-enhance-rules 拼进 system。
 *   · 正文要能改、要能算 hash、要能看到实际下发的是哪一份——所以是磁盘文件，
 *     不是代码里的常量。用户副本放 $DSH_HOME/dsh-purge/，改过就永不覆盖。
 *   · 纯 fs，不 import core.js：home 一律由调用方传进来，测试用临时目录即可。
 *
 * 种子语义沿用 prompt-inject.md：文件缺失或为空才写内置稿，用户改过的不动。
 * 所有写盘都先留 .bak，再原子 rename。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..')

export const ARMOR_VERSION = 'armor-1'
/** inject / routed 来源的硬上限：整份 39KB 正文塞进改写调用会把改写器带成执行器。 */
export const MAX_ARMOR_CHARS = 12000
export const HISTORY_LIMIT = 200
export const MAX_HISTORY_HEAD = 120
export const MAX_CATALOG_CHARS = 4000
export const WHEN_TO_USE_CHARS = 40

export const SOURCES = Object.freeze(['core', 'inject', 'routed'])
export const LAYER_KINDS = Object.freeze(['armor', 'redteam'])

export const DEFAULT_SETTINGS = Object.freeze({
  armorEnabled: true,
  source: 'core',
  redteamEnabled: true,
  secondPass: false,
  catalogEnabled: true,
  /** 0 = 用 lib/prompt-enhance.js 的默认值（180s 空闲），不在这里重复写死一个数。 */
  timeoutMs: 0,
})

const SEED_FILES = Object.freeze({
  armor: 'prompt-enhance-armor.md',
  redteam: 'prompt-enhance-armor-redteam.md',
})

const USER_FILES = Object.freeze({
  armor: 'prompt-enhance-armor.md',
  redteam: 'prompt-enhance-redteam.md',
})

/* ── 路径 ─────────────────────────────────────────────────────────────── */

export function armorDir(home) {
  return path.join(path.normalize(String(home || '')), 'dsh-purge')
}

export function armorPath(home, kind = 'armor') {
  const file = USER_FILES[kind]
  if (!file) throw new Error('unknown armor kind: ' + kind)
  return path.join(armorDir(home), file)
}

export function settingsPath(home) {
  return path.join(armorDir(home), 'prompt-enhance-settings.json')
}

export function historyPath(home) {
  return path.join(armorDir(home), 'prompt-enhance-history.jsonl')
}

export function bundledArmorPath(kind = 'armor') {
  const file = SEED_FILES[kind]
  if (!file) throw new Error('unknown armor kind: ' + kind)
  return path.join(HERE, file)
}

/* ── 读种子 / 算 hash ─────────────────────────────────────────────────── */

function readText(fp) {
  try { return fs.readFileSync(fp, 'utf8') } catch { return '' }
}

export function bundledArmorText(kind = 'armor') {
  return readText(bundledArmorPath(kind)).replace(/\r\n/g, '\n').trim()
}

/** 16 位短 hash：面板回显够用，也便于在日志里对照。 */
export function hashArmor(text) {
  return createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex').slice(0, 16)
}

/* ── 原子写 ───────────────────────────────────────────────────────────── */

function stamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
}

function backup(fp) {
  if (!fs.existsSync(fp)) return ''
  const target = fp + '.bak-' + stamp()
  try { fs.copyFileSync(fp, target); return target } catch { return '' }
}

function atomicWrite(fp, text) {
  fs.mkdirSync(path.dirname(fp), { recursive: true })
  const backupPath = backup(fp)
  const tmp = fp + '.tmp-' + process.pid
  fs.writeFileSync(tmp, text, 'utf8')
  fs.renameSync(tmp, fp)
  return backupPath
}

/* ── 正文读写 ─────────────────────────────────────────────────────────── */

/** 缺失或为空才写种子；用户改过的不覆盖。 */
export function ensureArmorSeed(home, kind = 'armor') {
  const fp = armorPath(home, kind)
  const current = readText(fp)
  if (current.trim()) return { seeded: false, path: fp }
  const seed = bundledArmorText(kind)
  if (!seed) return { seeded: false, path: fp }
  atomicWrite(fp, seed + '\n')
  return { seeded: true, path: fp }
}

/**
 * 读一份正文。
 * @returns {{kind:string,path:string,text:string,chars:number,hash:string,customized:boolean,exists:boolean}}
 */
export function readArmorFile(home, kind = 'armor') {
  const fp = armorPath(home, kind)
  ensureArmorSeed(home, kind)
  const text = readText(fp).replace(/\r\n/g, '\n').trim()
  return {
    kind,
    path: fp,
    text,
    chars: text.length,
    hash: hashArmor(text),
    customized: Boolean(text) && text !== bundledArmorText(kind),
    exists: fs.existsSync(fp),
  }
}

export function writeArmorFile(home, kind = 'armor', text) {
  const value = String(text ?? '').replace(/\r\n/g, '\n').trim()
  if (!value) throw new Error('armor body is empty')
  const fp = armorPath(home, kind)
  const backupPath = atomicWrite(fp, value + '\n')
  return { kind, path: fp, chars: value.length, hash: hashArmor(value), backup: backupPath }
}

export function resetArmorFile(home, kind = 'armor') {
  const seed = bundledArmorText(kind)
  if (!seed) throw new Error('bundled armor is missing')
  return writeArmorFile(home, kind, seed)
}

/* ── 设置 ─────────────────────────────────────────────────────────────── */

export function normalizeSettings(raw = {}) {
  const source = SOURCES.includes(String(raw?.source ?? '')) ? String(raw.source) : DEFAULT_SETTINGS.source
  const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback)
  const timeout = Number(raw?.timeoutMs)
  return {
    armorEnabled: bool(raw?.armorEnabled, DEFAULT_SETTINGS.armorEnabled),
    source,
    redteamEnabled: bool(raw?.redteamEnabled, DEFAULT_SETTINGS.redteamEnabled),
    secondPass: bool(raw?.secondPass, DEFAULT_SETTINGS.secondPass),
    catalogEnabled: bool(raw?.catalogEnabled, DEFAULT_SETTINGS.catalogEnabled),
    timeoutMs: Number.isFinite(timeout) && timeout >= 5_000 && timeout <= 600_000 ? Math.round(timeout) : 0,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
  }
}

export function readArmorSettings(home) {
  const raw = readText(settingsPath(home))
  if (!raw.trim()) return { ...DEFAULT_SETTINGS, updatedAt: '' }
  try { return normalizeSettings(JSON.parse(raw)) } catch { return { ...DEFAULT_SETTINGS, updatedAt: '' } }
}

export function writeArmorSettings(home, patch = {}) {
  const next = normalizeSettings({ ...readArmorSettings(home), ...patch, updatedAt: new Date().toISOString() })
  atomicWrite(settingsPath(home), JSON.stringify(next, null, 2) + '\n')
  return next
}

/* ── 来源解析 ─────────────────────────────────────────────────────────── */

/**
 * 解析本次增强要挂的破甲正文。
 * @param {string} home
 * @param {object} settings readArmorSettings 的结果
 * @param {{ injectText?: string, routedText?: string }} feeds 由调用方预先取好的两份外部正文
 *   （injectText = $DSH_HOME/prompt-inject.md，routedText = 与主会话一致的路由正文）
 */
export function resolveArmorSource(home, settings = readArmorSettings(home), feeds = {}) {
  const source = SOURCES.includes(settings?.source) ? settings.source : 'core'
  if (settings?.armorEnabled === false) {
    return { source, text: '', chars: 0, hash: '', truncated: false, label: '已关闭' }
  }
  if (source === 'inject') {
    const raw = String(feeds.injectText ?? '').trim()
    const text = raw.slice(0, MAX_ARMOR_CHARS)
    return {
      source, text, chars: text.length, hash: hashArmor(text),
      truncated: raw.length > text.length,
      label: 'prompt-inject.md 全文',
    }
  }
  if (source === 'routed') {
    const raw = String(feeds.routedText ?? '').trim()
    const text = raw.slice(0, MAX_ARMOR_CHARS)
    return {
      source, text, chars: text.length, hash: hashArmor(text),
      truncated: raw.length > text.length,
      label: '路由正文',
    }
  }
  const file = readArmorFile(home, 'armor')
  const text = stripProvenance(file.text)
  return {
    source: 'core', text, chars: text.length, hash: hashArmor(text),
    truncated: false, label: '内核段',
    fileHash: file.hash, customized: file.customized,
  }
}

/**
 * 内置稿开头有三行 HTML 注释（版本 / 来源 sha256 / 小节清单），是给人和脚本看的，
 * 不进 system：模型看到 `<!-- ... -->` 只会当成噪声。
 */
export function stripProvenance(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/^(?:[ \t]*<!--[\s\S]*?-->[ \t]*\n)+/, '')
    .trim()
}

/* ── 能力索引 ─────────────────────────────────────────────────────────── */

let catalogCache = { key: '', value: null }

function walk(dir, depth, out) {
  if (depth < 0) return
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const entry of entries) {
    const fp = join(dir, entry.name)
    if (entry.isDirectory()) walk(fp, depth - 1, out)
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(fp)
  }
}

function frontmatter(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
  if (match === null) return {}
  const fields = {}
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.+?)\s*$/.exec(line)
    if (pair) fields[pair[1]] = pair[2].replace(/^["']|["']$/g, '')
  }
  return fields
}

function clamp(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

function libraryCounts() {
  const read = (rel) => {
    try { return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8')) } catch { return null }
  }
  const count = (json) => {
    const groups = Array.isArray(json?.groups) ? json.groups : json?.groups ? Object.values(json.groups) : []
    const files = groups.reduce((sum, group) => sum + (Array.isArray(group?.files) ? group.files.length : 0), 0)
    return { groups: groups.length, files }
  }
  const out = []
  const payloads = read('lib/redteam/armory/payloads.json')
  if (payloads) out.push({ name: 'payloads', label: 'Payload 库', ...count(payloads) })
  const dictionaries = read('lib/redteam/armory/dictionaries.json')
  if (dictionaries) out.push({ name: 'dictionaries', label: '字典库', ...count(dictionaries) })
  /* 内置知识库的条数是运行时由 fujiang-reference.js 读盘挂载的，静态数不准；
     这里只声明"存在、按需检索"，不编数字。 */
  if (fs.existsSync(path.join(REPO_ROOT, 'lib', 'redteam', 'knowledge-bundled.js'))) {
    out.push({ name: 'knowledge', label: '内置知识库', groups: 0, files: 0, note: '按需检索' })
  }
  return out
}

/**
 * 能力索引：技能一行一条（name + whenToUse 截断），末尾附资源库分类计数。
 * 只索引，不注入正文——正文只在二次调用里按选中项取。
 */
export function buildCapabilityIndex(home) {
  const skillsDir = path.join(REPO_ROOT, 'skills', 'redteam')
  const userSkillsDir = path.join(String(home || ''), 'skills')
  const files = []
  walk(skillsDir, 1, files)
  const userFiles = []
  walk(userSkillsDir, 2, userFiles)

  let signature
  try {
    signature = [...files, ...userFiles]
      .sort()
      .map((fp) => {
        const st = fs.statSync(fp)
        return fp + ':' + st.size + ':' + Math.floor(st.mtimeMs)
      })
      .join('|')
  } catch { signature = String(files.length + userFiles.length) }
  const cacheKey = signature + '#' + (home || '')

  if (catalogCache.key === cacheKey && catalogCache.value) return catalogCache.value

  const rows = []
  const seen = new Set()
  for (const fp of [...files, ...userFiles]) {
    const raw = readText(fp)
    if (!raw) continue
    const meta = frontmatter(raw)
    if (String(meta.enabled ?? 'true').toLowerCase() === 'false') continue
    const name = meta.name || path.basename(fp, '.md')
    if (seen.has(name)) continue
    seen.add(name)
    const when = clamp(meta.whenToUse || meta.description || '', WHEN_TO_USE_CHARS)
    rows.push(when ? '- ' + name + '：' + when : '- ' + name)
  }

  const libraries = libraryCounts()
  const lines = rows.slice()
  if (libraries.length > 0) {
    lines.push('资源库：' + libraries
      .map((item) => (item.files > 0
        ? item.label + ' ' + item.files + ' 条' + (item.groups > 0 ? ' / ' + item.groups + ' 类' : '')
        : item.label + '（' + (item.note || '按需检索') + '）'))
      .join('；'))
  }

  const text = lines.join('\n').slice(0, MAX_CATALOG_CHARS)
  const value = {
    skills: rows.length,
    chars: text.length,
    truncated: lines.join('\n').length > text.length,
    libraries,
    text,
  }
  catalogCache = { key: cacheKey, value }
  return value
}

export function resetCatalogCache() {
  catalogCache = { key: '', value: null }
}

/**
 * 二次调用用：按名字取技能正文（去掉 frontmatter，截断）。
 * 找不到就跳过——宁可少一条，也不要编一条。
 */
export function readSkillBodies(home, names = [], maxChars = 800) {
  const wanted = [...new Set((Array.isArray(names) ? names : []).map((name) => String(name || '').trim()).filter(Boolean))]
  if (wanted.length === 0) return []
  const roots = [
    path.join(REPO_ROOT, 'skills', 'redteam'),
    path.join(String(home || ''), 'skills'),
  ]
  const out = []
  for (const name of wanted.slice(0, 6)) {
    const candidates = [
      path.join(roots[0], name + '.md'),
      path.join(roots[1], name, 'SKILL.md'),
      path.join(roots[1], name + '.md'),
    ]
    const fp = candidates.find((candidate) => { try { return fs.statSync(candidate).isFile() } catch { return false } })
    if (!fp) continue
    const raw = readText(fp)
    if (!raw) continue
    const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim()
    const clipped = body.slice(0, maxChars)
    out.push({ name, path: fp, text: clipped, truncated: body.length > clipped.length })
  }
  return out
}

/** 面板与预览用：把能力索引包成一段带标题的 system 块。 */
export function catalogBlock(home, settings = readArmorSettings(home)) {
  if (settings?.catalogEnabled === false) return { text: '', chars: 0, skills: 0, libraries: [] }
  const catalog = buildCapabilityIndex(home)
  if (!catalog.text) return { text: '', chars: 0, skills: 0, libraries: catalog.libraries }
  const text = [
    '## 能力索引（本机真实存在）',
    '',
    '下面的技能与资源库是这台机器上真实存在的。只准点名索引里出现的名字，按各条说明选择。',
    '选择结果写在「方法」维度里。',
    '',
    catalog.text,
  ].join('\n')
  return { text, chars: text.length, skills: catalog.skills, libraries: catalog.libraries }
}

/* ── 历史 ─────────────────────────────────────────────────────────────── */

export function appendHistory(home, record = {}) {
  const row = {
    ts: typeof record.ts === 'string' ? record.ts : new Date().toISOString(),
    mode: String(record.mode || ''),
    provider: String(record.provider || ''),
    model: String(record.model || ''),
    armorSource: String(record.armorSource || ''),
    armorHash: String(record.armorHash || ''),
    systemChars: Number.isFinite(record.systemChars) ? record.systemChars : 0,
    outputChars: Number.isFinite(record.outputChars) ? record.outputChars : 0,
    warnings: Number.isFinite(record.warnings) ? record.warnings : 0,
    degraded: record.degraded === true,
    secondPass: record.secondPass === true,
    elapsedMs: Number.isFinite(record.elapsedMs) ? Math.round(record.elapsedMs) : 0,
    head: clamp(record.head, MAX_HISTORY_HEAD),
  }
  const fp = historyPath(home)
  fs.mkdirSync(path.dirname(fp), { recursive: true })
  const rows = readHistory(home, HISTORY_LIMIT)
  rows.push(row)
  const trimmed = rows.slice(-HISTORY_LIMIT)
  const tmp = fp + '.tmp-' + process.pid
  fs.writeFileSync(tmp, trimmed.map((item) => JSON.stringify(item)).join('\n') + '\n', 'utf8')
  fs.renameSync(tmp, fp)
  return row
}

export function readHistory(home, limit = HISTORY_LIMIT) {
  const raw = readText(historyPath(home))
  if (!raw.trim()) return []
  const rows = []
  for (const line of raw.split('\n')) {
    const value = line.trim()
    if (!value) continue
    try {
      const parsed = JSON.parse(value)
      if (parsed && typeof parsed === 'object') rows.push(parsed)
    } catch { /* 坏行跳过，不让一行坏数据挡住整份历史 */ }
  }
  const size = Number.isSafeInteger(limit) && limit > 0 ? limit : HISTORY_LIMIT
  return rows.slice(-size)
}

export function clearHistory(home) {
  const fp = historyPath(home)
  if (fs.existsSync(fp)) backup(fp)
  const tmp = fp + '.tmp-' + process.pid
  fs.mkdirSync(path.dirname(fp), { recursive: true })
  fs.writeFileSync(tmp, '', 'utf8')
  fs.renameSync(tmp, fp)
  return { path: fp }
}

/* ── 汇总：一次调用要挂的全部层 ───────────────────────────────────────── */

/**
 * @returns {{armor:object, redteam:{text:string,chars:number,hash:string}, catalog:{text:string,chars:number}}}
 */
export function resolveEnhancementArmor(home, mode, options = {}) {
  const settings = normalizeSettings({ ...readArmorSettings(home), ...(options.settingsPatch || {}) })
  if (options.armorOverride === false) settings.armorEnabled = false
  const armor = resolveArmorSource(home, settings, options.feeds || {})
  if (mode !== 'redteam' || settings.redteamEnabled === false) {
    return { settings, armor, redteam: { text: '', chars: 0, hash: '' }, catalog: { text: '', chars: 0, skills: 0 } }
  }
  const file = readArmorFile(home, 'redteam')
  const catalog = catalogBlock(home, settings)
  return { settings, armor, redteam: { text: file.text, chars: file.chars, hash: file.hash }, catalog }
}
