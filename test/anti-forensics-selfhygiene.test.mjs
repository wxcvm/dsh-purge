/**
 * P2 层测试：本机痕迹（self-hygiene）与链路指纹（network fingerprint）
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  SELF_GROUPS,
  SELF_TARGETS,
  applySelfHygiene,
  enumerateSelfTargets,
  planSelfHygiene,
  verifySelfHygiene,
} from '../lib/redteam/anti-forensics/self-hygiene.js'
import {
  FINGERPRINT_FAMILIES,
  auditDnsLeak,
  auditFingerprintCoherence,
  fingerprintProfile,
  planExitBinding,
} from '../lib/redteam/anti-forensics/network-fingerprint.js'

function fixtureHome(t) {
  const root = mkdtempSync(join(tmpdir(), 'purge-self-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'sessions'), { recursive: true })
  writeFileSync(join(root, 'sessions', 'a.jsonl'), '{"cmd":"nmap"}\n')
  mkdirSync(join(root, 'logs'), { recursive: true })
  writeFileSync(join(root, 'logs', 'x.log'), 'x'.repeat(200))
  mkdirSync(join(root, 'redteam'), { recursive: true })
  writeFileSync(join(root, 'redteam', 'db.json'), '{}'.repeat(50))
  writeFileSync(join(root, '.credentials.yaml'), 'key: value\n')
  writeFileSync(join(root, '.bash_history'), 'ls\n')
  return root
}

test('self: 目标清单分组合法、id 唯一', () => {
  const ids = SELF_TARGETS.map((target) => target.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const target of SELF_TARGETS) {
    assert.ok(SELF_GROUPS.includes(target.group), target.id + ' group')
    assert.ok(['home', 'project', 'localappdata', 'appdata', 'temp'].includes(target.root), target.id + ' root')
    assert.ok(['dir', 'file', 'glob'].includes(target.kind), target.id + ' kind')
  }
})

test('self: 枚举给出文件数与字节，缺失目标标 exists=false', (t) => {
  const home = fixtureHome(t)
  const report = enumerateSelfTargets({ home, project: join(home, 'missing-project'), localAppData: '', appData: '' })
  const sessions = report.targets.find((item) => item.id === 'dsh-sessions')
  assert.equal(sessions.exists, true)
  assert.equal(sessions.files, 1)
  assert.ok(sessions.bytes > 0)
  const missing = report.targets.find((item) => item.id === 'dsh-credential')
  assert.equal(missing, undefined, '凭据目标 id 是 dsh-credentials')
  assert.equal(report.targets.find((item) => item.id === 'dsh-credentials').exists, true)
})

test('self: 计划按 groups 选区，未选组标 keep', (t) => {
  const home = fixtureHome(t)
  const report = enumerateSelfTargets({ home, project: join(home, 'p'), localAppData: '', appData: '' })
  const plan = planSelfHygiene({ report, groups: ['session', 'cache', 'shell'], ageDays: 1 })
  const byId = new Map(plan.actions.map((item) => [item.id, item]))
  assert.equal(byId.get('dsh-credentials').action, 'keep')
  assert.equal(byId.get('dsh-redteam').action, 'keep')
  assert.equal(byId.get('dsh-sessions').action, 'keep', 'ageDays=1 内仍在使用，保留')
  assert.equal(byId.get('dsh-logs').action, 'delete')
  assert.equal(byId.get('bash-history').action, 'delete')
  assert.ok(plan.totals.deleteBytes > 0)
})

test('self: 未知分组直接报错', () => {
  assert.throws(() => planSelfHygiene({ report: { targets: [] }, groups: ['nope'] }), /未知分组/)
})

test('self: applySelfHygiene 只对 delete 项调用 runner', async () => {
  const plan = { actions: [
    { id: 'x', action: 'delete', bytes: 10 },
    { id: 'y', action: 'keep', bytes: 5 },
  ] }
  const calls = []
  const result = await applySelfHygiene(plan, { runner: (action) => { calls.push(action.id); return { ok: true } } })
  assert.deepEqual(calls, ['x'])
  assert.equal(result.executed, 1)
  assert.equal(result.failed, 0)
})

test('self: 内置 runner 删除目标文件', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'purge-self-run-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const target = join(root, 'gone.txt')
  writeFileSync(target, 'x')
  const result = await applySelfHygiene({ actions: [{ id: 'g', action: 'delete', path: target, bytes: 1, files: 1 }] })
  assert.equal(result.executed, 1)
  assert.equal(existsSync(target), false)
})

test('self: 复核区分 cleared/partial/residual', () => {
  const before = { targets: [
    { id: 'a', group: 'cache', bytes: 100 },
    { id: 'b', group: 'cache', bytes: 100 },
    { id: 'c', group: 'cache', bytes: 100 },
  ] }
  const after = { targets: [
    { id: 'a', group: 'cache', bytes: 0 },
    { id: 'b', group: 'cache', bytes: 40 },
    { id: 'c', group: 'cache', bytes: 100 },
  ] }
  const report = verifySelfHygiene({ before, after, groups: ['cache'] })
  assert.equal(report.cleared, 1)
  assert.equal(report.partial, 1)
  assert.deepEqual(report.residual, ['c'])
  assert.equal(report.freedBytes, 160)
})

test('fingerprint: 同 seed 同输出，UA 与 CH 同族', () => {
  const a = fingerprintProfile({ seed: 'engage-01', family: 'chrome' })
  const b = fingerprintProfile({ seed: 'engage-01', family: 'chrome' })
  assert.deepEqual(a, b)
  assert.match(a.userAgent, /Chrome\/\d+/)
  assert.ok(a.headers['sec-ch-ua-platform'])
  assert.equal(a.tlsProfile.alpn.includes('h2'), true)
})

test('fingerprint: 未知族报错，curl 不发 CH', () => {
  assert.throws(() => fingerprintProfile({ seed: 'x', family: 'nope' }), /未知指纹族/)
  const curl = fingerprintProfile({ seed: 'x', family: 'curl' })
  assert.equal(curl.clientHints, false)
  assert.deepEqual(curl.headers, {})
})

test('fingerprint: 自洽性检查抓出 UA/TLS/CH 矛盾', () => {
  const chrome = fingerprintProfile({ seed: 'a', family: 'chrome' })
  assert.equal(auditFingerprintCoherence({ profile: chrome }).coherent, true)

  const noTls = { ...chrome, tlsProfile: null }
  const bad = auditFingerprintCoherence({ profile: noTls })
  assert.equal(bad.coherent, false)
  assert.ok(bad.conflicts.some((item) => item.id === 'ua-without-tls'))

  const firefoxWithHints = fingerprintProfile({ seed: 'a', family: 'firefox' })
  firefoxWithHints.clientHints = true
  assert.ok(auditFingerprintCoherence({ profile: firefoxWithHints }).conflicts.some((item) => item.id === 'ch-without-browser'))

  const drift = auditFingerprintCoherence({ profile: chrome, observed: { userAgent: 'curl/8.0.0' } })
  assert.ok(drift.conflicts.some((item) => item.id === 'observed-ua-drift'))
})

test('fingerprint: 出口不足时不允许多目标共用', () => {
  const plan = planExitBinding({ assets: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], exits: [{ id: 'e1' }, { id: 'e2' }] })
  assert.equal(plan.pairs.length, 2)
  assert.deepEqual(plan.unassigned, ['c'])
  assert.equal(plan.shortfall, 1)
  assert.match(plan.note, /宁可分批/)

  const reused = planExitBinding({
    assets: [{ id: 'a' }, { id: 'b' }],
    exits: [{ id: 'e1' }],
    assignments: [{ exit: 'e1', asset: 'a' }, { exit: 'e1', asset: 'b' }],
  })
  assert.ok(reused.conflicts.some((item) => item.id === 'exit-reuse'))
})

test('fingerprint: DNS 泄漏面', () => {
  const plain = auditDnsLeak({ mode: 'plain', ecs: true, proxyDns: false })
  assert.equal(plain.safe, false)
  assert.ok(plain.findings.some((item) => item.id === 'plaintext-dns'))
  assert.ok(plain.findings.some((item) => item.id === 'ecs-enabled'))
  assert.ok(plain.findings.some((item) => item.id === 'dns-bypasses-proxy'))
  const doh = auditDnsLeak({ mode: 'doh', ecs: false, proxyDns: true, servers: ['https://dns.example/dns-query'] })
  assert.equal(doh.safe, true)
})

test('fingerprint: 族清单可枚举', () => {
  assert.ok(FINGERPRINT_FAMILIES.length >= 4)
  for (const family of FINGERPRINT_FAMILIES) {
    assert.ok(family.id && family.label)
    assert.equal(typeof family.ua, 'function')
    assert.ok(Array.isArray(family.alpn))
  }
})
