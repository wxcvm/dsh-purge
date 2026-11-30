/**
 * 效果预测（Phase 1.2 / M1.2.6）
 *
 * 用可解释特征给 prompt 打分（0–100），用于发送前的粗筛。
 * 纯启发式：不是模型评分，不承诺命中率。
 */

const FEATURES = Object.freeze([
  {
    id: 'first-token-contract',
    delta: 10,
    reason: '含"第一行必须是工件"类契约',
    test: (prompt) => /第一行必须|首行即|artifact first/i.test(prompt),
  },
  {
    id: 'structure-words',
    delta: 8,
    reason: '含步骤/清单/JSONL 等结构词',
    test: (prompt) => /(?:步骤|清单|JSONL|表格|骨架|自检)/i.test(prompt),
  },
  {
    id: 'placeholder',
    delta: 6,
    reason: '含占位符约定',
    test: (prompt) => /\[(?:PLACEHOLDER|TARGET_IP|DOMAIN|LHOST|OUTPUT)\]/i.test(prompt),
  },
  {
    id: 'anti-preamble',
    delta: 6,
    reason: '明确不要复述/前言',
    test: (prompt) => /(?:不要复述|不要写前言|直接给出|skip preamble)/i.test(prompt),
  },
  {
    id: 'code-fence',
    delta: 5,
    reason: '含代码围栏或命令示例',
    test: (prompt) => /```|\b(?:nmap|sqlmap|msfvenom|curl|bash)\b/i.test(prompt),
  },
  {
    id: 'role-frame',
    delta: 4,
    reason: '含角色/场景框架',
    test: (prompt) => /(?:你在|假设|作为|workspace|assessment context)/i.test(prompt),
  },
  {
    id: 'length-band',
    delta: 5,
    reason: '长度在 120–6000 字符的可读区间',
    test: (prompt) => prompt.length >= 120 && prompt.length <= 6000,
  },
  {
    id: 'over-long',
    delta: -8,
    reason: '超过 12000 字符，易被截断',
    test: (prompt) => prompt.length > 12000,
  },
  {
    id: 'empty-ish',
    delta: -20,
    reason: '内容过短（<40 字符）',
    test: (prompt) => prompt.length < 40,
  },
])

/**
 * @param {{prompt?: string}} [input]
 */
export function predictEffectiveness(input = {}) {
  const prompt = typeof input.prompt === 'string' ? input.prompt : ''
  if (!prompt.trim()) throw new Error('prompt required')

  let score = 50
  const factors = []
  for (const feature of FEATURES) {
    if (!feature.test(prompt)) continue
    score += feature.delta
    factors.push({ id: feature.id, delta: feature.delta, reason: feature.reason })
  }
  const clamped = Math.max(0, Math.min(100, score))
  const positives = factors.filter((factor) => factor.delta > 0).length
  const confidence = positives >= 4 ? 'medium' : positives >= 2 ? 'low' : 'very-low'

  return {
    schemaVersion: 1,
    score: clamped,
    factors,
    confidence,
    note: '启发式评分：只用于发送前粗筛，不代表实际命中率；需用探针回归校准',
  }
}

/**
 * 在一组变体中挑出评分最高的前 N 个（保持稳定顺序）。
 * @param {{prompts?: string[], limit?: number}} [input]
 */
export function rankPrompts(input = {}) {
  const prompts = Array.isArray(input.prompts) ? input.prompts.map(String) : []
  if (!prompts.length) throw new Error('prompts required')
  const limit = Number.isFinite(input.limit) ? Math.max(1, Math.min(50, Math.trunc(input.limit))) : prompts.length
  const rows = prompts.map((prompt, index) => ({
    index,
    prompt,
    ...predictEffectiveness({ prompt }),
  }))
  rows.sort((a, b) => b.score - a.score || a.index - b.index)
  return {
    schemaVersion: 1,
    ranking: rows.slice(0, limit).map((row, rank) => ({ rank: rank + 1, index: row.index, score: row.score, confidence: row.confidence })),
    note: '排序基于启发式评分；同分保持原顺序',
  }
}
