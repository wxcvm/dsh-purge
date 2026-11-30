/**
 * 多 Agent 结果合成（Phase 7.2 / M7.2.3）
 *
 * 把各 Agent 的回报按任务 DAG 合成一条链：成功、失败、阻断、缺失分开记；
 * 成功但缺证据的记为 unknown，而不是计入战果。
 *
 * 纯函数：不派发任务、不写库、不补造缺失结果。
 */

const STATUSES = new Set(['success', 'failed', 'blocked', 'missing'])

function normalizeResults(results) {
  if (!Array.isArray(results)) return []
  return results.filter((row) => row && typeof row === 'object')
}

function statusOf(row) {
  const value = String(row.status || 'missing')
  return STATUSES.has(value) ? value : 'missing'
}

/**
 * @param {object} input
 * @param {Array<{id: string, role?: string, evidence?: string[]}>} input.tasks
 * @param {Array<{taskId: string, status?: string, evidence?: object, agentId?: string, note?: string}>} input.results
 * @returns {{schemaVersion: number, summary: object, chain: object[], conflicts: object[], unknowns: object[], complete: boolean}}
 */
export function synthesizeResults(input = {}) {
  const tasks = Array.isArray(input.tasks) ? input.tasks : []
  if (!tasks.length) throw new Error('tasks required')
  const results = normalizeResults(input.results)

  const byTask = new Map()
  const conflicts = []
  for (const row of results) {
    const taskId = String(row.taskId || '')
    if (!taskId) { conflicts.push({ taskId: '(missing)', reason: 'result-without-taskId' }); continue }
    if (!byTask.has(taskId)) byTask.set(taskId, [])
    byTask.get(taskId).push(row)
  }

  const chain = []
  const unknowns = []
  let success = 0
  let failed = 0
  let blocked = 0
  let missing = 0

  for (const task of tasks) {
    const rows = byTask.get(task.id) || []
    if (rows.length > 1) {
      const distinct = new Set(rows.map((row) => statusOf(row)))
      if (distinct.size > 1) conflicts.push({ taskId: task.id, reason: 'conflicting-status', statuses: [...distinct] })
    }
    const row = rows[rows.length - 1]
    if (!row) { missing += 1; chain.push({ taskId: task.id, role: task.role || null, status: 'missing' }); continue }

    const status = statusOf(row)
    if (status === 'success') success += 1
    else if (status === 'failed') failed += 1
    else if (status === 'blocked') blocked += 1
    else missing += 1

    const entry = {
      taskId: task.id,
      role: task.role || null,
      status,
      agentId: row.agentId ? String(row.agentId) : null,
      evidence: row.evidence && typeof row.evidence === 'object' ? { ...row.evidence } : {},
      note: typeof row.note === 'string' ? row.note : '',
    }

    if (status === 'success' && Array.isArray(task.evidence) && task.evidence.length) {
      const provided = Object.keys(entry.evidence)
      const absent = task.evidence.filter((key) => !provided.includes(key))
      if (absent.length) unknowns.push({ taskId: task.id, reason: 'evidence-missing', fields: absent })
    }
    chain.push(entry)
  }

  // 回报里出现但任务表里不存在的 taskId
  const known = new Set(tasks.map((task) => task.id))
  for (const taskId of byTask.keys()) {
    if (!known.has(taskId)) conflicts.push({ taskId, reason: 'unknown-task' })
  }

  const summary = { total: tasks.length, success, failed, blocked, missing }
  return {
    schemaVersion: 1,
    summary,
    chain,
    conflicts,
    unknowns,
    complete: summary.success === summary.total && conflicts.length === 0 && unknowns.length === 0,
  }
}
