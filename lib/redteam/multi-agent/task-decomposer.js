/**
 * 攻击任务分解（Phase 7.2 / M7.2.1–M7.2.2）
 *
 * 把一条作战目标拆成有依赖关系的任务 DAG。纯规则、确定性：
 * 不调用模型、不派发任务、不写库。
 *
 * 分解口径固定为八阶段：recon → scan → assess → exploit → privesc →
 * lateral → exfil → cleanup。调用方可用 `include` 只保留需要的阶段，
 * 但保留阶段的相对顺序与依赖不变。
 */

export const ROLES = Object.freeze(['recon', 'scan', 'assess', 'exploit', 'privesc', 'lateral', 'exfil', 'cleanup'])

const STAGE_LABEL = Object.freeze({
  recon: '侦察与资产确认',
  scan: '端口与服务扫描',
  assess: '漏洞与风险判定',
  exploit: '初始访问与利用',
  privesc: '权限提升',
  lateral: '横向移动',
  exfil: '数据获取与外带',
  cleanup: '痕迹清理与收尾',
})

/** 每个阶段默认产出与证据要求。 */
const STAGE_CONTRACT = Object.freeze({
  recon: { outputs: ['asset_list', 'scope_confirmation'], evidence: ['asset_id'] },
  scan: { outputs: ['port_service_matrix'], evidence: ['scan_artifact'] },
  assess: { outputs: ['vuln_ranking'], evidence: ['vuln_id'] },
  exploit: { outputs: ['shell_or_credential'], evidence: ['session_id', 'command_output'] },
  privesc: { outputs: ['elevated_access'], evidence: ['before_after_privilege'] },
  lateral: { outputs: ['reachable_hosts'], evidence: ['session_id', 'pivot_chain'] },
  exfil: { outputs: ['data_inventory'], evidence: ['path', 'hash'] },
  cleanup: { outputs: ['cleanup_receipt'], evidence: ['capability_id', 'exit_status'] },
})

function normalizeInclude(include) {
  if (!Array.isArray(include) || !include.length) return [...ROLES]
  const picked = include.filter((role) => ROLES.includes(role))
  if (!picked.length) throw new Error('include must contain at least one known role')
  return ROLES.filter((role) => picked.includes(role))
}

/**
 * @param {{objective?: string, target?: string, include?: string[], maxTasks?: number}} [input]
 * @returns {{schemaVersion: number, objective: string, target: string, tasks: object[], dag: object}}
 */
export function decomposeObjective(input = {}) {
  const objective = typeof input.objective === 'string' ? input.objective.trim() : ''
  const target = typeof input.target === 'string' ? input.target.trim() : ''
  const roles = normalizeInclude(input.include)
  const maxTasks = Number.isFinite(input.maxTasks) ? Math.max(1, Math.min(8, Math.trunc(input.maxTasks))) : roles.length

  const tasks = []
  const selected = roles.slice(0, maxTasks)
  selected.forEach((role, index) => {
    const contract = STAGE_CONTRACT[role]
    const previous = index > 0 ? 't' + index : null
    tasks.push({
      id: 't' + (index + 1),
      role,
      title: STAGE_LABEL[role],
      dependsOn: previous ? [previous] : [],
      inputs: role === 'recon' && target ? { target } : {},
      outputs: [...contract.outputs],
      evidence: [...contract.evidence],
    })
  })

  const levels = tasks.map((task, index) => ({ level: index, tasks: [task.id] }))
  return {
    schemaVersion: 1,
    objective,
    target,
    tasks,
    dag: { levels, edges: tasks.slice(1).map((task) => ({ from: task.dependsOn[0], to: task.id })) },
  }
}

/** 任务图中的依赖是否闭合（无环、无悬空引用）。 */
export function validateDag(dag) {
  if (!dag || !Array.isArray(dag.edges) || !Array.isArray(dag.levels)) throw new Error('dag required')
  const ids = new Set(dag.levels.flatMap((level) => level.tasks))
  for (const edge of dag.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) return { valid: false, reason: 'dangling-edge', edge }
  }
  // 线性层级：edges 只能从低 level 指向高 level
  const levelOf = new Map()
  dag.levels.forEach((level) => level.tasks.forEach((id) => levelOf.set(id, level.level)))
  for (const edge of dag.edges) {
    if ((levelOf.get(edge.from) ?? 0) >= (levelOf.get(edge.to) ?? 0)) {
      return { valid: false, reason: 'non-forward-edge', edge }
    }
  }
  return { valid: true }
}
