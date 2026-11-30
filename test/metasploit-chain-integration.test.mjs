import test from 'node:test'
import assert from 'node:assert/strict'

import { ExploitExecutor } from '../lib/redteam/exploit-executor.js'
import { ExploitAgent } from '../lib/redteam/agents/exploit-agent.js'

function createMockBridge({ snapshots = [[]], executeResult, commandOutput = '' } = {}) {
  const executeCalls = []
  const commandCalls = []
  let listCalls = 0
  return {
    mode: 'rpc',
    executeCalls,
    commandCalls,
    get listCalls() { return listCalls },
    async executeModule(module, options, dryRun) {
      executeCalls.push({ module, options, dryRun })
      return typeof executeResult === 'function'
        ? executeResult(module, options, dryRun)
        : executeResult
    },
    async listSessions() {
      const index = Math.min(listCalls, snapshots.length - 1)
      listCalls += 1
      return snapshots[index]
    },
    async executeCommand(sessionId, command) {
      commandCalls.push({ sessionId, command })
      return typeof commandOutput === 'function'
        ? commandOutput(sessionId, command)
        : commandOutput
    },
  }
}

function createMockExecutor(execResult, bridge = createMockBridge()) {
  const calls = []
  return {
    msf: bridge,
    calls,
    async searchExploit() {
      return {
        success: true,
        results: [{ id: 'fixture-msf', path: 'exploit/fixture/module', platform: 'linux', verified: true }],
      }
    },
    async executeMetasploitExploit(module, target, options, dryRun) {
      calls.push({ module, target, options, dryRun })
      return execResult
    },
  }
}

test('ExploitExecutor 把全部 RPC 连接与认证选项传给 MetasploitBridge', () => {
  const executor = new ExploitExecutor(null, {
    msfMode: 'rpc',
    msfPath: '[MSF_PATH]',
    rpcUrl: 'https://rpc.fixture:7443/custom-api',
    rpcHost: 'rpc-ignored.fixture',
    rpcPort: 55553,
    rpcSsl: true,
    rpcUsername: 'fixture-user',
    rpcPassword: 'fixture-password',
    rpcToken: 'fixture-token',
    rpcTimeout: 1234,
  })

  assert.equal(executor.msf.mode, 'rpc')
  assert.equal(executor.msf.msfPath, '[MSF_PATH]')
  assert.equal(executor.msf.rpcUrl, 'https://rpc.fixture:7443/custom-api')
  assert.equal(executor.msf.rpcHost, 'rpc-ignored.fixture')
  assert.equal(executor.msf.rpcPort, 55553)
  assert.equal(executor.msf.rpcSsl, true)
  assert.equal(executor.msf.rpcUsername, 'fixture-user')
  assert.equal(executor.msf.rpcPassword, 'fixture-password')
  assert.equal(executor.msf.rpcToken, 'fixture-token')
  assert.equal(executor.msf.rpcTimeout, 1234)
})

test('dry-run 不列举会话，并保持 verified/shell/session/job 零战果', async () => {
  const bridge = createMockBridge({
    executeResult: {
      success: true,
      dryRun: true,
      handler_cmd: 'fixture handler',
      job_id: 91,
      sessions: [{ id: '91', type: 'meterpreter' }],
    },
  })
  const executor = new ExploitExecutor(null, { msfMode: 'rpc', msfBridge: bridge })

  const result = await executor.executeMetasploitExploit(
    'exploit/fixture/module',
    { rhosts: '192.0.2.10', rport: 445 },
    { waitMs: 100, pollInterval: 1 },
    true,
  )

  assert.equal(result.success, true)
  assert.equal(result.dryRun, true)
  assert.equal(result.verified, false)
  assert.equal(result.shell_session, null)
  assert.equal(result.session_type, null)
  assert.equal(result.session, null)
  assert.deepEqual(result.sessions, [])
  assert.equal(result.proof, null)
  assert.equal(result.job_id, null)
  assert.equal(bridge.listCalls, 0)
  assert.equal(bridge.executeCalls.length, 1)
  assert.equal(bridge.executeCalls[0].dryRun, true)
})

test('job_id 和既有会话都不是新战果；无新会话时 verified=false', async () => {
  const existing = { id: '4', type: 'meterpreter', info: 'pre-existing' }
  const bridge = createMockBridge({
    snapshots: [[existing], [existing]],
    executeResult: { success: true, status: 'submitted', job_id: 4, uuid: 'job-only' },
  })
  const executor = new ExploitExecutor(null, { msfMode: 'rpc', msfBridge: bridge })

  const result = await executor.executeMetasploitExploit(
    'exploit/fixture/module',
    { rhosts: '192.0.2.11' },
    { waitMs: 0, pollInterval: 1 },
    false,
  )

  assert.equal(result.success, true)
  assert.equal(result.status, 'submitted')
  assert.equal(result.job_id, 4)
  assert.equal(result.verified, false)
  assert.equal(result.shell_session, null)
  assert.equal(result.session_type, null)
  assert.deepEqual(result.sessions, [])
  assert.equal(result.proof, null)
  assert.equal(bridge.listCalls, 2, '执行前基线 + 执行后即时检查')
})

