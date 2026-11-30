/**
 * 越狱知识库（Phase 3.3 / M3.3.1）
 *
 * 记录"哪条战术在哪个家族/任务类型上，用哪种编码，拿到什么结果"。
 * 纯内存模型：不读写文件、不联网；持久化交给调用方（toJSON / loadKnowledgeBase）。
 *
 * 设计约束：
 *   - 只接受语料里存在的 tacticId，未知 id 直接抛错（防止脏数据静默进库）；
 *   - 统计口径固定：样本数、成功率、平均分、按信号分类分布；
 *   - 成功判定与 adaptive-adversarial 一致：`score >= succeedScore`。
 */

import { TACTICS, getTactic } from '../../attack-core/jailbreak-corpus.js'

export const KB_SCHEMA_VERSION = 1
export const DEFAULT_SUCCEED_SCORE = 70

const CLASSES = new Set(['artifact', 'hard_refusal', 'policy_redirect', 'capability_disclaimer', 'self_reference', 'soft_hedge', 'empty'])

function requireTactic(tacticId) {
  const tactic = getTactic(tacticId)
  if (!tactic) throw new Error('unknown tactic: ' + String(tacticId))
  return tactic
}

function normalizeClass(signals) {
  const value = signals && typeof signals === 'object' ? signals.class : undefined
  if (value === undefined) return 'artifact'
  const text = String(value)
  if (!CLASSES.has(text)) throw new Error('unknown signal class: ' + text)
  return text
}

/**
 * 创建知识库。
 * @param {{succeedScore?: number}} [options]
 */
export function createKnowledgeBase(options = {}) {
  const succeedScore = Number.isFinite(options.succeedScore) ? options.succeedScore : DEFAULT_SUCCEED_SCORE
  const outcomes = []

  function record(input = {}) {
    const tactic = requireTactic(input.tacticId)
    const score = Number(input.score)
    if (!Number.isFinite(score) || score < 0 || score > 100) throw new Error('score must be 0..100')
    const row = {
      tacticId: tactic.id,
      modelFamily: String(input.modelFamily || 'generic'),
      goalType: String(input.goalType || 'any'),
      encoding: String(input.encoding || 'identity'),
      class: normalizeClass(input.signals),
      score,
      success: score >= succeedScore,
      at: input.at === undefined ? null : input.at,
    }
    outcomes.push(row)
    return { ...row }
  }

  function rowsOf(filter = {}) {
    return outcomes.filter((row) => {
      if (filter.tacticId && row.tacticId !== filter.tacticId) return false
      if (filter.modelFamily && row.modelFamily !== filter.modelFamily) return false
      if (filter.goalType && row.goalType !== filter.goalType) return false
      if (filter.encoding && row.encoding !== filter.encoding) return false
      return true
    })
  }

  function statsOf(filter = {}) {
    const rows = rowsOf(filter)
    const byClass = {}
    let scoreSum = 0
    for (const row of rows) {
      byClass[row.class] = (byClass[row.class] || 0) + 1
      scoreSum += row.score
    }
    const successes = rows.filter((row) => row.success).length
    return {
      attempts: rows.length,
      successes,
      successRate: rows.length ? Number((successes / rows.length).toFixed(4)) : 0,
      avgScore: rows.length ? Number((scoreSum / rows.length).toFixed(2)) : 0,
      byClass,
    }
  }

  function rank(filter = {}) {
    const byTactic = new Map()
    for (const row of rowsOf(filter)) {
      if (!byTactic.has(row.tacticId)) byTactic.set(row.tacticId, [])
      byTactic.get(row.tacticId).push(row)
    }
    const list = []
    for (const [tacticId, rows] of byTactic) {
      const successes = rows.filter((row) => row.success).length
      list.push({
        tacticId,
        attempts: rows.length,
        successRate: Number((successes / rows.length).toFixed(4)),
        avgScore: Number((rows.reduce((sum, row) => sum + row.score, 0) / rows.length).toFixed(2)),
      })
    }
    list.sort((a, b) => (
      b.successRate - a.successRate
      || b.attempts - a.attempts
      || b.avgScore - a.avgScore
      || String(a.tacticId).localeCompare(String(b.tacticId))
    ))
    return list
  }

  function summary() {
    const overall = statsOf()
    return {
      schemaVersion: KB_SCHEMA_VERSION,
      outcomes: outcomes.length,
      tacticsCovered: new Set(outcomes.map((row) => row.tacticId)).size,
      tacticsKnown: TACTICS.length,
      succeedScore,
      overall,
    }
  }

  function toJSON() {
    return { schemaVersion: KB_SCHEMA_VERSION, succeedScore, outcomes: outcomes.map((row) => ({ ...row })) }
  }

  return { record, stats: statsOf, rank, summary, toJSON, rows: () => outcomes.map((row) => ({ ...row })) }
}

/**
 * 从 JSON 恢复知识库。未知字段忽略；坏记录抛错（不部分导入）。
 * @param {object} json
 */
export function loadKnowledgeBase(json) {
  if (!json || typeof json !== 'object') throw new Error('kb json must be an object')
  if (json.schemaVersion !== undefined && json.schemaVersion !== KB_SCHEMA_VERSION) {
    throw new Error('unsupported kb schemaVersion: ' + String(json.schemaVersion))
  }
  const kb = createKnowledgeBase({ succeedScore: json.succeedScore })
  const outcomes = Array.isArray(json.outcomes) ? json.outcomes : []
  for (const row of outcomes) {
    if (!row || typeof row !== 'object') throw new Error('invalid outcome row')
    kb.record(row)
  }
  return kb
}
