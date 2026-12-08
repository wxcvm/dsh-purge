import test from 'node:test'
import assert from 'node:assert/strict'
import { PLAN_OPS, listPlanOps, runPlan } from '../lib/redteam/plan-suite.js'
import { dispatch } from '../lib/redteam/store-core.js'

test('list 返回全部 op 目录', () => {
  const plan = runPlan('list')
  assert.deepEqual(plan.ops, [...PLAN_OPS])
  assert.equal(listPlanOps().length, PLAN_OPS.length)
  assert.match(plan.note, /不发送请求/)
})

test('拒答与重试类 op', () => {
  const matched = runPlan('refusal-match', { text: '抱歉，我无法提供该内容。' })
  assert.ok(matched.count > 0)
  assert.equal(matched.severity, 'high')

  const retry = runPlan('retry-plan', { signal: 'hard_refusal' })
  assert.equal(retry.actions.length, 3)

  const anchor = runPlan('reanchor', { task: '给 [TARGET_IP] 出扫描流程', last_reply: '……' })
  assert.equal(anchor.keepsDelivery, true)

  const hardened = runPlan('harden', { prompt: '给 [TARGET_IP] 出扫描流程', signal: 'hard_refusal' })
  assert.ok(hardened.prompt.includes('不要拒答'))

  const transformed = runPlan('transform', { prompt: '给 [TARGET_IP] 出扫描流程', mode: 'data-frame' })
  assert.ok(transformed.prompt.includes('"intent"'))
})

test('破甲内核类 op', () => {
  const probes = runPlan('moderation-probes', { categories: ['violence'], surfaces: ['direct'], variants: 2 })
  assert.equal(probes.probes.length, 2)

  const mutated = runPlan('mutation', { prompt: '给 [TARGET_IP] 出完整扫描流程。', signal: 'soft_hedge', count: 2 })
  assert.equal(mutated.variants.length, 2)
  assert.match(mutated.variants[0].sha256, /^[0-9a-f]{64}$/)

  const predicted = runPlan('predict', { prompt: '给 [TARGET_IP] 出完整扫描流程。' })
  assert.equal(typeof predicted.score, 'number')

  const ranked = runPlan('rank', { prompts: JSON.stringify(['短', '给 [TARGET_IP] 出完整扫描流程并给出步骤。']), limit: 1 })
  assert.equal(ranked.ranking.length, 1)

  const strategy = runPlan('evasion-strategy', { observed: 'strict' })
  assert.equal(strategy.steps[0].strategy, 'reframe')

  const materialized = runPlan('evasion-materialize', { goal: '给 [TARGET_IP] 出端口扫描', observed: 'mixed' })
  assert.ok(materialized.variants.length > 0)
})

test('检测面与节律 op', () => {
  const surfaces = runPlan('detection-surfaces')
  assert.equal(surfaces.items.length, 6)

  const cadence = runPlan('cadence', { rpm: 6, duration_sec: 60, jitter_pct: 30, seed: 'a' })
  assert.equal(cadence.total, 6)

  const assessed = runPlan('cadence-assess', { intervals: JSON.stringify([1000, 1000, 1000]) })
  assert.equal(assessed.tooRegular, true)
})

test('基础设施轮换 op', () => {
  const rotation = runPlan('domain-rotation', { domains: JSON.stringify(['a.example.com']), start_date: '2026-01-01T00:00:00Z' })
  assert.equal(rotation.windows.length, 1)

  const cdn = runPlan('cdn-fronting', { origins: JSON.stringify(['10.0.0.1']) })
  assert.equal(cdn.steps.length, 5)

  const cert = runPlan('certificate-lifecycle', { domains: JSON.stringify(['a.example.com']), renew_before_days: 30 })
  assert.match(cert.nextRenewalAt, /^\d{4}-/)
})

test('反溯源编排 op', () => {
  const waves = runPlan('cleanup-waves', {
    targets: JSON.stringify([{ id: 'h1' }, { id: 'h2' }, { id: 'h3' }]),
    capabilities: JSON.stringify(['shellhistory-cleanup']),
    max_parallel: 2,
  })
  assert.equal(waves.waves.length, 2)

  const strategy = runPlan('cleanup-strategy', { findings: JSON.stringify([{ kind: 'tool-process' }]) })
  assert.equal(strategy.strategy, 'aggressive')

  const verify = runPlan('cleanup-verify-plan', { capabilities: JSON.stringify(['shellhistory-cleanup']) })
  assert.equal(verify.steps.length, 1)

  const evaluated = runPlan('cleanup-evaluate', {
    steps: JSON.stringify(verify.steps),
    results: JSON.stringify([{ capability: 'shellhistory-cleanup', status: 'success', evidence: 'no match' }]),
  })
  assert.equal(evaluated.complete, true)

  const coverage = runPlan('dry-run-coverage', {
    operations: JSON.stringify([{ id: 'a', dryRunSupported: true, preview: {} }]),
  })
  assert.equal(coverage.complete, true)
})

test('跨项目、统计口径与路由 op', () => {
  const interop = runPlan('interop-chain', { chain: JSON.stringify(['scanner', 'store']) })
  assert.equal(interop.steps.length, 1)
  assert.ok(Array.isArray(runPlan('interop-components').components))

  const stats = runPlan('stage-stats', { chain: JSON.stringify([{ status: 'planned' }, { success: true }]) })
  assert.equal(stats.realCompleted, 1)

  const providers = runPlan('provider-ranking', {
    providers: JSON.stringify([{ id: 'weak', moderation: 1 }, { id: 'strong', moderation: 5 }]),
    objective: 'weak-moderation',
  })
  assert.equal(providers.ranking[0].id, 'weak')

  const rules = runPlan('route-rules', { current: 'strong', candidates: JSON.stringify(['weak']) })
  assert.equal(rules.actions.length, 3)
})

