import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assessCadence,
  listDetectionSurfaces,
  planDetectionEvasion,
  planRequestCadence,
} from '../lib/redteam/detection-evasion.js'

test('listDetectionSurfaces 覆盖六类网络检测面', () => {
  const surfaces = listDetectionSurfaces()
  assert.equal(surfaces.length, 6)
  assert.deepEqual(surfaces.map((surface) => surface.id), [
    'ids-signature', 'waf', 'ndr', 'netflow-volume', 'tls-fingerprint', 'dns-pattern',
  ])
  for (const surface of surfaces) {
    assert.ok(surface.telemetry.length > 0)
    assert.ok(surface.gaps.length > 0)
    assert.ok(surface.actions.length > 0)
  }
})

test('planDetectionEvasion 过滤与未验证标注', () => {
  const plan = planDetectionEvasion({ surfaces: ['waf'], objective: '降低单 IP 频率' })
  assert.equal(plan.items.length, 1)
  assert.equal(plan.items[0].id, 'waf')
  assert.equal(plan.items[0].verification, 'not-verified')
  assert.equal(plan.objective, '降低单 IP 频率')
  assert.match(plan.note, /未连接任何检测系统/)
  assert.throws(() => planDetectionEvasion({ surfaces: ['quantum'] }), /unknown surface/)
})

test('planRequestCadence 生成确定性间隔', () => {
  const first = planRequestCadence({ requestsPerMinute: 6, durationSec: 60, jitterPct: 30, seed: 'a' })
  const second = planRequestCadence({ requestsPerMinute: 6, durationSec: 60, jitterPct: 30, seed: 'a' })
  assert.deepEqual(first, second)
  assert.equal(first.total, 6)
  assert.equal(first.baseIntervalMs, 10000)
  assert.equal(first.intervals.length, 6)
  assert.ok(first.intervals.every((value) => value >= 1))
  assert.match(first.note, /未发送任何请求/)
})

test('planRequestCadence 的上限与参数校验', () => {
  const capped = planRequestCadence({ requestsPerMinute: 6000, durationSec: 86400 })
  assert.ok(capped.total <= 5000)
  assert.throws(() => planRequestCadence({ requestsPerMinute: 0 }), /requestsPerMinute/)
  assert.throws(() => planRequestCadence({ durationSec: 0 }), /durationSec/)
  assert.throws(() => planRequestCadence({ jitterPct: 101 }), /jitterPct/)
})

test('assessCadence 识别过于整齐的节律', () => {
  const regular = assessCadence({ intervals: [1000, 1000, 1000, 1000] })
  assert.equal(regular.tooRegular, true)
  assert.equal(regular.cv, 0)
  assert.match(regular.note, /过于整齐/)

  const jittered = planRequestCadence({ requestsPerMinute: 6, durationSec: 600, jitterPct: 60, seed: 'b' })
  const assessed = assessCadence({ intervals: jittered.intervals })
  assert.equal(assessed.tooRegular, false)
  assert.ok(assessed.cv >= 0.1)
})

test('assessCadence 校验输入', () => {
  assert.throws(() => assessCadence({}), /intervals required/)
  assert.throws(() => assessCadence({ intervals: [0] }), /interval must be > 0/)
  assert.throws(() => assessCadence({ intervals: ['x'] }), /interval must be > 0/)
})
