import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('./report-integrity-cli.mjs', import.meta.url))
const run = (args, input = '') => spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' })
const empty = JSON.stringify({ evidence: [], claims: [] })

test('valid stdin returns machine-readable success', () => {
  const result = run(['-'], empty)
  assert.equal(result.status, 0)
  assert.equal(result.stderr, '')
  assert.equal(JSON.parse(result.stdout).ok, true)
})
test('invalid reference returns exit 1 and structured diagnostics', () => {
  const result = run(['-'], JSON.stringify({ evidence: [], claims: [{ id: 'c', status: 'verified', evidenceIds: ['x'] }] }))
  assert.equal(result.status, 1)
  assert.equal(result.stderr, '')
  assert.deepEqual(JSON.parse(result.stdout).issues.map(i => i.code), ['missing_evidence', 'verified_without_reference'])
})
test('malformed JSON does not echo sensitive source content', () => {
  const result = run(['-'], 'private-example-invalid-json')
  assert.equal(result.status, 2)
  assert.equal(result.stdout, '')
  assert.deepEqual(JSON.parse(result.stderr), { ok: false, error: 'invalid_json' })
})
test('invalid report shape returns distinct input error', () => {
  const result = run(['-'], '{}')
  assert.equal(result.status, 2)
  assert.deepEqual(JSON.parse(result.stderr), { ok: false, error: 'invalid_report' })
})
test('reads local UTF-8 BOM file without altering it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'report-integrity-'))
  try {
    const path = join(dir, 'sample.json')
    writeFileSync(path, '\uFEFF' + empty)
    const result = run([path])
    assert.equal(result.status, 0)
    assert.equal(JSON.parse(result.stdout).ok, true)
    assert.equal(run([join(dir, 'missing.json')]).status, 2)
    assert.equal(readFileSync(path, 'utf8'), '\uFEFF' + empty)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
test('help succeeds and invalid arguments fail', () => {
  const help = run(['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /Usage:/)
  for (const args of [[], ['--unknown'], ['-', '-']]) {
    assert.equal(run(args).status, 2)
  }
})

test('invalid UTF-8 is rejected rather than silently replacing identifier bytes', () => {
  const bytes = Buffer.concat([Buffer.from('{"evidence":[{"id":"'), Buffer.from([0xff]), Buffer.from('"}],"claims":[]}')])
  const result = run(['-'], bytes)
  assert.equal(result.status, 2)
  assert.equal(result.stdout, '')
  assert.deepEqual(JSON.parse(result.stderr), { ok: false, error: 'invalid_utf8' })
})
test('valid non-ASCII identifiers are preserved', () => {
  const report = { evidence: [{ id: '证据-é' }, { id: '证据-�' }], claims: [{ id: '结论', status: 'verified', evidenceIds: ['证据-é', '证据-�'] }] }
  const result = run(['-'], JSON.stringify(report))
  assert.equal(result.status, 0)
  assert.equal(JSON.parse(result.stdout).counts.distinctEvidenceIds, 2)
})
