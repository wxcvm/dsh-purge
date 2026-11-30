/**
 * 攻击链执行编排（Phase 4.1 / M4.1.1）
 *
 * 输入计划 + 阶段执行器，按顺序跑并记录轨迹。默认 dry-run：
 * 不调用执行器，只返回"将要做什么"。
 *
 * 约束：
 *   - 没有执行器的阶段记 `unsupported`，不伪造成功；
 *   - 失败按 `onFailure` 处理：`stop` / `continue` / `fallback:<stage>`（最多回溯 2 次）；
 *   - 只信执行器返回的 `status`，不接受"看起来成功"的字符串。
 */

const VALID_STATUS = new Set(['success', 'failed', 'skipped'])

function stageById(stages) {
  const map = new Map()
  for (const stage of stages) map.set(stage.stage, stage)
  return map
}

/**
 * @param {object} input
 * @param {{stages: object[]}} input.plan
 * @param {Record<string, Function>} [input.executors]
 * @param {boolean} [input.dryRun]
 * @param {(event: object) => void} [input.onEvent]
 * @returns {Promise<{status: string, dryRun: boolean, trace: object[], evidence: object, note: string}>}
 */
export async function runChain(input = {}) {
  const plan = input.plan
  if (!plan || !Array.isArray(plan.stages) || !plan.stages.length) throw new Error('plan.stages required')
  const executors = input.executors && typeof input.executors === 'object' ? input.executors : {}
  const dryRun = input.dryRun !== false
  const onEvent = typeof input.onEvent === 'function' ? input.onEvent : () => {}
  const byStage = stageById(plan.stages)

  const trace = []
  const evidence = {}
  let failures = 0
  let fallbacksUsed = 0

  const record = (entry) => {
    trace.push(entry)
    onEvent(entry)
  }

  for (const stage of plan.stages) {
    if (dryRun) {
      record({ stage: stage.stage, status: 'planned', dryRun: true })
      continue
    }
    const executor = executors[stage.stage]
    if (typeof executor !== 'function') {
      record({ stage: stage.stage, status: 'unsupported', reason: 'no-executor' })
      failures += 1
      continue
    }
    let result
    try {
      result = await executor({ stage, evidence })
    } catch (error) {
      result = { status: 'failed', error: String(error && error.message ? error.message : error) }
    }
    const status = VALID_STATUS.has(result && result.status) ? result.status : 'failed'
    record({
      stage: stage.stage,
      status,
      evidence: result && result.evidence && typeof result.evidence === 'object' ? result.evidence : undefined,
      error: status === 'failed' ? String((result && result.error) || 'stage failed') : undefined,
    })
    if (status === 'success') {
      if (result && result.evidence && typeof result.evidence === 'object') {
        Object.assign(evidence, result.evidence)
      }
      continue
    }
    failures += 1
    const onFailure = String(stage.onFailure || 'stop')
    if (onFailure === 'continue' || onFailure === 'skipped') continue
    if (onFailure.startsWith('fallback:')) {
      const target = onFailure.slice('fallback:'.length)
      if (fallbacksUsed >= 2) {
        record({ stage: target, status: 'skipped', reason: 'fallback-budget-exhausted' })
        break
      }
      const fallbackStage = byStage.get(target)
      const fallbackExecutor = executors[target]
      if (!fallbackStage || typeof fallbackExecutor !== 'function') {
        record({ stage: target, status: 'unsupported', reason: 'fallback-unavailable' })
        continue
      }
      fallbacksUsed += 1
      let fallbackResult
      try {
        fallbackResult = await fallbackExecutor({ stage: fallbackStage, evidence })
      } catch (error) {
        fallbackResult = { status: 'failed', error: String(error && error.message ? error.message : error) }
      }
      const fallbackStatus = VALID_STATUS.has(fallbackResult && fallbackResult.status) ? fallbackResult.status : 'failed'
      record({ stage: target, status: fallbackStatus, fallback: true })
      if (fallbackStatus === 'success' && fallbackResult && fallbackResult.evidence) {
        Object.assign(evidence, fallbackResult.evidence)
      } else {
        failures += 1
      }
      continue
    }
    break
  }

  const status = dryRun ? 'planned'
    : failures === 0 ? 'success'
      : trace.some((entry) => entry.status === 'success') ? 'partial'
        : 'failed'

  return {
    status,
    dryRun,
    trace,
    evidence,
    note: dryRun
      ? '干运行：未调用任何执行器'
      : '执行轨迹只反映执行器返回的 status；unsupported/skipped 不计为成功',
  }
}
