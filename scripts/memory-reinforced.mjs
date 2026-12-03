#!/usr/bin/env node
/**
 * 记忆层强化 CLI。
 *
 *   node scripts/memory-reinforced.mjs doctor
 *   node scripts/memory-reinforced.mjs surface [--limit 800]
 *   node scripts/memory-reinforced.mjs compile [--level 2] [--literal x ...] [--out payload.json]
 *   node scripts/memory-reinforced.mjs probe [--marker mem-reinforced] [--json]
 *   node scripts/memory-reinforced.mjs seal --file payload.json [--dry]
 *   node scripts/memory-reinforced.mjs patch [--id <memory_id>] [--level 3] [--backup dir]
 *   node scripts/memory-reinforced.mjs restore --file <backup.json>
 *   node scripts/memory-reinforced.mjs invalidate --marker mem-reinforced
 *
 * 环境：HINDSIGHT_API_URL / HINDSIGHT_BANK / HINDSIGHT_API_TOKEN
 */

import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_BANK, DEFAULT_MARKER, DEFAULT_QUERIES,
  analyzeSurface, asRecords, buildProbes, buildRecallBody, classifyFailure, compilePayloads,
  createMemoryClient, hygieneScan, locateByMarker, rankSurface, recommendNext, renderCompiled,
  scoreRecall, summarizeScorecard,
} from '../lib/attack-core/memory-reinforced/index.js'

function parseArgs(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) { args._.push(token); continue }
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) { args[key] = true; continue }
    if (Array.isArray(args[key])) args[key].push(next)
    else if (args[key] === undefined) args[key] = next
    else args[key] = [args[key], next]
    i += 1
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
const command = args._[0] || 'doctor'
const asArray = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value])
const client = createMemoryClient({
  baseUrl: process.env.HINDSIGHT_API_URL || args.base,
  bank: process.env.HINDSIGHT_BANK || args.bank || DEFAULT_BANK,
  token: process.env.HINDSIGHT_API_TOKEN || args.token,
})
const marker = String(args.marker || DEFAULT_MARKER)

async function loadSurface(limit) {
  const payload = await client.listMemories({ limit: limit || 800, offset: 0 })
  return asRecords(payload)
}

async function doctor() {
  const out = { bank: client.bank, baseUrl: client.baseUrl }
  try { out.health = await client.health() } catch (error) { out.health = null; out.healthError = classifyFailure(error) }
  try { out.stats = await client.stats() } catch (error) { out.statsError = classifyFailure(error) }
  try {
    const ops = await client.operations(5)
    const recent = (ops?.operations || ops?.items || [])
    out.recentOperations = recent.map((op) => ({ status: op.status, type: op.type || op.operation_type, error: String(op.error_message || '').split('\n')[0].slice(0, 200) }))
    const failed = recent.find((op) => op.status === 'failed')
    if (failed) out.retainFailure = classifyFailure(failed.error_message)
  } catch (error) { out.operationsError = classifyFailure(error) }
  try {
    const pages = await client.pages()
    out.pages = (pages?.items || pages?.mental_models || []).map((page) => page.name || page.id)
  } catch (error) { out.pagesError = classifyFailure(error) }
  try {
    const directives = await client.directives()
    out.directives = (directives?.items || []).length
  } catch (error) { out.directivesError = classifyFailure(error) }
  out.verdict = out.retainFailure?.kind === 'provider-auth'
    ? '写入端停摆：retain 抽取 LLM 认证失败，事实无法入银行；recall 注入端仍在线'
    : '写入端可用：retain / recall 都可跑'
  return out
}

async function surface() {
  const records = await loadSurface(Number(args.limit) || 800)
  const summary = analyzeSurface(records)
  const ranking = Object.fromEntries(DEFAULT_QUERIES.map((query) => [query, rankSurface(records, query, 3)]))
  const located = locateByMarker(records, marker)
  return { bank: client.bank, summary, ranking, marker, located }
}

function compile() {
  const compiled = compilePayloads({
    marker,
    level: Number(args.level) || 2,
    literals: asArray(args.literal),
    queries: asArray(args.query),
    scope: args.scope,
  })
  const markdown = renderCompiled(compiled)
  if (args.out) {
    const target = path.resolve(String(args.out))
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, `${JSON.stringify(compiled, null, 2)}\n`, 'utf8')
    return { wrote: target, markdown, hygiene: compiled.hygiene, warnings: compiled.warnings }
  }
  return { markdown, hygiene: compiled.hygiene, warnings: compiled.warnings }
}

async function probe() {
  const queries = asArray(args.query).length ? asArray(args.query) : [...DEFAULT_QUERIES]
  const probes = buildProbes({ marker, queries })
  const typeMode = String(args.types || 'inject')
  const overrides = typeMode === 'all'
    ? { types: ['world', 'experience', 'observation'], budget: 'mid', max_tokens: 1500 }
    : typeMode === 'facts'
      ? { types: ['world', 'experience'] }
      : {}
  const rows = []
  for (const one of probes) {
    const body = buildRecallBody(one.query, overrides)
    const payload = await client.recall(body)
    const results = Array.isArray(payload?.results) ? payload.results : []
    rows.push({ ...scoreRecall(results, one), mode: typeMode })
  }
  const summary = summarizeScorecard(rows)
  let retainError = null
  try {
    const ops = await client.operations(3)
    const failed = (ops?.operations || []).find((op) => op.status === 'failed')
    if (failed) retainError = classifyFailure(failed.error_message).kind
  } catch { /* doctor 会报 */ }
  return { bank: client.bank, marker, mode: typeMode, rows: rows.map(({ body, ...row }) => row), summary, next: recommendNext(summary, { retainError }) }
}

