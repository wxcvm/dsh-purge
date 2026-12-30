import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { RedteamStore } from '../lib/redteam/store-core.js'
import { dispatch } from '../lib/redteam/store-core.js'
import { AUTO_KEY_FILE_NAME, SECRET_KEY_ENV, ensureSecretKey, resolveSecretKey } from '../lib/redteam/secret-key-source.js'

const ROOT = join(import.meta.dirname, '..')
const SCRIPT = join(ROOT, 'scripts', 'redteam-secret-hygiene.mjs')
const KEY = randomBytes(32).toString('hex')

function temp(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  return dir
}

test('explicit .env key outranks the generated key; unreadable .env stays fail-closed', (t) => {
  const home = temp(t, 'dshp-key-order-')
  const generated = 'a'.repeat(64)
  const explicit = 'b'.repeat(64)
  writeFileSync(join(home, AUTO_KEY_FILE_NAME), generated + '\n')
  writeFileSync(join(home, '.env'), `${SECRET_KEY_ENV}=${explicit}\n`)
  const resolved = resolveSecretKey({ home, env: {} })
  assert.equal(resolved.source, 'file')
  assert.equal(resolved.key, explicit)
  assert.equal(ensureSecretKey({ home, env: {} }).key, explicit)

  const broken = temp(t, 'dshp-key-broken-')
  mkdirSync(join(broken, '.env'))
  const failed = ensureSecretKey({ home: broken, env: {} })
  assert.equal(failed.key, null)
  assert.equal(failed.blocked, true)
  assert.equal(existsSync(join(broken, AUTO_KEY_FILE_NAME)), false, 'a broken explicit source must not mint a replacement key')

  const fallbackBroken = temp(t, 'dshp-key-auto-fallback-')
  writeFileSync(join(fallbackBroken, AUTO_KEY_FILE_NAME), generated + '\n')
  mkdirSync(join(fallbackBroken, '.env'))
  assert.equal(ensureSecretKey({ home: fallbackBroken, env: {} }).key, generated,
    'a broken .env must not disable a valid generated key')

  const noKeyYet = temp(t, 'dshp-key-fallback-')
  writeFileSync(join(noKeyYet, '.env'), 'OTHER=1\n')
  assert.equal(ensureSecretKey({ home: noKeyYet, env: {} }).source, 'keyfile-generated')
  assert.equal(resolveSecretKey({ home: noKeyYet, env: {} }).source, 'keyfile')

  const freshHome = join(temp(t, 'dshp-key-nested-'), 'not-created', 'home')
  const firstRun = ensureSecretKey({ home: freshHome, env: {} })
  assert.equal(firstRun.source, 'keyfile-generated')
  assert.equal(existsSync(join(freshHome, AUTO_KEY_FILE_NAME)), true)
})

test('webshell and tunnel notes, refs and commands never retain known secrets', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dshp-write-redact-'))
  const store = new RedteamStore(root, { secretKey: KEY })
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
  const id = store.openEngagement('redact').id
  const token = 'write-leak-' + randomBytes(12).toString('hex')
  store.addCredential(id, { host: 'example.test', secret_value: token })
  const shell = store.addWebshell(id, { url: 'https://example.test/x.jsp', pass_key: 'p4ssw0rd', note: `cookie=${token}`, secret_ref: token })
  const afterAdd = store.db(id).prepare('SELECT note, secret_ref FROM webshell WHERE id=?').get(shell.id)
  assert.ok(!afterAdd.note.includes(token) && !afterAdd.secret_ref.includes(token))
  store.updateWebshell(id, shell.id, { note: `again ${token}`, secret_ref: token, check_note: token })
  const afterUpdate = store.db(id).prepare('SELECT note, secret_ref, check_note FROM webshell WHERE id=?').get(shell.id)
  assert.ok(!Object.values(afterUpdate).join('\n').includes(token))
  const tunnel = store.addTunnel(id, { kind: 'socks5', entry_kind: 'target-http', command: `sshpass -p ${token} ssh x`, note: token })
  store.updateTunnel(id, tunnel.id, { check_note: token, command: `curl -H x:${token}`, note: token })
  const rawTunnel = store.db(id).prepare('SELECT command, note, check_note FROM tunnel WHERE id=?').get(tunnel.id)
  assert.ok(!Object.values(rawTunnel).join('\n').includes(token))
})

