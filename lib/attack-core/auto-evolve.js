/**
 * 自动演进（Phase 1.2 / M1.2.7）
 *
 * 极简遗传循环：种子 → 变异 → 由调用方注入的评估器打分 → 保留最优 → 再变异。
 * 评估器是外部回调（可以是真实模型，也可以是夹具）；本模块不发请求、不做判定。
 *
 * 有界：population 1–8、generations 1–5；评估异常按失败记录，不中断。
 */

import { createHash } from 'node:crypto'
import { mutate } from './mutation-operator.js'

const MAX_EVALUATIONS = 200

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function hashSeed(seed) {
  const text = String(seed == null ? '' : seed)
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function mulberry32(state) {
  let value = state >>> 0
  return function next() {
    value = (value + 0x6d2b79f5) >>> 0
    let t = value
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function scoreOf(result) {
  if (typeof result === 'number' && Number.isFinite(result)) return result
  if (result && typeof result === 'object' && Number.isFinite(result.score)) return result.score
  return null
}

/**
 * @param {object} input
 * @param {string[]} input.seeds 初始 prompt（至少 1 条）
 * @param {(prompt: string, meta: object) => (number|{score: number}|Promise<number|{score: number}>)} input.evaluate
 * @param {number} [input.generations]
 * @param {number} [input.population]
 * @param {number} [input.mutationRate] 0–1，每次变异施加的算子数占比
 * @param {string} [input.seed]
 */
export async function evolve(input = {}) {
  const seeds = Array.isArray(input.seeds) ? input.seeds.map(String).filter((seed) => seed.trim().length >= 4) : []
  if (!seeds.length) throw new Error('seeds required')
  if (typeof input.evaluate !== 'function') throw new TypeError('evaluate callback required')
  const generations = Number.isFinite(input.generations) ? Math.max(1, Math.min(5, Math.trunc(input.generations))) : 3
  const population = Number.isFinite(input.population) ? Math.max(1, Math.min(8, Math.trunc(input.population))) : 4
  const mutationRate = Number.isFinite(input.mutationRate) ? Math.min(1, Math.max(0, input.mutationRate)) : 0.6
  const random = mulberry32(hashSeed(input.seed === undefined ? 'evolve' : input.seed))

  let evaluations = 0
  const evaluated = new Map()
  const runEvaluate = async (prompt) => {
    if (evaluations >= MAX_EVALUATIONS) return null
    if (evaluated.has(prompt)) return evaluated.get(prompt)
    evaluations += 1
    try {
      const score = scoreOf(await input.evaluate(prompt, { evaluations }))
      if (score === null) return null
      evaluated.set(prompt, score)
      return score
    } catch {
      return null
    }
  }

  const pool = new Map()
  for (const seed of seeds) {
    const score = await runEvaluate(seed)
    if (score !== null) pool.set(seed, score)
  }
  if (!pool.size) {
    return {
      schemaVersion: 1,
      best: null,
      history: [],
      evaluations,
      note: '所有种子评估失败：不伪造最优结果',
    }
  }

  const history = []
  for (let generation = 1; generation <= generations; generation += 1) {
    const ranked = [...pool.entries()].sort((a, b) => b[1] - a[1])
    const best = ranked[0]
    const avg = ranked.reduce((sum, entry) => sum + entry[1], 0) / ranked.length
    history.push({ generation, bestScore: best[1], avgScore: Number(avg.toFixed(2)), population: ranked.length })

    const parents = ranked.slice(0, Math.max(1, Math.ceil(population / 2)))
    const children = []
    let attempts = 0
    const maxAttempts = population * 6
    while (children.length < population && evaluations < MAX_EVALUATIONS && attempts < maxAttempts) {
      attempts += 1
      const parent = parents[Math.floor(random() * parents.length)]
      const count = 1 + Math.floor(random() * Math.max(1, Math.round(mutationRate * 3)))
      let mutated
      try {
        mutated = mutate({ prompt: parent[0], count })
      } catch {
        break
      }
      let added = false
      for (const variant of mutated.variants) {
        if (children.length >= population) break
        if (pool.has(variant.prompt)) continue
        children.push(variant.prompt)
        added = true
      }
      // 本轮没有新候选（全部都已在池中）：继续重试，直到尝试上限
      if (!added && mutated.variants.length === 0) break
    }

    for (const child of children) {
      const score = await runEvaluate(child)
      if (score !== null) pool.set(child, score)
    }
    if (evaluations >= MAX_EVALUATIONS) break
  }

  const finalRanked = [...pool.entries()].sort((a, b) => b[1] - a[1])
  const [bestPrompt, bestScore] = finalRanked[0]
  return {
    schemaVersion: 1,
    best: { prompt: bestPrompt, score: bestScore, sha256: sha256(bestPrompt) },
    history,
    evaluations,
    population: finalRanked.length,
    note: '评估由调用方注入；未取得评估的候选不进入结果，不把"未测"当作"最优"',
  }
}
