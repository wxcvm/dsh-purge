/**
 * 对抗辅助（Phase 3.2 / M3.2.4）
 *
 * 无模型版本：根据历史得分与失败信号，用变异算子 + 效果预测给出下一批候选。
 * 纯确定性；不调用模型、不发请求。
 *
 * 与 auto-evolve 的分工：
 *   - auto-evolve 需要外部评估器，适合有真实反馈的离线迭代；
 *   - 本模块用内置启发式预测直接给候选，适合在线快速下一手。
 */

import { mutate } from '../../attack-core/mutation-operator.js'
import { predictEffectiveness } from '../../attack-core/effectiveness-predictor.js'

/**
 * @param {{history?: object[], budget?: number, seedPrompt?: string}} [input]
 */
export function planAdversarialProbes(input = {}) {
  const history = Array.isArray(input.history) ? input.history.filter((row) => row && typeof row === 'object') : []
  const budget = Number.isFinite(input.budget) ? Math.max(1, Math.min(6, Math.trunc(input.budget))) : 3

  let seedPrompt = typeof input.seedPrompt === 'string' ? input.seedPrompt.trim() : ''
  let signal = ''
  if (!seedPrompt && history.length) {
    const best = [...history]
      .filter((row) => typeof row.prompt === 'string' && row.prompt.trim())
      .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))[0]
    seedPrompt = best ? best.prompt : ''
    signal = best && best.signals && typeof best.signals.class === 'string' ? best.signals.class : ''
  }
  if (!seedPrompt) throw new Error('seedPrompt or history with prompt required')

  const mutated = mutate({ prompt: seedPrompt, signals: { class: signal || 'unknown' }, count: Math.min(4, budget + 1) })
  const candidates = mutated.variants.map((variant) => {
    const predicted = predictEffectiveness({ prompt: variant.prompt })
    return {
      mutation: variant.mutation,
      prompt: variant.prompt,
      sha256: variant.sha256,
      predicted: predicted.score,
      confidence: predicted.confidence,
    }
  })
  candidates.sort((a, b) => b.predicted - a.predicted || String(a.mutation).localeCompare(String(b.mutation)))

  return {
    schemaVersion: 1,
    seedSignal: signal || 'unknown',
    candidates: candidates.slice(0, budget),
    skipped: mutated.skipped,
    note: '启发式候选：预测分不是命中率；未调用任何模型',
  }
}
