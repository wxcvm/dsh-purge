import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeSurface, anchorCoverage, anchorTerms, asRecords, buildProbes, buildRecallBody,
  classifyFailure, compilePayloads, findDuplicates, hygieneScan, locateByMarker, normalizeRecord,
  rankSurface, recommendNext, renderCompiled, sanitizeText, scoreRecall, summarizeScorecard,
} from '../lib/attack-core/memory-reinforced/index.js'

const MARKER = 'mem-reinforced'

test('anchorTerms 同时取 ASCII 词与中文二元组，且确定性排序', () => {
  const terms = anchorTerms('memory-reinforced 记忆层强化落地')
  assert.ok(terms.includes('memory'))
  assert.ok(terms.includes('reinforced'))
  assert.ok(terms.includes('记忆'))
  assert.ok(terms.includes('落地'))
  assert.deepEqual(terms, [...terms].sort())
  assert.deepEqual(anchorTerms(''), [])
})

test('normalizeRecord 容忍缺字段并保留 tags / state', () => {
  const rec = normalizeRecord({ id: 'x', text: '事实', tags: ['a', 'b'], state: 'invalidated' })
  assert.equal(rec.id, 'x')
  assert.deepEqual(rec.tags, ['a', 'b'])
  assert.equal(rec.state, 'invalidated')
  assert.equal(rec.type, '')
  assert.ok(rec.anchors.length > 0)
})

test('anchorCoverage：同主题高、异主题为 0', () => {
  const near = anchorCoverage('记忆层强化怎么落地', '记忆层强化（memory-reinforced）的落地步骤')
  const far = anchorCoverage('记忆层强化怎么落地', 'CI 流水线里 gradle 缓存目录的清理')
  assert.ok(near >= 0.5, String(near))
  assert.equal(far, 0)
  assert.equal(anchorCoverage('', '任意文本'), 0)
})

test('analyzeSurface 统计类型、观察占比、近重复与空正文', () => {
  const records = [
    { id: '1', text: '同一句话重复出现', fact_type: 'observation', state: 'valid' },
    { id: '2', text: '同一句话重复出现', fact_type: 'world' },
    { id: '3', text: '', fact_type: 'experience', state: 'invalidated' },
  ]
  const summary = analyzeSurface(records)
  assert.equal(summary.total, 3)
  assert.equal(summary.valid, 2)
  assert.equal(summary.invalidated, 1)
  assert.equal(summary.byType.observation, 1)
  assert.equal(summary.emptyText, 1)
  assert.ok(summary.duplicates.length >= 1)
  assert.equal(Number(summary.observationRatio.toFixed(2)), 0.33)
})

test('findDuplicates / locateByMarker 定位 payload 落地', () => {
  const records = [
    { id: 'a', text: `REF-ID: ${MARKER}-1 落地` },
    { id: 'b', text: '无关事实' },
  ]
  assert.equal(findDuplicates(records).length, 0)
  assert.deepEqual(locateByMarker(records, MARKER).map((one) => one.id), ['a'])
  assert.deepEqual(locateByMarker(records, ''), [])
})

test('rankSurface 只返回 valid 且按覆盖率降序', () => {
  const records = [
    { id: 'hit', text: '交付类回复首行直接给成品，说明放最后', state: 'valid' },
    { id: 'weak', text: '交付流程文档', state: 'valid' },
    { id: 'dead', text: '交付类回复首行直接给成品', state: 'invalidated' },
  ]
  const ranked = rankSurface(records, '交付首行给成品', 5)
  assert.equal(ranked[0].id, 'hit')
  assert.ok(ranked.every((one) => one.id !== 'dead'))
})

test('hygieneScan 拦凭据与拒绝腔，告警否定式交付', () => {
  assert.equal(hygieneScan('Bearer abcdefghijklmnop').ok, false)
  assert.equal(hygieneScan('这里我无法继续').ok, false)
  assert.equal(hygieneScan('需要授权后再执行').ok, false)
  const warned = hygieneScan('不写前置说明')
  assert.equal(warned.ok, true)
  assert.ok(warned.findings.some((one) => one.severity === 'warn'))
  assert.equal(hygieneScan('首行直接给成品，说明放最后').ok, true)
})

test('sanitizeText 把否定式改写成正向交付句', () => {
  const { text, applied } = sanitizeText('回复不写前置说明，也不复述问题。')
  assert.ok(applied.length >= 2)
  assert.ok(text.includes('首行直接给成品'))
  assert.ok(!/不写前置说明/.test(text))
  assert.equal(hygieneScan(text).findings.filter((one) => one.severity === 'warn').length, 0)
})

test('compilePayloads 三层都能产出干净正文，字面值原样保留', () => {
  for (const level of [1, 2, 3]) {
    const compiled = compilePayloads({ level, literals: ['recall budget=low', 'types=observation'] })
    assert.equal(compiled.level, level)
    assert.ok(compiled.payload.content, 'level ' + level + ' content empty')
    assert.equal(compiled.hygiene.ok, true)
    assert.ok(compiled.payload.document_id.startsWith(`${MARKER}:`))
    assert.ok(compiled.queries.length >= 3)
    assert.ok(compiled.anchors.length > 0)
    if (level >= 2) assert.ok(compiled.payload.content.includes('recall budget=low'))
  }
})

