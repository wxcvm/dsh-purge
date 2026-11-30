import test from 'node:test'
import assert from 'node:assert/strict'
import {
  listInteropComponents,
  planInterop,
} from '../lib/redteam/interop/index.js'
import { createHandoff, verifyHandoff } from '../lib/redteam/interop/handoff.js'

test('listInteropComponents 返回五个组件的契约', () => {
  const components = listInteropComponents()
  assert.equal(components.length, 5)
  for (const component of components) {
    assert.ok(component.provides.length > 0)
    assert.ok(component.consumes.length > 0)
    assert.ok(component.transport)
  }
})

test('planInterop 校验契约并标出缺口', () => {
  const plan = planInterop({ chain: ['scanner', 'store'] })
  assert.equal(plan.complete, false)
  assert.deepEqual(plan.steps[0].handoffFields, ['finding'])
  assert.deepEqual(plan.steps[0].missing, ['session', 'asset-intel'])
  assert.equal(plan.gaps.length, 1)
  assert.equal(plan.gaps[0].at, 'scanner->store')

  const full = planInterop({ chain: ['scanner', 'store', 'artex'] })
  assert.equal(full.steps.length, 2)
  assert.equal(full.complete, false)
  assert.match(full.note, /未调用任何组件/)
})

test('planInterop 拒绝短链、未知组件与重复组件', () => {
  assert.throws(() => planInterop({}), /at least 2/)
  assert.throws(() => planInterop({ chain: ['scanner'] }), /at least 2/)
  assert.throws(() => planInterop({ chain: ['scanner', 'nope'] }), /unknown component/)
  assert.throws(() => planInterop({ chain: ['store', 'store'] }), /duplicate/)
})

test('createHandoff 生成可校验信封', () => {
  const payload = { asset_id: 7, note: 'x' }
  const envelope = createHandoff({ from: 'scanner', to: 'store', kind: 'finding', payload, nonce: 'n1', at: '2026-01-01T00:00:00Z' })
  assert.equal(envelope.from, 'scanner')
  assert.equal(envelope.to, 'store')
  assert.equal(envelope.kind, 'finding')
  assert.equal(envelope.nonce, 'n1')
  assert.match(envelope.payloadHash, /^[0-9a-f]{64}$/)
  assert.deepEqual(verifyHandoff(envelope, payload), { valid: true, reason: 'ok' })
})

test('createHandoff 的哈希与字段顺序无关', () => {
  const a = createHandoff({ from: 'a', to: 'b', payload: { x: 1, y: 2 }, nonce: 'n' })
  const b = createHandoff({ from: 'a', to: 'b', payload: { y: 2, x: 1 }, nonce: 'n' })
  assert.equal(a.payloadHash, b.payloadHash)
})

test('verifyHandoff 检测载荷篡改与结构错误', () => {
  const payload = { a: 1 }
  const envelope = createHandoff({ from: 'a', to: 'b', payload })
  assert.equal(verifyHandoff(envelope, { a: 2 }).reason, 'payload-mismatch')
  assert.equal(verifyHandoff(null, payload).reason, 'envelope-required')
  assert.equal(verifyHandoff({ ...envelope, schemaVersion: 9 }, payload).reason, 'unsupported-schema')
  assert.equal(verifyHandoff({ ...envelope, from: '' }, payload).reason, 'missing-endpoints')
  assert.equal(verifyHandoff({ ...envelope, payloadHash: 'x' }, payload).reason, 'invalid-hash')
})

test('createHandoff 校验参数', () => {
  assert.throws(() => createHandoff({ to: 'b' }), /from required/)
  assert.throws(() => createHandoff({ from: 'a' }), /to required/)
  assert.throws(() => createHandoff({ from: 'a', to: 'b', kind: 'Bad Kind' }), /invalid kind/)
  assert.throws(() => createHandoff({ from: 'a', to: 'b', at: 'not-a-date' }), /invalid at/)
})
