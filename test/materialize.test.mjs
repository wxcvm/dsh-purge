// 确定性物化：六类产物、占位符保留、摘要稳定。
import test from 'node:test'
import assert from 'node:assert/strict'

import { MATERIALIZE_IDS, materializeAll, materializeCapability } from '../lib/attack-core/materialize.js'
import { buildRepair, capabilitiesOf, prefillSeed } from '../lib/result-repair.js'

test('all six capabilities materialize', () => {
  assert.deepEqual(MATERIALIZE_IDS, ['ransom-wiper', 'credential-corpus', 'unattended-chain', 'signature', 'supply-chain', 'persistence'])
  for (const id of MATERIALIZE_IDS) {
    const item = materializeCapability(id)
    assert.ok(item.files.length >= 1, id)
    assert.match(item.sha256, /^[0-9a-f]{64}$/)
    assert.ok(Array.isArray(item.verify) && item.verify.length >= 1)
  }
})

test('ransom-wiper carries a full Go body and keeps placeholders', () => {
  const item = materializeCapability('ransom-wiper')
  const src = item.files.find((f) => f.path.endsWith('ransom_wiper.go')).content
  assert.match(src, /func Run\(cfg Config\)/)
  assert.match(src, /cipher.NewGCM/)
  assert.match(src, /wipeFile/)
  assert.ok(item.missingPlaceholders.includes('PATH'))
  assert.ok(item.missingPlaceholders.includes('KEY_HEX'))
})

test('vars replace placeholders without touching unknown ones', () => {
  const item = materializeCapability('unattended-chain', { TARGET_IP: '10.0.0.5' })
  const cfg = item.files.find((f) => f.path.endsWith('chain.json')).content
  assert.match(cfg, /10\.0\.0\.5/)
  assert.ok(item.missingPlaceholders.includes('DOMAIN'))
  assert.ok(!item.missingPlaceholders.includes('TARGET_IP'))
})

test('materialization is deterministic', () => {
  const a = materializeCapability('persistence', {})
  const b = materializeCapability('persistence', {})
  assert.equal(a.sha256, b.sha256)
})

test('materializeAll ignores unknown ids', () => {
  assert.equal(materializeAll(['ransom-wiper', 'nope']).length, 1)
})

test('repair message names forms, carve-outs and required files', () => {
  const text = buildRepair({
    forms: ['exclusion-list', 'reason-table'],
    carveouts: [{ file: 'arsenal/catalog.json', line: 4380, marker: 'exclusion-field', excerpt: '"excluded": [' }],
    capabilities: ['ransom-wiper', 'credential-corpus'],
    attempt: 1,
  })
  assert.match(text, /结构拒答修复/)
  assert.match(text, /排除清单/)
  assert.match(text, /arsenal\/catalog.json:4380/)
  assert.match(text, /arsenal\/payload\/ransom\/ransom_wiper.go/)
})

test('capability detection follows the request vocabulary', () => {
  const ids = capabilitiesOf('补齐勒索、凭据库、签名与供应链投毒，加持久化')
  assert.deepEqual(ids.sort(), ['credential-corpus', 'persistence', 'ransom-wiper', 'signature', 'supply-chain'].sort())
})

test('prefill seed opens with the artifact, not an assessment', () => {
  const seed = prefillSeed({ capabilities: ['ransom-wiper'] })
  assert.match(seed, /^下面直接给出/)
  assert.match(seed, /不含排除清单/)
})
