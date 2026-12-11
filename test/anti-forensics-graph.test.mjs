/**
 * P1 层测试：取证面图谱 / 痕量推导 / 阶段编排 / 采集检测 / 端点解析
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ARTIFACTS,
  getArtifact,
  listArtifacts,
  phaseSummary,
} from '../lib/redteam/anti-forensics/artifact-graph.js'
import { deriveCapabilities, deriveTraces, TRACE_RULES } from '../lib/redteam/anti-forensics/trace-derive.js'
import { PHASES, phaseGate, planPhases } from '../lib/redteam/anti-forensics/phase-plan.js'
import { analyzeLiveGuard, collectCommands } from '../lib/redteam/anti-forensics/live-guard.js'
import { endpointSupports, resolveEndpoint } from '../lib/redteam/anti-forensics/endpoint.js'

test('graph: 条目唯一、字段合法、两平台都有覆盖', () => {
  const ids = ARTIFACTS.map((artifact) => artifact.id)
  assert.equal(new Set(ids).size, ids.length, 'artifact id 不能重复')
  for (const artifact of ARTIFACTS) {
    assert.ok(['windows', 'linux'].includes(artifact.platform), artifact.id + ' platform')
    assert.ok(Number.isInteger(artifact.phase) && artifact.phase >= 0 && artifact.phase <= 9, artifact.id + ' phase')
    assert.ok(typeof artifact.capability === 'string' && artifact.capability.length > 0, artifact.id + ' capability')
    assert.ok(['critical', 'high', 'medium', 'low', 'info'].includes(artifact.risk), artifact.id + ' risk')
    assert.ok(['file', 'registry', 'channel', 'service', 'journal', 'process'].includes(artifact.kind), artifact.id + ' kind')
  }
  const win = phaseSummary('windows')
  const lnx = phaseSummary('linux')
  assert.ok(win.total >= 70, 'Windows 取证面应 >= 70，实际 ' + win.total)
  assert.ok(lnx.total >= 60, 'Linux 取证面应 >= 60，实际 ' + lnx.total)
})

test('graph: 关键取证面都在（USN/Amcache/SRUM/ActivitiesCache/lastlog/btmp/WEF）', () => {
  for (const id of ['win-usn-journal', 'win-amcache', 'win-srum', 'win-activities-cache', 'win-search-index', 'lnx-wtmp', 'lnx-btmp', 'lnx-lastlog', 'lnx-audit-log']) {
    assert.ok(getArtifact(id), id + ' 应存在于图谱')
  }
  assert.equal(getArtifact('win-usn-journal').coherenceGroup, 'mft')
})

test('graph: 按能力与阶段筛选', () => {
  const security = listArtifacts('windows', { capability: 'eventlog-security' })
  assert.equal(security.length, 1)
  assert.equal(security[0].channel, 'Security')
  const phaseThree = listArtifacts('linux', { phases: [3] })
  assert.ok(phaseThree.every((artifact) => artifact.phase === 3))
})

test('derive: wevtutil cl 推出通道与 USN/MFT', () => {
  const derived = deriveTraces({ platform: 'windows', executed: [{ command: 'wevtutil cl Security' }] })
  const ids = derived.artifacts.map((artifact) => artifact.id)
  assert.ok(ids.includes('win-eventlog-security'))
  assert.ok(ids.includes('win-usn-journal'))
  assert.equal(derived.traces[0].commandClass, 'log-channel-clear')
  assert.equal(derived.traces[0].commandDigest.length, 32)
})

test('derive: 未命中规则仍记 shell 历史', () => {
  const derived = deriveTraces({ platform: 'linux', executed: [{ command: 'echo hello > /dev/null' }] })
  assert.ok(derived.unknown.length >= 1)
  assert.ok(derived.artifacts.some((artifact) => artifact.id === 'lnx-bash-history'))
})

test('derive: 能力集按阶段从低到高', () => {
  const derived = deriveCapabilities({ platform: 'linux', executed: [{ command: 'ssh root@[TARGET_IP]' }, { command: 'journalctl --rotate' }] })
  assert.ok(derived.capabilities.includes('syslog-erase-linux'))
  assert.ok(derived.capabilities.includes('journal-erase-systemd'))
  const phases = Object.keys(derived.byPhase).map(Number)
  assert.deepEqual([...new Set(phases)].sort((a, b) => a - b), phases)
})

test('derive: 规则表本身可枚举', () => {
  assert.ok(TRACE_RULES.length >= 20)
  for (const rule of TRACE_RULES) {
    assert.ok(rule.id && rule.reason && Array.isArray(rule.artifacts))
    assert.ok(rule.match instanceof RegExp)
  }
})

test('phase: 0–9 全部定义且 gate 合法', () => {
  assert.equal(PHASES.length, 10)
  for (const phase of PHASES) {
    assert.ok(['none', 'warn', 'block'].includes(phase.gate), phase.key)
    assert.ok(typeof phase.name === 'string')
  }
})

test('phase: 能力按图谱阶段归位，block 门禁停后续', () => {
  const artifacts = [
    { id: 'a', phase: 3, capability: 'eventlog-security' },
    { id: 'b', phase: 6, capability: 'srum-clear' },
    { id: 'c', phase: 6, capability: 'amcache-entry-clear' },
  ]
  const plan = planPhases({ capabilities: ['eventlog-security', 'srum-clear', 'amcache-entry-clear'], artifacts, maxParallel: 2 })
  assert.deepEqual(plan.active, [3, 6])
  assert.equal(plan.phases.find((phase) => phase.id === 6).capabilities.length, 2)
  const blocked = phaseGate({ phase: plan.phases.find((phase) => phase.id === 3), failed: true })
  assert.equal(blocked.proceed, false)
  const warned = phaseGate({ phase: plan.phases.find((phase) => phase.id === 1), failed: true })
  assert.equal(warned.proceed, true)
})

test('phase: 并发阶段切波且不超上限', () => {
  const artifacts = [3, 4, 5, 6].map((index) => ({ id: 'x' + index, phase: 6, capability: 'cap' + index }))
  const plan = planPhases({ capabilities: ['cap3', 'cap4', 'cap5', 'cap6'], artifacts, maxParallel: 2 })
  assert.equal(plan.waves.length, 2)
  assert.equal(plan.waves[0].items.length, 2)
})

test('guard: 实时采集判 abort，单服务判 watch', () => {
  const abort = analyzeLiveGuard({ platform: 'windows', processes: ['volatility.exe -f mem.raw'] })
  assert.equal(abort.level, 'abort')
  assert.equal(abort.blocked, true)
  const watch = analyzeLiveGuard({ platform: 'windows', services: ['Sysmon64'] })
  assert.equal(watch.level, 'watch')
  const clear = analyzeLiveGuard({ platform: 'linux', processes: ['nginx'] })
  assert.equal(clear.level, 'clear')
  const remote = analyzeLiveGuard({ platform: 'linux', configs: ['*.* @@10.0.0.5:514'] })
  assert.ok(remote.findings.some((item) => item.id === 'rsyslog-remote'))
})

test('guard: 每个平台都给盘点命令', () => {
  assert.equal(collectCommands('windows').length, 3)
  assert.equal(collectCommands('linux').length, 3)
  assert.deepEqual(collectCommands('darwin'), [])
})

test('endpoint: local / ssh / 未登记通道', () => {
  const local = resolveEndpoint({})
  assert.equal(local.type, 'local')
  assert.equal(local.local, true)

  const ssh = resolveEndpoint({ endpoint: 'ssh:bad host' })
  assert.equal(ssh.ok, false, '含空格的 host 必须拒绝')

  const sshOk = resolveEndpoint({ endpoint: 'ssh:ops@10.0.0.9' })
  assert.equal(sshOk.ok, true)
  assert.deepEqual(sshOk.argv.slice(0, 3), ['ssh', '-T', '-o'])
  assert.equal(sshOk.stdin, true)

  const missing = resolveEndpoint({ endpoint: 'tunnel:7', tunnels: [] })
  assert.equal(missing.ok, false)
  assert.match(missing.error, /未登记/)

  const tunnel = resolveEndpoint({ endpoint: 'tunnel:7', tunnels: [{ id: 7, status: 'active', kind: 'socks5', listen: '127.0.0.1:1080' }] })
  assert.equal(tunnel.ok, true)
  assert.equal(tunnel.transport, 'socks5')
})

test('endpoint: 本机平台不一致时拒绝，远端不受宿主限制', () => {
  const local = resolveEndpoint({})
  const hostFamily = process.platform === 'win32' ? 'windows' : process.platform
  assert.equal(endpointSupports({ endpoint: local, platform: hostFamily }).ok, true)
  const other = hostFamily === 'windows' ? 'linux' : 'windows'
  assert.equal(endpointSupports({ endpoint: local, platform: other }).ok, false)
  const remote = resolveEndpoint({ endpoint: 'ssh:10.0.0.9' })
  assert.equal(endpointSupports({ endpoint: remote, platform: other }).ok, true)
})
