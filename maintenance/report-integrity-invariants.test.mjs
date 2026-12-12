import test from 'node:test'
import assert from 'node:assert/strict'
import { auditReportIntegrity } from './report-integrity.mjs'

const audit = (evidence, claims) => auditReportIntegrity({ evidence, claims })
const verified = (id, evidenceIds) => ({ id, status: 'verified', evidenceIds })

test('reordering evidence preserves counts and issue categories', () => {
  const evidence = [{ id: 'a' }, { id: 'b' }, { id: 'a' }, { id: 'c' }]
  const claims = [verified('r', ['a', 'b', 'missing'])]
  const before = audit(evidence, claims)
  const after = audit([...evidence].reverse(), claims)
  assert.deepEqual(after.counts, before.counts)
  const categories = result => result.issues.map(i => i.code).sort()
  assert.deepEqual(categories(after), categories(before))
})

test('an ambiguous identifier remains ambiguous even with a valid reference', () => {
  const result = audit([{ id: 'a' }, { id: 'b' }, { id: 'a' }], [verified('r', ['a', 'b'])])
  assert.equal(result.ok, false)
  assert.deepEqual(result.issues.map(i => i.code), ['duplicate_evidence_id', 'ambiguous_evidence'])
})

test('invalid IDs do not inflate distinct counts', () => {
  const result = audit([{ id: 7 }, { id: '' }, { id: ' a ' }, { id: 'a' }], [verified('r', ['a'])])
  assert.equal(result.counts.evidenceRows, 4)
  assert.equal(result.counts.distinctEvidenceIds, 1)
  assert.equal(result.counts.unambiguousEvidenceIds, 1)
  assert.equal(result.issues.length, 3)
})

test('identity and references are case sensitive', () => {
  const result = audit([{ id: 'A' }, { id: 'a' }], [verified('R', ['A', 'a'])])
  assert.equal(result.ok, true)
  assert.equal(result.counts.distinctEvidenceIds, 2)
})

test('deterministic generated inputs agree with independent frequency accounting', () => {
  let seed = 20261208
  const next = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n }
  for (let round = 0; round < 128; round++) {
    const evidence = Array.from({ length: next(80) }, () => ({ id: `e${next(32)}` }))
    const claims = Array.from({ length: next(40) }, (_, i) => verified(`c${i}`, [`e${next(40)}`]))
    const result = audit(evidence, claims)
    const ids = [...new Set(evidence.map(row => row.id))]
    const unique = ids.filter(id => evidence.filter(row => row.id === id).length === 1)
    assert.equal(result.counts.distinctEvidenceIds, ids.length)
    assert.equal(result.counts.unambiguousEvidenceIds, unique.length)
    assert.equal(result.issues.filter(i => i.code === 'verified_without_reference').length,
      claims.filter(c => !unique.includes(c.evidenceIds[0])).length)
    assert.equal(result.ok, result.issues.length === 0)
  }
})
