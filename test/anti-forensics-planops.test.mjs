/**
 * 规划套件里的反取证 op 测试：derive / phases / guard / self-plan
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PLAN_OPS, runPlan } from '../lib/redteam/plan-suite.js'

function fixtureHome(t) {
  const root = mkdtempSync(join(tmpdir(), 'purge-planops-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'sessions'), { recursive: true })
  writeFileSync(join(root, 'sessions', 'a.jsonl'), '{"cmd":"ls"}\n')
  mkdirSync(join(root, 'logs'), { recursive: true })
  writeFileSync(join(root, 'logs', 'x.log'), 'x'.repeat(128))
  mkdirSync(join(root, 'redteam'), { recursive: true })
  writeFileSync(join(root, 'redteam', 'db.json'), '{}')
  return root
}

test('plan ops: 四个反取证 op 已登记', () => {
  for (const op of ['cleanup-derive', 'cleanup-phases', 'cleanup-guard', 'cleanup-self-plan']) {
    assert.ok(PLAN_OPS.includes(op), op + ' 应在 PLAN_OPS')
  }
})

test('plan ops: cleanup-derive 从命令推出能力与阶段', () => {
  const result = runPlan('cleanup-derive', {
    platform: 'linux',
    executed: [{ command: 'ssh root@[TARGET_IP]' }, { command: 'journalctl --rotate' }],
  })
  assert.ok(result.capabilities.includes('syslog-erase-linux'))
  assert.ok(result.capabilities.includes('journal-erase-systemd'))
  assert.ok(result.artifacts.length > 0)
  assert.equal(result.unknown.length, 0)
})

test('plan ops: cleanup-derive 缺少 executed 直接报错', () => {
  assert.throws(() => runPlan('cleanup-derive', { platform: 'linux' }), /executed/)
})

test('plan ops: cleanup-phases 自动带一致性前置命令', () => {
  const result = runPlan('cleanup-phases', {
    platform: 'windows',
    capabilities: ['eventlog-security', 'srum-clear'],
  })
  assert.deepEqual(result.active, [3, 6])
  const phase3 = result.phases.find((item) => item.id === 3)
  assert.ok(phase3.preCommands.includes('auditpol /clear /y'), 'phase 3 必须带审计策略前置')
  assert.ok(result.coherence.residuals.includes('audit-policy-reset'))
  assert.ok(result.waves.length >= 2)
})

test('plan ops: cleanup-guard 分级', () => {
  const abort = runPlan('cleanup-guard', { platform: 'windows', processes: ['volatility.exe -f mem.raw'] })
  assert.equal(abort.level, 'abort')
  const watch = runPlan('cleanup-guard', { platform: 'windows', services: ['Sysmon64'] })
  assert.equal(watch.level, 'watch')
  assert.equal(runPlan('cleanup-guard', { platform: 'linux' }).level, 'clear')
})

test('plan ops: cleanup-self-plan 只读并保留证据组', (t) => {
  const home = fixtureHome(t)
  const result = runPlan('cleanup-self-plan', { home, project: join(home, 'none'), groups: ['cache'] })
  const actions = new Map(result.actions.map((item) => [item.id, item]))
  assert.equal(actions.get('dsh-logs').action, 'delete')
  assert.equal(actions.get('dsh-redteam').action, 'keep', '靶标库是交付证据')
  assert.ok(result.totals.deleteBytes > 0)
  assert.equal(typeof result.totals.keepBytes, 'number')
})

test('plan ops: cleanup-fingerprint 生成档案并给自洽结论', () => {
  const result = runPlan('cleanup-fingerprint', { seed: 'engage-01', family: 'chrome' })
  assert.equal(result.profile.family, 'chrome')
  assert.match(result.profile.userAgent, /Chrome\/\d+/)
  assert.equal(result.audit.coherent, true)
  const drift = runPlan('cleanup-fingerprint', {
    seed: 'engage-01',
    family: 'chrome',
    observed: { userAgent: 'curl/8.0.0' },
  })
  assert.ok(drift.audit.conflicts.some((item) => item.id === 'observed-ua-drift'))
})

test('plan ops: cleanup-egress-binding 一目标一出口', () => {
  const result = runPlan('cleanup-egress-binding', {
    assets: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    exits: [{ id: 'e1' }, { id: 'e2' }],
  })
  assert.equal(result.pairs.length, 2)
  assert.deepEqual(result.unassigned, ['c'])
  assert.equal(result.shortfall, 1)
  const reused = runPlan('cleanup-egress-binding', {
    assets: [{ id: 'a' }],
    exits: [{ id: 'e1' }],
    assignments: [{ exit: 'e1', asset: 'a' }, { exit: 'e1', asset: 'b' }],
  })
  assert.ok(reused.conflicts.some((item) => item.id === 'exit-reuse'))
})

test('plan ops: cleanup-dns 抓明文与 ECS', () => {
  const plain = runPlan('cleanup-dns', { mode: 'plain', ecs: true, proxy_dns: false })
  assert.equal(plain.safe, false)
  assert.ok(plain.findings.some((item) => item.id === 'plaintext-dns'))
  assert.ok(plain.findings.some((item) => item.id === 'ecs-enabled'))
  const doh = runPlan('cleanup-dns', { mode: 'doh', proxy_dns: true, servers: ['https://[DOMAIN]/dns-query'] })
  assert.equal(doh.safe, true)
})
