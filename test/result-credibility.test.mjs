import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { countOrNull, countRealCompleted, summarizeStageChain } from '../lib/redteam/result-credibility.js'
import { C2Manager } from '../lib/redteam/c2-manager.js'
import { ExploitExecutor } from '../lib/redteam/exploit-executor.js'
import { ExploitAgent } from '../lib/redteam/agents/exploit-agent.js'
import { EvidenceLedger } from '../lib/redteam/evidence-ledger.mjs'

test('summarizeStageChain 区分计划/模拟/成功/失败/跳过', () => {
  const stats = summarizeStageChain([
    { stage: 'a', status: 'planned', dryRun: true },
    { stage: 'b', success: true, dryRun: false },
    { stage: 'c', status: 'failed', error: 'boom' },
    { stage: 'd', status: 'skipped' },
    { stage: 'e' },
    { stage: 'f', success: true },
  ])
  assert.equal(stats.total, 6)
  assert.equal(stats.simulated, 1)
  assert.equal(stats.realCompleted, 2)
  assert.equal(stats.failed, 1)
  assert.equal(stats.skipped, 1)
  assert.equal(stats.unknown, 1)
  assert.equal(countRealCompleted([{ success: true }, { dryRun: true, success: true }]), 1)
  assert.equal(summarizeStageChain(null).total, 0)
})

test('countOrNull 不把未执行伪装成 0', () => {
  assert.equal(countOrNull(undefined), null)
  assert.equal(countOrNull(null), null)
  assert.equal(countOrNull(3), 3)
  assert.equal(countOrNull('4'), 4)
  assert.equal(countOrNull(-1), null)
  assert.equal(countOrNull('x'), null)
})

test('C2 injectShellcode 如实返回失败，不把 false 洗成成功', async () => {
  const manager = new C2Manager()
  manager.connections.set('fake', { injectShellcode: async () => ({ success: false, pid: 7 }) })
  const failed = await manager.injectShellcode('fake', 'session-1', Buffer.from('00'), 1234)
  assert.equal(failed.success, false)
  assert.equal(failed.pid, 7)

  manager.connections.set('ok', { injectShellcode: async () => ({ success: true }) })
  const ok = await manager.injectShellcode('ok', 'session-1', Buffer.from('00'), 42)
  assert.equal(ok.success, true)
  assert.equal(ok.pid, 42)
})

test('ExploitAgent.generateReport 只统计真实成功阶段', () => {
  const report = ExploitAgent.prototype.generateReport.call({}, {
    success: true,
    chain: [
      { stage: 'plan', status: 'planned', dryRun: true },
      { stage: 'real', success: true },
      { stage: 'fail', status: 'failed' },
    ],
  })
  assert.equal(report.stages_completed, 1)
  assert.equal(report.stages_total, 3)
  assert.equal(report.stages_simulated, 1)
  assert.equal(report.stages_failed, 1)
})

test('trackGainedAccess 拒绝空值、未知类型与重复记录', async () => {
  let changes = 0
  const store = { db: { prepare: () => ({ run: () => ({ changes }) }) } }
  const executor = new ExploitExecutor(store, { msfBridge: {} })

  const empty = await executor.trackGainedAccess('credential', '   ')
  assert.equal(empty.ok, false)
  assert.equal(empty.error, 'value required')

  const unsupported = await executor.trackGainedAccess('cookie', 'a=b')
  assert.equal(unsupported.ok, false)
  assert.match(unsupported.error, /unsupported type/)

  changes = 0
  const duplicate = await executor.trackGainedAccess('credential', 'u:p')
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.duplicate, true)

  changes = 1
  const ok = await executor.trackGainedAccess('access', 'root@10.0.0.9')
  assert.equal(ok.ok, true)
  assert.equal(ok.type, 'access')
})

test('证据台账显式标注来源未核验', () => {
  const db = new DatabaseSync(':memory:')
  const ledger = new EvidenceLedger(db)
  const recorded = ledger.record({
    operation: 'nmap_scan',
    parameters: { target: '10.0.0.5' },
    result: { ports: [22] },
    source_agent: 'recon-agent',
    engagement_id: 'eng-1',
  })
  assert.equal(recorded.ok, true)
  const rows = ledger.list({ engagement_id: 'eng-1' })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].provenance.trust, 'unverified')
  assert.equal(rows[0].provenance.declared_source_agent, 'recon-agent')
  assert.match(rows[0].provenance.note, /哈希仅保证记录一致性/)
  db.close()
})