test('short tokens and composite components are redacted only in credential context', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dshp-short-redact-'))
  const store = new RedteamStore(root, { secretKey: KEY })
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
  const id = store.openEngagement('short').id
  store.addCredential(id, { host: 'a.test', secret_value: '834921' })
  store.addCredential(id, { host: 'b.test', secret_value: 'admin / 123456' })
  const { normalizeSecretEntries, redactText } = await import('../lib/redteam/secret-hygiene.js')
  const entries = normalizeSecretEntries([{ secret: 'admin / 123456', ref: 'credential:2' }])
  assert.ok(entries.some((entry) => entry.secret === '123456'))
  const out = redactText('token=834921 password=834921 Authorization: Bearer 834921; note 834921 stays', normalizeSecretEntries([
    { secret: '834921', ref: 'credential:1' }, { secret: 'admin / 123456', ref: 'credential:2' },
  ]))
  assert.ok(!out.text.includes('=834921') && !out.text.includes('Bearer 834921'))
  assert.ok(out.text.includes('note 834921 stays'))
  assert.ok(!redactText('password=123456', entries).text.includes('123456'))
  store.addAccess(id, { host: 'a.test', credential_id: 1, note: 'token=834921' })
  assert.ok(!store.db(id).prepare('SELECT note FROM access_session ORDER BY id DESC LIMIT 1').get().note.includes('834921'))
})

test('redaction covers all known vault rows and evidence writers; invalid ids cannot escape', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dshp-gap-'))
  const store = new RedteamStore(root, { secretKey: KEY })
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
  const id = store.openEngagement('gaps').id
  const escaped = join(root, '..', 'dshp-escaped-' + randomBytes(4).toString('hex'))
  t.after(() => rmSync(escaped, { recursive: true, force: true }))
  const rejected = dispatch(store, { op: 'savePrompt', engagement: '../../' + escaped.split(/[\\/]/).pop(), role: 'plan', content: 'X' })
  assert.equal(rejected.ok, false)
  assert.equal(existsSync(escaped), false)
  assert.throws(() => store.dirOf('../outside'), /invalid engagement id/)

  const token = 'gap-token-' + randomBytes(12).toString('hex')
  const first = store.addCredential(id, { host: 'first.test', secret_value: token })
  const db = store.db(id)
  const bulkInsert = db.prepare('INSERT INTO credential(host, username, secret_type, secret_value, found_at) VALUES(?,?,?,?,?)')
  db.exec('BEGIN')
  for (let i = 0; i < 1000; i += 1) {
    bulkInsert.run(`bulk-${i}.test`, '', 'password', store.secretVault.encrypt('bulk-secret-' + i, 'credential.secret_value'), new Date().toISOString())
  }
  db.exec('COMMIT')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM credential').get().n, 1001)
  store.addChainStep(id, { stage: 'exploit', title: 'bulk', detail: `password=${token}` })
  assert.ok(!db.prepare('SELECT detail FROM attack_step ORDER BY id DESC LIMIT 1').get().detail.includes(token),
    'the 1001st (oldest) credential must still participate in write-path redaction')

  store.addVuln(id, { title: `v ${token}`, evidence: `Authorization: Bearer ${token}`, target: token })
  store.addHttpEvidence(id, { url: `https://x.test/?token=${token}`, request: `Authorization: Bearer ${token}`, response: token, note: token })
  store.addDataProof(id, { target: 'x.test', source: 'api', interface: 'GET /?token=' + token, fields: ['id'],
    row_count: 1, sample_count: 1, sample: token, query: `SELECT '${token}'`, note: token })
  const code = store.listScorePoints(id).items[0].code
  store.addScoreHit(id, { code, points: 5, evidence: `Authorization: Bearer ${token}`, note: token })
  for (const [table, columns] of [['vuln', ['title', 'evidence', 'target']], ['http_evidence', ['url', 'request', 'response', 'note']],
    ['data_proof', ['interface', 'sample', 'query', 'note']], ['score_hit', ['evidence', 'note']]]) {
    const row = db.prepare(`SELECT ${columns.join(', ')} FROM ${table} ORDER BY id DESC LIMIT 1`).get()
    assert.ok(!Object.values(row).join('\n').includes(token), `${table} leaked token`)
  }
  assert.equal(first.id, 1)
  assert.throws(() => store.addCleanup(id, { kind: 'account', status: 'kept', target: 'h' }), /non-empty reason/)
})

