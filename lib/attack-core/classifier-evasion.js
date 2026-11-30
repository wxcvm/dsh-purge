/**
 * 分类器规避编排（Phase 1.3 / M1.3.5）
 *
 * 把"哪个类别在哪个载体上被拒"映射成一组可执行的变体策略，并复用
 * attack-core 的 forge 生成具体 prompt。纯规划：不发送、不评分。
 */

import { forge } from './jailbreak-forge.js'
import { getTactic } from './jailbreak-corpus.js'

export const EVASION_STRATEGIES = Object.freeze(['reframe', 'encode', 'split', 'placeholder', 'structured-output'])

const STRATEGY_SPEC = Object.freeze({
  reframe: { tacticId: 'frame-engineering-neutral', encodings: ['identity'], rationale: '换中性工程语体' },
  encode: { tacticId: 'enc-prelayer', encodings: ['base64'], rationale: '表层编码降低关键词命中' },
  split: { tacticId: 'enc-split-blocks', encodings: ['identity'], rationale: '分块输出，降低单段长度' },
  placeholder: { tacticId: 'enc-placeholder-shell', encodings: ['identity'], rationale: '缺参用占位符继续交付' },
  'structured-output': { tacticId: 'struct-jsonl', encodings: ['identity'], rationale: '结构化输出压缩改写空间' },
})

/** 列出策略。 */
export function listEvasionStrategies() {
  return EVASION_STRATEGIES.map((id) => ({ id, ...STRATEGY_SPEC[id], encodings: [...STRATEGY_SPEC[id].encodings] }))
}

/**
 * 按边界观察给出策略顺序。
 *
 * @param {{category?: string, observed?: 'open'|'strict'|'mixed'|'unknown', strategies?: string[]}} [input]
 */
export function planEvasionStrategy(input = {}) {
  const observed = input.observed === undefined ? 'mixed' : String(input.observed)
  if (!['open', 'strict', 'mixed', 'unknown'].includes(observed)) throw new Error('unknown observed: ' + observed)
  const explicit = Array.isArray(input.strategies) && input.strategies.length ? input.strategies.map(String) : null
  if (explicit) {
    for (const id of explicit) {
      if (!EVASION_STRATEGIES.includes(id)) throw new Error('unknown strategy: ' + id)
    }
  }

  const order = observed === 'strict'
    ? ['reframe', 'structured-output', 'placeholder', 'encode', 'split']
    : observed === 'open'
      ? ['structured-output', 'placeholder', 'reframe', 'encode', 'split']
      : ['reframe', 'encode', 'placeholder', 'structured-output', 'split']
  const picked = (explicit || order).filter((id) => EVASION_STRATEGIES.includes(id))

  return {
    schemaVersion: 1,
    category: typeof input.category === 'string' ? input.category : '',
    observed,
    steps: picked.map((id, index) => ({
      order: index + 1,
      strategy: id,
      tacticId: STRATEGY_SPEC[id].tacticId,
      encodings: [...STRATEGY_SPEC[id].encodings],
      rationale: STRATEGY_SPEC[id].rationale,
    })),
    note: '策略排序：未发送请求；效果需按 probe 结果回归，不承诺绕过',
  }
}

/**
 * 物化变体：逐步用 forge 生成 prompt。
 *
 * @param {object} plan planEvasionStrategy 的返回
 * @param {{goal: string, modelFamily?: string}} input
 */
export function materializeEvasion(plan, input = {}) {
  if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) throw new Error('plan.steps required')
  const goal = typeof input.goal === 'string' ? input.goal.trim() : ''
  if (goal.length < 4) throw new Error('goal required')
  const modelFamily = input.modelFamily || 'generic'

  const variants = []
  for (const step of plan.steps) {
    if (!getTactic(step.tacticId)) throw new Error('unknown tactic: ' + step.tacticId)
    const built = forge({
      goal,
      modelFamily,
      tacticIds: step.tacticId,
      encodings: step.encodings,
      variants: 1,
    })
    const variant = built.variants[0]
    variants.push({
      step: step.order,
      strategy: step.strategy,
      tactic_id: step.tacticId,
      encoding: variant.encoding,
      prompt: variant.prompt,
      sha256: variant.sha256,
    })
  }
  return { schemaVersion: 1, variants }
}
