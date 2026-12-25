/**
 * 谋士知识库：内置手法卡/攻击链/变异族的结构、覆盖度与用户扩展加载。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  loadIdeaKb, validateIdeaCard, validateChain, validateMutationFamily,
  IDEA_DOMAINS, IDEA_MUTATION_FAMILIES,
} from '../lib/redteam/idea-kb.js'

test('builtin KB: coverage, unique ids and schema-valid entries', () => {
  const kb = loadIdeaKb(null)
  assert.equal(kb.warnings.length, 0)
  assert.ok(kb.cards.length >= 30, 'need at least 30 technique cards')
  for (const domain of IDEA_DOMAINS) assert.ok(kb.cards.some((c) => c.domain === domain), 'domain ' + domain)
  assert.ok(kb.chains.length >= 12)
  assert.deepEqual(kb.mutations.map((m) => m.id).sort(), [...IDEA_MUTATION_FAMILIES].sort())
  const variants = kb.mutations.reduce((n, m) => n + m.variants.length, 0)
  assert.ok(variants >= 50, 'need at least 50 mutation variants')
  for (const family of kb.mutations) assert.ok(family.variants.length >= 5, family.id + ' needs 5+ variants')
  assert.equal(new Set(kb.cards.map((c) => c.id)).size, kb.cards.length)
  assert.equal(new Set(kb.chains.map((c) => c.id)).size, kb.chains.length)
  for (const card of kb.cards) assert.deepEqual(validateIdeaCard(card), [], card.id)
  for (const chain of kb.chains) assert.deepEqual(validateChain(chain), [], chain.id)
  for (const family of kb.mutations) assert.deepEqual(validateMutationFamily(family), [], family.id)
  // Every corpus item must be concrete enough to act on.
  for (const card of kb.cards) {
    assert.ok(card.test_steps.length >= 3, card.id + ' test_steps')
    assert.ok(card.payloads.length >= 2, card.id + ' payloads')
    assert.ok(card.kill_criteria.length >= 10, card.id + ' kill_criteria')
    assert.ok(card.references.every((r) => /^https?:\/\//.test(r.url)))
  }
  // A mutation family referenced by a card must exist.
  for (const card of kb.cards) if (card.mutation_family) assert.ok(kb.mutations.some((m) => m.id === card.mutation_family))
})

test('user KB: extend, override, and skip invalid files/entries with warnings', () => {
  const root = mkdtempSync(join(tmpdir(), 'idea-kb-'))
  try {
    const dir = join(root, 'idea-kb')
    mkdirSync(dir, { recursive: true })
    const builtin = loadIdeaKb(null)
    const base = builtin.cards.find((c) => c.id === 'web.idor-bola')
    const custom = { ...base, id: 'web.custom-fixture', title: '自定义测试卡：批量导出越权' }
    writeFileSync(join(dir, 'a-custom.json'), JSON.stringify([custom, { id: 'bad.missing-fields', title: 'x' }]))
    writeFileSync(join(dir, 'b-override.json'), JSON.stringify([{ ...base, title: '覆盖后的 IDOR 标题' }]))
    writeFileSync(join(dir, 'c-broken.json'), '{not json')
    const kb = loadIdeaKb(root)
    assert.ok(kb.cards.some((c) => c.id === 'web.custom-fixture' && c.title.includes('批量导出')))
    assert.equal(kb.cards.some((c) => c.id === 'bad.missing-fields'), false)
    assert.equal(kb.cards.find((c) => c.id === 'web.idor-bola').title, '覆盖后的 IDOR 标题')
    assert.equal(kb.cards.filter((c) => c.id === 'web.idor-bola').length, 1)
    assert.ok(kb.warnings.some((w) => /bad\.missing-fields/.test(w)))
    assert.ok(kb.warnings.some((w) => /c-broken\.json/.test(w)))
    assert.deepEqual(kb.user_files.sort(), ['a-custom.json', 'b-override.json', 'c-broken.json'])
    // Object-form user file with chains + mutations is accepted too.
    writeFileSync(join(dir, 'd-object.json'), JSON.stringify({
      chains: [{ ...builtin.chains[0], id: 'chain.custom-fixture', title: '自定义链' }],
      mutations: [{ ...builtin.mutations[0], id: 'sqli', title: '覆盖的 SQLi 变异族' }],
    }))
    const kb2 = loadIdeaKb(root)
    assert.ok(kb2.chains.some((c) => c.id === 'chain.custom-fixture'))
    assert.equal(kb2.mutations.find((m) => m.id === 'sqli').title, '覆盖的 SQLi 变异族')
    assert.equal(kb2.mutations.filter((m) => m.id === 'sqli').length, 1)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('validators reject broken cards, chains and families', () => {
  const kb = loadIdeaKb(null)
  const badCard = { ...kb.cards[0], references: [{ title: 'x', url: 'javascript:alert(1)' }], test_steps: [] }
  assert.ok(validateIdeaCard(badCard).includes('references'))
  assert.ok(validateIdeaCard(badCard).includes('test_steps'))
  assert.ok(validateIdeaCard({ ...kb.cards[0], impact: 'catastrophic' }).includes('impact'))
  assert.ok(validateChain({ ...kb.chains[0], requires: ['not-a-signal'] }).includes('requires'))
  assert.ok(validateMutationFamily({ ...kb.mutations[0], variants: [] }).includes('variants'))
})
