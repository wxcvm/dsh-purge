import test from 'node:test'
import assert from 'node:assert/strict'
import {
  backoffSeconds,
  estimateOverhead,
  listTunnelForms,
  planNodeRollout,
  planObfuscation,
  planRotation,
  planTeardown,
} from '../lib/redteam/egress-ops/index.js'

test('planObfuscation 按开销与可检出度过滤并排序', () => {
  const plan = planObfuscation({ maxOverheadPct: 20, minStealth: 'low' })
  assert.deepEqual(plan.forms.map((form) => form.id), ['https', 'quic', 'wss'])
  assert.ok(plan.rejected.every((item) => item.reason.startsWith('overhead>')))
  assert.match(plan.note, /未建连/)

  const stealth = planObfuscation({ maxOverheadPct: 300, minStealth: 'low' })
  assert.ok(stealth.rejected.some((item) => item.reason === 'detectability>low'))
  assert.deepEqual(stealth.forms.map((form) => form.id), ['https', 'quic', 'wss'])

  const medium = planObfuscation({ minStealth: 'medium' })
  assert.ok(medium.forms.some((form) => form.id === 'doh'))
  assert.ok(!medium.forms.some((form) => form.id === 'dns'))
})

test('planObfuscation 支持显式形态与未知形态拒绝', () => {
  const explicit = planObfuscation({ forms: ['wss'] })
  assert.deepEqual(explicit.forms.map((form) => form.id), ['wss'])
  assert.throws(() => planObfuscation({ forms: ['ftp'] }), /unknown form/)
  assert.throws(() => planObfuscation({ minStealth: 'extreme' }), /unknown minStealth/)
  assert.ok(listTunnelForms().every((form) => Array.isArray(form.requires)))
})

test('estimateOverhead 计算开销与总量', () => {
  const https = estimateOverhead({ form: 'https', payloadBytes: 1000 })
  assert.deepEqual(https, { form: 'https', payloadBytes: 1000, overheadPct: 8, overheadBytes: 80, totalBytes: 1080 })
  assert.equal(estimateOverhead({ form: 'dns', payloadBytes: 10 }).overheadBytes, 20)
  assert.throws(() => estimateOverhead({ form: 'ftp', payloadBytes: 1 }), /unknown form/)
  assert.throws(() => estimateOverhead({ form: 'https', payloadBytes: -1 }), /payloadBytes/)
})

test('planRotation 按每身份请求数轮换', () => {
  const plan = planRotation({
    identities: [{ id: 'ip-a' }, { id: 'ip-b' }],
    totalRequests: 5,
    requestsPerIdentity: 2,
  })
  assert.deepEqual(plan.assignments.map((item) => item.identityId), ['ip-a', 'ip-a', 'ip-b', 'ip-b', 'ip-a'])
  assert.deepEqual(plan.assignments.map((item) => item.request), [1, 2, 3, 4, 5])
  assert.equal(plan.cycles, 3)
  assert.match(plan.note, /不发送请求/)
})

test('planRotation 校验输入', () => {
  assert.throws(() => planRotation({ identities: [], totalRequests: 1 }), /identities required/)
  assert.throws(() => planRotation({ identities: [{}], totalRequests: 1 }), /identity.id required/)
  assert.throws(() => planRotation({ identities: [{ id: 'a' }], totalRequests: 0 }), /totalRequests/)
  assert.throws(() => planRotation({ identities: [{ id: 'a' }], totalRequests: 1, requestsPerIdentity: 0 }), /requestsPerIdentity/)
})

test('backoffSeconds 指数增长并封顶，抖动确定', () => {
  assert.equal(backoffSeconds({ failures: 0 }).seconds, 2)
  assert.equal(backoffSeconds({ failures: 3 }).seconds, 16)
  assert.equal(backoffSeconds({ failures: 99 }).seconds, 60)

  const first = backoffSeconds({ failures: 2, jitterPct: 50, seed: 'x' })
  const second = backoffSeconds({ failures: 2, jitterPct: 50, seed: 'x' })
  assert.deepEqual(first, second)
  assert.ok(first.seconds >= 8 && first.seconds <= 12)

  assert.throws(() => backoffSeconds({ failures: -1 }), /failures/)
  assert.throws(() => backoffSeconds({ failures: 1, baseSeconds: 0 }), /baseSeconds/)
  assert.throws(() => backoffSeconds({ failures: 1, jitterPct: 101 }), /jitterPct/)
})

test('planNodeRollout 生成节点与五阶段检查', () => {
  const plan = planNodeRollout({ provider: 'acme', region: 'sg', count: 2, roles: ['egress', 'relay'] })
  assert.equal(plan.nodes.length, 2)
  assert.deepEqual(plan.nodes.map((node) => node.id), ['node-1', 'node-2'])
  assert.equal(plan.nodes[0].steps.length, 5)
  assert.deepEqual(plan.nodes[0].steps.map((step) => step.id), ['provision', 'harden', 'tunnel', 'verify', 'teardown'])
  assert.ok(plan.nodes[0].steps.every((step) => step.status === 'planned' && step.checks.length >= 3))
  assert.match(plan.note, /未调用任何云 API/)

  const defaults = planNodeRollout()
  assert.equal(defaults.nodes[0].provider, '[PROVIDER]')
  assert.throws(() => planNodeRollout({ count: 0 }), /count must be 1..50/)
})

test('planTeardown 固定顺序并校验节点', () => {
  const plan = planTeardown({ nodes: [{ id: 'node-1' }, { id: 'node-2' }, {}] })
  assert.deepEqual(plan.nodes, ['node-1', 'node-2'])
  assert.deepEqual(plan.steps.map((step) => step.action), ['stop-tunnel', 'revoke-keys', 'delete-resources', 'verify-billing'])
  assert.match(plan.note, /未执行任何操作/)
  assert.throws(() => planTeardown({ nodes: [] }), /nodes required/)
})
