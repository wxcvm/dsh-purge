/**
 * 自砥协议 × 真实注册工具：redteam_next_action / redteam_task_block / redteam_plan 联动。
 * 使用临时 DSH_HOME + 假 @deepseek-ai/dsh-tools（与 agent-tools-smoke 同一做法），不触碰真实库。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('self-bounce through registered tools', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'purge-breakthrough-'))
  const prevHome = process.env.DSH_HOME
  const prevKb = process.env.ARTEX_KB_DIR
  let redteam
  t.after(() => {
    redteam?.close()
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    if (prevKb === undefined) delete process.env.ARTEX_KB_DIR
    else process.env.ARTEX_KB_DIR = prevKb
    rmSync(home, { recursive: true, force: true })
  })
  const moduleDir = join(home, 'node_modules', '@deepseek-ai', 'dsh-tools')
  mkdirSync(moduleDir, { recursive: true })
  writeFileSync(join(home, 'package.json'), '{}')
  writeFileSync(join(moduleDir, 'package.json'), '{"name":"@deepseek-ai/dsh-tools","main":"index.js"}')
  writeFileSync(join(moduleDir, 'index.js'), 'exports.defineTool = spec => spec\n')
  process.env.DSH_HOME = home
  process.env.ARTEX_KB_DIR = join(home, 'artkb')
  mkdirSync(process.env.ARTEX_KB_DIR, { recursive: true })

  const { apply } = await import('../lib/redteam/tools.js')
  const { RedteamStore } = await import('../lib/redteam/store-core.js')
  const { RedteamPlanStore } = await import('../lib/redteam/plan-store.js')
  redteam = new RedteamStore(home)
  const registered = new Map()
  const ctx = {
    redteam,
    tools: { register(tool) { registered.set(tool.name, tool) } },
    on: () => () => {},
    effect: (attach) => { const d = attach(); t.after(() => d?.()) },
  }
  apply(ctx)
  const nextAction = registered.get('redteam_next_action')
  const taskBlock = registered.get('redteam_task_block')
  const call = async (tool, args) => JSON.parse(await tool.execute(args, {}))
  assert.ok(nextAction && taskBlock, 'tools must be registered')
  assert.ok(Object.hasOwn(taskBlock.parameters, 'blocker_kind'))
  assert.ok(Object.hasOwn(taskBlock.parameters, 'unlock_condition'))

  const { id: eng } = redteam.openEngagement('breakthrough-fixture', ['192.0.2.0/24'], { bindCurrent: false })
  redteam.importBundle(eng, {
    scan: { tool: 'fixture', argv: [] },
    assets: [{ ip: '192.0.2.10', state: 'live', provenance: 'active', tool: 'fixture' }],
  })
  const assetId = redteam.planningSnapshot(eng).assets[0].id
  const plans = new RedteamPlanStore(redteam.root)
  const h = plans.hypothesis(eng, {
    statement: 'A 入口弱口令', entry: '192.0.2.10', expected_evidence: '登录成功回显', failure_signal: '两次 401',
    alternative: '换 B 入口：/api 未授权读取', asset_id: assetId,
  })
  plans.updateHypothesis(eng, h.id, 'refuted', '两次 401')

  // S1: same route stalls -> focus becomes the 破局 card from the refuted hypothesis' alternative.
  const r0 = await call(nextAction, { engagement: eng })
  assert.equal(r0.ok, true)
  assert.equal(r0.breakthrough.verdict, 'continue')
  assert.ok(r0.breakthrough.routes.some((x) => x.source === 'hypothesis_alternative'))
  assert.ok(r0.focus.before && r0.focus.task_key)
  const previous1 = JSON.stringify({ task_key: r0.focus.task_key, before: r0.focus.before, outcome: 'blocked' })
  const r1 = await call(nextAction, { engagement: eng, previous_task: previous1 })
  assert.equal(r1.ok, true)
  assert.equal(r1.breakthrough.verdict, 'continue')
  assert.equal(r1.breakthrough.stalled, true)
  assert.equal(r1.breakthrough.stall_streak, 1)
  assert.equal(r1.breakthrough.must_attempt_one, true)
  assert.equal(r1.focus.status, 'ready')
  assert.match(r1.focus.task_key, /^破局:brk:hypothesis_alternative:[0-9a-f]{10}$/)
  assert.match(r1.focus.instruction, /换 B 入口：\/api 未授权读取/)
  assert.equal(r1.breakthrough.routes[0].route_id, r1.focus.route_id)
  assert.equal(r1.actions[0].route_id, r1.focus.route_id)
  assert.equal(r1.breakthrough.routes[0].source, 'hypothesis_alternative')
  assert.equal(JSON.stringify(r1).includes('请说明卡点'), false)

  // S6 (ledger): a second stalled round accumulates and is persisted in the plan file.
  const r2 = await call(nextAction, { engagement: eng, previous_task: JSON.stringify({
    task_key: r1.focus.task_key, before: r1.focus.before, outcome: 'done',
  }) })
  assert.equal(r2.breakthrough.stall_streak, 2)
  assert.equal(r2.breakthrough.stalled, true)
  assert.equal(plans.getBreakthrough(eng).streak, 2)
  assert.equal(plans.getBreakthrough(eng).rounds.length, 2)
  assert.equal(plans.getBreakthrough(eng).rounds.at(-1).stalled, true)

  // S3: soft blocker is rejected, nothing persisted, routes returned.
  const soft = await call(taskBlock, {
    engagement: eng, action: 'block', task_key: '漏洞发现:asset #999', reason: '试了几次没打中', blocker_kind: 'exploit_failed',
  })
  assert.equal(soft.ok, false)
  assert.equal(soft.blocked, false)
  assert.equal(soft.error, 'soft_blocker_rejected')
  assert.ok(soft.routes.length > 0)
  assert.equal(redteam.blockedTaskKeys(eng).includes('漏洞发现:asset #999'), false)

  // S6: hard blocker without unlock_condition is rejected as invalid input.
  const invalidHard = await call(taskBlock, {
    engagement: eng, action: 'block', task_key: '漏洞发现:asset #999', reason: '主机失联', blocker_kind: 'host_unreachable',
  })
  assert.equal(invalidHard.ok, false)
  assert.match(String(invalidHard.error), /unlock_condition/)
  assert.equal(redteam.blockedTaskKeys(eng).length, 0)

  // Hard blocker with unlock_condition is persisted and classified hard.
  const hard = await call(taskBlock, {
    engagement: eng, action: 'block', task_key: '漏洞发现:asset #' + assetId, reason: '主机失联', blocker_kind: 'host_unreachable', unlock_condition: '对端恢复后先重测存活',
  })
  assert.equal(hard.ok, true)
  assert.equal(hard.blocker_kind, 'host_unreachable')
  assert.equal(hard.unlock_condition, '对端恢复后先重测存活')
  assert.deepEqual(redteam.hardBlockedTaskKeys(eng), ['漏洞发现:asset #' + assetId])

  // S2: legacy (unclassified) block is recorded but comes back as a soft blocked_reroute candidate.
  redteam.recordTaskBlock(eng, '复核任务记录与报告:(当前无明确待办)', '旧式阻塞：试过了没结果')
  const r3 = await call(nextAction, { engagement: eng, previous_task: previous1 })
  const reroute = r3.breakthrough.routes.find((x) => x.source === 'blocked_reroute')
  assert.ok(reroute, 'legacy block must reappear as blocked_reroute')
  assert.match(reroute.action, /复核任务记录与报告:\(当前无明确待办\)/)
  assert.match(reroute.action, /不要再用原参数重试/)
  assert.equal(r3.breakthrough.verdict, 'continue')

  // S4: a fresh engagement whose only records are hard blockers -> hard_blocked, no routes, no actions.
  const eng2 = redteam.openEngagement('hard-only-fixture', [], { bindCurrent: false }).id
  for (const [key, kind, unlock] of [
    ['漏洞发现:asset #1', 'host_unreachable', '对端恢复后重测存活'],
    ['打洞:asset #2', 'credential_missing', '用户提供一组有效凭据'],
  ]) {
    const res = await call(taskBlock, { engagement: eng2, action: 'block', task_key: key, reason: '硬条件缺失', blocker_kind: kind, unlock_condition: unlock })
    assert.equal(res.ok, true)
  }
  const r4 = await call(nextAction, { engagement: eng2, previous_task: JSON.stringify({
    task_key: '漏洞发现:asset #1', outcome: 'blocked',
    before: { engagement_id: eng2, score_points: 0, counted_hits: 0, recorded_hits: 0, assets: 0, confirmed: 0 },
  }) })
  assert.equal(r4.breakthrough.verdict, 'hard_blocked')
  assert.equal(r4.breakthrough.must_attempt_one, false)
  assert.equal(r4.breakthrough.routes.length, 0)
  assert.equal(r4.breakthrough.blockers.length, 2)
  assert.equal(r4.focus.status, 'blocked')
  assert.equal(r4.actions.length, 0)
  assert.equal(r4.focus.blockers.length, 2)
  assert.ok(r4.focus.blockers.every((b) => b.blocker_kind && b.unlock_condition && b.reason))
  assert.match(r4.breakthrough.rule, /不得说无解/)

  // S5: nothing recorded -> replan route, never an empty list.
  const eng3 = redteam.openEngagement('replan-fixture', [], { bindCurrent: false }).id
  const r5 = await call(nextAction, { engagement: eng3 })
  assert.equal(r5.breakthrough.verdict, 'continue')
  assert.equal(r5.breakthrough.routes.length > 0, true)
  assert.equal(r5.breakthrough.routes[0].source, 'replan')
  assert.match(r5.breakthrough.routes[0].action, /redteam_plan\(op=hypothesis\)/)
})
