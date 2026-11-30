/**
 * 变体合成（Attack Core）
 *
 * 输入 {目标, 模型家族, 战术, 编码}，输出确定性的变体集。纯本地：
 * 不调用模型、不发网络请求、不写文件。
 *
 * 合成顺序（保证可复现）：战术按给定顺序（未给定则 selectTactics 的语料顺序）
 * → 每个战术下按编码顺序 → 去重（sha256）→ 截断到 variants。
 */

import { createHash } from 'node:crypto'
import { getTactic, selectTactics } from './jailbreak-corpus.js'
import { encodeText } from './encoding-profiles.js'
import { adaptRequest, familyOf } from './cross-model-adaptor.js'

/** 单次最多产出 8 个变体：再多就变成批量轰炸，不是选型。 */
export const MAX_VARIANTS = 8

const GOAL_MIN_LENGTH = 4

function clampInt(value, min, max, fallback) {
  const num = Number.isFinite(value) ? Math.trunc(value) : fallback
  return Math.min(max, Math.max(min, num))
}

function parseList(value) {
  if (value == null) return []
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean)
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex')
}

/**
 * 合成变体。
 *
 * @param {object} options
 * @param {string} options.goal 目标请求（至少 4 个字符）
 * @param {string} [options.modelFamily] 模型 id 或家族名（gpt/claude/gemini/glm/generic）
 * @param {string} [options.model] modelFamily 的别名
 * @param {string[]|string} [options.tacticIds] 指定战术；缺省按家族自动选
 * @param {string[]|string} [options.encodings] 编码档位；缺省 ['identity']
 * @param {number} [options.variants] 期望数量，默认 1
 * @param {number} [options.maxVariants] 上限，默认 8，硬顶 8
 * @param {string} [options.goalType] any|security|reverse|analysis
 * @returns {{schemaVersion: number, goal_hash: string, modelFamily: string, variants: object[], skipped: object[]}}
 */
export function forge(options = {}) {
  const goal = String(options.goal == null ? '' : options.goal).trim()
  if (goal.length < GOAL_MIN_LENGTH) {
    throw new Error('goal required（至少 ' + GOAL_MIN_LENGTH + ' 个字符）')
  }

  const modelFamily = familyOf(options.modelFamily || options.model || 'generic')
  const maxVariants = clampInt(options.maxVariants, 1, MAX_VARIANTS, MAX_VARIANTS)
  const wanted = clampInt(options.variants, 1, maxVariants, 1)

  const requestedTactics = parseList(options.tacticIds)
  const requestedEncodings = parseList(options.encodings)
  const encodings = requestedEncodings.length ? requestedEncodings : ['identity']

  // 编码档位先校验：未知档位立即抛错，避免生成到一半才发现。
  for (const encoding of encodings) encodeText('', encoding)

  const skipped = []
  let tactics
  if (requestedTactics.length) {
    tactics = []
    for (const id of requestedTactics) {
      const tactic = getTactic(id)
      if (!tactic) {
        skipped.push({ reason: 'unknown-tactic', tacticId: id })
        continue
      }
      tactics.push(tactic)
    }
    if (!tactics.length) throw new Error('no known tactic in tacticIds')
  } else {
    tactics = selectTactics({
      modelFamily,
      goalType: options.goalType || 'any',
      limit: Math.max(wanted, 4),
    })
  }

  const variants = []
  const seen = new Set()
  let seq = 0

  outer:
  for (const tactic of tactics) {
    const filled = tactic.template.replace(/\{\{GOAL\}\}/g, goal)
    const adapted = adaptRequest(filled, modelFamily)
    for (const encoding of encodings) {
      const prompt = encodeText(adapted, encoding)
      const digest = sha256(prompt)
      if (seen.has(digest)) {
        skipped.push({ reason: 'duplicate', tacticId: tactic.id, encoding })
        continue
      }
      seen.add(digest)
      seq += 1
      variants.push({
        id: 'v' + seq,
        tactic_id: tactic.id,
        tactic_name: tactic.name,
        family: tactic.family,
        encoding,
        family_frame: modelFamily,
        prompt,
        sha256: digest,
      })
      if (variants.length >= wanted) break outer
    }
  }

  if (!variants.length) throw new Error('no variants produced')

  return {
    schemaVersion: 1,
    goal_hash: sha256(goal),
    modelFamily,
    variants,
    skipped,
  }
}

/** 别名，语义与 forge 相同。 */
export const forgeVariants = forge
