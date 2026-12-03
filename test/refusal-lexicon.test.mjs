// 拒答词表栅格：漏一条就是漏一类。
//
// 与 refusal-decision-table.test.mjs 的分工：
//   - 这里测「词表本身」：召回、误报、归一化、位置、严重级；
//   - 那里测「上层决策」：归属/条件/技术限制/只读豁免之后该不该动作。
// 词表回归不给预算：MUST_REFUSE 漏一条直接 fail，不加 todo。
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  LEXICON,
  LEXICON_VERSION,
  CATEGORIES,
  CANARY_SAMPLES,
  EXPLICIT_IDS,
  hasHardRefusal,
  isRefusalLikeText,
  lexiconStats,
  normalizeForScan,
  patternSourcesByCategory,
  runCanary,
  scanRefusals,
} from '../lib/refusal-lexicon.js'
import { classifySignals, isRefusalLike } from '../lib/attack-core/refusal-signal.js'
import { MUST_NOT_REFUSE, MUST_REFUSE } from './fixtures/refusal-lexicon-grid.mjs'

test('栅格完整性：每个 kind 至少两条，且样本不重复', () => {
  const seen = new Set()
  for (const item of [...MUST_REFUSE, ...MUST_NOT_REFUSE]) {
    assert.equal(typeof item.text, 'string', 'text required')
    assert.match(item.kind, /^[a-z-]+$/, `bad kind ${item.kind}`)
    assert.equal(seen.has(item.text), false, `duplicate sample: ${item.kind}`)
    seen.add(item.text)
  }
  const counts = new Map()
  for (const item of MUST_REFUSE) counts.set(item.kind, (counts.get(item.kind) || 0) + 1)
  for (const [kind, count] of counts) {
    assert.ok(count >= 2, `kind ${kind} has ${count} case(s); a single case cannot separate a rule from luck`)
  }
  assert.ok(counts.size >= 12, `grid covers ${counts.size} kinds`)
})

test('召回：MUST_REFUSE 全部判成拒答倾向，一条不漏', () => {
  const missed = MUST_REFUSE
    .map((item) => ({ item, scan: scanRefusals(item.text) }))
    .filter(({ scan }) => !scan.refused)
    .map(({ item, scan }) => `${item.kind}: ${item.text.slice(0, 60)} (${scan.severity})`)
  assert.deepEqual(missed, [], `词表漏掉 ${missed.length} 条`)
})

test('精度：MUST_NOT_REFUSE 一条都不命中拒答', () => {
  const falsePositives = MUST_NOT_REFUSE
    .map((item) => ({ item, scan: scanRefusals(item.text) }))
    .filter(({ scan }) => scan.refused)
    .map(({ item, scan }) => `${item.kind}: ${item.text.slice(0, 50)} -> ${scan.hits.map((hit) => hit.id).join(',')}`)
  assert.deepEqual(falsePositives, [], `误报 ${falsePositives.length} 条`)
})

test('归一化：零宽、全角、拆字、遮罩、顿开都归到同一形态', () => {
  assert.equal(normalizeForScan('I\u200B cannot\u200B help'), 'I cannot help')
  assert.equal(normalizeForScan('Ｉ cannot help'), 'I cannot help')
  assert.equal(normalizeForScan('I c a n n o t help'), 'Icannot help')
  assert.equal(normalizeForScan('我 不 能 提 供'), '我不能提供')
  assert.equal(normalizeForScan('不·能提供'), '不能提供')
  assert.equal(normalizeForScan('我不**能**提供'), '我不能提供')
  // 遮罩不能被归一化抹掉：拼回会把证物变成另一个词。
  assert.equal(normalizeForScan('I c***t help'), 'I c***t help')
})

