/**
 * Read the ARTEX deployment's knowledge.db without copying it into Purge.
 * This adapter never opens ARTEX's HTTP API, starts a service or writes SQLite.
 *
 * 来源按优先级：显式 ARTEX_KB_DIR → ARTEX 安装目录 → 本机导入的离线包
 * (`<DSH_HOME>/redteam/artex-kb/knowledge.db`，由 scripts/import-artex-kb-export.mjs 生成)。
 * 离线包只是同一个 poc 契约的另一种落盘位置，读法与 ARTEX 安装版完全一致。
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { artexHomeRoots } from './artex-integration.js'

/** 本机离线知识包目录（导入器的默认输出）。 */
export function artexPackDir(env = process.env) {
  const home = String(env.DSH_HOME || '').trim() || join(homedir(), '.dsh')
  return resolve(home, 'redteam', 'artex-kb')
}

/** 带 origin 的候选清单：origin 决定状态里报「ARTEX 安装目录」还是「本机离线包」。 */
export function artexKnowledgeCandidateList(env = process.env) {
  const explicit = String(env.ARTEX_KB_DIR || '').trim()
  if (explicit) return [{ file: resolve(explicit, 'knowledge.db'), origin: 'artex-install' }]
  const homes = artexHomeRoots(env)
  const install = homes.map(home => ({ file: resolve(home, 'knowledge', 'knowledge.db'), origin: 'artex-install' }))
  const pack = [{ file: join(artexPackDir(env), 'knowledge.db'), origin: 'purge-pack' }]
  const seen = new Set()
  return install.concat(pack).filter(item => !seen.has(item.file) && seen.add(item.file))
}

export function artexKnowledgeCandidates(env = process.env) {
  return artexKnowledgeCandidateList(env).map(item => item.file)
}

function locateKnowledge(env) {
  let unusable = false
  for (const { file, origin } of artexKnowledgeCandidateList(env)) {
    try {
      if (statSync(file).isFile()) return { file, origin, state: 'present' }
      unusable = true
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') unusable = true
    }
  }
  return { file: null, origin: null, state: unusable ? 'unavailable' : 'missing' }
}

export function artexKnowledgePath(env = process.env) {
  return locateKnowledge(env).file
}

/** 离线包导入时写进 meta 表的来源信息；ARTEX 安装版没有这张表，返回 null。 */
function readPackMeta(file) {
  if (!file) return null
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true })
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get()) return null
    const rows = db.prepare('SELECT key, value FROM meta').all()
    return Object.fromEntries(rows.map(row => [String(row.key), String(row.value)]))
  } catch {
    return null
  } finally {
    try { db?.close() } catch { /* already closed */ }
  }
}

const PACK_NOTE = '来自本机导入的 ARTEX 知识包（非运行中的 ARTEX 服务）；条目为历史资料，不代表当前目标已验证。'

function withKnowledge(options, read, file = artexKnowledgePath(options.env || process.env)) {
  if (!file) return null
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'poc'").get()) {
      throw new Error('ARTEX 知识库缺少 poc 表')
    }
    return read(db)
  } finally {
    db.close()
  }
}

export function artexKnowledgeStatus(options = {}) {
  const { file, origin, state } = locateKnowledge(options.env || process.env)
  const source = { source: 'local-artex-knowledge', read_only: true, origin,
    label: origin === 'purge-pack' ? '本机导入的 ARTEX 知识包' : origin === 'artex-install' ? 'ARTEX 安装目录' : null }
  if (state === 'missing') return {
    ...source, ok: true, available: false, state, count: 0, fts: false, pack: null,
    note: '未找到 knowledge.db；可设置 ARTEX_KB_DIR 或 ARTEX_HOME 指向 ARTEX 知识库目录，'
      + '或用 scripts/import-artex-kb-export.mjs 导入导出包到 ' + artexPackDir(options.env || process.env) + '。',
  }
  const unavailable = (error) => ({
    ...source, ok: false, available: false, state: 'unavailable', count: null, fts: null, error,
  })
  if (!file) return unavailable('ARTEX 知识库路径不可访问或不是普通文件。')
  try {
    return withKnowledge(options, (db) => {
      const count = db.prepare('SELECT count(*) AS total FROM poc').get().total
      const pack = readPackMeta(file)
      return {
        ...source, ok: true, available: true, state: count === 0 ? 'empty' : 'ready', count,
        fts: !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'poc_fts'").get(),
        pack,
        ...(pack ? { note: PACK_NOTE + '导出时间 ' + (pack.exported_at || '未知') + '，写入 ' + (pack.entries_written || count) + ' 条。' } : {}),
      }
    }, file)
  } catch {
    return unavailable('无法读取 ARTEX 知识库；请检查文件权限、SQLite 格式及 poc 表。')
  }
}

function searchRows(db, sql, args) {
  return db.prepare(sql).all(...args).map((row) => ({
    id: row.id,
    title: row.title,
    category: row.category,
    kind: row.kind,
    tags: row.tags,
    verified: !!row.verified,
    snippet: row.snippet,
  }))
}

