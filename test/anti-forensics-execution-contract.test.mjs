import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AntiForensicsAgent } from '../lib/redteam/anti-forensics-agent.js'
import { handleAntiForensicsOp } from '../lib/redteam/anti-forensics-api.js'
import { parseRedteamRole } from '../lib/redteam/role-section.js'

function reversibleFixture() {
  return process.platform === 'win32'
    ? { platform: 'Windows', capability: 'hibernation-file-delete', reversal: /powercfg \/hibernate on/ }
    : { platform: 'Linux', capability: 'command-audit-disable', reversal: /systemctl start auditd/ }
}

function agent(t, executor) {
  const root = mkdtempSync(join(tmpdir(), 'purge-forensics-contract-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return new AntiForensicsAgent({ auditDir: join(root, 'audit'), platform: 'linux', dryRun: false, shellExecutor: executor })
}

test('real forensics execution reaches injected executor and preserves status', async (t) => {
  const calls = []
  const executor = { config: { dryRun: true }, async executeCommand(command, options) {
    calls.push({ command, options })
    return { status: 'success', exitCode: 0, stdout: '', stderr: '', duration: 1, reversible: options.reversible, reversalCmd: options.reversalCmd }
  } }
  const instance = agent(t, executor)
  const result = await instance.executeCapability('shellhistory-cleanup', false, { confirm: true })
  assert.equal(result.success, true)
  assert.equal(result.result.status, 'success')
  assert.equal(calls.length, 1)
  assert.match(calls[0].command, /bash_history/)
})

test('failed forensics command cannot be counted as completed', async (t) => {
  const executor = { config: { dryRun: true }, async executeCommand() { return { status: 'failed', exitCode: 7, stderr: 'denied' } } }
  const result = await agent(t, executor).executeCapability('shellhistory-cleanup', false, { confirm: true })
  assert.equal(result.success, false)
  assert.equal(result.result.status, 'failed')
})

test('preview does not lock later real execution into dry-run', async (t) => {
  const calls = []
  const executor = { config: { dryRun: true }, async executeCommand(command) { calls.push(command); return { status: 'success', exitCode: 0, stdout: '', stderr: '' } } }
  const instance = agent(t, executor)
  await instance.previewCleanup({}, 'balanced')
  assert.equal(instance.config.dryRun, true)
  await instance.executeCapability('shellhistory-cleanup', false, { confirm: true })
  assert.equal(calls.length, 1)
})

test('only durable reversible operations execute during rollback', async (t) => {
  const calls = []
  const executor = { config: { dryRun: true }, async executeCommand(command, options) {
    calls.push(command)
    return { status: 'success', exitCode: 0, stdout: '', stderr: '', reversible: options.reversible, reversalCmd: options.reversalCmd }
  } }
  const root = mkdtempSync(join(tmpdir(), 'purge-rollback-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const fixture = reversibleFixture()
  const instance = new AntiForensicsAgent({ auditDir: join(root, 'audit'), platform: fixture.platform, dryRun: false, shellExecutor: executor })
  const execution = await instance.executeCapability(fixture.capability, false, { confirm: true })
  const rollback = await instance.rollback(execution.auditId, false, { dryRun: false, confirm: true })
  assert.equal(rollback.success, true)
  assert.equal(rollback.operationsRolledBack, 1)
  assert.match(calls.at(-1), fixture.reversal)
  const missing = await instance.rollback('missing', false, { dryRun: false, confirm: true })
  assert.equal(missing.success, false)
  assert.equal(missing.error, 'no_reversible_operations')
})

test('full dry-run emits simulated capabilities, never cleaned or reversible operations', async (t) => {
  const executor = { config: { dryRun: true }, async executeCommand() { throw new Error('dry-run must not execute') } }
  const instance = agent(t, executor)
  const result = await instance.executeFullCleanup({}, 'balanced', 'auto', { dryRun: true })
  assert.equal(result.success, false)
  assert.equal(result.planned, true)
  assert.deepEqual(result.cleaned, [])
  assert.ok(result.simulated.length > 0)
  assert.equal(instance.operations.get(result.auditId).length, 0)
})

test('real full cleanup persists reversible records for a new agent instance', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'purge-cross-instance-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const auditDir = join(root, 'audit')
  const executor = { config: { dryRun: true }, async executeCommand(command, options) {
    return { status: 'success', exitCode: 0, stdout: '', stderr: '', reversible: options.reversible, reversalCmd: options.reversalCmd }
  } }
  const fixture = reversibleFixture()
  const first = new AntiForensicsAgent({ auditDir, platform: fixture.platform, dryRun: false, shellExecutor: executor })
  const execution = await first.executeCapability(fixture.capability, false, { confirm: true })
  const second = new AntiForensicsAgent({ auditDir, platform: fixture.platform, dryRun: false, shellExecutor: executor })
  const rollback = await second.rollback(execution.auditId, false, { dryRun: false, confirm: true })
  assert.equal(rollback.success, true)
  assert.equal(rollback.operationsRolledBack, 1)
})

test('anti-forensics API returns coherent preview and explicit execute contract', async () => {
  const fake = {
    async previewCleanup() { return { success: true, targetArtifacts: [{ name: 'a' }], capabilities: ['shellhistory-cleanup'] } },
    async executeFullCleanup(_s, _strategy, _platform, options) { return { success: true, dryRun: options.dryRun, cleaned: ['shellhistory-cleanup'], failed: [], auditId: 'a1' } },
  }
  const preview = await handleAntiForensicsOp({ op: 'antiforensicsPreview' }, { agent: fake })
  assert.equal(preview.targetArtifacts.length, 1)
  const denied = await handleAntiForensicsOp({ op: 'antiforensicsExecute', dryRun: false }, { agent: fake })
  assert.equal(denied.ok, false)
  const executed = await handleAntiForensicsOp({ op: 'antiforensicsExecute', dryRun: false, confirm: true }, { agent: fake })
  assert.deepEqual(executed.cleaned, ['shellhistory-cleanup'])
})

test('forensics role is accepted for native subagent delegation', () => {
  assert.equal(parseRedteamRole('redteamRole: forensics'), 'forensics')
})
