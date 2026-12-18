import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import YAML from 'yaml'
import { rewritePnpmAllowBuilds, removeProfileBodyInsert } from '../lib/profile-insert.js'
import { planToolEgress, normalizeEntries } from '../lib/redteam/egress-policy.js'
import { runAndRecord, readStateSync, writeState, STATE_VERSION } from '../lib/self-check.js'

function temp(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  return dir
}

test('flow-style allowBuilds is converted to valid YAML without dropping sibling switches', (t) => {
  const profile = temp(t, 'dshp-profile-')
  const empty = rewritePnpmAllowBuilds('allowBuilds: {}\n', profile)
  assert.equal(YAML.parse(empty).allowBuilds['dsh-purge'], true)
  const sibling = rewritePnpmAllowBuilds('allowBuilds: {other: false}\n', profile)
  const parsed = YAML.parse(sibling)
  assert.equal(parsed.allowBuilds.other, false)
  assert.equal(parsed.allowBuilds['dsh-purge'], true)
})

test('uninstall removes quoted and commented purge insert entries', (t) => {
  const profile = temp(t, 'dshp-remove-')
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'cordis.patch.yml'), [
    '- insert:',
    '    - id: "dsh-purge"',
    "      name: 'dsh-purge'",
    '      config: {}',
    '- insert:',
    '    - id: other',
    '',
  ].join('\n'))
  const result = removeProfileBodyInsert(profile)
  assert.equal(result.removed, 1)
  const left = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
  assert.ok(!left.includes('dsh-purge'))
  assert.match(left, /id: other/)
})

test('strict egress blocks unknown tools instead of fail-open direct', () => {
  const plan = planToolEgress('brand-new-scanner', normalizeEntries({ httpPort: 8080, socksPort: 1080 }), { requireProxy: true })
  assert.equal(plan.blocked, true)
  assert.equal(plan.mode, 'blocked')
  const loose = planToolEgress('brand-new-scanner', normalizeEntries({ httpPort: 8080 }))
  assert.equal(loose.blocked, false)
  assert.equal(loose.mode, 'unsupported')
})

test('self-check subset run cannot relabel rows from another fingerprint as current', async (t) => {
  const home = temp(t, 'dshp-selfcheck-')
  writeState(home, {
    version: STATE_VERSION, fingerprint: 'old-fingerprint', ranAt: new Date().toISOString(),
    rows: {
      'preset-anchor-gate': { status: 'pass', detail: 'OLD', ms: 1 },
      'keep-sentinel': { status: 'pass', detail: 'OLD', ms: 1 },
    },
  })
  const result = await runAndRecord({
    only: ['preset-anchor-gate'], refresh: true, timeoutMs: 1500,
    env: { home, root: process.cwd(), aiBase: null },
  })
  assert.equal(result.cached, false)
  const saved = readStateSync(home)
  assert.equal(saved.fingerprint, result.fingerprint)
  assert.equal(saved.rows['keep-sentinel'], undefined, 'unrelated old row must be discarded after fingerprint change')
  assert.ok(saved.rows['preset-anchor-gate'])
})

test('package excludes backup presets by pattern', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(pkg.files.includes('!**/*.bak-*'))
  const check = readFileSync(new URL('../scripts/check-packlist.mjs', import.meta.url), 'utf8')
  assert.ok(check.includes('\\.bak(?:$|[.-])'))
})