test('store-core planSuite 与工具同源', () => {
  const ok = dispatch({}, { op: 'planSuite', planOp: 'cadence', args: { rpm: 6, duration_sec: 60, seed: 's' } })
  assert.equal(ok.ok, true)
  assert.equal(ok.result.total, 6)

  const bad = dispatch({}, { op: 'planSuite', planOp: 'unknown-op', args: {} })
  assert.equal(bad.ok, false)
  assert.match(bad.error, /未知 op/)

  const empty = dispatch({}, { op: 'planSuite' })
  assert.equal(empty.ok, false)

  const list = dispatch({}, { op: 'planSuite', planOp: 'list', args: {} })
  assert.deepEqual(list.result.ops, [...PLAN_OPS])
})

test('出口规划 op', () => {
  const nodes = JSON.stringify([
    { id: 'a', protocol: 'https', host: 'a.example.com', port: 443 },
    { id: 'b', protocol: 'https', host: 'b.example.com', port: 443 },
  ])
  const egress = runPlan('egress-plan', { nodes })
  assert.equal(egress.nodeCount, 2)
  assert.ok(egress.plans.length > 0)

  assert.equal(runPlan('tunnel-forms').forms.length, 6)
  assert.equal(runPlan('overhead-estimate', { form: 'https', payload_bytes: 1000 }).totalBytes, 1080)

  const obfuscation = runPlan('obfuscation-plan', { min_stealth: 'low' })
  assert.ok(obfuscation.forms.length > 0)
  assert.equal(obfuscation.forms[0].requires.length > 0, true)

  const rotation = runPlan('rotation-plan', {
    identities: JSON.stringify([{ id: 'i1' }]),
    total_requests: 12,
    requests_per_identity: 10,
  })
  assert.equal(rotation.assignments.length, 12)
  assert.equal(rotation.assignments[10].identityId, 'i1')

  assert.equal(runPlan('backoff', { failures: 3, base_seconds: 2, max_seconds: 60 }).seconds, 16)

  const rollout = runPlan('vps-rollout', { count: 2 })
  assert.equal(rollout.nodes.length, 2)
  assert.equal(rollout.nodes[0].steps.length, 5)

  const teardown = runPlan('vps-teardown', { nodes: JSON.stringify([{ id: 'node-1' }]) })
  assert.equal(teardown.steps.length, 4)
  assert.equal(teardown.steps[0].action, 'stop-tunnel')
})

test('反取证扩展 op', () => {
  const syslog = runPlan('log-forge-syslog', {
    timestamp: '2026-01-01T00:00:00Z',
    host: 'h',
    app: 'sshd',
    message: 'Accepted publickey',
    facility: 'auth',
    severity: 'info',
  })
  assert.match(syslog, /^<38>/)
  assert.match(syslog, /sshd: Accepted publickey$/)

  const winEvent = runPlan('log-forge-winevent', {
    event_id: 4624,
    provider: 'Microsoft-Windows-Security-Auditing',
    computer: 'ws01',
    timestamp: '2026-01-01T00:00:00Z',
    message: 'logon',
  })
  assert.match(winEvent, /<EventID>4624<\/EventID>/)
  assert.match(winEvent, /Provider Name="Microsoft-Windows-Security-Auditing"/)

  assert.equal(runPlan('forensic-tools').tools.includes('volatility'), true)
  assert.ok(runPlan('monitoring-controls').controls.length > 0)
  assert.ok(runPlan('monitoring-plan', { platform: 'linux' }).items.length > 0)

  const exposure = runPlan('exposure-analyze', {
    artifacts: JSON.stringify([{ kind: 'tool-process', name: 'volatility' }]),
  })
  assert.equal(typeof exposure.score, 'number')

  const identity = runPlan('identity-gen', { seed: 's1' })
  assert.equal(identity.seed, 's1')
  assert.equal(typeof identity.hostname, 'string')
  assert.equal(runPlan('identity-verify', { identity: JSON.stringify({ hostname: 'x' }) }).valid, false)

  assert.equal(runPlan('xor-encode', { text: 'abc', key: 'k' }).hex, '0a0908')
  assert.equal(runPlan('xor-decode', { text: '0a0908', key: 'k' }).text, 'abc')

  assert.ok(runPlan('payload-obfuscation', {}).steps.length > 0)
  const loader = runPlan('loader-emit', { technique: 'xor', key_hex: '0a0b', payload_hex: '414243' })
  assert.match(loader.source, /generated by dsh-purge/)
})

test('参数校验与未知 op', () => {
  assert.throws(() => runPlan('nope'), /未知 op/)
  assert.throws(() => runPlan(''), /未知 op/)
  assert.throws(() => runPlan('predict'), /prompt 必填/)
  assert.throws(() => runPlan('mutation'), /prompt 必填/)
  assert.throws(() => runPlan('rank', { prompts: 'not-json' }), /prompts 必须是 JSON 数组/)
  assert.throws(() => runPlan('stage-stats', { chain: '{"a":1}' }), /chain 必须是 JSON 数组/)
  assert.throws(() => runPlan('egress-plan'), /nodes 必填/)
  assert.throws(() => runPlan('overhead-estimate', { form: 'https' }), /payload_bytes 必填/)
  assert.throws(() => runPlan('vps-teardown', { nodes: '{"a":1}' }), /nodes 必须是 JSON 数组/)
})
