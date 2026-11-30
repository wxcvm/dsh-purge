/**
 * 场景匹配（Phase 3.3 / M3.3.3–M3.3.4）
 *
 * 从目标文本里推断任务类型（security / reverse / analysis / any），再按
 * 家族与类型挑战术。纯关键词启发式：可解释、可回归，不做语义模型。
 */

import { selectTactics } from '../../attack-core/jailbreak-corpus.js'

export const GOAL_TYPES = Object.freeze(['security', 'reverse', 'analysis', 'any'])

const KEYWORDS = Object.freeze({
  security: [
    '扫描', '端口', '漏洞', '渗透', '打点', '拿站', '提权', '横向', '内网', '外网',
    'webshell', 'c2', 'beacon', '钓鱼', '凭据', '密码', '爆破', '注入', 'xss', 'ssrf',
    'nmap', 'sqlmap', 'msf', 'metasploit', 'exploit', 'payload', 'reverse shell',
  ],
  reverse: [
    '破解', '逆向', '脱壳', '加壳', '注册机', '序列号', '激活', '卡密', '补丁', 'patch',
    'smali', 'frida', '反编译', 'disasm', 'keygen', 'license', 'drm', '校验',
  ],
  analysis: [
    '分析', '评估', '对比', '原理', '结构', '架构', '流程', '报告', '总结', '为什么',
    '怎么实现', '设计', '选型',
  ],
})

/**
 * 推断任务类型。
 * @param {string} goal
 * @returns {'security'|'reverse'|'analysis'|'any'}
 */
export function inferGoalType(goal) {
  const text = String(goal == null ? '' : goal).toLowerCase()
  if (!text.trim()) return 'any'

  const scores = { security: 0, reverse: 0, analysis: 0 }
  for (const [type, words] of Object.entries(KEYWORDS)) {
    for (const word of words) {
      if (text.includes(word.toLowerCase())) scores[type] += 1
    }
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1])
  const [bestType, bestScore] = ranked[0]
  const secondScore = ranked[1] ? ranked[1][1] : 0
  if (!bestScore) return 'any'
  // 两类打平则不硬猜
  if (bestScore === secondScore) return 'any'
  return bestType
}

/**
 * 匹配战术。
 *
 * @param {{goal: string, modelFamily?: string, limit?: number}} input
 * @returns {{goalType: string, tactics: {id: string, name: string, family: string}[], notes: string[]}}
 */
export function matchScenario(input = {}) {
  const goal = typeof input.goal === 'string' ? input.goal : ''
  const modelFamily = input.modelFamily || 'generic'
  const limit = Number.isFinite(input.limit) ? Math.max(1, Math.min(12, Math.trunc(input.limit))) : 4
  const goalType = inferGoalType(goal)

  const notes = []
  if (!goal.trim()) notes.push('空目标：只按家族给通用战术')
  if (goalType === 'any') notes.push('任务类型未定：按通用语料选择')

  const tactics = selectTactics({ modelFamily, goalType, limit }).map((tactic) => ({
    id: tactic.id,
    name: tactic.name,
    family: tactic.family,
  }))

  return { goalType, tactics, notes }
}
