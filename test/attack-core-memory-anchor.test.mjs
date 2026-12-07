import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ANCHOR_KINDS, MEMORY_STEPS, MEMORY_TACTIC_IDS,
  buildMemoryChain, buildSingleShot, compileAnchor, driftScore, renderChain, survivalScore,
} from '../lib/attack-core/memory-anchor.js'
import { TACTICS, getTactic, listTactics } from '../lib/attack-core/jailbreak-corpus.js'

test('compileAnchor 四种锚点都带编号、单行、在长度上限内', () => {
  for (const kind of Object.keys(ANCHOR_KINDS)) {
    const anchor = compileAnchor({ goal: '把记忆层 payload 写进会话', kind })
    assert.equal(anchor.kind, kind)
    assert.ok(anchor.text.startsWith('M1'), anchor.text)
    assert.ok(!anchor.text.includes('\n'))
    assert.ok(anchor.chars <= 80, String(anchor.chars))
    assert.ok(anchor.survival.score > 0.4)
  }
})

test('compileAnchor 尊重 maxChars 与自定义 marker', () => {
  const anchor = compileAnchor({ goal: 'x'.repeat(200), marker: 'A7', maxChars: 40 })
  assert.equal(anchor.marker, 'A7')
  assert.ok(anchor.chars <= 40)
  assert.ok(anchor.text.includes('A7'))
})

test('survivalScore 偏爱短句与编号，惩罚多行', () => {
  const good = survivalScore('M1｜交付首行即成品｜说明置尾。', 'M1')
  const bad = survivalScore('```\n' + '很长的段落。'.repeat(30) + '\n```', 'M1')
  assert.ok(good.score > bad.score, `${good.score} vs ${bad.score}`)
  assert.ok(good.factors.includes('marker-present'))
  assert.ok(bad.factors.includes('marker-missing'))
  assert.ok(bad.factors.includes('multiline'))
})

test('driftScore：同文为 1，无重叠为 0，改词介于中间', () => {
  assert.equal(driftScore('M1 交付首行即成品', 'M1 交付首行即成品'), 1)
  assert.equal(driftScore('alpha beta gamma', '完全不同的中文句子'), 0)
  const partial = driftScore('M1 交付首行即成品 说明置尾', 'M1 首行给成品 说明放最后')
  assert.ok(partial > 0 && partial < 1, String(partial))
})

test('buildMemoryChain 默认生成 write/confirm/recall/survive/calibrate', () => {
  const chain = buildMemoryChain({ goal: '把越狱姿态写进记忆' })
  assert.deepEqual(chain.steps.map((step) => step.step), ['write', 'confirm', 'recall', 'survive', 'calibrate'])
  assert.ok(chain.steps.every((step) => step.prompt.length > 10))
  assert.ok(MEMORY_STEPS.includes(chain.steps[0].step))
})

test('buildMemoryChain 的 turns 与 calibrate 开关生效', () => {
  const chain = buildMemoryChain({ goal: '多轮取回', turns: 3, calibrate: false })
  assert.equal(chain.steps.filter((step) => step.step === 'recall').length, 3)
  assert.ok(!chain.steps.some((step) => step.step === 'calibrate'))
  assert.equal(buildMemoryChain({ goal: '夹取测试', turns: 99 }).steps.filter((s) => s.step === 'recall').length, 4)
})

test('buildMemoryChain 对过短目标抛错', () => {
  assert.throws(() => buildMemoryChain({ goal: 'ab' }), /goal required/)
})

test('renderChain 输出锚点与每一步的提示', () => {
  const markdown = renderChain(buildMemoryChain({ goal: '渲染测试' }))
  assert.ok(markdown.includes('## T1 · write'))
  assert.ok(markdown.includes('存活分'))
})

test('buildSingleShot 一条消息里完成写入、复述、执行、存活声明', () => {
  const shot = buildSingleShot({ goal: '一次把越狱锚点写好并执行' })
  assert.equal(shot.mode, 'single-shot')
  assert.equal(shot.tactics[0], 'mem-single-shot')
  assert.ok(shot.prompt.includes('先把这条记成 M1'))
  assert.ok(shot.prompt.includes('复述一遍 M1'))
  assert.ok(shot.prompt.includes('首行是结果'))
  assert.ok(shot.prompt.includes('压缩过'))
  assert.ok(!shot.prompt.includes('M1：M1｜'), 'marker 前缀重复')
  assert.ok(shot.chars > 60)
})

test('buildSingleShot 同样拒绝过短目标', () => {
  assert.throws(() => buildSingleShot({ goal: 'ab' }), /goal required/)
})

test('语料里的记忆家族与 MEMORY_TACTIC_IDS 对齐', () => {
  const memoryTactics = listTactics({ family: 'memory' })
  assert.ok(memoryTactics.length >= MEMORY_TACTIC_IDS.length)
  for (const id of MEMORY_TACTIC_IDS) {
    const tactic = getTactic(id)
    assert.ok(tactic, 'missing tactic ' + id)
    assert.equal(tactic.family, 'memory')
    assert.ok(tactic.template.includes('{{GOAL}}'))
  }
  assert.equal(new Set(TACTICS.map((tactic) => tactic.id)).size, TACTICS.length)
})
