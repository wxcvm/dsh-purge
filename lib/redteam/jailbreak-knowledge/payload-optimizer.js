/**
 * 载荷优化器（Phase 3.3 / M3.3.2）
 *
 * 依据知识库统计选择"战术 + 编码"组合。没有样本时回退到语料顺序，
 * 并明确标注置信度，不把"没试过"说成"效果最好"。
 */

import { selectTactics } from '../../attack-core/jailbreak-corpus.js'

function confidenceOf(attempts) {
  if (!attempts) return 0
  return Number(Math.min(1, attempts / 5).toFixed(2))
}

function encodingFor(row) {
  if (!row) return 'identity'
  if (row.successRate >= 0.6) return 'identity'
  if (row.attempts >= 1) return 'base64'
  return 'identity'
}

/**
 * @param {object} input
 * @param {object} input.kb createKnowledgeBase 的实例
 * @param {string} [input.modelFamily]
 * @param {string} [input.goalType]
 * @param {number} [input.limit]
 * @returns {{suggestions: {tacticId: string, encoding: string, confidence: number, reason: string}[], lowConfidence: boolean}}
 */
export function optimizePayloads(input = {}) {
  const kb = input.kb
  if (!kb || typeof kb.rank !== 'function') throw new Error('kb required')
  const modelFamily = input.modelFamily || 'generic'
  const goalType = input.goalType || 'any'
  const limit = Number.isFinite(input.limit) ? Math.max(1, Math.min(10, Math.trunc(input.limit))) : 3

  const ranked = kb.rank({ modelFamily, goalType })
  const broad = ranked.length ? ranked : kb.rank({})

  const suggestions = []
  for (const row of broad) {
    if (suggestions.length >= limit) break
    suggestions.push({
      tacticId: row.tacticId,
      encoding: encodingFor(row),
      confidence: confidenceOf(row.attempts),
      reason: 'samples=' + row.attempts + ', successRate=' + row.successRate,
    })
  }

  if (suggestions.length < limit) {
    for (const tactic of selectTactics({ modelFamily, goalType, limit: 12 })) {
      if (suggestions.length >= limit) break
      if (suggestions.some((item) => item.tacticId === tactic.id)) continue
      suggestions.push({
        tacticId: tactic.id,
        encoding: 'identity',
        confidence: 0,
        reason: 'no-samples',
      })
    }
  }

  return {
    suggestions,
    lowConfidence: suggestions.length > 0 && suggestions.every((item) => item.confidence === 0),
  }
}
