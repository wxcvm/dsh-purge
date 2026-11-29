import test from 'node:test'
import assert from 'node:assert/strict'
import { networkWithinScope, validateCampaignScope } from '../lib/redteam/scope-network.js'
import { ExploitAgent } from '../lib/redteam/agents/exploit-agent.js'
import { InternalAgent } from '../lib/redteam/agents/internal-agent.js'
import { PrivescEngine } from '../lib/redteam/privesc-engine.js'
import { PostExploitManager } from '../lib/redteam/post-exploit.js'
import { LateralExecutor } from '../lib/redteam/lateral-executor.js'

test('scope guard validates the entire network, not only its base address', () => {
  assert.equal(networkWithinScope('10.0.0.0/24', ['10.0.0.0/23']), true)
  assert.equal(networkWithinScope('10.0.0.0/23', ['10.0.0.0/24']), false)
  assert.equal(networkWithinScope('10.0.1.0/24', ['10.0.0.0/24']), false)
  assert.equal(networkWithinScope('2001:db8:1::/64', ['2001:db8::/32']), true)
  assert.equal(networkWithinScope('2001:db8:2::/64', ['2001:db8:1::/64']), false)
  assert.equal(validateCampaignScope('10.0.0.2', '10.0.1.0/24', ['10.0.0.0/24']).ok, false)
})

test('exploit dry-run has no shells, sessions, credentials, or access level', async () => {
  const result = await new ExploitAgent({ dryRun: true }).executeChain({ cve: 'CVE-2024-1', severity: 'critical' }, { ip: '192.0.2.1' })
  assert.equal(result.planned, true)
  assert.equal(result.success, false)
  assert.deepEqual(result.gained, { access_level: null, credentials: [], shells: [], sessions: [] })
  assert.equal(result.chain.every((step) => step.dryRun === true), true)
})

test('internal dry-run has no fabricated reconnaissance or exfiltration', async () => {
  const result = await new InternalAgent({ dryRun: true }).executeInternalChain('10.0.0.2', { username: 'a', password: 'b' })
  assert.equal(result.planned, true)
  assert.equal(result.assets_discovered, null)
  assert.equal(result.hosts_compromised, null)
  assert.equal(result.data_sources, null)
})

test('privesc requires explicit command and verifies privilege after execution', async () => {
  const calls = []
  const transport = { async execute(command) { calls.push(command); return { status: 'success', verified: true, stdout: command === 'id' ? 'uid=1000(user)' : '' } } }
  const engine = new PrivescEngine({ dryRun: false, transport })
  assert.equal((await engine.executePrivesc('x', { session: {} }, 'sudo-nopasswd')).error, 'explicit_privesc_command_required')
  const result = await engine.executePrivesc('x', { session: {}, command: 'authorized-command' }, 'sudo-nopasswd')
  assert.equal(result.success, false)
  assert.equal(result.newPrivilege, null)
  assert.deepEqual(calls, ['authorized-command', 'id'])
})

test('post-exploit real path returns observed info and never claims missing persistence', async () => {
  const transport = { async execute() { return { status: 'success', verified: true, stdout: 'uid=0(root)\nhost' } } }
  const manager = new PostExploitManager({ dryRun: false, transport })
  const info = await manager.gatherSystemInfo({ session: { id: 's' } }, 'linux')
  assert.equal(info.success, true)
  assert.equal(info.is_admin, true)
  const persist = await manager.establishPersistence({ session: { id: 's' } }, 'linux', {})
  assert.equal(persist.success, false)
  assert.equal(persist.error, 'explicit_payload_and_name_required')
})

test('lateral dry-run and unverified real execution never produce fabricated access', async () => {
  const dry = await new LateralExecutor({ dryRun: true }).executeSSH('192.0.2.1', {}, 'id')
  assert.equal(dry.success, false)
  assert.equal(dry.stdout, '')
  const real = await new LateralExecutor({ dryRun: false, transport: { async execute() { return { status: 'failed', verified: false, stderr: 'denied' } } } }).executeSSH('192.0.2.1', {}, 'id')
  assert.equal(real.success, false)
})
