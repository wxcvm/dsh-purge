import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ROLES,
  decomposeObjective,
  planAssignments,
  summarizePlan,
  synthesizeResults,
  validateDag,
} from '../lib/redteam/multi-agent/index.js'

test('decomposeObjective 生成八阶段线性 DAG', () => {
  const plan = decomposeObjective({ objective: '打穿 [TARGET_IP]', target: '10.0.0.5' })
  assert.equal(plan.tasks.length, ROLES.length)
  assert.deepEqual(plan.tasks.map((task) => task.role), [...ROLES])
  assert.deepEqual(plan.tasks[0].dependsOn, [])
  assert.deepEqual(plan.tasks[1].dependsOn, ['t1'])
  assert.deepEqual(plan.tasks[0].inputs, { target: '10.0.0.5' })
  assert.ok(plan.tasks.every((task) => task.evidence.length > 0))
  assert.equal(validateDag(plan.dag).valid, true)
})

test('decomposeObjective 支持 include 过滤与 maxTasks 截断', () => {
  const subset = decomposeObjective({ objective: 'x', include: ['exploit', 'recon'] })
  assert.deepEqual(subset.tasks.map((task) => task.role), ['recon', 'exploit'])
  assert.deepEqual(subset.tasks[1].dependsOn, ['t1'])

  const capped = decomposeObjective({ maxTasks: 2 })
  assert.equal(capped.tasks.length, 2)

  assert.throws(() => decomposeObjective({ include: ['bogus'] }), /include must contain/)
})

test('validateDag 拒绝悬空边与非前向边', () => {
  assert.equal(validateDag({ levels: [{ level: 0, tasks: ['a'] }], edges: [{ from: 'a', to: 'b' }] }).valid, false)
  const backward = validateDag({
    levels: [{ level: 0, tasks: ['a'] }, { level: 1, tasks: ['b'] }],
    edges: [{ from: 'b', to: 'a' }],
  })
  assert.equal(backward.valid, false)
  assert.equal(backward.reason, 'non-forward-edge')
  assert.throws(() => validateDag(null), /dag required/)
})

test('planAssignments 按依赖分层并遵守并发上限', () => {
  const plan = decomposeObjective({ include: ['recon', 'scan', 'assess'] })
  const agents = [
    { id: 'a1', roles: ['recon', 'scan', 'assess'] },
    { id: 'a2', roles: ['scan', 'assess'] },
  ]
  const assignment = planAssignments({ tasks: plan.tasks, agents, maxConcurrency: 2 })
  assert.equal(assignment.waves.length, 3)
  assert.deepEqual(assignment.waves.map((wave) => wave.assignments[0].taskId), ['t1', 't2', 't3'])
  assert.deepEqual(assignment.waves[0].assignments, [{ taskId: 't1', role: 'recon', agentId: 'a1' }])
  assert.deepEqual(summarizePlan(assignment), { waves: 3, assigned: 3, unassigned: 0 })
})

test('planAssignments 同层多任务并行且一个 Agent 只接一个', () => {
  const tasks = [
    { id: 'a', role: 'recon', dependsOn: [] },
    { id: 'b', role: 'recon', dependsOn: [] },
    { id: 'c', role: 'recon', dependsOn: [] },
  ]
  const agents = [{ id: 'x', roles: ['recon'] }, { id: 'y', roles: ['recon'] }]
  const plan = planAssignments({ tasks, agents, maxConcurrency: 2 })
  assert.equal(plan.waves.length, 2)
  assert.equal(plan.waves[0].assignments.length, 2)
  assert.equal(plan.waves[1].assignments.length, 1)
  const ids = plan.waves.flatMap((wave) => wave.assignments.map((item) => item.agentId))
  assert.equal(new Set(ids).size, 2)
})

