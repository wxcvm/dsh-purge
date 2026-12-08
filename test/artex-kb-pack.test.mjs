import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { importExport, auditExport, normalizeEntries, defaultPackDir } from '../scripts/import-artex-kb-export.mjs'
import { artexKnowledgeStatus, searchArtexKnowledge, getArtexKnowledge, artexKnowledgeCandidateList } from '../lib/artex-knowledge.js'

function entry(overrides = {}) {
  return {
    code: 'sample-code',
    title: '样例条目',
    kind: 'poc',
    category: 'info-leak',
    source: 'self',
    verified: true,
    tags: 'sample',
    description: '样例描述',
    usage: 'read only',
    content: '正文内容'.repeat(30),
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ...overrides,
  }
}

function exportFixture(t, entries) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-purge-artex-pack-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'export.json')
  writeFileSync(file, JSON.stringify({
    schema: 'artex-kb-export', version: 1, exported_at: '2026-11-16T17:26:15Z',
    source: 'ARTEX', count: entries.length, entries,
  }), 'utf8')
  return { dir, file, home: join(dir, 'home') }
}

test('导入器把导出包写成 ARTEX 兼容的只读知识包', (t) => {
  const { file, home } = exportFixture(t, [entry(), entry({ code: 'second', title: '第二条' })])
  const report = importExport({ input: file, outDir: join(home, 'redteam', 'artex-kb') })
  assert.equal(report.ok, true)
  assert.equal(report.entriesRead, 2)
  assert.equal(report.entriesWritten, 2)
  assert.equal(existsSync(report.output), true)
  const db = new DatabaseSync(report.output, { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM poc').get().n, 2)
    assert.equal(db.prepare('SELECT count(*) AS n FROM poc_fts').get().n, 2)
    const meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((row) => [row.key, row.value]))
    assert.equal(meta.format, 'purge-artex-kb-pack')
    assert.equal(meta.entries_written, '2')
    assert.equal(meta.source_sha256.length, 64)
  } finally { db.close() }
})

test('同正文条目被去重，-imported 双胞胎保留并打 near-duplicate 标', (t) => {
  const base = entry({ code: 'twin' })
  const twin = entry({ code: 'twin-imported', content: base.content + '\n补充一段靶标细节' })
  const exact = entry({ code: 'exact-copy', title: base.title })
  const { file, home } = exportFixture(t, [base, twin, exact])
  const report = importExport({ input: file, outDir: join(home, 'pack') })
  assert.equal(report.entriesRead, 3)
  assert.equal(report.entriesWritten, 2, '正文完全相同的副本被丢弃，靶标变体保留')
  const db = new DatabaseSync(report.output, { readOnly: true })
  try {
    const rows = db.prepare('SELECT code, tags FROM poc ORDER BY code').all()
    assert.deepEqual(rows.map((row) => row.code), ['twin', 'twin-imported'])
    assert.match(rows[1].tags, /near-duplicate/)
  } finally { db.close() }
})

test('体检九项：结构/唯一/空壳/时间线/凭据分桶，空壳打标保留', () => {
  const entries = [
    entry({ code: 'thin', content: '太短' }),
    entry({ code: 'cred', content: 'AKIAABCDEFGHIJKLMNOP ' + 'x'.repeat(60) }),
  ]
  const audit = auditExport({ schema: 'artex-kb-export', count: 2, entries })
  assert.deepEqual(audit.must, [])
  const ids = audit.keep.map((item) => item.id)
  assert.ok(ids.includes('hollow'), '空壳率超阈值要进打标桶')
  assert.ok(ids.includes('credentials'), 'AK 命中要进凭据桶')
  assert.ok(audit.clean.some((item) => item.id === 'code-unique'))
  const structure = auditExport({ schema: 'artex-kb-export', count: 3, entries })
  assert.ok(structure.must.some((item) => item.id === 'structure'), 'count 与条目数不一致必须拦下')
  assert.equal(normalizeEntries({ entries: [] }).rows.length, 0)
})

test('导入包被识别为 purge-pack 来源，检索与全文读取走同一个 poc 契约', (t) => {
  const { file, home } = exportFixture(t, [
    entry({ code: 'mcp-probe', title: 'MCP 零鉴权 tools/list 枚举', content: 'MCP 服务匿名 initialize 后枚举工具'.repeat(10) }),
  ])
  const report = importExport({ input: file, outDir: join(home, 'redteam', 'artex-kb') })
  assert.equal(report.ok, true)
  const env = { DSH_HOME: home }
  const status = artexKnowledgeStatus({ env })
  assert.equal(status.origin, 'purge-pack')
  assert.equal(status.label, '本机导入的 ARTEX 知识包')
  assert.equal(status.state, 'ready')
  assert.equal(status.count, 1)
  assert.equal(status.fts, true)
  assert.equal(status.pack.entries_written, '1')
  assert.match(status.note, /历史资料/)
  const found = searchArtexKnowledge({ query: 'MCP 零鉴权', limit: 5 }, { env })
  assert.equal(found.origin, 'purge-pack')
  assert.equal(found.items[0].code === undefined, true, '检索摘要不含 code 字段')
  const detail = getArtexKnowledge({ id: found.items[0].id }, { env })
  assert.equal(detail.item.code, 'mcp-probe')
  assert.equal(detail.origin, 'purge-pack')
  assert.match(detail.item.content, /initialize/)
  const candidates = artexKnowledgeCandidateList({ DSH_HOME: home, LOCALAPPDATA: join(home, 'none') })
  assert.equal(candidates.at(-1).origin, 'purge-pack')
  assert.equal(defaultPackDir({ DSH_HOME: home }), join(home, 'redteam', 'artex-kb'))
})

test('dry-run 不落盘；导入后状态可被 UI 读取且不修改原导出文件', (t) => {
  const { file, home } = exportFixture(t, [entry()])
  const before = readFileSync(file, 'utf8')
  const dry = importExport({ input: file, outDir: join(home, 'pack'), dryRun: true })
  assert.equal(dry.dryRun, true)
  assert.equal(existsSync(join(home, 'pack', 'knowledge.db')), false)
  const real = importExport({ input: file, outDir: join(home, 'pack') })
  assert.equal(real.dbBytes > 0, true)
  assert.equal(readFileSync(file, 'utf8'), before)
})
