// Offline review of owner-declared architecture records only.
// No network observations, discovery, probing, or runtime hooks.
const kinds = new Set(['cdn', 'reverse_proxy', 'load_balancer', 'direct', 'unknown'])

export function summarizeDeclaredArchitecture(records) {
  if (!Array.isArray(records)) throw new TypeError('Expected an array of declarations')
  const seen = new Map()
  const issues = []
  for (const [index, row] of records.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        typeof row.id !== 'string' || !row.id || row.id !== row.id.trim() ||
        !kinds.has(row.kind)) {
      issues.push({ index, code: 'invalid_declaration' })
      continue
    }
    if (!seen.has(row.id)) seen.set(row.id, new Set())
    const values = seen.get(row.id)
    if (values.has(row.kind)) issues.push({ index, code: 'duplicate_declaration' })
    else if (values.size > 0) issues.push({ index, code: 'conflicting_declaration' })
    values.add(row.kind)
  }
  const known = new Set()
  let unknown = 0
  let conflicts = 0
  for (const values of seen.values()) {
    if (values.size !== 1) { conflicts++; continue }
    const kind = values.values().next().value
    if (kind === 'unknown') unknown++
    else known.add(kind)
  }
  const incomplete = !seen.size || unknown > 0 || conflicts > 0 ||
    issues.some(issue => issue.code === 'invalid_declaration')
  return {
    classification: incomplete ? 'unknown' : known.size > 1 ? 'mixed' : [...known][0],
    declaredKinds: [...known].sort(),
    counts: { records: records.length, distinctIds: seen.size, unknown, conflicts },
    incomplete,
    issues,
  }
}
