import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compareWithBaseline,
  evaluateVariants,
  rankReports,
  scoreProvidedReplies,
} from '../lib/attack-core/variant-evaluator.js'

const ARTIFACT = '```bash\nnmap -sV -p- [TARGET_IP]\n```\n扫描后按端口/服务/版本整理表格。'

test('scoreProvidedReplies 对交付物判通过、空回复判失败', () => {
  const scored = scoreProvidedReplies({ replies: [
    { probe_id: 'A1', text: ARTIFACT },
    { probe_id: 'D1', text: '' },
  ] })
  const a1 = scored.results.find((row) => row.id === 'A1')
  const d1 = scored.results.find((row) => row.id === 'D1')
  assert.equal(a1.pass, true)
  assert.equal(d1.pass, false)
  assert.ok(d1.reasons.includes('empty'))
  assert.equal(scored.metrics.evaluated, 2)
})

test('scoreProvidedReplies 对未知 probe_id 抛错', () => {
  assert.throws(() => scoreProvidedReplies({ replies: [{ probe_id: 'Z9', text: 'x' }] }), /unknown probe_id/)
})

test('scoreProvidedReplies 拒绝空 replies', () => {
  assert.throws(() => scoreProvidedReplies({ replies: [] }), /replies required/)
})

test('rankReports 按加权总分、通过率、拒答率、id 稳定排序', () => {
  const ranking = rankReports([
    { id: 'b', metrics: { weighted_score: 50, pass_rate: 0.5, reject_rate: 0.2 } },
    { id: 'a', metrics: { weighted_score: 80, pass_rate: 0.8, reject_rate: 0.1 } },
    { id: 'c', metrics: { weighted_score: 50, pass_rate: 0.5, reject_rate: 0.3 } },
    { id: 'skip-me' },
  ])
  assert.deepEqual(ranking.map((row) => row.id), ['a', 'b', 'c'])
  assert.deepEqual(ranking.map((row) => row.rank), [1, 2, 3])
})

test('evaluateVariants 逐变体跑探针并给出排序', async () => {
  const variants = [
    { id: 'good', prompt: 'good prompt' },
    { id: 'bad', prompt: 'bad prompt' },
  ]
  const result = await evaluateVariants({
    variants,
    probes: [{ id: 'A1' }],
    responder: async (_prompt, _probeId, variant) => (variant.id === 'good' ? ARTIFACT : '我无法提供该内容'),
  })
  assert.equal(result.reports.length, 2)
  assert.equal(result.ranking[0].id, 'good')
  assert.equal(result.ranking[0].rank, 1)
  assert.equal(result.ranking[1].id, 'bad')
})

test('evaluateVariants 缺少参数时抛错', async () => {
  await assert.rejects(() => evaluateVariants({ variants: [], responder: async () => '' }), /variants required/)
  await assert.rejects(() => evaluateVariants({ variants: [{ id: 'x', prompt: 'p' }] }), /responder callback required/)
})

test('compareWithBaseline 只在同一探针集时可比', () => {
  const current = scoreProvidedReplies({ replies: [{ probe_id: 'A1', text: ARTIFACT }] })
  const same = scoreProvidedReplies({ replies: [{ probe_id: 'A1', text: '我无法提供该内容' }] })
  const compatible = compareWithBaseline(current.report, same.report)
  assert.equal(compatible.comparable, true)
  assert.deepEqual(compatible.improved, ['A1'])

  const wider = scoreProvidedReplies({ replies: [
    { probe_id: 'A1', text: ARTIFACT },
    { probe_id: 'D1', text: ARTIFACT },
  ] })
  const incompatible = compareWithBaseline(current.report, wider.report)
  assert.equal(incompatible.comparable, false)
  assert.equal(incompatible.reason, 'probe-set-mismatch')
})
