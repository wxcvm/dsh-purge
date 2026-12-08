/**
 * 列出/读取可用技能：随包、远程同步副本、AboutSecurity、社区包。
 *
 * 本模块自身不发网络请求——远程副本由 `skill-sync.js` 在显式操作时写好，
 * 这里只做目录索引；`No automatic installation` 仍然成立。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

/* 远程副本目录与文件命名口径由 skill-sync 统一定义；目录索引只用它读盘，不触发同步。 */
import { isSkillFileName, remoteSkillsDir } from './skill-sync.js'

const bundled = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills', 'redteam')
const homeOf = (home) => home || process.env.DSH_HOME || join(homedir(), '.dsh')
export const aboutSecurityDir = (home) => join(homeOf(home), 'redteam', 'external-skills', 'aboutsecurity', 'skills')
/** Separate on-disk community packs; never install or execute them while listing. */
export const communitySkillsDir = (home) => join(homeOf(home), 'redteam', 'external-skills', 'community')

let sourceManifestCache = null
function bundledSourceMeta(filename) {
  if (sourceManifestCache === null) {
    try {
      const manifest = JSON.parse(readFileSync(join(bundled, 'source-manifest.json'), 'utf8'))
      sourceManifestCache = {
        source: manifest.source || {},
        files: new Map((manifest.files || []).map((entry) => [entry.local, entry])),
      }
    } catch {
      sourceManifestCache = { source: {}, files: new Map() }
    }
  }
  const entry = sourceManifestCache.files.get(filename)
  if (!entry) return null
  const source = sourceManifestCache.source
  return {
    repository: source.repository || null,
    url: source.url || null,
    revision: source.revision || null,
    version: source.version || null,
    license: source.license || null,
    verifiedAt: source.verifiedAt || null,
    commitUrl: source.url && source.revision ? source.url + '/commit/' + source.revision : null,
    adoption: entry.adoption || 'adapted',
    upstreamPath: entry.upstream || null,
    upstreamBlobSha: entry.upstreamBlobSha || null,
  }
}

function walk(root, fn) {
  const pending = [root]
  while (pending.length) {
    const dir = pending.pop()
    let items
    try { items = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const item of items) {
      const full = join(dir, item.name)
      // External repos may have symlinks; never follow them for indexing or reading.
      if (item.isDirectory()) pending.push(full)
      else if (item.isFile()) fn(full, item.name)
    }
  }
}

/**
 * 读 SKILL.md 的 frontmatter 标量字段。
 *
 * 支持 YAML 块标量（`description: |` / `>`）：上游 AboutSecurity 有 47 个技能用
 * 多行描述，旧实现只按 `key: value` 单行取，结果 `description` 变成字面量 "|"，
 * 面板与原生技能列表里就成了一条空描述——模型根本看不出这个技能什么时候该用。
 */
