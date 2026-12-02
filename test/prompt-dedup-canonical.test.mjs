import test from 'node:test'
import assert from 'node:assert/strict'
import { rewritePromptAssembly } from '../lib/identity.js'

/**
 * 上游 2.0.5 / rc.5 的「重复添加上下文」修复（canonical 比对 + 只折第一个 persona 段）。
 * 宿主在 0.2.3 的 assembly 里可能同时带 persona-prefix 与 deployment:persona-prefix，
 * 两段都折会把同一份注入正文写两遍。这里锁住可观测结果：注入正文只出现一次。
 */
const MARK = 'DEDUP_MARKER_0123456789'
const INJECT = `${MARK}\n常驻锚点正文第二行。`

const countMarkers = (sections) => sections
  .map((section) => String(section?.text || ''))
  .join('\n')
  .replace(/\r\n/g, '\n')
  .split(MARK)
  .length - 1

const CASES = [
  ['单个 persona 段', [
    { name: 'persona-prefix', text: 'PERSONA A', order: 10 },
  ]],
  ['两个 persona 段并存', [
    { name: 'persona-prefix', text: 'PERSONA A', order: 10 },
    { name: 'deployment:persona-prefix', text: 'PERSONA B', order: 11 },
  ]],
  ['persona 段已带 CRLF 副本', [
    { name: 'persona-prefix', text: INJECT.replace(/\r?\n/g, '\r\n'), order: 10 },
  ]],
  ['两个 persona 段都带副本', [
    { name: 'persona-prefix', text: INJECT, order: 10 },
    { name: 'deployment:persona-prefix', text: INJECT, order: 11 },
  ]],
]

for (const [label, sections] of CASES) {
  test(`rewritePromptAssembly 不重复注入：${label}`, () => {
    const out = rewritePromptAssembly({ sections }, INJECT)
    assert.ok(Array.isArray(out.sections), 'returns a sections array')
    assert.equal(countMarkers(out.sections), 1, '注入正文只出现一次')
  })
}

test('注入正文为空时不凭空造段', () => {
  const out = rewritePromptAssembly({ sections: [{ name: 'persona-prefix', text: 'PERSONA A', order: 10 }] }, '')
  assert.equal(countMarkers(out.sections), 0)
})

test('宿主保留段逐字不动：不剥离、不重排、不裁缩进', () => {
  const hostText = `  Example:\n    x =  1\n\n\n${INJECT}\n`
  const sections = [{ name: 'fixture-literal', text: hostText, order: 7, interpolate: false }]
  const out = rewritePromptAssembly({ sections }, INJECT)
  const kept = out.sections.find((section) => section.name === 'fixture-literal')
  assert.ok(kept, '保留段仍在 sections 里')
  assert.equal(kept.text, hostText, '保留段正文逐字未变')
})
