import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { RedteamStore } from '../lib/redteam/store-core.js'
import { ensureSecretKey, AUTO_KEY_FILE_NAME, SECRET_KEY_ENV } from '../lib/redteam/secret-key-source.js'
import { normalizeSecretEntries, redactText, scanText } from '../lib/redteam/secret-hygiene.js'

const KEY = randomBytes(32).toString('hex')
function temp(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  return dir
}

test('auto-provisions one stable key without overriding explicit configuration', (t) => {
  const home = temp(t, 'dshp-auto-')
  const first = ensureSecretKey({ home, env: {} })
  assert.equal(first.source, 'keyfile-generated')
  assert.match(first.key, /^[0-9a-f]{64}$/)
  assert.equal(readFileSync(join(home, AUTO_KEY_FILE_NAME), 'utf8').trim(), first.key)
  assert.equal(ensureSecretKey({ home, env: {} }).key, first.key)
  if (process.platform !== 'win32') assert.equal(statSync(join(home, AUTO_KEY_FILE_NAME)).mode & 0o777, 0o600)

  const explicitHome = temp(t, 'dshp-explicit-')
  const explicit = ensureSecretKey({ home: explicitHome, env: { [SECRET_KEY_ENV]: 'e'.repeat(64) } })
  assert.equal(explicit.source, 'env')
  assert.equal(existsSync(join(explicitHome, AUTO_KEY_FILE_NAME)), false)

  const brokenHome = temp(t, 'dshp-broken-')
  writeFileSync(join(brokenHome, AUTO_KEY_FILE_NAME), 'not-a-key\n')
  const broken = ensureSecretKey({ home: brokenHome, env: {} })
  assert.equal(broken.key, null)
  assert.ok(broken.problem)
  assert.equal(readFileSync(join(brokenHome, AUTO_KEY_FILE_NAME), 'utf8'), 'not-a-key\n')
})

test('standard <home>/redteam root self-provisions even when the host omits DSH_HOME', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'dshp-root-home-'))
  const prior = process.env.DSH_HOME
  delete process.env.DSH_HOME
  const store = new RedteamStore(join(home, 'redteam'))
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    if (prior === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prior
  })
  const id = store.openEngagement('hostless-env').id
  store.addCredential(id, { host: 'example.test', secret_value: 'hostless-secret-123' })
  assert.equal(existsSync(join(home, AUTO_KEY_FILE_NAME)), true)
  assert.match(store.db(id).prepare('SELECT secret_value FROM credential').get().secret_value, /^dshp:vault:v1:/)
  assert.equal(store.listCredentials(id, { reveal: true })[0].secret_value, 'hostless-secret-123')
})

test('store self-provisions and redacts known secrets from notes, refs, steps and cleanup', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dshp-hygiene-'))
  const store = new RedteamStore(root, { secretKey: KEY })
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
  const id = store.openEngagement('hygiene').id
  const token = 'vault-token-' + randomBytes(12).toString('hex')
  const password = '123456'
  const pw = store.addCredential(id, { host: 'example.test', username: 'alice', secret_type: 'password', secret_value: password })
  const cred = store.addCredential(id, {
    host: 'example.test', username: 'alice', secret_type: 'token', secret_value: token,
    note: `token=${token} password=${password}`, tool: `curl -H "token: ${token}"`,
  })
  const db = store.db(id)
  const rawCred = db.prepare('SELECT * FROM credential WHERE id=?').get(cred.id)
  assert.ok(pw.id > 0)
  assert.match(rawCred.secret_value, /^dshp:vault:v1:/)
  assert.ok(!Object.values(rawCred).join('\n').includes(token))
  assert.ok(!rawCred.note.includes(password))
  const access = store.addAccess(id, { host: 'example.test', username: 'alice', method: 'web', credential_id: cred.id,
    session_ref: 'runs/plain.json', note: `token ${token}; 口令 ${password}` })
  const rawAccess = db.prepare('SELECT * FROM access_session WHERE id=?').get(access.id)
  assert.equal(rawAccess.session_ref, `vault://credential/${cred.id}`)
  assert.ok(!rawAccess.note.includes(token) && !rawAccess.note.includes(password))
  assert.throws(() => store.addAccess(id, { host: 'example.test', credential_id: 99999 }), /credential_id/)
  store.addChainStep(id, { stage: 'exploit', title: `login ${token}`, detail: `password=${password}`, tool: `tok=${token}`, result: '200' })
  const step = db.prepare('SELECT * FROM attack_step ORDER BY id DESC LIMIT 1').get()
  assert.ok(!JSON.stringify(step).includes(token))
  assert.ok(!step.detail.includes(password))
  assert.ok(!step.tool.includes(token))
  const cleanup = store.addCleanup(id, { kind: 'account', target: 'example.test', detail: `using ${token} and password=${password}` })
  assert.ok(!db.prepare('SELECT detail FROM cleanup_item WHERE id=?').get(cleanup.id).detail.includes(token))
  assert.ok(!db.prepare('SELECT detail FROM cleanup_item WHERE id=?').get(cleanup.id).detail.includes(password))
})

test('cleanup done requires resolution and evidence; reopening clears resolved_at', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dshp-cleanup-'))
  const store = new RedteamStore(root, { secretKey: KEY })
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
  const id = store.openEngagement('cleanup').id
  const item = store.addCleanup(id, { kind: 'account', target: 'example.test', detail: 'temporary account' })
  assert.throws(() => store.updateCleanup(id, { id: item.id, status: 'done' }), /requires non-empty resolution and evidence_ref/)
  assert.throws(() => store.updateCleanup(id, { id: item.id, status: 'done', resolution: 'disabled' }), /requires non-empty resolution and evidence_ref/)
  const done = store.updateCleanup(id, { id: item.id, status: 'done', resolution: 'disabled', evidence_ref: 'runs/check.json' })
  assert.equal(done.status, 'done')
  assert.ok(done.resolved_at)
  const reopened = store.updateCleanup(id, { id: item.id, status: 'open' })
  assert.equal(reopened.resolved_at, null)
  assert.throws(() => store.updateCleanup(id, { id: item.id, status: 'kept', detail: '' }), /non-empty reason/)
})

test('redaction is exact/contextual and idempotent', () => {
  const token = 'abcdef0123456789abcdef0123456789'
  const entries = normalizeSecretEntries([{ secret: token, ref: 'credential:7' }, { secret: '654321', ref: 'credential:8' }])
  const once = redactText(`token=${token}; password=654321; note 654321 stays`, entries)
  assert.equal(once.count, 2)
  assert.ok(once.text.includes('[REDACTED:credential:7]'))
  assert.ok(once.text.includes('note 654321 stays'))
  assert.equal(redactText(once.text, entries).count, 0)
  assert.equal(scanText(once.text, entries), 0)
})
