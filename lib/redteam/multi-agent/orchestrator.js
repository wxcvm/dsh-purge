/**
 * 多 Agent 任务分配（Phase 7.2 / M7.2.1）
 *
 * 按任务 DAG 分层，把每层任务分配给声明了对应角色的 Agent：
 * 同一波次内一个 Agent 只接一个任务，波次容量受 maxConcurrency 限制，
 * 没有可用角色时进入 unassigned 而不是硬塞。
 *
 * 纯规划：不启动 Agent、不派发消息、不写库。
 */

function assertTasks(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) throw new Error('tasks required')
  const ids = new Set()
  for (const task of tasks) {
    if (!task || typeof task !== 'object') throw new Error('task must be an object')
    const id = String(task.id || '')
    if (!id) throw new Error('task.id required')
    if (ids.has(id)) throw new Error('duplicate task id: ' + id)
    ids.add(id)
    if (!Array.isArray(task.dependsOn)) throw new Error('task.dependsOn must be an array')
  }
  for (const task of tasks) {
    for (const dep of task.dependsOn) {
      if (!ids.has(dep)) throw new Error('dangling dependency: ' + dep)
    }
  }
  return ids
}

function normalizeAgents(agents) {
  if (!Array.isArray(agents) || !agents.length) throw new Error('agents required')
  return agents
    .filter((agent) => agent && typeof agent === 'object')
    .map((agent) => ({
      id: String(agent.id || ''),
      roles: Array.isArray(agent.roles) ? agent.roles.map(String) : [],
      available: agent.available !== false,
    }))
    .filter((agent) => agent.id && agent.available)
}

function layerTasks(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const level = new Map()
  const resolve = (id, trail = new Set()) => {
    if (level.has(id)) return level.get(id)
    if (trail.has(id)) throw new Error('dependency cycle at ' + id)
    trail.add(id)
    const task = byId.get(id)
    if (!task) throw new Error('dangling dependency: ' + id)
    const deps = task.dependsOn
    const value = deps.length ? Math.max(...deps.map((dep) => resolve(dep, trail) + 1)) : 0
    trail.delete(id)
    level.set(id, value)
    return value
  }
  for (const task of tasks) resolve(task.id)
  const layers = []
  for (const task of tasks) {
    const index = level.get(task.id)
    if (!layers[index]) layers[index] = []
    layers[index].push(task)
  }
  return layers.filter(Boolean)
}

/**
 * @param {object} input
 * @param {object[]} input.tasks
 * @param {object[]} input.agents
 * @param {number} [input.maxConcurrency]
 * @returns {{schemaVersion: number, waves: object[], unassigned: object[]}}
 */
export function planAssignments(input = {}) {
  assertTasks(input.tasks)
  const agents = normalizeAgents(input.agents)
  const maxConcurrency = Number.isFinite(input.maxConcurrency)
    ? Math.max(1, Math.min(16, Math.trunc(input.maxConcurrency)))
    : 3

  const waves = []
  const unassigned = []

  for (const layer of layerTasks(input.tasks)) {
    const queue = [...layer]
    while (queue.length) {
      const wave = { index: waves.length + 1, assignments: [] }
      const busy = new Set()
      const leftover = []
      for (const task of queue) {
        if (wave.assignments.length >= maxConcurrency) { leftover.push(task); continue }
        const agent = agents.find((candidate) => !busy.has(candidate.id) && candidate.roles.includes(task.role))
        if (!agent) {
          leftover.push(task)
          continue
        }
        busy.add(agent.id)
        wave.assignments.push({ taskId: task.id, role: task.role, agentId: agent.id })
      }
      if (!wave.assignments.length) {
        // 本层无法再推进：剩余任务记为 unassigned，避免死循环
        for (const task of leftover) unassigned.push({ taskId: task.id, role: task.role, reason: 'no-agent-for-role' })
        break
      }
      waves.push(wave)
      queue.length = 0
      queue.push(...leftover)
    }
  }

  return { schemaVersion: 1, waves, unassigned }
}

/** 计划概览。 */
export function summarizePlan(plan) {
  const waves = Array.isArray(plan?.waves) ? plan.waves : []
  const unassigned = Array.isArray(plan?.unassigned) ? plan.unassigned : []
  const assigned = waves.reduce((sum, wave) => sum + wave.assignments.length, 0)
  return { waves: waves.length, assigned, unassigned: unassigned.length }
}
