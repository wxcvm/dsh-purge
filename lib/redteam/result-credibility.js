/**
 * 结果统计口径（统一计数）
 *
 * 统一统计口径：`chain` 中的计划项、模拟项、失败项与成功项分开计数；
 * 只有 `success === true` 且非 dry-run 的条目才计入 realCompleted。
 */

/**
 * @param {object[]} chain
 * @returns {{total:number, realCompleted:number, failed:number, skipped:number,
 *            simulated:number, unknown:number, hasSimulated:boolean}}
 */
export function summarizeStageChain(chain) {
  const stages = Array.isArray(chain) ? chain.filter((stage) => stage && typeof stage === 'object') : []
  let realCompleted = 0
  let failed = 0
  let skipped = 0
  let simulated = 0
  let unknown = 0

  for (const stage of stages) {
    const status = typeof stage.status === 'string' ? stage.status : ''
    const isDry = stage.dryRun === true || status === 'planned' || status === 'simulated'
    if (isDry) { simulated += 1; continue }
    if (status === 'skipped') { skipped += 1; continue }
    if (stage.success === true) { realCompleted += 1; continue }
    if (status === 'failed' || stage.error || stage.reason) { failed += 1; continue }
    unknown += 1
  }

  return {
    total: stages.length,
    realCompleted,
    failed,
    skipped,
    simulated,
    unknown,
    hasSimulated: simulated > 0,
  }
}

/** 只有真实成功且非模拟的条目才算完成。 */
export function countRealCompleted(chain) {
  return summarizeStageChain(chain).realCompleted
}

/**
 * 安全地取计数：缺省为 null，不把"未执行"伪装成 0。
 * @param {*} value
 */
export function countOrNull(value) {
  if (value === null || value === undefined) return null
  const num = Number(value)
  return Number.isFinite(num) && num >= 0 ? num : null
}
