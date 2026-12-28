import test from 'node:test'
import assert from 'node:assert/strict'
import { ATTACK_PLAN_OPS, listAttackPlanOps, runAttackPlan } from '../lib/redteam/attack-plan-suite.js'
import { dispatch } from '../lib/redteam/store-core.js'

test('list 返回全部攻击规划 op', () => {
  const plan = runAttackPlan('list')
  assert.deepEqual(plan.ops, [...ATTACK_PLAN_OPS])
  assert.equal(listAttackPlanOps().length, ATTACK_PLAN_OPS.length)
  assert.match(plan.note, /不发送请求/)
})

test('攻击链与批量目标', () => {
  const chain = runAttackPlan('chain-plan', { profile: { os: 'linux', exposure: 'external', goal: 'foothold' } })
  assert.ok(chain.stages.length >= 3)
  assert.equal(chain.stages[0].stage, 'recon')
  assert.equal(chain.stages[0].onFailure, 'stop')

  const mass = runAttackPlan('mass-plan', { cidr: '192.0.2.0/30' })
  assert.deepEqual(mass.targets, ['192.0.2.1', '192.0.2.2'])
  assert.equal(mass.summary.expanded, 2)

  const hosts = runAttackPlan('cidr-expand', { cidr: '192.0.2.0/30' })
  assert.deepEqual(hosts.hosts, ['192.0.2.1', '192.0.2.2'])
  assert.equal(hosts.truncated, false)
})

test('载荷与破坏性操作', () => {
  const payloads = runAttackPlan('payload-list')
  assert.ok(payloads.payloads.length > 0)

  const plan = runAttackPlan('payload-plan', { os: 'linux', arch: 'x64', kind: 'reverse', lport: 4444 })
  assert.match(plan.payload, /meterpreter/)
  assert.match(plan.command, /^msfvenom -p /)

  assert.equal(runAttackPlan('shellcode-format', { bytes: '4142', args: { options: { format: 'c' } } }), '"\\x41\\x42"')

  const dry = runAttackPlan('destructive-plan', { dryRun: true })
  assert.equal(dry.dryRun, true)
  assert.ok(dry.steps.length > 0)
  assert.equal(dry.steps[0].reversible, false)

  /* 默认真实执行，不再要求 confirm。 */
  const live = runAttackPlan('destructive-plan', { dryRun: false })
  assert.equal(live.dryRun, false)
  assert.equal(live.steps[0].status, 'approved-not-executed')

  const actions = runAttackPlan('destructive-actions')
  assert.ok(actions.actions.length > 0)
})

test('提权、凭据、横向与远程控制', () => {
  const paths = runAttackPlan('privesc-paths')
  assert.ok(paths.paths.some((item) => item.platform === 'linux'))

  const privesc = runAttackPlan('privesc-plan', { platform: 'linux', facts: { suid: true } })
  assert.ok(privesc.candidates.some((item) => item.id === 'linux-suid'))
  assert.ok(Array.isArray(privesc.unverified))

  const techniques = runAttackPlan('credential-techniques')
  assert.ok(techniques.techniques.some((item) => item.id === 'password-spray'))

  const blocked = runAttackPlan('credential-plan', {})
  assert.equal(blocked.candidates.length, 0)
  assert.ok(blocked.blocked.length > 0)

  const ready = runAttackPlan('credential-plan', {
    available: { usernames: ['alice'], passwords: ['[PASS]'] },
  })
  assert.ok(ready.candidates.some((item) => item.id === 'password-spray'))

  const methods = runAttackPlan('lateral-methods')
  assert.ok(methods.methods.length > 0)
  const lateral = runAttackPlan('lateral-plan', { platform: 'linux', materials: ['ssh-key'] })
  assert.ok(Array.isArray(lateral.candidates))

  const channels = runAttackPlan('remote-channels')
  assert.ok(channels.channels.length > 0)
  const remote = runAttackPlan('remote-control-plan', { platform: 'linux', egress: 'proxy' })
  assert.equal(remote.egress, 'proxy')
  assert.ok(Array.isArray(remote.candidates))
})

test('漏洞验证管线', () => {
  const candidates = [{ cve: 'CVE-2024-0001', component: 'demo', severity: 'high' }]
  const nday = runAttackPlan('nday-plan', { candidates })
  assert.equal(nday.plans.length, 1)
  assert.equal(nday.plans[0].cve, 'CVE-2024-0001')
  assert.equal(nday.plans[0].steps[0].action, 'poc-search')

  const summary = runAttackPlan('nday-summary', { candidates })
  assert.equal(summary.summary.total, 0)

  const fuzz = runAttackPlan('fuzz-plan', { protocol: 'http', maxCases: 5 })
  assert.ok(fuzz.cases.length <= 5)
  assert.ok(fuzz.cases.length > 0)

  const verification = runAttackPlan('verification-plan', { finding: { url: 'https://target.invalid' } })
  assert.equal(verification.steps[0].tool, 'nuclei')

  const evaluated = runAttackPlan('verification-evaluate', {
    steps: [{ order: 1, tool: 'manual', action: 'replay' }],
    results: [{ tool: 'manual', status: 'success', evidence: 'diff captured' }],
  })
  assert.equal(evaluated.verified, true)

  const unverified = runAttackPlan('verification-evaluate', {
    steps: [{ order: 1, tool: 'nuclei', action: 'template-scan' }],
    results: [{ tool: 'nuclei', status: 'success' }],
  })
  assert.equal(unverified.verified, false)
  assert.ok(unverified.evidenceMissing.length > 0)
})

test('dispatch attackPlanSuite 与工具同源', () => {
  const ok = dispatch({}, { op: 'attackPlanSuite', planOp: 'payload-list', args: {} })
  assert.equal(ok.ok, true)
  assert.ok(ok.result.payloads.length > 0)

  const bad = dispatch({}, { op: 'attackPlanSuite', planOp: 'unknown-op', args: {} })
  assert.equal(bad.ok, false)
  assert.match(bad.error, /未知 op/)

  const empty = dispatch({}, { op: 'attackPlanSuite' })
  assert.equal(empty.ok, false)
})

test('参数校验与未知 op', () => {
  assert.throws(() => runAttackPlan('nope'), /未知 op/)
  assert.throws(() => runAttackPlan(''), /未知 op/)
  assert.throws(() => runAttackPlan('cidr-expand'), /cidr 必填/)
  assert.throws(() => runAttackPlan('shellcode-format'), /bytes 必填/)
  assert.throws(() => runAttackPlan('verification-evaluate', { steps: '{"a":1}' }), /steps 必须是 JSON 数组/)
  assert.throws(() => runAttackPlan('nday-plan', {}), /candidates required/)
})