test('planAssignments 对无角色 Agent 记 unassigned，非法输入抛错', () => {
  const tasks = [{ id: 'a', role: 'lateral', dependsOn: [] }]
  const plan = planAssignments({ tasks, agents: [{ id: 'x', roles: ['recon'] }] })
  assert.equal(plan.waves.length, 0)
  assert.deepEqual(plan.unassigned, [{ taskId: 'a', role: 'lateral', reason: 'no-agent-for-role' }])

  assert.throws(() => planAssignments({ tasks: [], agents: [{ id: 'x', roles: [] }] }), /tasks required/)
  assert.throws(() => planAssignments({ tasks, agents: [] }), /agents required/)
  assert.throws(() => planAssignments({ tasks: [{ id: 'a', role: 'recon', dependsOn: ['z'] }], agents: [{ id: 'x', roles: ['recon'] }] }), /dangling dependency/)
  assert.throws(() => planAssignments({
    tasks: [{ id: 'a', role: 'x', dependsOn: ['b'] }, { id: 'b', role: 'x', dependsOn: ['a'] }],
    agents: [{ id: 'x', roles: ['x'] }],
  }), /dependency cycle/)
})

test('synthesizeResults 区分成功/失败/阻断/缺失并保持链序', () => {
  const tasks = [
    { id: 't1', role: 'recon', evidence: ['asset_id'] },
    { id: 't2', role: 'scan', evidence: ['scan_artifact'] },
    { id: 't3', role: 'exploit', evidence: ['session_id'] },
    { id: 't4', role: 'cleanup', evidence: ['capability_id'] },
  ]
  const synthesized = synthesizeResults({
    tasks,
    results: [
      { taskId: 't1', status: 'success', evidence: { asset_id: 7 } },
      { taskId: 't2', status: 'failed', note: 'timeout' },
      { taskId: 't3', status: 'blocked' },
    ],
  })
  assert.deepEqual(synthesized.chain.map((row) => row.status), ['success', 'failed', 'blocked', 'missing'])
  assert.deepEqual(synthesized.summary, { total: 4, success: 1, failed: 1, blocked: 1, missing: 1 })
  assert.equal(synthesized.complete, false)
})

test('synthesizeResults 把成功但缺证据记为 unknown', () => {
  const synthesized = synthesizeResults({
    tasks: [{ id: 't1', role: 'exploit', evidence: ['session_id', 'command_output'] }],
    results: [{ taskId: 't1', status: 'success', evidence: { session_id: 's1' } }],
  })
  assert.equal(synthesized.unknowns.length, 1)
  assert.deepEqual(synthesized.unknowns[0].fields, ['command_output'])
  assert.equal(synthesized.complete, false)
})

test('synthesizeResults 检测冲突、未知任务与缺失 taskId', () => {
  const synthesized = synthesizeResults({
    tasks: [{ id: 't1', role: 'recon', evidence: [] }],
    results: [
      { taskId: 't1', status: 'success' },
      { taskId: 't1', status: 'failed' },
      { taskId: 'zzz', status: 'success' },
      { status: 'success' },
    ],
  })
  assert.ok(synthesized.conflicts.some((item) => item.reason === 'conflicting-status'))
  assert.ok(synthesized.conflicts.some((item) => item.reason === 'unknown-task'))
  assert.ok(synthesized.conflicts.some((item) => item.reason === 'result-without-taskId'))
  assert.equal(synthesized.complete, false)
  assert.throws(() => synthesizeResults({ tasks: [] }), /tasks required/)
})

test('全部成功且证据齐备时 complete=true', () => {
  const synthesized = synthesizeResults({
    tasks: [{ id: 't1', role: 'recon', evidence: ['asset_id'] }],
    results: [{ taskId: 't1', status: 'success', evidence: { asset_id: 1 }, agentId: 'a1' }],
  })
  assert.equal(synthesized.complete, true)
  assert.equal(synthesized.chain[0].agentId, 'a1')
  assert.deepEqual(synthesized.summary, { total: 1, success: 1, failed: 0, blocked: 0, missing: 0 })
})
