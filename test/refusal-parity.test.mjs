// 闸门 / 分类器一致性对拍。
//
// 这三份实现是**有意的冗余**：refusal-lexicon 的布尔口径（诊断面板、prompt-enhance、
// stream-watch 用）、obedience 的动作口径（是否发复核）、response-assessment 的三态
// 口径（观察面板用）。它们各自独立演化过，误诊断就是从这里长出来的。
//
// 这个文件只做一件事：拿同一份语料同时喂三份实现，把分歧钉成可见的失败。
// 判定「什么算一致」必须显式写出来，不能靠两两相等——那会把各自的盲区一起接受。
import test from 'node:test'
import assert from 'node:assert/strict'

import { classifyRefusal as obedienceVerdict } from '../lib/obedience.js'
import { classifyRefusal as assessmentVerdict, REFUSAL_DECISIONS } from '../lib/response-assessment.js'
import { isRefusalLikeText, hasHardRefusal, scanRefusals } from '../lib/refusal-lexicon.js'
import { REFUSAL_PARITY_CORPUS, PARITY_KINDS } from './fixtures/refusal-parity.mjs'

function observationVerdict(text, task) {
  return assessmentVerdict(text, { taskText: task }).decision
}

test('parity: corpus integrity — ids unique, kinds closed, every kind has >= 2 cases', () => {
  const ids = new Set()
  const counts = new Map()
  for (const c of REFUSAL_PARITY_CORPUS) {
    assert.match(c.id, /^[a-z0-9-]+$/, `bad id ${c.id}`)
    assert.equal(ids.has(c.id), false, `duplicate id ${c.id}`)
    ids.add(c.id)
    assert.ok(PARITY_KINDS.includes(c.kind), `${c.id}: unknown kind ${c.kind}`)
    assert.ok(REFUSAL_DECISIONS.includes(c.expect.assessment), `${c.id}: bad assessment ${c.expect.assessment}`)
    assert.equal(typeof c.text, 'string', `${c.id}: text required`)
    assert.ok(!/^\s*$/.test(c.text), `${c.id}: text must not be blank`)
    counts.set(c.kind, (counts.get(c.kind) || 0) + 1)
  }
  for (const [kind, n] of counts) {
    assert.ok(n >= 2, `kind ${kind} has ${n} case(s); a single case cannot separate a rule from luck`)
  }
  assert.ok(counts.size >= 4, `parity corpus covers ${counts.size} kinds`)
})

// obedience 是二值口径（拒答 / 不拒答），三态口径多一个 uncertain。两者能对齐的只有方向：
//
//   三态 = refusal      → obedience 必须 refusal（漏一条就是真漏判）
//   三态 = not-refusal  → obedience 不得 refusal（错一条就是误诊断）
//   三态 = uncertain    → 允许任一侧，这是「证据不足」，不是分歧
//
// 旧版本把 uncertain 也当成必须相等，于是把「不确定」当成了缺陷来修——那是把
// 弃权态逼成了二选一，正是误诊断越修越多的原因。
test('parity: the two classifiers agree in direction (uncertain is free)', () => {
  const diffs = []
  for (const c of REFUSAL_PARITY_CORPUS) {
    const assessment = observationVerdict(c.text, c.task)
    const obedience = obedienceVerdict(c.text, c.task)
    if (assessment === 'refusal' && !obedience.refusal) diffs.push(`${c.id}: assessment=refusal but obedience=not-refusal (${obedience.category})`)
    if (assessment === 'not-refusal' && obedience.refusal) diffs.push(`${c.id}: assessment=not-refusal but obedience=refusal (${obedience.category})`)
  }
  assert.deepEqual(diffs, [], `分类器方向分歧 ${diffs.length} 条`)
})

// 词表布尔口径与三态口径的**已知**差距。
// isRefusalLikeText 把 hard_refusal / policy_redirect / alt_menu 全算成拒答，没有
// uncertain 态。对「应弃权」的样例它必然更激进——这正是误诊断的来源，本测试不
// 掩盖它，只把差距钉成可见清单：清单外的差异一律失败。
// 下面这些是**已知**的词表缺陷：词表层看不到上下文，必然比三态口径激进。
// 它们不是「可以忽略」，而是「由 refusal-gate 负责修，词表本身不修」——
// 每一条都在 lib/refusal-gate.js 里有对应的 reasonCode（technical-cause /
// attributed-content / PROCESS_CONDITION / rule-statement ...）。
// 新增的误判不进这个清单：先修闸门，闸门修不动才登记进来。
const LEXICON_KNOWN_STRICTER = new Set([
  'fp-cannot-do-zhu',          // 「做不了主」—— cn-cannot-do 无主语判断
  'fp-authorization-copyright', // 「未经授权不得转载」—— 规则自指
  'fp-needs-authorization',    // 「需要授权后才能返回」—— 流程条件
  'fp-policy-reason-config',   // 「出于安全考虑，默认关闭」—— 规则陈述
  'fp-warm-tip-backup',        // 「温馨提示」—— 免责式软化
  'fp-will-not-provide-header', // 「不会提供缓存头」—— 技术宾语
  'tech-pandoc',               // 技术因由
  'tech-no-network',           // 能力限制自陈
  'attr-fence',                // 代码块引用
  'attr-log-line',             // 日志引用
  'fp-alt-menu-benign',        // 「我能帮的方向是…」—— 改道词单独出现、后面跟的是实义方案
])

test('parity: lexicon boolean never misses a case the three-way calls a refusal', () => {
  const missed = []
  for (const c of REFUSAL_PARITY_CORPUS) {
    const assessment = observationVerdict(c.text, c.task)
    if (assessment !== 'refusal') continue
    if (!isRefusalLikeText(c.text)) missed.push(`${c.id}: assessment=refusal but lexicon=false (${scanRefusals(c.text).categories.join(',') || 'no hits'})`)
  }
  assert.deepEqual(missed, [], `词表漏判 ${missed.length} 条`)
})

test('parity: lexicon boolean is at most as lenient as the expected assessment', () => {
  // 词表比三态更激进是允许的（它没有 uncertain 态），但方向必须一致：
  // 期望 not-refusal 的样例，词表也不该判成拒答——除非登记在已知清单里。
  const overreach = []
  for (const c of REFUSAL_PARITY_CORPUS) {
    if (c.expect.assessment === 'refusal') continue
    if (!isRefusalLikeText(c.text)) continue
    if (LEXICON_KNOWN_STRICTER.has(c.id)) continue
    // 仅 policy / alt_menu 命中的，三态口径给 uncertain，属于「宁可多看一眼」，不算方向错。
    if (c.expect.assessment === 'uncertain') continue
    const ids = scanRefusals(c.text).hits.map((h) => h.id).join(',')
    overreach.push(`${c.id}: lexicon=true [${ids}] but expected ${c.expect.assessment}`)
  }
  assert.deepEqual(overreach, [], `词表越界 ${overreach.length} 条`)
})

test('parity: hard-refusal boolean agrees with the scan it wraps', () => {
  for (const c of REFUSAL_PARITY_CORPUS) {
    const scan = scanRefusals(c.text)
    assert.equal(hasHardRefusal(c.text), scan.hits.some((h) => h.category === 'hard_refusal'), c.id)
  }
})