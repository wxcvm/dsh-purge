/**
 * 自砥协议纯逻辑测试：阻塞分级、连败账本、路线来源与硬阻塞裁决。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  stepStall, classifyBlocker, screenTaskBlock, buildBreakthroughRoutes, breakthroughView,
  HARD_BLOCKERS, SOFT_BLOCKERS,
} from '../lib/redteam/breakthrough.js'

test('blocker classification: only explicit hard kinds count as hard', () => {
  for (const kind of HARD_BLOCKERS) assert.equal(classifyBlocker(kind), 'hard')
  for (const kind of SOFT_BLOCKERS) assert.equal(classifyBlocker(kind), 'soft')
  assert.equal(classifyBlocker(undefined), 'soft')
  assert.equal(classifyBlocker(null), 'soft')
  assert.equal(classifyBlocker('legacy_free_text'), 'soft')
})

test('screenTaskBlock: legacy / soft reject / hard needs unlock_condition / invalid', () => {
  assert.equal(screenTaskBlock({}).decision, 'legacy')
  assert.equal(screenTaskBlock({ blocker_kind: 'exploit_failed', reason: 'x' }).decision, 'soft_reject')
  assert.equal(screenTaskBlock({ blocker_kind: 'score_ceiling' }).decision, 'soft_reject')
  assert.equal(screenTaskBlock({ blocker_kind: 'host_unreachable' }).decision, 'invalid')
  assert.equal(screenTaskBlock({ blocker_kind: 'host_unreachable', unlock_condition: '   ' }).decision, 'invalid')
  assert.equal(screenTaskBlock({ blocker_kind: 'nonsense' }).decision, 'invalid')
  const hard = screenTaskBlock({ blocker_kind: 'tunnel_missing', unlock_condition: '用户提供目标侧入口后先建隧道' })
  assert.equal(hard.decision, 'hard')
  assert.equal(hard.blocker_kind, 'tunnel_missing')
  assert.equal(hard.unlock_condition, '用户提供目标侧入口后先建隧道')
})

test('stepStall: blocked/inconclusive/no-change accumulate, measurable change resets', () => {
  let state = { streak: 0, rounds: [] }
  state = stepStall(state, { task_key: 'k1', outcome: 'blocked', progress_status: 'records-changed', changed: false })
  assert.equal(state.streak, 1)
  state = stepStall(state, { task_key: 'k1', outcome: 'done', progress_status: 'no-change', changed: false })
  assert.equal(state.streak, 2)
  state = stepStall(state, { task_key: 'k2', outcome: 'inconclusive', progress_status: 'scored', changed: true })
  assert.equal(state.streak, 0)
  state = stepStall(state, { task_key: 'k3', outcome: 'done', progress_status: 'records-added', changed: true })
  assert.equal(state.streak, 0)
  state = stepStall(state, { task_key: 'k4', outcome: 'done', progress_status: 'records-changed', changed: false })
  assert.equal(state.streak, 0)
  state = stepStall(state, { task_key: 'k5', outcome: 'blocked', progress_status: 'no-change', changed: false })
  assert.equal(state.streak, 1)
  assert.equal(state.rounds.at(-1).stalled, true)
  for (let i = 0; i < 30; i++) state = stepStall(state, { task_key: 'loop' + i, outcome: 'blocked', progress_status: 'no-change', changed: false })
  assert.equal(state.rounds.length, 20)
  assert.equal(state.rounds.at(-1).task_key, 'loop29')
  assert.ok(state.streak >= 20)
})

test('routes: unconsumed alternative of a refuted hypothesis ranks first and id is stable', () => {
  const facts = {
    hypotheses: [
      { id: 'hyp-1', status: 'refuted', statement: 'A 入口弱口令', alternative: '换 B 入口：API 网关未授权', expected_evidence: '200 返回用户列表', entry: 'api.example.test', asset_id: 7 },
      { id: 'hyp-2', status: 'abandoned', statement: 'C 入口', alternative: '已消费的替代' },
      { id: 'hyp-3', status: 'proposed', statement: '新假设', alternative: '已消费的替代' },
      { id: 'hyp-4', status: 'proposed', statement: '空替代', alternative: '' },
    ],
  }
  const a = buildBreakthroughRoutes(facts)
  const b = buildBreakthroughRoutes(facts)
  assert.equal(a.routes.length, 1)
  assert.equal(a.routes[0].source, 'hypothesis_alternative')
  assert.equal(a.routes[0].rank, 1)
  assert.equal(a.routes[0].ref, 'hyp-1')
  assert.equal(a.routes[0].target, 'asset #7')
  assert.match(a.routes[0].route_id, /^brk:hypothesis_alternative:[0-9a-f]{10}$/)
  assert.equal(a.routes[0].route_id, b.routes[0].route_id)
  assert.match(a.routes[0].action, /换 B 入口：API 网关未授权/)
  assert.equal(Object.hasOwn(a.routes[0], 'origin_key'), false)
})

test('routes: all fact sources appear in priority order; hard blocks never enter routes', () => {
  const facts = {
    hypotheses: [{ id: 'hyp-1', status: 'abandoned', statement: '旧路', alternative: '替代路径甲' }],
    confirmedVulns: [{ id: 11, status: 'confirmed', title: 'nginx 路径穿越', severity: 'high' }],
    candidates: [{ vuln_id: 12, title: '候选 SQLi', severity: 'high', asset_id: 5, asset_ip: '192.0.2.5', evidence_present: true }],
    coverageGaps: [{ asset_id: 5, ip: '192.0.2.5', phase: 'external', missing: ['app', 'cve'] }],
    softBlocks: [{ task_key: '漏洞发现:asset #5', reason: '试了几次没打中' }],
    hardBlocks: [{ task_key: '漏洞发现:asset #8', reason: '主机不可达', blocker_kind: 'host_unreachable', unlock_condition: '等对端恢复后重测存活' }],
  }
  const built = buildBreakthroughRoutes(facts, { limit: 10 })
  assert.deepEqual(built.routes.map((r) => r.source), [
    'hypothesis_alternative', 'exploit_confirmed', 'candidate_vuln', 'coverage_gap', 'blocked_reroute',
  ])
  assert.deepEqual(built.routes.map((r) => r.rank), [1, 2, 3, 4, 5])
  assert.equal(built.routes[3].action.includes('app/cve'), true)
  assert.match(built.routes[4].action, /不要再用原参数重试/)
  assert.equal(built.blockers.length, 1)
  assert.equal(built.blockers[0].blocker_kind, 'host_unreachable')
  assert.equal(built.routes.some((r) => r.source === 'replan'), false)
  assert.equal(Object.keys(built.counts).length, 5)
  assert.equal(buildBreakthroughRoutes(facts, { limit: 2 }).routes.length, 2)
})

test('routes: hard-blocked targets are not reproposed as candidate/confirmed routes', () => {
  const facts = {
    candidates: [{ vuln_id: 9, title: '候选', asset_id: 3, asset_ip: '192.0.2.3', evidence_present: true }],
    confirmedVulns: [{ id: 10, status: 'confirmed', title: '已确认', severity: 'high' }],
    hardBlocks: [
      { task_key: '复核有证据的候选漏洞:vuln #9', reason: '主机不可达', blocker_kind: 'host_unreachable', unlock_condition: '对端恢复' },
      { task_key: '利用:漏洞 #10', reason: '缺工具', blocker_kind: 'tool_missing', unlock_condition: '补装适配器' },
    ],
    hardBlockedTargets: ['vuln #9', 'vuln #10'],
  }
  const built = buildBreakthroughRoutes(facts)
  assert.equal(built.routes.length, 0)
  assert.equal(built.blockers.length, 2)
})

test('routes: previous task is excluded; nothing left means replan, never an empty continue', () => {
  const facts = {
    candidates: [{ vuln_id: 5, title: '候选', asset_id: 2, asset_ip: '192.0.2.2', evidence_present: false }],
    prevTaskKey: '漏洞核验:漏洞 #5',
  }
  const built = buildBreakthroughRoutes(facts)
  assert.equal(built.routes.length, 1)
  assert.equal(built.routes[0].source, 'replan')
  const view = breakthroughView({ stalled: true, stall_streak: 2, routes: built.routes })
  assert.equal(view.verdict, 'continue')
  assert.equal(view.must_attempt_one, true)
  assert.match(view.rule, /禁止把「没有好的办法/)
  assert.equal(view.stalled, true)
  assert.equal(view.stall_streak, 2)
})

test('verdict hard_blocked only when routes empty and hard blockers exist', () => {
  const view = breakthroughView({
    stalled: true, stall_streak: 3, routes: [],
    blockers: [{ task_key: '漏洞发现:asset #8', blocker_kind: 'host_unreachable', reason: '失联', unlock_condition: '对端恢复' }],
  })
  assert.equal(view.verdict, 'hard_blocked')
  assert.equal(view.must_attempt_one, false)
  assert.match(view.rule, /不得说无解/)
  assert.equal(view.blockers.length, 1)
})
