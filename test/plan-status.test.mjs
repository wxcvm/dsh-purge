import test from 'node:test'
import assert from 'node:assert/strict'
import { auditPlanStatus } from '../scripts/check-plan-status.mjs'

test('七层计划交付台账与代码一致：模块存在、工具已注册、op 已登记、测试有覆盖', () => {
  const result = auditPlanStatus()
  assert.deepEqual(result.gaps, [], '台账缺口：\n' + result.gaps.join('\n'))
  assert.ok(result.rows >= 15, '台账行数异常：' + result.rows)
  assert.ok(result.ops >= 90, 'op 总数异常：' + result.ops)
})