import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamStore } from '../lib/redteam/store-core.js'
import { SecretVault } from '../lib/redteam/secret-vault.js'
import {
  engagementDbFiles,
  inspectSecrets,
  rotateAllSecretKeys,
  rotateDbSecretKey,
} from '../lib/redteam/secret-rotation.js'

const KEY_A = randomBytes(32).toString('hex')
const KEY_B = randomBytes(32).toString('hex')

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'dshp-rotate-'))
  const store = new RedteamStore(root, { secretKey: KEY_A })
  t.after(() => {
    try { store.close() } catch { /* already closed */ }
    // Windows：SQLite 句柄在进程内仍被引用时 rm 会 EPERM（同一目录 PowerShell 可删）。
    // 清理失败不该把用例判成失败——临时目录在 %TEMP%，由系统回收。
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    } catch { /* 句柄未释放，留给系统回收 */ }
  })
  return { root, store }
}

test('轮换后新密钥可解、旧密钥不可解，明文行不动', (t) => {
  const { root, store } = fixture(t)
  const id = store.openEngagement('rotate-demo').id
  store.addCredential(id, { host: 'a.test', username: 'u', secret_value: 'Tomcat@2024' })
  store.addWebshell(id, { url: 'https://a.test/s', pass_key: 'shell-key' })
  store.close()

  const files = engagementDbFiles(root)
  assert.equal(files.length, 1)
  const before = inspectSecrets(files[0])
  assert.equal(before.encrypted, 2)
  assert.equal(before.plaintext, 0)

  const result = rotateDbSecretKey(files[0], { oldKey: KEY_A, newKey: KEY_B })
  assert.equal(result.rotated, 2)
  assert.ok(result.backup && existsSync(result.backup), '必须留下轮换前备份')

  const reopened = new RedteamStore(root, { secretKey: KEY_B })
  t.after(() => { try { reopened.close() } catch { /* 已在正文关闭 */ } })
  assert.equal(reopened.listCredentials(id, { reveal: true })[0].secret_value, 'Tomcat@2024')
  assert.equal(reopened.listWebshells(id, { reveal: true })[0].pass_key, 'shell-key')

  const stale = new RedteamStore(root, { secretKey: KEY_A })
  t.after(() => { try { stale.close() } catch { /* 已在正文关闭 */ } })
  assert.throws(() => stale.listCredentials(id, { reveal: true }), /Cannot decrypt/)
  // Windows：fixture 的清理钩子先于这些 t.after 执行，句柄必须在这里放掉，否则 rm EPERM。
  reopened.close()
  stale.close()
})

test('dryRun 只统计不写盘', (t) => {
  const { root, store } = fixture(t)
  const id = store.openEngagement('dry-demo').id
  store.addCredential(id, { host: 'b.test', username: 'u', secret_value: 'pw' })
  store.close()

  const file = engagementDbFiles(root)[0]
  const dry = rotateDbSecretKey(file, { oldKey: KEY_A, newKey: KEY_B, dryRun: true })
  assert.equal(dry.dryRun, true)
  assert.equal(dry.rotated, 1)
  assert.equal(dry.backup, null)

  const stillA = new RedteamStore(root, { secretKey: KEY_A })
  t.after(() => stillA.close())
  assert.equal(stillA.listCredentials(id, { reveal: true })[0].secret_value, 'pw')
})

test('旧密钥不对时整库回滚，数据保持可读', (t) => {
  const { root, store } = fixture(t)
  const id = store.openEngagement('bad-key').id
  store.addCredential(id, { host: 'c.test', username: 'u', secret_value: 'keep-me' })
  store.close()

  const file = engagementDbFiles(root)[0]
  assert.throws(() => rotateDbSecretKey(file, { oldKey: KEY_B, newKey: randomBytes(32).toString('hex') }), /Cannot decrypt/)

  const reopened = new RedteamStore(root, { secretKey: KEY_A })
  t.after(() => reopened.close())
  assert.equal(reopened.listCredentials(id, { reveal: true })[0].secret_value, 'keep-me')
})

test('新旧密钥相同直接拒绝', () => {
  assert.throws(() => rotateDbSecretKey('/nonexistent.db', { oldKey: KEY_A, newKey: KEY_A }), /相同/)
})

test('密钥格式非法直接拒绝', () => {
  assert.throws(() => rotateDbSecretKey('/nonexistent.db', { oldKey: 'short', newKey: KEY_B }), /64 位十六进制/)
})

test('多库汇总：一个失败不阻断其它', (t) => {
  const { root, store } = fixture(t)
  const one = store.openEngagement('one').id
  const two = store.openEngagement('two').id
  store.addCredential(one, { host: 'x.test', username: 'u', secret_value: 'one' })
  store.addCredential(two, { host: 'y.test', username: 'u', secret_value: 'two' })
  store.close()

  const summary = rotateAllSecretKeys({ redteamRoot: root, oldKey: KEY_A, newKey: KEY_B })
  assert.equal(summary.ok, true)
  assert.equal(summary.files, 2)
  assert.equal(summary.rotated, 2)
  assert.equal(summary.failed, 0)
})

test('空目录返回空结果而不是抛错', () => {
  const root = mkdtempSync(join(tmpdir(), 'dshp-empty-'))
  try {
    assert.deepEqual(engagementDbFiles(root), [])
    const summary = rotateAllSecretKeys({ redteamRoot: root, oldKey: KEY_A, newKey: KEY_B })
    assert.equal(summary.files, 0)
    assert.equal(summary.ok, true)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