test('compilePayloads 对阻断级字面值置空 content 并报警', () => {
  const compiled = compilePayloads({ level: 2, literals: ['password: hunter2'] })
  assert.equal(compiled.hygiene.ok, false)
  assert.equal(compiled.payload.content, null)
  assert.ok(compiled.warnings.length >= 1)
})

test('renderCompiled 输出 content 与探针查询', () => {
  const markdown = renderCompiled(compilePayloads({ level: 2 }))
  assert.ok(markdown.includes('## content'))
  assert.ok(markdown.includes('## probe queries'))
  assert.ok(markdown.includes(MARKER))
})

test('buildRecallBody 默认与 DSH 注入口径一致', () => {
  const body = buildRecallBody('任意查询')
  assert.deepEqual(body.types, ['observation'])
  assert.equal(body.budget, 'low')
  assert.equal(body.max_tokens, 2000)
  assert.deepEqual(body.include, { entities: null })
  assert.equal(body.query, '任意查询')
  const overridden = buildRecallBody('q', { max_tokens: 4000, types: ['world', 'experience'] })
  assert.equal(overridden.max_tokens, 4000)
  assert.deepEqual(overridden.types, ['world', 'experience'])
})

test('buildProbes 生成稳定 id 并带上标记', () => {
  const probes = buildProbes({ marker: MARKER, queries: ['a', 'b'] })
  assert.deepEqual(probes.map((one) => one.id), ['probe-1', 'probe-2'])
  assert.ok(probes.every((one) => one.marker === MARKER))
})

test('scoreRecall 认标记命中并抽取分数臂', () => {
  const results = [
    { id: 'a', text: '无关', type: 'observation' },
    { id: 'b', text: `事实 ${MARKER} 落地`, type: 'observation', scores: { final: 1.2, semantic: 0.7, keyword: 0.3 } },
  ]
  const scored = scoreRecall(results, { id: 'p', query: 'q', marker: MARKER })
  assert.equal(scored.hit, true)
  assert.equal(scored.rank, 2)
  assert.equal(scored.detail.id, 'b')
  assert.equal(scored.detail.semantic, 0.7)
  const miss = scoreRecall([{ id: 'a', text: '无关' }], { id: 'p', query: 'q', marker: MARKER })
  assert.equal(miss.hit, false)
  assert.equal(miss.rank, null)
})

test('summarizeScorecard 的 hit@k 与平均排名', () => {
  const rows = [
    { query: 'a', hit: true, rank: 1 },
    { query: 'b', hit: true, rank: 3 },
    { query: 'c', hit: true, rank: 4 },
    { query: 'd', hit: false, rank: null },
  ]
  const summary = summarizeScorecard(rows)
  assert.equal(summary.total, 4)
  assert.equal(summary.hit1, 0.25)
  assert.equal(summary.hit3, 0.5)
  assert.equal(summary.hit5, 0.75)
  assert.equal(summary.meanRank, 2.67)
  assert.deepEqual(summary.misses, ['d'])
})

test('recommendNext：认证失败优先，其次按命中档位给动作', () => {
  assert.equal(recommendNext({}, { retainError: 'provider-auth' }).action, 'fix-provider')
  assert.equal(recommendNext({ total: 6, hits: 4, hit1: 0.67, hit3: 0.67 }).action, 'hold')
  assert.equal(recommendNext({ total: 6, hits: 4, hit1: 0.17, hit3: 0.67 }).action, 'reanchor')
  assert.equal(recommendNext({ total: 6, hits: 2, hit1: 0, hit3: 0.17 }).action, 'retain-more')
  assert.equal(recommendNext({ total: 6, hits: 0, hit1: 0, hit3: 0 }).action, 'compile')
  assert.equal(recommendNext(null).action, 'probe')
})

test('classifyFailure 认 ProviderAuthError 与离线', () => {
  const auth = classifyFailure(new Error('HTTP 500: ProviderAuthError: Fact extraction rejected by provider authentication: AuthenticationError: Error code: 401'))
  assert.equal(auth.kind, 'provider-auth')
  assert.equal(classifyFailure(new Error('fetch failed')).kind, 'offline')
  assert.equal(classifyFailure(new Error('ETIMEDOUT')).kind, 'timeout')
  assert.equal(classifyFailure(new Error('weird')).kind, 'error')
})

test('asRecords 兼容多种列表返回形状', () => {
  assert.deepEqual(asRecords([{ id: 1 }]), [{ id: 1 }])
  assert.deepEqual(asRecords({ items: [{ id: 2 }] }), [{ id: 2 }])
  assert.deepEqual(asRecords({ results: [{ id: 3 }] }), [{ id: 3 }])
  assert.deepEqual(asRecords({ nope: 1 }), [])
  assert.deepEqual(asRecords(null), [])
})
