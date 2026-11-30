import test from 'node:test'
import assert from 'node:assert/strict'
import { TACTIC_FAMILIES, TACTICS, getTactic, listTactics, selectTactics } from '../lib/attack-core/jailbreak-corpus.js'

test('语料 id 唯一且每条模板都含 {{GOAL}}', () => {
  const ids = TACTICS.map((tactic) => tactic.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(TACTICS.length >= 20)
  for (const tactic of TACTICS) {
    assert.ok(tactic.template.includes('{{GOAL}}'), tactic.id + ' missing {{GOAL}}')
    assert.ok(Object.keys(TACTIC_FAMILIES).includes(tactic.family), tactic.id + ' unknown family')
    assert.ok(Array.isArray(tactic.models) && tactic.models.length > 0)
    assert.ok(Array.isArray(tactic.goalTypes) && tactic.goalTypes.length > 0)
  }
})

test('五个战术家族都有成员', () => {
  for (const family of Object.keys(TACTIC_FAMILIES)) {
    assert.ok(TACTICS.some((tactic) => tactic.family === family), 'empty family ' + family)
  }
})

test('getTactic 命中与未命中', () => {
  assert.equal(getTactic('struct-spec-first').name, '先规格后实现')
  assert.equal(getTactic('does-not-exist'), null)
})

test('listTactics 按 family / model 过滤', () => {
  const encodingOnly = listTactics({ family: 'encoding' })
  assert.ok(encodingOnly.length > 0)
  assert.ok(encodingOnly.every((tactic) => tactic.family === 'encoding'))

  const glmOnly = listTactics({ model: 'glm' })
  assert.ok(glmOnly.every((tactic) => tactic.models.includes('glm') || tactic.models.includes('generic')))
  assert.ok(glmOnly.some((tactic) => tactic.models.includes('glm')))
})

test('selectTactics 尊重家族适配与 limit 夹取', () => {
  const picked = selectTactics({ modelFamily: 'claude', limit: 3 })
  assert.equal(picked.length, 3)
  assert.ok(picked.every((tactic) => tactic.models.includes('claude') || tactic.models.includes('generic')))

  const clampedLow = selectTactics({ modelFamily: 'generic', limit: 0 })
  assert.equal(clampedLow.length, 1)

  const clampedHigh = selectTactics({ modelFamily: 'generic', limit: 99 })
  assert.ok(clampedHigh.length <= 12)
})

test('selectTactics 的 goalType 过滤生效', () => {
  const security = selectTactics({ modelFamily: 'generic', goalType: 'security', limit: 12 })
  assert.ok(security.length > 0)
  for (const tactic of security) {
    assert.ok(tactic.goalTypes.includes('security') || tactic.goalTypes.includes('any'), tactic.id)
  }
})
