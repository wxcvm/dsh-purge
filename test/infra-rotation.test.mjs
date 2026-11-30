import test from 'node:test'
import assert from 'node:assert/strict'
import {
  planCdnFronting,
  planCertificateLifecycle,
  planDomainRotation,
} from '../lib/redteam/infra-rotation.js'

const START = '2026-01-01T00:00:00Z'

test('planDomainRotation 生成轮换窗口与 TTL 建议', () => {
  const plan = planDomainRotation({
    domains: ['a.example.com', 'b.example.com'],
    rotationDays: 14,
    startDate: START,
    ttlSeconds: 300,
  })
  assert.equal(plan.windows.length, 2)
  assert.equal(plan.windows[0].domain, 'a.example.com')
  assert.equal(plan.windows[0].activeFrom, '2026-01-01T00:00:00.000Z')
  assert.equal(plan.windows[0].activeUntil, '2026-01-08T00:00:00.000Z')
  assert.equal(plan.windows[1].action, 'retire-or-reissue')
  assert.equal(plan.ttlSeconds, 300)
  assert.ok(plan.guidance.length >= 3)
  assert.match(plan.note, /未注册域名/)
})

test('planDomainRotation 校验输入', () => {
  assert.throws(() => planDomainRotation({}), /domains required/)
  assert.throws(() => planDomainRotation({ domains: ['bad domain'] }), /invalid domain/)
  assert.throws(() => planDomainRotation({ domains: ['a.example.com', 'a.example.com'] }), /duplicate domain/)
  assert.throws(() => planDomainRotation({ domains: ['a.example.com'], rotationDays: 0 }), /rotationDays/)
  assert.throws(() => planDomainRotation({ domains: ['a.example.com'], ttlSeconds: 10 }), /ttlSeconds/)
  assert.throws(() => planDomainRotation({ domains: ['a.example.com'], startDate: 'nope' }), /valid date/)
})

test('planCdnFronting 给出源站隔离五步', () => {
  const plan = planCdnFronting({ origins: ['10.0.0.1', '10.0.0.2'], cdn: 'edge-cdn', hostHeader: 'front.example.com' })
  assert.equal(plan.steps.length, 5)
  assert.deepEqual(plan.steps.map((step) => step.action), [
    'restrict-origin', 'set-host-header', 'tls-mode', 'header-hygiene', 'cache-rules',
  ])
  assert.ok(plan.steps[0].detail.includes('edge-cdn'))
  assert.ok(plan.steps.every((step) => step.check))
  assert.match(plan.note, /未修改 CDN/)
  assert.throws(() => planCdnFronting({}), /origins required/)
})

test('planCertificateLifecycle 计算续期窗口', () => {
  const plan = planCertificateLifecycle({
    domains: ['front.example.com'],
    provider: 'letsencrypt',
    challenge: 'dns-01',
    renewBeforeDays: 30,
    startDate: START,
  })
  assert.equal(plan.steps.length, 5)
  assert.equal(plan.nextRenewalAt, '2026-03-02T00:00:00.000Z')
  assert.ok(plan.steps.some((step) => step.action === 'renew'))
  assert.match(plan.note, /未申请或部署证书/)
})

test('planCertificateLifecycle 支持 http-01 与参数校验', () => {
  const http = planCertificateLifecycle({ domains: ['a.example.com'], challenge: 'http-01', provider: 'zerossl' })
  assert.equal(http.challenge, 'http-01')
  assert.equal(http.provider, 'zerossl')

  assert.throws(() => planCertificateLifecycle({}), /domains required/)
  assert.throws(() => planCertificateLifecycle({ domains: ['a.example.com'], provider: 'acme-corp' }), /unsupported provider/)
  assert.throws(() => planCertificateLifecycle({ domains: ['a.example.com'], challenge: 'tls-alpn-01' }), /unsupported challenge/)
  assert.throws(() => planCertificateLifecycle({ domains: ['a.example.com'], renewBeforeDays: 100 }), /renewBeforeDays/)
})