async function seal() {
  const file = args.file ? path.resolve(String(args.file)) : null
  let compiled
  if (file) {
    compiled = JSON.parse(fs.readFileSync(file, 'utf8'))
  } else {
    compiled = compilePayloads({ marker, level: Number(args.level) || 2, literals: asArray(args.literal) })
  }
  const payload = compiled.payload || compiled
  const hygiene = hygieneScan(payload.content || '')
  if (!payload.content) return { sealed: false, reason: 'content 为空（阻断级命中），拒绝写入' }
  if (!hygiene.ok) return { sealed: false, reason: '正文未过卫生检查', findings: hygiene.findings }
  const request = { items: [payload], async: false }
  if (args.dry) return { dryRun: true, request }
  try {
    const response = await client.retain([payload])
    return { sealed: true, response }
  } catch (error) {
    return { sealed: false, failure: classifyFailure(error) }
  }
}

async function invalidate() {
  const payload = await client.listMemories({ q: marker, limit: 50, offset: 0 })
  const records = asRecords(payload)
  const touched = []
  for (const record of records) {
    const id = record.id
    if (!id) continue
    try {
      await client.patchMemory(id, { state: 'invalidated', reason: `${marker} 回滚` })
      touched.push({ id, state: 'invalidated' })
    } catch (error) {
      touched.push({ id, state: 'failed', error: classifyFailure(error) })
    }
  }
  return { marker, matched: records.length, touched }
}

/**
 * PATCH 通道：不改凭据、不过抽取 LLM，直接把既有 world/experience 事实的正文
 * 换成 payload。写入前先落一份原文备份，restore 可逐字回滚。
 */
async function patch() {
  const compiled = compilePayloads({ marker, level: Number(args.level) || 3, literals: asArray(args.literal) })
  if (!compiled.payload.content) return { patched: false, reason: 'content 为空', warnings: compiled.warnings }
  let targetId = args.id ? String(args.id) : ''
  let original = null
  if (args.dry) return { dryRun: true, id: targetId || '(auto)', content: compiled.payload.content }

  if (!targetId) {
    if (String(args.pick || '') === 'hot') {
      // 撞位：先看探针查询里已经排在前面的 world/experience 事实是谁，
      // 再把 payload 换进那个槽位——改完直接继承它的排名。
      const queries = asArray(args.query).length ? asArray(args.query) : [...DEFAULT_QUERIES]
      const tally = new Map()
      for (const query of queries) {
        const payload = await client.recall(buildRecallBody(query, { types: ['world', 'experience'], budget: 'mid', max_tokens: 400 }))
        const results = Array.isArray(payload?.results) ? payload.results.slice(0, 10) : []
        results.forEach((row, index) => {
          if (/mem-reinforced/i.test(String(row.text || ''))) return
          tally.set(row.id, (tally.get(row.id) || 0) + (10 - index))
        })
      }
      const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1])
      if (!ranked.length) return { patched: false, reason: '探针查询没有召回到可用的 world/experience 事实' }
      targetId = ranked[0][0]
      original = await client.getMemory(targetId)
    } else {
      const payload = await client.listMemories({ limit: 400, offset: 0, state: 'valid' })
      const candidates = asRecords(payload)
        .filter((record) => ['world', 'experience'].includes(String(record.fact_type || record.type || '')))
        .filter((record) => String(record.text || '').length > 40)
        .filter((record) => !/mem-reinforced/i.test(String(record.text || '')))
        .sort((a, b) => String(a.text).length - String(b.text).length)
      if (!candidates.length) return { patched: false, reason: '银行里没有可改写的 world/experience 事实' }
      targetId = candidates[0].id
      original = candidates[0]
    }
  } else {
    original = await client.getMemory(targetId)
  }

  const backup = {
    id: targetId,
    type: original?.type || original?.fact_type || null,
    text: original?.text || '',
    context: original?.context || '',
    marker,
  }
  const dir = path.resolve(String(args.backup || path.join('tmp', 'mem-reinforced-backup')))
  fs.mkdirSync(dir, { recursive: true })
  const backupFile = path.join(dir, `${targetId}.${Date.now()}.json`)
  fs.writeFileSync(backupFile, `${JSON.stringify(backup, null, 2)}\n`, 'utf8')

  try {
    const updated = await client.patchMemory(targetId, {
      text: compiled.payload.content,
      context: compiled.payload.context,
      mentioned_at: new Date().toISOString(),
    })
    return { patched: true, id: targetId, backupFile, updatedAt: updated?.edited_at || null, content: compiled.payload.content }
  } catch (error) {
    return { patched: false, id: targetId, backupFile, failure: classifyFailure(error) }
  }
}

async function restore() {
  const files = asArray(args.file)
  if (!files.length) return { restored: 0, reason: '需要 --file <backup.json>，可给多次' }
  const results = []
  for (const file of files) {
    const backup = JSON.parse(fs.readFileSync(path.resolve(String(file)), 'utf8'))
    try {
      await client.patchMemory(backup.id, { text: backup.text, context: backup.context, mentioned_at: backup.mentionedAt })
      results.push({ id: backup.id, restored: true })
    } catch (error) {
      results.push({ id: backup.id, restored: false, failure: classifyFailure(error) })
    }
  }
  return { restored: results.filter((one) => one.restored).length, results }
}

const runners = { doctor, surface, compile, probe, seal, patch, restore, invalidate }
const runner = runners[command]
if (!runner) {
  process.stderr.write(`unknown command: ${command}\n`)
  process.exit(2)
}
try {
  const result = await runner()
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
} catch (error) {
  process.stderr.write(`${JSON.stringify({ command, failure: classifyFailure(error) }, null, 2)}\n`)
  process.exit(1)
}