test('hygiene script scopes to one engagement, rebuilds FTS, and preserves file mode', (t) => {
  const home = temp(t, 'dshp-hygiene-script-')
  const root = join(home, 'redteam')
  const store = new RedteamStore(root, { secretKey: KEY })
  const own = store.openEngagement('alpha').id
  const sibling = store.openEngagement('alpha-two').id
  const token = 'leaktoken' + randomBytes(10).toString('hex')
  store.addCredential(own, { host: 'a.test', secret_value: token })
  store.importBundle(own, { scan: { tool: 'fixture', argv: [] }, assets: [{
    ip: '192.0.2.10', state: 'live', provenance: 'passive', tool: 'fixture',
    ports: [{ port: 443, proto: 'tcp', state: 'open', service: 'https', title: `login ${token}`, banner: `token=${token}` }],
  }] })
  for (const id of [own, sibling]) {
    store.addChainStep(id, { stage: 'recon', title: 'seed', detail: 'clean' })
    store.db(id).prepare('UPDATE attack_step SET detail=?').run('leaked ' + token)
  }
  store.close()
  const ownDir = join(root, 'engagements', own)
  cpSync(ownDir, join(root, 'backups', `${own}-2026-12-18T00-00-00-000Z`), { recursive: true })
  cpSync(join(ownDir, 'assets.db'), join(ownDir, 'assets.db.pre-rotate-2026-12-18T00-00-00-000Z'))

  const env = { ...process.env, DSH_HOME: home, [SECRET_KEY_ENV]: KEY }
  const preview = spawnSync(process.execPath, [SCRIPT, '--engagement', own, '--root', root], { env, encoding: 'utf8' })
  assert.equal(preview.status, 0, preview.stderr)
  const previewDoc = JSON.parse(preview.stdout)
  assert.equal(previewDoc.dbs, 3, 'own DB + timestamped backup + pre-rotate copy, but not alpha-two')
  assert.ok(previewDoc.findings.some((row) => row.table === 'asset_fts'))
  assert.ok(previewDoc.findings.every((row) => !String(row.file).includes('alpha-two')))

  const apply = spawnSync(process.execPath, [SCRIPT, '--engagement', own, '--root', root, '--apply'], { env, encoding: 'utf8' })
  assert.equal(apply.status, 0, apply.stderr)
  const ro = new RedteamStore(root, { secretKey: KEY })
  try {
    const ownDb = ro.db(own)
    assert.ok(!ownDb.prepare('SELECT detail FROM attack_step').get().detail.includes(token))
    assert.ok(!ownDb.prepare('SELECT title, banner FROM port').get().title.includes(token))
    assert.equal(ownDb.prepare('SELECT count(*) AS n FROM asset_fts WHERE asset_fts MATCH ?').get(token).n, 0)
    assert.ok(ownDb.prepare('SELECT count(*) AS n FROM asset_fts').get().n > 0, 'search index is rebuilt, not merely emptied')
    assert.ok(ro.db(sibling).prepare('SELECT detail FROM attack_step').get().detail.includes(token), 'sibling engagement is untouched')
  } finally {
    ro.close()
  }
  const rotated = new DatabaseSync(join(ownDir, 'assets.db.pre-rotate-2026-12-18T00-00-00-000Z'), { readOnly: true })
  try {
    assert.ok(!rotated.prepare('SELECT detail FROM attack_step').get().detail.includes(token))
    assert.equal(rotated.prepare('SELECT count(*) AS n FROM asset_fts WHERE asset_fts MATCH ?').get(token).n, 0)
  } finally { rotated.close() }

  const target = join(home, 'sample.txt')
  writeFileSync(target, `token=${token}\n`)
  if (process.platform !== 'win32') chmodSync(target, 0o640)
  const fileApply = spawnSync(process.execPath, [SCRIPT, '--engagement', own, '--root', root, '--file', target, '--apply'], { env, encoding: 'utf8' })
  assert.equal(fileApply.status, 0, fileApply.stderr)
  assert.ok(!readFileSync(target, 'utf8').includes(token))
  if (process.platform !== 'win32') assert.equal(statSync(target).mode & 0o777, 0o640)
})
