/**
 * 反取证核心层测试：命令发射 / 审计存储 / 一致性修复 / 只读复核
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  classifyCommand,
  emitPhase,
  parsePhaseReport,
  encodeWindowsScript,
  needsCmdShell,
} from '../lib/redteam/anti-forensics/emit.js'
import { AuditVault, VAULT_FILE_NAME } from '../lib/redteam/anti-forensics/audit-vault.js'
import { arrangeWithCoherence, planCoherence } from '../lib/redteam/anti-forensics/coherence.js'
import {
  evaluateProbes,
  judgeProbe,
  parseDiskUsage,
  parseUsnJournal,
  parseWevtutilGli,
  probesFor,
} from '../lib/redteam/anti-forensics/verify-probe.js'

const KEY = 'a'.repeat(64)

test('emit: Windows 走 EncodedCommand 且 payload 可还原脚本', () => {
  const phase = emitPhase({ platform: 'windows', commands: ['wevtutil cl Security', 'fsutil usn deletejournal /d /n C:'] })
  assert.equal(phase.mode, 'encoded-command')
  assert.equal(phase.argvLeak, false)
  assert.equal(phase.commandCount, 2)
  const decoded = Buffer.from(phase.payload, 'base64').toString('utf16le')
  assert.match(decoded, /wevtutil cl Security/)
  assert.match(decoded, /\[purge\] 0 ok/)
  assert.equal(encodeWindowsScript(phase.script), phase.payload)
})

test('emit: Linux 走 stdin 脚本且 HISTFILE 置空', () => {
  const phase = emitPhase({ platform: 'linux', commands: ['rm -f /tmp/x', 'journalctl --rotate'] })
  assert.equal(phase.mode, 'stdin-script')
  assert.match(phase.payload, /export HISTFILE=\/dev\/null/)
  assert.ok(phase.payload.includes("printf '[purge] 1 %s"))
  assert.ok(phase.payload.includes('"$?"'))
})

test('emit: cmd 语义判定与阶段回执解析', () => {
  assert.equal(needsCmdShell('rd /s /q C:\\x'), true)
  assert.equal(needsCmdShell('Get-ChildItem C:\\x'), false)
  assert.equal(needsCmdShell('wevtutil cl System'), false)
  const report = parsePhaseReport('[purge] 0 ok\nnoise\n[purge] 1 fail\n[purge] 2 0')
  assert.equal(report.get(0), 'ok')
  assert.equal(report.get(1), 'fail')
  assert.equal(report.get(2), 'ok')
})

test('emit: 命令归类不暴露原文', () => {
  const clear = classifyCommand('wevtutil cl Security')
  assert.equal(clear.commandClass, 'log-channel-clear')
  assert.equal(clear.commandDigest.length, 32)
  assert.equal(classifyCommand('auditpol /clear /y').commandClass, 'audit-policy')
  assert.equal(classifyCommand('utmpdump -r < /tmp/x').commandClass, 'utmp-edit')
})

test('vault: 默认纯内存，不落盘', () => {
  const vault = new AuditVault({})
  const entry = vault.record({ type: 'OPERATION_EXECUTED', command: 'wevtutil cl Security', capabilityId: 'eventlog-security' })
  assert.equal(vault.persist, false)
  assert.equal(entry.commandDigest.length, 32)
  assert.equal(entry.command, undefined)
  assert.equal('command' in entry, false)
})

test('vault: 给密钥才落盘，且读回不含命令原文', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'purge-vault-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const vault = new AuditVault({ dir, key: KEY, persist: true })
  vault.record({ type: 'OPERATION_EXECUTED', command: 'wevtutil cl Security', capabilityId: 'eventlog-security', fields: { auditId: 'a1' } })
  assert.equal(vault.persist, true)
  assert.ok(existsSync(join(dir, VAULT_FILE_NAME)))
  const rows = vault.readAll()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].capabilityId, 'eventlog-security')
  assert.equal(rows[0].command, undefined)
})

test('vault: destroy 覆写并删除文件', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'purge-vault-destroy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const vault = new AuditVault({ dir, key: KEY, persist: true })
  vault.record({ type: 'COMPLETE', fields: { auditId: 'a1' } })
  const result = vault.destroy()
  assert.equal(result.wiped, true)
  assert.equal(existsSync(join(dir, VAULT_FILE_NAME)), false)
  assert.equal(vault.size, 0)
})

test('coherence: 清通道前先清审计策略，避免 1102/104', () => {
  const plan = planCoherence({ capabilities: ['eventlog-security'], platform: 'windows' })
  const pre = plan.phases.pre.flatMap((item) => item.commands)
  assert.ok(pre.includes('auditpol /clear /y'))
  assert.ok(plan.residuals.includes('audit-policy-reset'))
})

test('coherence: wtmp 走按行裁剪而不是整份删除', () => {
  const plan = planCoherence({ capabilities: ['wtmp-erase'], platform: 'linux' })
  const pre = plan.phases.pre.flatMap((item) => item.commands)
  assert.ok(pre.some((command) => command.includes('utmpdump')))
  assert.ok(pre.some((command) => command.includes('utmpdump -r')))
})

test('coherence: timestomp 无修复命令时必须进 unresolved', () => {
  const plan = planCoherence({ capabilities: ['file-metadata-spoof'], platform: 'windows' })
  assert.equal(plan.phases.post.length, 0)
  assert.ok(plan.unresolved.some((item) => item.residual === 'si-fo-divergence'))
})

test('coherence: 序列顺序为 pre → 能力 → post', () => {
  const arranged = arrangeWithCoherence({ capabilities: ['eventlog-security', 'usn-journal-clear'], platform: 'windows' })
  assert.deepEqual(arranged.sequence.map((item) => item.stage), ['pre', 'capabilities', 'post'])
  assert.ok(arranged.sequence[0].commands.includes('auditpol /clear /y'))
  assert.ok(arranged.sequence[2].commands.some((command) => command.includes('createjournal')))
})

test('verify: wevtutil / usn / disk-usage 解析', () => {
  assert.deepEqual(
    parseWevtutilGli('numberOfRecords: 0\nlastRecordId: 12\nfileSize: 69632'),
    { records: 0, lastRecordId: 12, fileSize: 69632 },
  )
  assert.equal(parseUsnJournal('Journal ID: 0xabc123\nMaximum Size: 0x2000000').journalId, '0xabc123')
  assert.equal(parseDiskUsage('Archived and active journals take up 12.3M in the file system.').bytes, Math.round(12.3 * 1024 * 1024))
})

test('verify: 判定 cleared / residual / unknown', () => {
  const security = { id: 'wevtutil-security', capability: 'eventlog-security', parser: 'wevtutil-gli', clearWhen: 'records-zero' }
  assert.equal(judgeProbe({ probe: security, stdout: 'numberOfRecords: 0' }).status, 'cleared')
  assert.equal(judgeProbe({ probe: security, stdout: 'numberOfRecords: 42' }).status, 'residual')
  assert.equal(judgeProbe({ probe: security, stdout: 'garbage' }).status, 'unknown')
})

test('verify: unknown 不算清除，complete 只在全 cleared 时成立', () => {
  const rows = [
    { capability: 'a', status: 'cleared', evidence: 'ok' },
    { capability: 'b', status: 'unknown', evidence: '' },
  ]
  const result = evaluateProbes({ rows })
  assert.equal(result.complete, false)
  assert.deepEqual(result.unknown, ['b'])
  assert.equal(evaluateProbes({ rows: [rows[0]] }).complete, true)
})

test('verify: 按平台与能力筛探针', () => {
  const windows = probesFor({ platform: 'windows', capabilities: ['eventlog-security'] })
  assert.equal(windows.length, 1)
  assert.equal(windows[0].capability, 'eventlog-security')
  assert.equal(probesFor({ platform: 'darwin' }).length, 0)
})
