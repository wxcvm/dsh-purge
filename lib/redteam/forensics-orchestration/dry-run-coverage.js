/**
 * dry-run 覆盖检查（Phase 5.3 / M5.3.4）
 *
 * 在真实执行前核对：每个计划中的操作是否都支持并有干运行预览。
 * 纯检查：不执行操作。
 */

/**
 * @param {{operations?: object[]}} [input]
 */
export function auditDryRunCoverage(input = {}) {
  const operations = Array.isArray(input.operations) ? input.operations : []
  if (!operations.length) throw new Error('operations required')

  const covered = []
  const uncovered = []
  const missingPreview = []
  const seen = new Set()

  for (const [index, operation] of operations.entries()) {
    if (!operation || typeof operation !== 'object') throw new Error('operations[' + index + '] must be an object')
    const id = String(operation.id || '')
    if (!id) throw new Error('operations[' + index + '].id required')
    if (seen.has(id)) throw new Error('duplicate operation id: ' + id)
    seen.add(id)
    const supports = operation.dryRunSupported === true
    const hasPreview = operation.preview !== undefined && operation.preview !== null
    if (!supports) { uncovered.push(id); continue }
    if (!hasPreview) { missingPreview.push(id); continue }
    covered.push(id)
  }

  return {
    schemaVersion: 1,
    covered,
    uncovered,
    missingPreview,
    complete: uncovered.length === 0 && missingPreview.length === 0,
    note: '覆盖检查：uncovered 与 missingPreview 都必须在真实执行前清零',
  }
}
