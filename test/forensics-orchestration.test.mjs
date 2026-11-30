import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STRATEGIES,
  adaptStrategy,
  auditDryRunCoverage,
  evaluateCleanup,
  planCleanupVerification,
  planParallelCleanup,
} from '../lib/redteam/forensics-orchestration/index.js'

test('planParallelCleanup 按并发上限切波', () => {
  const plan = planParallelCleanup({
    targets: [{ id: 'h1', platform: 'linux' }, { id: 'h2', platform: 'linux' }, { id: 'h3', platform: 'windows' }],
    capabilities: ['shellhistory-cleanup', 'artifact-discovery'],
    maxParallel: 2,
  })
  assert.equal(plan.waves.length, 2)
  assert.deepEqual(plan.waves[0].tasks.map((task) => task.targetId), ['h1', 'h2'])
  assert.deepEqual(plan.waves[1].tasks.map((task) => task.targetId), ['h3'])
  assert.deepEqual(plan.summary, { targets: 3, capabilities: 2, waves: 2 })
  assert.match(plan.note, /只读规划/)
})

test('planParallelCleanup 校验输入与重复目标', () => {
  assert.throws(() => planParallelCleanup({}), /targets required/)
  assert.throws(() => planParallelCleanup({ targets: [{ id: 'a' }] }), /capabilities required/)
  assert.throws(() => planParallelCleanup({ targets: [null], capabilities: ['x'] }), /must be an object/)
  assert.throws(() => planParallelCleanup({ targets: [{ id: 'a' }, { id: 'a' }], capabilities: ['x'] }), /duplicate target/)
})

test('adaptStrategy 依据发现升级策略且不降级', () => {
  const tool = adaptStrategy({ findings: [{ kind: 'tool-process', tool: 'volatility' }], base: 'safe' })
  assert.equal(tool.strategy, 'aggressive')
  assert.ok(tool.capabilities.includes('memory-forensics-anti'))
  assert.ok(tool.reasons.some((reason) => reason.includes('取证工具进程')))

  const dump = adaptStrategy({ findings: [{ kind: 'image-or-dump' }], base: 'safe' })
  assert.equal(dump.strategy, 'balanced')

  const clean = adaptStrategy({ findings: [], base: 'aggressive' })
  assert.equal(clean.strategy, 'aggressive')

  assert.deepEqual([...STRATEGIES], ['safe', 'balanced', 'aggressive'])
  assert.throws(() => adaptStrategy({ base: 'turbo' }), /unknown base strategy/)
})

test('planCleanupVerification 为能力生成复核步骤', () => {
  const plan = planCleanupVerification({ capabilities: ['shellhistory-cleanup', 'eventlog-security', 'mystery-cap'] })
  assert.equal(plan.steps.length, 3)
  assert.ok(plan.steps[0].check.includes('历史文件'))
  assert.ok(plan.steps[1].check.includes('事件日志'))
  assert.ok(plan.steps[2].check.includes('只读命令'))
  assert.ok(plan.steps.every((step) => step.expected && step.evidence))
  assert.throws(() => planCleanupVerification({}), /capabilities required/)
})

test('evaluateCleanup 只在带证据时判 verified', () => {
  const plan = planCleanupVerification({ capabilities: ['shellhistory-cleanup', 'artifact-discovery'] })
  const partial = evaluateCleanup({
    steps: plan.steps,
    results: [
      { capability: 'shellhistory-cleanup', status: 'success' },
      { capability: 'artifact-discovery', status: 'success', evidence: 'find: 0 hits' },
    ],
  })
  assert.equal(partial.complete, false)
  assert.deepEqual(partial.verified, ['artifact-discovery'])
  assert.deepEqual(partial.evidenceMissing, ['shellhistory-cleanup'])
  assert.match(partial.note, /不标记为全部清除/)

  const full = evaluateCleanup({
    steps: plan.steps,
    results: [
      { capability: 'shellhistory-cleanup', status: 'success', evidence: 'no match' },
      { capability: 'artifact-discovery', status: 'success', evidence: 'find: 0 hits' },
    ],
  })
  assert.equal(full.complete, true)
})

test('auditDryRunCoverage 区分未支持与缺预览', () => {
  const report = auditDryRunCoverage({
    operations: [
      { id: 'a', dryRunSupported: true, preview: { command: 'x' } },
      { id: 'b', dryRunSupported: false },
      { id: 'c', dryRunSupported: true },
    ],
  })
  assert.deepEqual(report.covered, ['a'])
  assert.deepEqual(report.uncovered, ['b'])
  assert.deepEqual(report.missingPreview, ['c'])
  assert.equal(report.complete, false)

  const full = auditDryRunCoverage({ operations: [{ id: 'a', dryRunSupported: true, preview: {} }] })
  assert.equal(full.complete, true)
  assert.throws(() => auditDryRunCoverage({}), /operations required/)
  assert.throws(() => auditDryRunCoverage({ operations: [{ id: 'a' }, { id: 'a' }] }), /duplicate operation/)
})