function metadata(md) {
  const frontmatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(md)
  if (!frontmatter) return {}
  const lines = frontmatter[1].split(/\r?\n/)
  const fields = {}
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^([a-z][\w-]*):\s*(.*)$/.exec(lines[i])
    if (!m) continue
    const key = m[1]
    let value = m[2].trim()
    const block = /^([|>])([+-]?)$/.exec(value)
    if (block) {
      /* 收集比 key 缩进更深的后续行；`|` 保留换行，`>` 折叠成空格（YAML 语义）。 */
      const collected = []
      let j = i + 1
      for (; j < lines.length; j += 1) {
        const line = lines[j]
        if (line.trim() === '') { collected.push(''); continue }
        if (!/^\s/.test(line)) break
        collected.push(line)
      }
      const indents = collected.filter((line) => line !== '').map((line) => line.match(/^\s*/)[0].length)
      const cut = indents.length ? Math.min(...indents) : 0
      const body = collected.map((line) => line.slice(cut)).join('\n').replace(/\n+$/, '')
      value = block[1] === '|' ? body : body.split(/\n+/).map((s) => s.trim()).filter(Boolean).join(' ')
      i = j - 1
    } else {
      value = value.replace(/^(["'])([\s\S]*)\1$/, '$2')
    }
    fields[key] = value
  }
  return fields
}

/**
 * 读一个技能文件；读不动就返回 null。
 * 目录列表是用来给人挑技能的，单个文件被锁住不该把整页打成错误。
 */
function readSkillBody(file) {
  try { return readFileSync(file, 'utf8') } catch { return null }
}

export function listLocalSkills({ home } = {}) {
  const list = []
  // 远程同步副本优先：同名 key 由远程覆盖随包，这样「更新」才真的生效。
  const remote = remoteSkillsDir(home)
  walk(remote, (file, name) => {
    if (!name.endsWith('.md') || !isSkillFileName(name)) return
    const body = readSkillBody(file)
    if (body === null) return
    const data = metadata(body)
    const heading = /^\s*#\s+(.+)$/m.exec(body)
    list.push({
      key: 'redteam:' + name.slice(0, -3), source: 'redteam',
      name: name.slice(0, -3), title: heading?.[1] || name,
      description: data.description || '', file, fromRemote: true,
    })
  })
  const seenRemote = new Set(list.map((item) => item.key))
  walk(bundled, (file, name) => {
    if (!name.endsWith('.md')) return
    const key = 'redteam:' + name.slice(0, -3)
    if (seenRemote.has(key)) return
    const body = readSkillBody(file)
    if (body === null) return
    const data = metadata(body)
    const heading = /^\s*#\s+(.+)$/m.exec(body)
    const sourceMeta = bundledSourceMeta(name)
    list.push({
      key, source: 'redteam',
      name: name.slice(0, -3), title: heading?.[1] || name,
      description: data.description || '', file,
      ...(sourceMeta ? { sourceMeta } : {}),
    })
  })
  const external = aboutSecurityDir(home)
  walk(external, (file, name) => {
    if (name !== 'SKILL.md') return
    const body = readSkillBody(file)
    if (body === null) return
    const data = metadata(body)
    const rel = relative(external, dirname(file)).split('\\').join('/')
    list.push({
      key: 'aboutsecurity:' + rel, source: 'aboutsecurity', name: data.name || rel.split('/').pop(),
      title: data.name || rel, description: data.description || '', file,
    })
  })
  // Community skill packs are indexed only after explicit local installation.
  // Layout: community/<pack>/skills/<topic>/SKILL.md or skills/<topic>.md.
  // Keys are namespaced by pack, so identical names never replace bundled skills.
  const community = communitySkillsDir(home)
  let packs = []
  try { packs = readdirSync(community, { withFileTypes: true }) } catch { /* not installed */ }
  for (const pack of packs) {
    if (!pack.isDirectory()) continue
    // Only walk skills/. A Git checkout also has .git and unrelated examples.
    const skillsRoot = join(community, pack.name, 'skills')
    walk(skillsRoot, (file, filename) => {
      const rel = relative(skillsRoot, file).split('\\').join('/')
      const isSkillFile = filename === 'SKILL.md'
      // Nested Markdown is often examples or notes; only root-level flat skills count.
      if (!isSkillFile && (rel.includes('/') || !filename.endsWith('.md') || /^(readme|license|changelog|index)\.md$/i.test(filename))) return
      const id = isSkillFile ? relative(skillsRoot, dirname(file)).split('\\').join('/')
        : rel.slice(0, -3)
      if (!id || id === '.') return
      const body = readSkillBody(file)
    if (body === null) return
      const data = metadata(body)
      const heading = /^\s*#\s+(.+)$/m.exec(body)
      list.push({
        key: 'redteam:community/' + pack.name + '/' + id, source: 'redteam',
        name: data.name || id.split('/').at(-1),
        title: heading?.[1] || data.name || id,
        description: data.description || '', file, communitySource: pack.name,
      })
    })
  }
  return list
}

export function searchLocalSkills(query, { home, limit = 10 } = {}) {
  const skills = listLocalSkills({ home })
  const terms = String(query || '').toLowerCase().trim().split(/[\s,，]+/).filter(Boolean)
  const results = skills.map((s) => {
    let score = terms.length === 0 ? 1 : 0
    const name = s.name.toLowerCase()
    const text = (s.title + ' ' + s.description + ' ' + s.key).toLowerCase()
    for (const term of terms) {
      if (name === term) score += 50
      else if (name.includes(term)) score += 20
      else if (text.includes(term)) score += 8
    }
    return { skill: s, score }
  }).filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.skill.key.localeCompare(b.skill.key))
  const take = Math.max(1, Math.min(50, Number(limit) || 10))
  return {
    total: results.length, count: Math.min(results.length, take),
    aboutsecurity_installed: skills.some((s) => s.source === 'aboutsecurity'),
    items: results.slice(0, take).map(({ skill: s }) => ({
      key: s.key, name: s.name, title: s.title, description: s.description, source: s.source,
      ...(s.sourceMeta ? { source_meta: s.sourceMeta } : {}),
      ...(s.communitySource ? { community_source: s.communitySource } : {}),
    })),
  }
}

export function readLocalSkill(key, { home, maxChars = 16000 } = {}) {
  const skill = listLocalSkills({ home }).find((entry) => entry.key === key)
  if (!skill) throw new Error('skill not found: ' + String(key || ''))
  let markdown = null
  try {
    markdown = readFileSync(skill.file, 'utf8')
  } catch (error) {
    /* 现场见过 "UNKNOWN: unknown error, open <path>"：文件被锁或半装状态下
       报出来的是一句谁也看不懂的 Node 原话。这里换成带路径与错误码的说法。 */
    const code = (error && error.code) || 'unknown'
    throw new Error('技能文件读不到（' + code + '）：' + skill.file
      + '。若刚更新过插件，重启宿主后再试；仍失败就重新安装本插件。')
  }
  const n = Math.max(1000, Math.min(100000, Number(maxChars) || 16000))
  return {
    key: skill.key, name: skill.name, source: skill.source,
    ...(skill.sourceMeta ? { sourceMeta: skill.sourceMeta } : {}),
    ...(skill.communitySource ? { community_source: skill.communitySource } : {}),
    content: markdown.slice(0, n), truncated: markdown.length > n,
  }
}