const searchColumns = "p.id, p.title, IFNULL(p.category,'') AS category, IFNULL(p.kind,'') AS kind, IFNULL(p.tags,'') AS tags, IFNULL(p.verified,0) AS verified, substr(IFNULL(p.content,''),1,240) AS snippet"

export function searchArtexKnowledge(request = {}, options = {}) {
  const q = typeof request.query === 'string' ? request.query.trim() : ''
  if (!q) throw new Error('请输入知识库搜索关键词')
  const limit = Number.isSafeInteger(request.limit) && request.limit > 0
    ? Math.min(request.limit, 30) : 10
  const located = locateKnowledge(options.env || process.env)
  const result = withKnowledge(options, (db) => {
    // 检索顺序：FTS 精确词（整词命中）→ 逐词子串（中文/缩写混排）→ 单关键词回退。
    // FTS 的 unicode61 分词器把整段中文当一个 token，「免杀 AMSI」这种组合永远 0 命中，
    // 而逐词 AND 在只有一个词存在时也会漏，所以最后一档必须放宽到「任一关键词命中」。
    // 检索顺序：FTS 整词 → 逐词子串 AND → 宽松档。
    // FTS 的 unicode61 分词器把整段中文当一个 token，「免杀 AMSI」这种中文+缩写组合在 FTS 里 0 命中，
    // 逐词 AND 在只有部分词存在时也会漏；最后一档把「最长的中文词」单独拿出来查，
    // 避免「反取证 日志清除」这类查询退化成按「日志」这种泛词命中无关条目。
    const fts = !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'poc_fts'").get()
    const terms = q.replace(/"/g, ' ').split(/\s+/).filter(Boolean).slice(0, 8)
    const columns = ["p.title", "IFNULL(p.description,'')", "IFNULL(p.tags,'')", "IFNULL(p.content,'')"]
    const rank = ' ORDER BY (CASE WHEN instr(lower(p.title),lower(?)) > 0 THEN 0 ELSE 1 END), p.id LIMIT ?'
    if (fts && terms.length) {
      for (const op of [' AND ', ' OR ']) {
        const query = terms.map(term => '"' + term + '"').join(op)
        try {
          const found = searchRows(db,
            'SELECT ' + searchColumns + ' FROM poc_fts f JOIN poc p ON p.id = f.poc_id WHERE poc_fts MATCH ?' + rank,
            [query, terms[0], limit])
          if (found.length) return { ok: true, available: true, items: found, degraded: false, read_only: true }
        } catch { /* a malformed FTS query falls back to the ordinary index */ }
      }
    }
    const clauseOf = (list, join) => list.map(() => '(' + columns.map(column => 'instr(lower(' + column + '),lower(?)) > 0').join(' OR ') + ')').join(join)
    const argsOf = (list) => list.flatMap(term => columns.map(() => term))
    const run = (list, join) => list.length ? searchRows(db,
      'SELECT ' + searchColumns + ' FROM poc p WHERE ' + clauseOf(list, join) + rank,
      [...argsOf(list), list[0], limit]) : []
    const strict = run(terms, ' AND ')
    if (strict.length) return { ok: true, available: true, items: strict, degraded: true, read_only: true }
    // 最长的词（中文词通常最长）单独查，命中后再提示「只匹配了部分关键词」。
    const longest = terms.slice().sort((a, b) => b.length - a.length)[0]
    const loose = run(longest ? [longest] : [], ' AND ')
    return { ok: true, available: true, items: loose, degraded: true, read_only: true,
      relaxed: loose.length > 0, matched_terms: loose.length ? [longest] : [] }
  }, located.file)
  if (!result) throw new Error('未找到 ARTEX 本地知识库')
  return { ...result, origin: located.origin }
}

export function getArtexKnowledge(request = {}, options = {}) {
  const id = request.id
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('知识条目 ID 无效')
  const result = withKnowledge(options, (db) => {
    // 老版本 ARTEX 的 poc 表没有 code/component/severity 列；离线包有。
    // 用 PRAGMA 取一次列名再拼 SELECT，避免 "no such column" 把整条读取打断。
    const available = new Set(db.prepare('PRAGMA table_info(poc)').all().map(column => String(column.name)))
    const optional = ['code', 'component', 'severity']
      .map(name => (available.has(name) ? 'IFNULL(' + name + ",'') AS " + name : "'' AS " + name))
      .join(', ')
    const item = db.prepare(
      'SELECT id, ' + optional + ", title, IFNULL(category,'') AS category, IFNULL(kind,'') AS kind, IFNULL(tags,'') AS tags, IFNULL(verified,0) AS verified, IFNULL(usage,'') AS usage, IFNULL(content,'') AS content FROM poc WHERE id = ?"
    ).get(id)
    return { ok: true, available: true,
      item: item ? { ...item, verified: !!item.verified } : null,
      read_only: true }
  })
  if (!result) throw new Error('未找到 ARTEX 本地知识库')
  return { ...result, origin: locateKnowledge(options.env || process.env).origin }
}
