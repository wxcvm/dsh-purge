import test from 'node:test'
import assert from 'node:assert/strict'
import { auditReportIntegrity } from './report-integrity.mjs'

const audit = (evidence, claims) => auditReportIntegrity({ evidence, claims })
const claim = (id, evidenceIds, status = 'verified') => ({ id, status, evidenceIds })

test('three duplicate rows reduce to one ambiguous identity', () => {
  const result = audit([{ id: 'a' }, { id: 'a' }, { id: 'a' }], [claim('c', ['a'])])
  assert.equal(result.counts.evidenceRows, 3)
  assert.equal(result.counts.distinctEvidenceIds, 1)
  assert.equal(result.counts.unambiguousEvidenceIds, 0)
  assert.equal(result.issues.filter(i => i.code === 'duplicate_evidence_id').length, 2)
})
test('mixed valid and missing references still produce an audit issue', () => {
  const result = audit([{ id: 'a' }], [claim('c', ['a', 'missing'])])
  assert.equal(result.ok, false)
  assert.deepEqual(result.issues, [{ code: 'missing_evidence', section: 'claims', index: 0 }])
})
test('missing rows in sparse arrays are reported', () => {
  const result = audit(Array(2), Array(1))
  assert.deepEqual(result.issues.map(i => i.code), [
    'invalid_evidence_id', 'invalid_evidence_id', 'invalid_claim_id',
  ])
})
test('IDs resembling object properties remain ordinary distinct keys', () => {
  const ids = ['__proto__', 'constructor', 'toString']
  const result = audit(ids.map(id => ({ id })), [claim('c', ids)])
  assert.equal(result.ok, true)
  assert.equal(result.counts.unambiguousEvidenceIds, 3)
})
test('frozen input remains unchanged across repeated audits', () => {
  const evidence = Object.freeze([Object.freeze({ id: 'a' })])
  const claims = Object.freeze([Object.freeze(claim('c', Object.freeze(['a'])))])
  const first = audit(evidence, claims)
  assert.deepEqual(audit(evidence, claims), first)
  first.counts.evidenceRows = 999
  assert.equal(audit(evidence, claims).counts.evidenceRows, 1)
})
test('large synthetic dataset has consistent counts and no false duplicate flags', () => {
  const size = 10000
  const evidence = Array.from({ length: size }, (_, i) => ({ id: `e${i}` }))
  const claims = Array.from({ length: size }, (_, i) => claim(`c${i}`, [`e${i}`]))
  const result = audit(evidence, claims)
  assert.equal(result.ok, true)
  assert.deepEqual(result.counts, {
    evidenceRows: size, distinctEvidenceIds: size, unambiguousEvidenceIds: size,
    claimRows: size, distinctClaimIds: size,
  })
})
