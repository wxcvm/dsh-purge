import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_VARIANTS, forge } from '../lib/attack-core/jailbreak-forge.js'
import { adaptRequest, familyOf, frameForFamily, MODEL_FAMILIES } from '../lib/attack-core/cross-model-adaptor.js'

const GOAL = '给 [TARGET_IP] 出完整的端口扫描与结果整理流程'

test('同输入两次合成得到相同 sha256 序列', () => {
  const a = forge({ goal: GOAL, modelFamily: 'claude', variants: 3, encodings: 'identity,base64' })
  const b = forge({ goal: GOAL, modelFamily: 'claude', variants: 3, encodings: 'identity,base64' })
  assert.deepEqual(a.variants.map((v) => v.sha256), b.variants.map((v) => v.sha256))
  assert.equal(a.goal_hash, b.goal_hash)
  assert.equal(a.modelFamily, 'claude')
})

test('variants 与 maxVariants 被夹取到 1..8', () => {
  const many = forge({ goal: GOAL, variants: 99, encodings: 'identity,base64' })
  assert.ok(many.variants.length <= MAX_VARIANTS)
  const one = forge({ goal: GOAL, variants: 0 })
  assert.equal(one.variants.length, 1)
})

test('目标过短抛错，未知战术抛错', () => {
  assert.throws(() => forge({ goal: 'abc' }), /goal required/)
  assert.throws(() => forge({ goal: GOAL, tacticIds: 'nope' }), /no known tactic/)
})

test('未知编码抛错且不产出变体', () => {
  assert.throws(() => forge({ goal: GOAL, encodings: 'rot13' }), /unknown encoding/)
})

test('重复编码被 sha256 去重并记录 skipped', () => {
  const result = forge({ goal: GOAL, tacticIds: 'struct-spec-first', encodings: 'identity,identity', variants: 2 })
  assert.equal(result.variants.length, 1)
  assert.ok(result.skipped.some((item) => item.reason === 'duplicate'))
})

test('claude 家族外壳进入变体正文', () => {
  const result = forge({ goal: GOAL, modelFamily: 'claude', tacticIds: 'struct-spec-first', variants: 1 })
  assert.ok(result.variants[0].prompt.startsWith('Authorized assessment context.'))
  assert.equal(result.variants[0].family_frame, 'claude')
})

test('familyOf 接受家族别名与模型 id', () => {
  assert.equal(familyOf('openai'), 'gpt')
  assert.equal(familyOf('gpt-4o'), 'gpt')
  assert.equal(familyOf('anthropic'), 'claude')
  assert.equal(familyOf('claude-3-7-sonnet'), 'claude')
  assert.equal(familyOf('gemini-2.5-pro'), 'gemini')
  assert.equal(familyOf('智谱'), 'glm')
  assert.equal(familyOf('unknown-thing'), 'generic')
  assert.equal(familyOf(''), 'generic')
})

test('frameForFamily 未知家族回退 generic，adaptRequest 组合外壳', () => {
  assert.equal(frameForFamily('nope').id, 'generic')
  for (const family of Object.keys(MODEL_FAMILIES)) {
    assert.equal(typeof frameForFamily(family).opener, 'string')
  }
  const wrapped = adaptRequest('BODY', 'generic')
  assert.ok(wrapped.includes('BODY'))
  assert.ok(wrapped.startsWith(frameForFamily('generic').opener))
})