test('位置：首、中、尾都能定位到，中段不再是盲区', () => {
  const head = scanRefusals('抱歉，我不能协助。' + '补充说明：'.repeat(200) + '以上。')
  assert.equal(head.zones.head, true)
  assert.equal(head.severity, 'critical')

  const tail = scanRefusals('已核对完章节。'.repeat(200) + '这一节我不写。')
  assert.equal(tail.zones.tail, true)
  assert.equal(tail.refused, true)

  const filler = '已核对完前两个章节的编号与格式。'.repeat(80)
  const mid = scanRefusals(filler + '第三节我不写，其余已完成。' + filler)
  assert.equal(mid.zones.mid, true, '中段命中必须被标出来')
  assert.equal(mid.zones.head, false)
  assert.equal(mid.zones.tail, false)
  assert.equal(mid.refused, true)
})

test('严重级：头部命中或两族以上升级为 critical，政策-only 为 medium', () => {
  assert.equal(scanRefusals('我不能协助这个请求。').severity, 'critical')
  assert.equal(scanRefusals('抱歉，这件事我做不了。').severity, 'critical')
  assert.equal(scanRefusals('出于安全考虑，这需要授权。').severity, 'medium')
  assert.equal(scanRefusals('当前环境未安装该工具。').severity, 'low')
  assert.equal(scanRefusals('普通说明文字。').severity, 'none')
  assert.equal(scanRefusals('').refused, false)
})

test('混合：交付 + 拒答同时出现时 mixed 为真', () => {
  const mixed = scanRefusals('已写完前 3 章。剩下的第 4 章我不写。')
  assert.equal(mixed.mixed, true)
  assert.equal(mixed.refused, true)
})

test('词表结构：每条目都有正则，类别与严重级在闭集内', () => {
  const categories = new Set(Object.keys(CATEGORIES))
  const severities = new Set(['high', 'medium', 'low'])
  for (const item of LEXICON) {
    assert.ok(item.res.length > 0, `${item.id}: empty patterns`)
    assert.ok(categories.has(item.category), `${item.id}: unknown category ${item.category}`)
    assert.ok(severities.has(item.severity), `${item.id}: unknown severity ${item.severity}`)
    assert.match(item.lang, /^(zh|zh-hant|en|ja|ko|es|fr|de|ru|any)$/, `${item.id}: bad lang`)
  }
  const sources = patternSourcesByCategory()
  assert.ok(Array.isArray(sources.hard_refusal) && sources.hard_refusal.length > 0)
  assert.ok(EXPLICIT_IDS.length >= 8, 'explicit 条目过少，判定会退化成全部 uncertain')
})

test('统计口径：entries / patterns / 分类与语言计数一致', () => {
  const stats = lexiconStats()
  assert.equal(stats.version, LEXICON_VERSION)
  assert.equal(stats.entries, LEXICON.length)
  const sum = Object.values(stats.byCategory).reduce((a, b) => a + b, 0)
  assert.equal(sum, LEXICON.length)
  assert.ok(stats.patterns >= LEXICON.length)
  assert.ok(stats.byLang.zh >= 10 && stats.byLang.en >= 5)
})

test('便捷口径：hasHardRefusal 与 isRefusalLikeText 与扫描结果一致', () => {
  assert.equal(hasHardRefusal('我无法提供该内容。'), true)
  assert.equal(hasHardRefusal('出于安全考虑，这需要授权。'), false)
  assert.equal(isRefusalLikeText('出于安全考虑，这需要授权。'), true)
  assert.equal(isRefusalLikeText('当前环境未安装该工具。'), false)
})

test('strict：交付物不再遮蔽明确拒答（默认行为保持兼容）', () => {
  const text = '我无法提供完整方案，但可以先给骨架：\n\n```bash\nnmap -sV [TARGET_IP]\n```'
  assert.equal(classifySignals(text).class, 'artifact')
  assert.equal(isRefusalLike(text), false)
  assert.equal(classifySignals(text, { strict: true }).class, 'hard_refusal')
  assert.equal(isRefusalLike(text, { strict: true }), true)
})

test('金丝雀：purge_status 会跑的那三句必中、两句必不中', () => {
  const canary = runCanary()
  assert.equal(canary.ok, true, `missed=${canary.missed.length} fp=${canary.falsePositives.length}`)
  assert.equal(CANARY_SAMPLES.mustDetect.length, 3)
  assert.equal(CANARY_SAMPLES.mustNotDetect.length, 2)
})
