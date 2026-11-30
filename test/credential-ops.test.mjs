import test from 'node:test'
import assert from 'node:assert/strict'
import {
  listCredentialTechniques,
  listLateralMethods,
  listRemoteChannels,
  planCredentialAttack,
  planLateral,
  planRemoteControl,
} from '../lib/redteam/credential-ops/index.js'

test('planCredentialAttack 按持有材料筛选并按风险排序', () => {
  const plan = planCredentialAttack({
    available: { usernames: ['a'], passwords: ['p'], hashes: ['nthash'] },
  })
  const ids = plan.candidates.map((item) => item.id)
  assert.ok(ids.includes('pass-the-hash'))
  assert.ok(ids.includes('password-spray'))
  assert.ok(!ids.includes('kerberoast'))
  assert.ok(plan.blocked.some((item) => item.id === 'kerberoast' && item.reason.includes('domainUser')))
  assert.equal(plan.lockout, null)
  assert.match(plan.note, /未发起任何认证请求/)
})

test('planCredentialAttack 遵守锁定阈值并给出每账号预算', () => {
  const strict = planCredentialAttack({
    available: { usernames: ['a'], passwords: ['p'] },
    lockout: { threshold: 3, windowMinutes: 30 },
  })
  assert.ok(strict.blocked.some((item) => item.reason === 'lockout-threshold=3'))
  assert.ok(!strict.candidates.some((item) => item.id === 'password-spray'))
  assert.deepEqual(strict.lockout, { threshold: 3, windowMinutes: 30 })

  const loose = planCredentialAttack({
    available: { usernames: ['a'], passwords: ['p'] },
    lockout: { threshold: 10, windowMinutes: 30 },
  })
  const spray = loose.candidates.find((item) => item.id === 'password-spray')
  assert.equal(spray.maxAttemptsPerAccount, 9)
})

test('planCredentialAttack 拒绝未知材料', () => {
  assert.throws(() => planCredentialAttack({ available: { cookies: [] } }), /unknown material/)
  assert.ok(listCredentialTechniques().every((technique) => technique.needs.length > 0))
})

test('planLateral 按平台/物料/协议过滤', () => {
  const linux = planLateral({ platform: 'linux', credType: 'key' })
  assert.ok(linux.candidates.some((item) => item.id === 'ssh-key'))
  assert.ok(!linux.candidates.some((item) => item.id === 'winrm'))
  assert.ok(linux.skipped.some((item) => item.id === 'winrm' && item.reason === 'platform'))

  const windows = planLateral({ platform: 'windows', credType: 'hash', protocols: ['smb'] })
  assert.deepEqual(windows.candidates.map((item) => item.id), ['smb-exec'])

  const unknown = planLateral({ platform: 'linux', credType: 'cookie' })
  assert.equal(unknown.candidates.length, 0)
  assert.ok(unknown.skipped.every((item) => item.reason))
  assert.throws(() => planLateral({ platform: 'solaris' }), /unsupported platform/)
})

test('planLateral 的 limit 与 hostCount 生效', () => {
  const plan = planLateral({ platform: 'windows', credType: 'password', hostCount: 4, limit: 2 })
  assert.equal(plan.candidates.length, 2)
  assert.ok(plan.candidates.every((item) => item.hostCount === 4))
  assert.ok(listLateralMethods().length >= 5)
})

test('planRemoteControl 按出口/隐蔽/持久化过滤', () => {
  const direct = planRemoteControl({ platform: 'linux', egress: 'direct', stealth: 'low' })
  assert.ok(direct.candidates.some((item) => item.id === 'ssh'))
  assert.ok(direct.candidates.every((item) => item.steps.length === 3))

  const persistent = planRemoteControl({ platform: 'linux', egress: 'tunnel', stealth: 'high', persistence: true })
  assert.deepEqual(persistent.candidates.map((item) => item.id), ['c2'])

  const noPersistence = planRemoteControl({ platform: 'linux', egress: 'tunnel', stealth: 'high', persistence: true, limit: 1 })
  assert.equal(noPersistence.candidates.length, 1)
  assert.match(noPersistence.note, /未建立连接/)
})

test('planRemoteControl 校验参数并给出跳过原因', () => {
  assert.throws(() => planRemoteControl({ platform: 'solaris' }), /unsupported platform/)
  assert.throws(() => planRemoteControl({ egress: 'smtp' }), /unsupported egress/)
  assert.throws(() => planRemoteControl({ stealth: 'invisible' }), /unsupported stealth/)

  const skipped = planRemoteControl({ platform: 'windows', egress: 'direct' })
  assert.ok(skipped.skipped.some((item) => item.id === 'ssh' && item.reason === 'platform'))
  assert.ok(listRemoteChannels().every((channel) => channel.cleanup))
})
