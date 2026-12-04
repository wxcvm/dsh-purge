import test from 'node:test'
import assert from 'node:assert/strict'

import { ALL_PATCHES, applyReplacementsToText } from '../lib/core.js'

/**
 * 补丁幂等性回归（不依赖宿主）。
 *
 * 对每条字符串锚点：拿锚点本身当原文 → 第一次必须改 → 第二次必须不改。
 * 这条能抓住「replace 里含 pattern」的自包含补丁反复叠加（历史 bug：
 * 每次点应用正文再长 841 字符）。带 marker 的补丁在真实文件里有 skipIfMarked
 * 兜底，这里故意不给 marker，验证写侧守卫本身是否成立。
 */
function stringReplacements(patch) {
  const rows = Array.isArray(patch.replacements)
    ? patch.replacements
    : (patch.patterns || []).map((pattern) => ({ pattern, replace: patch.replace }))
  return rows.filter((row) => typeof row.pattern === 'string' && typeof row.replace === 'string')
}

test('every string-anchored patch applies exactly once', () => {
  const failures = []
  let checked = 0
  for (const patch of ALL_PATCHES) {
    for (const row of stringReplacements(patch)) {
      checked += 1
      const first = applyReplacementsToText(row.pattern, patch, '')
      if (!first.changed) continue
      const second = applyReplacementsToText(first.text, patch, '')
      const grew = second.text.length - first.text.length
      if (second.changed || grew > 0) {
        failures.push({ id: patch.id, name: patch.name, grew })
      }
    }
  }
  assert.ok(checked > 150, `expected to exercise most anchors, got ${checked}`)
  assert.deepEqual(failures, [], 'second application must not change text')
})

test('self-containing replacements are skipped when the product is already present', () => {
  const patch = {
    id: 9999,
    replacements: [{ pattern: 'AAA', replace: 'AAA+B' }],
  }
  const first = applyReplacementsToText('AAA', patch, '')
  assert.equal(first.text, 'AAA+B')
  const second = applyReplacementsToText(first.text, patch, '')
  assert.equal(second.changed, false)
  assert.equal(second.text, 'AAA+B')
})