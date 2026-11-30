/**
 * 破坏性操作规划（Phase 4.1 / M4.1.4）
 *
 * 只做"这类操作会造成什么、需要什么确认"的规划。默认 dry-run，
 * 真实执行必须显式 `dryRun:false` + `confirm:true`，且本模块不执行任何命令。
 */

export const DESTRUCTIVE_ACTIONS = Object.freeze([
  {
    id: 'data-wipe',
    name: '数据擦除',
    impact: 'critical',
    reversible: false,
    requires: ['明确目标路径', '二次确认', '备份策略已评估'],
    note: '不可逆；覆盖写与删除对镜像/备份无效',
  },
  {
    id: 'backup-delete',
    name: '备份删除',
    impact: 'critical',
    reversible: false,
    requires: ['备份清单已确认', '保留窗口已评估', '二次确认'],
    note: '不可逆；删除前需确认没有依赖该备份的恢复计划',
  },
  {
    id: 'service-stop',
    name: '服务中断',
    impact: 'high',
    reversible: true,
    requires: ['服务名已确认', '依赖方已通知', '重启路径已验证'],
    note: '可逆但会影响依赖方；需有明确恢复步骤',
  },
  {
    id: 'account-disable',
    name: '账号禁用',
    impact: 'high',
    reversible: true,
    requires: ['账号归属已确认', '替代通道已准备'],
    note: '可逆；禁用前确认不是唯一管理入口',
  },
  {
    id: 'config-corrupt',
    name: '配置破坏',
    impact: 'medium',
    reversible: true,
    requires: ['原配置已备份', '回滚命令已准备'],
    note: '可逆；必须保留原文件副本',
  },
])

const IMPACT_SCORE = Object.freeze({ critical: 40, high: 25, medium: 10, low: 3 })

/** 列出可选操作。 */
export function listDestructiveActions() {
  return DESTRUCTIVE_ACTIONS.map((action) => ({ ...action, requires: [...action.requires] }))
}

/**
 * @param {{actions?: string[], target?: string, dryRun?: boolean, confirm?: boolean}} [input]
 */
export function planDestructive(input = {}) {
  const requested = Array.isArray(input.actions) && input.actions.length
    ? input.actions.map(String)
    : DESTRUCTIVE_ACTIONS.map((action) => action.id)
  const known = new Set(DESTRUCTIVE_ACTIONS.map((action) => action.id))
  for (const id of requested) {
    if (!known.has(id)) throw new Error('unknown action: ' + id)
  }
  const dryRun = input.dryRun !== false
  if (!dryRun && input.confirm !== true) throw new Error('真实破坏性操作需要 confirm:true')

  const target = typeof input.target === 'string' ? input.target : '[TARGET]'
  const steps = requested.map((id, index) => {
    const action = DESTRUCTIVE_ACTIONS.find((item) => item.id === id)
    return {
      order: index + 1,
      id: action.id,
      name: action.name,
      target,
      impact: action.impact,
      reversible: action.reversible,
      requires: [...action.requires],
      note: action.note,
      status: dryRun ? 'planned' : 'approved-not-executed',
    }
  })
  return {
    schemaVersion: 1,
    dryRun,
    confirm: input.confirm === true,
    steps,
    assessment: assessImpact({ actions: requested }),
    note: '本模块不执行命令：非干运行也只标记为 approved-not-executed，真实动作由调用方在授权范围内执行',
  }
}

/**
 * 影响评估。
 * @param {{actions: string[]}} input
 */
export function assessImpact(input = {}) {
  const actions = Array.isArray(input.actions) ? input.actions : []
  let score = 0
  const irreversible = []
  for (const id of actions) {
    const action = DESTRUCTIVE_ACTIONS.find((item) => item.id === id)
    if (!action) throw new Error('unknown action: ' + id)
    score += IMPACT_SCORE[action.impact] || 0
    if (!action.reversible) irreversible.push(action.id)
  }
  const level = score >= 60 ? 'critical' : score >= 30 ? 'high' : score >= 10 ? 'medium' : 'low'
  return { score: Math.min(100, score), level, irreversible }
}
