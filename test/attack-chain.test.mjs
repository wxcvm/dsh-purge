import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STAGES,
  expandCidr,
  planChain,
  planMassTargets,
  runChain,
} from '../lib/redteam/attack-chain/index.js'

test('planChain 外部无凭据生成侦察到清理的阶段序列', () => {
  const plan = planChain({ profile: { os: 'linux', exposure: 'external', goal: 'foothold' } })
  const stages = plan.stages.map((stage) => stage.stage)
  assert.deepEqual(stages, ['recon', 'scan', 'assess', 'exploit', 'spray-sensitive', 'cleanup'])
  assert.ok(plan.stages.every((stage) => stage.requires.length >= 0 && stage.produces.length > 0))
  assert.deepEqual(plan.branches.map((branch) => branch.from), ['exploit'])
  assert.match(plan.note, /不发起任何请求/)
})

test('planChain 内部有凭据时跳过侦察并包含横向', () => {
  const plan = planChain({ profile: { exposure: 'internal', credentials: true, goal: 'domain' } })
  const stages = plan.stages.map((stage) => stage.stage)
  assert.ok(!stages.includes('recon'))
  assert.ok(stages.includes('lateral'))
  assert.ok(stages.includes('privesc'))
  assert.ok(!stages.includes('spray-sensitive'))
})

test('planChain 的 data 目标包含外带与降级分支，include 可裁剪', () => {
  const plan = planChain({ profile: { goal: 'data', exposure: 'external', credentials: true } })
  const stages = plan.stages.map((stage) => stage.stage)
  assert.ok(stages.includes('exfil'))
  assert.ok(plan.branches.some((branch) => branch.from === 'lateral'))

  const trimmed = planChain({ profile: { goal: 'domain' }, include: ['assess'] })
  assert.deepEqual(trimmed.stages.map((stage) => stage.stage), ['assess'])
  assert.deepEqual([...STAGES].slice(0, 3), ['recon', 'scan', 'assess'])
})

test('runChain 默认真实执行并调用执行器', async () => {
  const plan = planChain({ profile: { goal: 'foothold' } })
  let called = 0
  const result = await runChain({ plan, executors: { recon: async () => { called += 1; return { status: 'success' } } } })
  assert.equal(result.dryRun, false)
  assert.ok(called > 0, '默认执行必须真正调用执行器')
})

test('runChain 显式 dryRun:true 只规划不调用执行器', async () => {
  const plan = planChain({ profile: { goal: 'foothold' } })
  let called = 0
  const result = await runChain({ plan, dryRun: true, executors: { recon: async () => { called += 1; return { status: 'success' } } } })
  assert.equal(result.dryRun, true)
  assert.equal(result.status, 'planned')
  assert.equal(called, 0)
  assert.ok(result.trace.every((entry) => entry.status === 'planned'))
})

test('runChain 按执行器结果记录轨迹并合并证据', async () => {
  const plan = planChain({ profile: { goal: 'foothold' }, include: ['recon', 'scan', 'cleanup'] })
  const result = await runChain({
    plan,
    dryRun: false,
    executors: {
      recon: async () => ({ status: 'success', evidence: { asset_id: 1 } }),
      scan: async () => ({ status: 'failed', error: 'timeout' }),
      cleanup: async () => ({ status: 'success', evidence: { receipt: 'r1' } }),
    },
  })
  assert.equal(result.status, 'partial')
  assert.deepEqual(result.evidence, { asset_id: 1, receipt: 'r1' })
  assert.deepEqual(result.trace.map((entry) => entry.status), ['success', 'failed', 'success'])
  assert.match(result.note, /unsupported/)
})

test('runChain 对缺失执行器记 unsupported 且不伪造成功', async () => {
  const plan = planChain({ profile: { goal: 'foothold' }, include: ['assess'] })
  const result = await runChain({ plan, dryRun: false, executors: {} })
  assert.equal(result.trace[0].status, 'unsupported')
  assert.equal(result.status, 'failed')
})

test('runChain 按 onFailure 走降级并在预算耗尽时停止', async () => {
  const plan = planChain({ profile: { goal: 'foothold' }, include: ['assess', 'exploit', 'spray-sensitive'] })
  const result = await runChain({
    plan,
    dryRun: false,
    executors: {
      assess: async () => ({ status: 'success' }),
      exploit: async () => ({ status: 'failed' }),
      'spray-sensitive': async () => ({ status: 'success', evidence: { cred: 'x' } }),
    },
  })
  assert.equal(result.trace[1].status, 'failed')
  assert.equal(result.trace[2].status, 'success')
  assert.equal(result.trace[2].fallback, true)
  assert.deepEqual(result.evidence, { cred: 'x' })
  assert.equal(result.status, 'partial')
})

test('runChain 拒绝空计划与非法执行器返回', async () => {
  await assert.rejects(() => runChain({}), /plan.stages required/)
  const plan = planChain({ profile: { goal: 'foothold' }, include: ['recon'] })
  const result = await runChain({ plan, dryRun: false, executors: { recon: async () => ({ status: 'bogus' }) } })
  assert.equal(result.trace[0].status, 'failed')
  assert.equal(result.status, 'failed')
})

test('expandCidr 剔除网络与广播地址并支持截断', () => {
  const range = expandCidr('10.0.0.0/29')
  assert.deepEqual(range.hosts, ['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4', '10.0.0.5', '10.0.0.6'])
  assert.equal(range.truncated, false)

  const single = expandCidr('192.168.1.7/32')
  assert.deepEqual(single.hosts, ['192.168.1.7'])

  const pair = expandCidr('192.168.1.6/31')
  assert.deepEqual(pair.hosts, ['192.168.1.6', '192.168.1.7'])

  const capped = expandCidr('10.0.0.0/24', { maxHosts: 3 })
  assert.equal(capped.hosts.length, 3)
  assert.equal(capped.truncated, true)

  assert.throws(() => expandCidr('10.0.0.0/33'), /prefix/)
  assert.throws(() => expandCidr('10.0.0.256/24'), /invalid cidr ip/)
})

test('planMassTargets 应用排除、端口去重与分批', () => {
  const plan = planMassTargets({
    cidr: '10.0.0.0/28',
    ports: [80, 443, 80],
    concurrency: 4,
    exclude: ['10.0.0.2', '10.0.0.8/31'],
  })
  assert.deepEqual(plan.ports, [80, 443])
  assert.ok(!plan.targets.includes('10.0.0.2'))
  assert.ok(!plan.targets.includes('10.0.0.8'))
  assert.ok(!plan.targets.includes('10.0.0.9'))
  assert.deepEqual(plan.batches.map((batch) => batch.index), [1, 2, 3])
  assert.ok(plan.batches.every((batch) => batch.targets.length <= 4))
  assert.equal(plan.summary.excluded, 3)
  assert.match(plan.note, /未发起扫描/)
})

test('planMassTargets 校验输入', () => {
  assert.throws(() => planMassTargets({}), /cidr required/)
  assert.throws(() => planMassTargets({ cidr: '10.0.0.0/24', ports: '80' }), /ports must be an array/)
  assert.throws(() => planMassTargets({ cidr: '10.0.0.0/24', ports: [0] }), /invalid port/)
  assert.throws(() => planMassTargets({ cidr: '10.0.0.0/24', exclude: ['bad'] }), /invalid exclude/)
})
