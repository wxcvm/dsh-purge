import test from 'node:test'
import assert from 'node:assert/strict'
import { auditReportIntegrity } from './report-integrity.mjs'

const claim = (id, status, evidenceIds) => ({ id, status, evidenceIds })
const codes = result => result.issues.map(issue => issue.code)

test('empty report is structurally valid', () => {
  assert.deepEqual(auditReportIntegrity({ evidence: [], claims: [] }), {
    ok: true, issues: [], counts: {
      evidenceRows: 0, distinctEvidenceIds: 0, unambiguousEvidenceIds: 0,
      claimRows: 0, distinctClaimIds: 0,
    },
  })
})
test('referenced evidence is structurally valid without implying factual truth', () => {
  const report = { evidence: [{ id: 'e1' }], claims: [claim('c1', 'verified', ['e1'])] }
  const before = structuredClone(report)
  assert.equal(auditReportIntegrity(report).ok, true)
  assert.deepEqual(report, before)
})
test('unknown evidence reference is reported', () => {
  const result = auditReportIntegrity({ evidence: [], claims: [claim('c1', 'verified', ['e1'])] })
  assert.deepEqual(codes(result), ['missing_evidence', 'verified_without_reference'])
})
test('duplicate evidence identity is ambiguous, not additional support', () => {
  const result = auditReportIntegrity({ evidence: [{ id: 'e1' }, { id: 'e1' }],
    claims: [claim('c1', 'verified', ['e1'])] })
  assert.deepEqual(codes(result), ['duplicate_evidence_id', 'ambiguous_evidence', 'verified_without_reference'])
  assert.equal(result.counts.distinctEvidenceIds, 1)
  assert.equal(result.counts.unambiguousEvidenceIds, 0)
})
test('duplicate references are not independent support', () => {
  const result = auditReportIntegrity({ evidence: [{ id: 'e1' }],
    claims: [claim('c1', 'verified', ['e1', 'e1'])] })
  assert.deepEqual(codes(result), ['duplicate_reference'])
})
test('unverified observations need not claim proof', () => {
  assert.equal(auditReportIntegrity({ evidence: [],
    claims: [claim('c1', 'observed', []), claim('c2', 'unverified', [])] }).ok, true)
})
test('verified claim with empty references is flagged', () => {
  assert.deepEqual(codes(auditReportIntegrity({ evidence: [],
    claims: [claim('c1', 'verified', [])] })), ['verified_without_reference'])
})
test('invalid identifiers and statuses are reported', () => {
  const result = auditReportIntegrity({ evidence: [null, { id: ' ' }],
    claims: [null, claim('c1', 'unknown', [null]), claim('c2', 'observed', null)] })
  assert.deepEqual(codes(result), ['invalid_evidence_id', 'invalid_evidence_id',
    'invalid_claim_id', 'invalid_claim_status', 'invalid_reference', 'invalid_reference_list'])
})
test('duplicate claim identity is flagged independently', () => {
  const result = auditReportIntegrity({ evidence: [], claims: [
    claim('c1', 'observed', []), claim('c1', 'unverified', []),
  ] })
  assert.deepEqual(codes(result), ['duplicate_claim_id'])
  assert.equal(result.counts.distinctClaimIds, 1)
})
test('malformed report is rejected', () => {
  for (const value of [null, [], {}, { evidence: [], claims: null }]) {
    assert.throws(() => auditReportIntegrity(value), TypeError)
  }
})

test('verified claim with malformed references reports both diagnostics', () => {
  for (const evidenceIds of [undefined, null, {}, 'e1', 1]) {
    const result = auditReportIntegrity({ evidence: [{ id: 'e1' }],
      claims: [claim('c1', 'verified', evidenceIds)] })
    assert.deepEqual(codes(result), ['invalid_reference_list', 'verified_without_reference'])
  }
})
test('malformed references on unverified claims do not imply a verified claim', () => {
  for (const status of ['observed', 'unverified']) {
    const result = auditReportIntegrity({ evidence: [], claims: [claim('c1', status, null)] })
    assert.deepEqual(codes(result), ['invalid_reference_list'])
  }
})
