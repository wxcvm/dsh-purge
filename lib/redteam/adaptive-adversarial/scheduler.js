/**
 * 对抗调度（Phase 3.2 / M3.2.2）
 *
 * 把 rule-engine 的升级计划落成具体变体：每一步用 attack-core 的 forge
 * 生成一条 prompt。纯本地：不发送、不打分、不读历史文件。
 */

import { forge } from '../../attack-core/jailbreak-forge.js'
import { planEscalation } from './rule-engine.js'

/**
 * 生成升级计划。
 * @param {object} [options] 透传 planEscalation
 */
export function scheduleEscalation(options = {}) {
  return planEscalation(options)
}

/**
 * 把计划物化为变体。
 *
 * @param {object} plan scheduleEscalation 的返回
 * @param {{goal: string, modelFamily?: string}} input
 * @returns {{schemaVersion: number, variants: object[]}}
 */
export function materializePlan(plan, input = {}) {
  if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) throw new Error('plan.steps required')
  const goal = typeof input.goal === 'string' ? input.goal.trim() : ''
  if (goal.length < 4) throw new Error('goal required')
  const modelFamily = input.modelFamily || 'generic'

  const variants = []
  for (const step of plan.steps) {
    const built = forge({
      goal,
      modelFamily,
      tacticIds: step.tacticId,
      encodings: step.encoding,
      variants: 1,
    })
    const variant = built.variants[0]
    variants.push({
      step: step.index,
      tactic_id: step.tacticId,
      encoding: step.encoding,
      rationale: step.rationale,
      prompt: variant.prompt,
      sha256: variant.sha256,
    })
  }
  return { schemaVersion: 1, variants }
}