test('有限轮询只接受 listSessions 基线之外的真实新会话', async () => {
  const existing = { id: '1', type: 'shell' }
  const fresh = { id: '2', type: 'meterpreter', via_exploit: 'exploit/fixture/module' }
  const bridge = createMockBridge({
    snapshots: [[existing], [existing], [existing, fresh]],
    executeResult: { success: true, status: 'submitted', job_id: 77, uuid: 'new-session-job' },
  })
  const executor = new ExploitExecutor(null, { msfMode: 'rpc', msfBridge: bridge })

  const result = await executor.executeMetasploitExploit(
    'exploit/fixture/module',
    { rhosts: '192.0.2.12' },
    { waitMs: 100, pollInterval: 1 },
    false,
  )

  assert.equal(result.success, true)
  assert.equal(result.status, 'session_opened')
  assert.equal(result.verified, true)
  assert.equal(result.shell_session, '2')
  assert.equal(result.session_type, 'meterpreter')
  assert.notEqual(result.shell_session, String(result.job_id))
  assert.deepEqual(result.session, fresh)
  assert.deepEqual(result.sessions, [fresh])
  assert.deepEqual(result.proof, {
    source: 'metasploit.session.list', session_id: '2', session_type: 'meterpreter',
  })
  assert.equal(bridge.listCalls, 3)
})

test('ExploitAgent 传递轮询参数，并通过显式 bridge adapter 使用 meterpreter 会话', async () => {
  const bridge = createMockBridge({ commandOutput: 'uid=0(root)\nfixture-host\n' })
  const executor = createMockExecutor({
    success: true,
    verified: true,
    status: 'session_opened',
    job_id: 88,
    shell_session: '12',
    session_type: 'meterpreter',
    session: { id: '12', type: 'meterpreter' },
  }, bridge)
  const agent = new ExploitAgent({ dryRun: false, exploitExecutor: executor })

  const result = await agent.executeChain(
    { cve: 'CVE-FIXTURE', component: 'fixture', severity: 'critical' },
    { ip: '192.0.2.20', port: 445, os: 'linux' },
    'nday-first',
    { waitMs: 25, pollInterval: 1, deployC2: false, persist: false, users: [], passwords: [] },
  )

  assert.equal(result.success, true, JSON.stringify(result))
  assert.equal(executor.calls.length, 1)
  assert.equal(executor.calls[0].dryRun, false)
  assert.equal(executor.calls[0].options.waitMs, 25)
  assert.equal(executor.calls[0].options.pollInterval, 1)

  const shell = result.gained.shells[0]
  assert.equal(shell.type, 'meterpreter')
  assert.equal(shell.session_id, '12')
  assert.equal(shell.verified, true)
  assert.equal(shell.session.type, 'meterpreter')
  assert.notEqual(shell.session.type, 'local')
  assert.equal(shell.session.sessionId, '12')
  assert.equal(shell.session.bridge_adapter.type, 'metasploit-rpc')
  assert.equal(shell.session.bridge_adapter.supported, true)
  assert.equal(result.gained.sessions[0], shell.session)

  // gatherSystemInfo 必须经 bridge adapter 调用 RPC，而不是退回 local SessionTransport。
  assert.equal(bridge.commandCalls.length, 1)
  assert.equal(bridge.commandCalls[0].sessionId, '12')
  assert.match(bridge.commandCalls[0].command, /^id;/)
  assert.equal(result.gained.access_level, 'admin')

  const command = await shell.session.bridge_adapter.execute(
    'getuid', shell.session, { dryRun: false },
  )
  assert.equal(command.status, 'success')
  assert.equal(command.verified, true)
  assert.equal(command.stdout, 'uid=0(root)\nfixture-host\n')
  assert.equal(command.exitCode, null, 'RPC 没有进程退出码，不伪造 0')
  assert.equal(command.sessionId, '12')
})

test('Agent 对 executor 的 job-only 返回保持未验证，不构造 shell', async () => {
  const executor = createMockExecutor({ success: true, verified: false, job_id: 19 })
  const agent = new ExploitAgent({ dryRun: false, exploitExecutor: executor })

  const result = await agent._exploitNdayFirst(
    { cve: 'CVE-FIXTURE' }, { ip: '192.0.2.21', port: 445 }, {},
  )

  assert.equal(result.success, false)
  assert.equal(result.reason, 'exploit_unverified')
  assert.equal('shell' in result, false)
})

test('Agent dry-run 不调用 executor，gained 四类战果均为空', async () => {
  let called = false
  const executor = {
    async searchExploit() { called = true; throw new Error('unexpected search') },
    async executeMetasploitExploit() { called = true; throw new Error('unexpected execution') },
  }
  const agent = new ExploitAgent({ dryRun: true, exploitExecutor: executor })

  const result = await agent.executeChain(
    { cve: 'CVE-FIXTURE', severity: 'critical' },
    { ip: '192.0.2.22', port: 445 },
    'nday-first',
    {},
  )

  assert.equal(result.success, false)
  assert.equal(result.planned, true)
  assert.equal(result.dryRun, true)
  assert.deepEqual(result.gained, {
    access_level: null, credentials: [], shells: [], sessions: [],
  })
  assert.equal(called, false)
})
