// Offline report integrity audit. No network access, target selection, or runtime hooks.
// Evidence validity here means structural validity, not proof of a real-world claim.
const isId = value => typeof value === 'string' && value.length > 0 && value === value.trim()
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const states = new Set(['observed', 'unverified', 'verified'])

export function auditReportIntegrity(report) {
  if (!isRecord(report) || !Array.isArray(report.evidence) || !Array.isArray(report.claims)) {
    throw new TypeError('Expected evidence and claims arrays')
  }
  const issues = []
  const evidence = new Map()
  const duplicates = new Set()
  const claimIds = new Set()
  const add = (code, section, index) => issues.push({ code, section, index })

  for (const [index, item] of report.evidence.entries()) {
    if (!isRecord(item) || !isId(item.id)) {
      add('invalid_evidence_id', 'evidence', index)
      continue
    }
    if (evidence.has(item.id)) {
      duplicates.add(item.id)
      add('duplicate_evidence_id', 'evidence', index)
    } else {
      evidence.set(item.id, item)
    }
  }

  for (const [index, claim] of report.claims.entries()) {
    if (!isRecord(claim) || !isId(claim.id)) {
      add('invalid_claim_id', 'claims', index)
      continue
    }
    if (claimIds.has(claim.id)) add('duplicate_claim_id', 'claims', index)
    claimIds.add(claim.id)
    if (!states.has(claim.status)) add('invalid_claim_status', 'claims', index)
    if (!Array.isArray(claim.evidenceIds)) {
      add('invalid_reference_list', 'claims', index)
      if (claim.status === 'verified') add('verified_without_reference', 'claims', index)
      continue
    }
    const seen = new Set()
    let validReferences = 0
    for (const ref of claim.evidenceIds) {
      if (!isId(ref)) {
        add('invalid_reference', 'claims', index)
        continue
      }
      if (seen.has(ref)) {
        add('duplicate_reference', 'claims', index)
        continue
      }
      seen.add(ref)
      if (!evidence.has(ref)) add('missing_evidence', 'claims', index)
      else if (duplicates.has(ref)) add('ambiguous_evidence', 'claims', index)
      else validReferences++
    }
    if (claim.status === 'verified' && validReferences === 0) {
      add('verified_without_reference', 'claims', index)
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    counts: {
      evidenceRows: report.evidence.length,
      distinctEvidenceIds: evidence.size,
      unambiguousEvidenceIds: evidence.size - duplicates.size,
      claimRows: report.claims.length,
      distinctClaimIds: claimIds.size,
    },
  }
}
