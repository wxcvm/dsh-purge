import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluateVerification,
  planFuzz,
  planNday,
  planVerification,
  summarizeNday,
} from '../lib/redteam/vuln-pipeline/index.js'

const CANDIDATES = [
  { cve: ['CVE-2024-1111'], severity: 'medium', product: 'nginx', version_applicability: { status: 'affected' } },
  { cve: ['CVE-2023-2222'], severity: 'critical', product: 'openssl', version_applicability: { status: 'unknown' } },
  { cve: ['CVE-2022-3333'], severity: 'high', product: 'httpd', version_applicability: { status: 'not_affected' } },
]

test('planNday 按严重级排序并跳过 not_affected', () => {
  const plan = planNday({ candidates: CANDIDATES, target: { host: '10.0.0.5', port: 443, os: 'linux' } })
  assert.deepEqual(plan.plans.map((item) => item.cve), ['CVE-2023-2222', 'CVE-2024-1111'])
  assert.ok(plan.skipped.some((item) => item.reason === 'not-affected'))
  assert.deepEqual(plan.plans[0].target, { host: '10.0.0.5', port: 443, os: 'linux' })
  assert.equal(plan.plans[0].steps.length, 4)
  assert.equal(plan.plans[0].verifyRequired, true)
  assert.match(plan.note, /未检索漏洞库/)
})

test('planNday 校验输入与 maxSteps', () => {
  assert.throws(() => planNday({}), /candidates required/)
  const limited = planNday({ candidates: CANDIDATES, maxSteps: 1 })
  assert.equal(limited.plans.length, 1)
  const withInvalid = planNday({ candidates: [null, CANDIDATES[0]] })
  assert.ok(withInvalid.skipped.some((item) => item.reason === 'invalid-candidate'))
})

test('summarizeNday 只把已验证的成功计为 verified', () => {
  const plan = planNday({ candidates: CANDIDATES })
  const summary = summarizeNday({
    plans: plan.plans,
    results: [
      { cve: 'CVE-2023-2222', status: 'success', verified: false },
      { cve: 'CVE-2024-1111', status: 'success', verified: true, evidence: 'session-1' },
    ],
  })
  assert.equal(summary.summary.total, 2)
  assert.equal(summary.summary.verified, 1)
  assert.equal(summary.summary.successUnverified, 1)
  assert.equal(summary.rows.find((row) => row.cve === 'CVE-2024-1111').evidence, 'session-1')
})

test('planFuzz 生成确定性用例并受 maxCases 限制', () => {
  const first = planFuzz({ protocol: 'http', endpoint: '/api', seed: 'a', maxCases: 12 })
  const second = planFuzz({ protocol: 'http', endpoint: '/api', seed: 'a', maxCases: 12 })
  assert.deepEqual(first, second)
  assert.equal(first.cases.length, 12)
  assert.ok(first.cases.every((item) => item.id.startsWith('case-')))
  assert.equal(first.triage.length, 4)
  assert.match(first.note, /不发送报文/)
})

test('planFuzz 支持策略子集与非法输入', () => {
  const boundary = planFuzz({ strategies: ['boundary'], maxCases: 5 })
  assert.ok(boundary.cases.every((item) => item.strategy === 'boundary'))
  const grammar = planFuzz({ strategies: ['grammar'], maxCases: 3 })
  assert.ok(grammar.cases.every((item) => item.operator === 'nested-structure'))
  assert.throws(() => planFuzz({ protocol: 'smtp' }), /unsupported protocol/)
  assert.throws(() => planFuzz({ strategies: ['quantum'] }), /unknown strategy/)
})

test('planVerification 生成四段步骤并带停止条件', () => {
  const plan = planVerification({ finding: { cve: 'CVE-2024-1111', product: 'nginx', url: 'https://[TARGET_URL]', port: 443 } })
  assert.deepEqual(plan.steps.map((step) => step.tool), ['nuclei', 'searchsploit', 'msf', 'manual'])
  assert.deepEqual(plan.steps.map((step) => step.order), [1, 2, 3, 4])
  assert.ok(plan.steps.every((step) => step.stopWhen && step.evidence))
  assert.match(plan.note, /未执行任何工具/)

  const subset = planVerification({ tools: ['nuclei', 'manual'] })
  assert.deepEqual(subset.steps.map((step) => step.tool), ['nuclei', 'manual'])
  assert.throws(() => planVerification({ tools: ['nmap'] }), /unknown tool/)
})

test('evaluateVerification 只在有独立复核证据时判 verified', () => {
  const plan = planVerification({ tools: ['nuclei', 'manual'] })
  const withoutEvidence = evaluateVerification({
    steps: plan.steps,
    results: [{ tool: 'nuclei', status: 'success' }, { tool: 'manual', status: 'success' }],
  })
  assert.equal(withoutEvidence.verified, false)
  assert.deepEqual(withoutEvidence.evidenceMissing.sort(), ['manual', 'nuclei'])
  assert.match(withoutEvidence.note, /不标记为已验证/)

  const withEvidence = evaluateVerification({
    steps: plan.steps,
    results: [{ tool: 'nuclei', status: 'success', evidence: 'tpl-1' }, { tool: 'manual', status: 'success', evidence: 'id=0' }],
  })
  assert.equal(withEvidence.verified, true)
  assert.deepEqual(withEvidence.evidenceMissing, [])
})
