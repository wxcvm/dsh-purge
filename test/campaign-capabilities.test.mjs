import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CampaignCapabilities,
  inspectNucleiTemplateDirectory,
  parsePivotTarget,
  planAssetCoverage,
} from '../lib/redteam/campaign-capabilities.js'
import { RedteamStore } from '../lib/redteam/store-core.js'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const unusedRunner = async () => { throw new Error('runner must not be called') }

function coverageFixture() {
  const calls = []
  const store = {
    activeEngagementId: () => 'active-op',
    coverageChecklist(...args) { calls.push(['get', ...args]); return { asset_id: args[1], phase: args[2], status: 'open' } },
    updateCoverageChecklist(...args) { calls.push(['update', ...args]); return { asset_id: args[1], phase: args[2], status: 'open' } },
    closeCoverageChecklist(...args) { calls.push(['close', ...args]); return { asset_id: args[1], phase: args[2], status: args[3] } },
    coverageQueue(...args) {
      calls.push(['queue', ...args])
      return {
        phase: args[1], sampled: 1, partial: false, pending_in_sample: 1,
        items: [{ asset_id: 9, ip: '10.0.0.9', priority: 'high', test_status: 'testing',
          missing: ['files', 'db'], ready_to_close: false, checks: { files: 'untested' } }],
      }
    },
  }
  return { store, calls }
}

test('coverage reads stay read-only and explicit update/close use the real store signatures', () => {
  const { store, calls } = coverageFixture()
  const capabilities = new CampaignCapabilities({ store, runner: unusedRunner })

  const asset = capabilities.getAssetCoverage({ engagement: 'op', asset_id: 7 })
  assert.equal(asset.readOnly, true)
  assert.equal(asset.phase, 'external')
  const host = capabilities.getHostCoverage({ engagement: 'op', assetId: 8 })
  assert.equal(host.phase, 'internal')
  assert.deepEqual(calls, [
    ['get', 'op', 7, 'external'],
    ['get', 'op', 8, 'internal'],
  ], 'host coverage must reuse the same checklist store with phase=internal')

  const updated = capabilities.updateHostCoverage({
    engagement: 'op', asset_id: 8,
    updates: [{ field: 'files', state: 'done' }], note: 'manual fixture', agent: 'internal',
  })
  assert.equal(updated.write, 'explicit')
  const closed = capabilities.closeAssetCoverage({
    engagement: 'op', asset_id: 7, status: 'blocked', reason: 'no access', actor: 'reviewer',
  })
  assert.equal(closed.write, 'explicit')
  assert.deepEqual(calls.slice(2), [
    ['update', 'op', 8, 'internal', [{ field: 'files', state: 'done' }], 'manual fixture', 'internal'],
    ['close', 'op', 7, 'external', 'blocked', 'no access', 'reviewer'],
  ])
})

test('coverage planning is a pure projection of coverageQueue and inherits the active engagement', () => {
  const { store, calls } = coverageFixture()
  const capabilities = new CampaignCapabilities({ store, runner: unusedRunner })
  const result = capabilities.planHostCoverage({ assetId: 9, limit: 3 })
  assert.equal(result.ok, true)
  assert.equal(result.engagement, 'active-op')
  assert.equal(result.readOnly, true)
  assert.deepEqual(calls, [['queue', 'active-op', 'internal', { asset_id: 9, limit: 3 }]])
  assert.deepEqual(result.plan, {
    phase: 'internal', sampled: 1, partial: false, pendingInSample: 1,
    actions: [{ asset_id: 9, ip: '10.0.0.9', phase: 'internal', priority: 'high',
      test_status: 'testing', missing: ['files', 'db'], ready_to_close: false,
      checks: { files: 'untested' } }],
  })
  assert.throws(() => planAssetCoverage({}), /coverageQueue result/)
})

test('coverage facade persists through the real store without materializing reads or adding host state', t => {
  const home = mkdtempSync(join(tmpdir(), 'purge-campaign-store-'))
  const store = new RedteamStore(home)
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }) })
  const engagement = store.openEngagement('campaign-fixture',
    ['192.0.2.0/24', '10.40.0.0/24'], { bindCurrent: false }).id
  store.importBundle(engagement, {
    scan: { tool: 'fixture', argv: [] },
    assets: [
      { ip: '192.0.2.7', provenance: 'passive', tool: 'fixture', state: 'live' },
      { ip: '10.40.0.7', provenance: 'passive', tool: 'fixture', state: 'live' },
    ],
  })
  const externalId = store.listAssets(engagement, { ip: '192.0.2.7' }).items[0].id
  const internalId = store.listAssets(engagement, { ip: '10.40.0.7' }).items[0].id
  const capabilities = new CampaignCapabilities({ store, runner: unusedRunner })

  assert.equal(capabilities.getAssetCoverage({ engagement, asset_id: externalId }).coverage.complete, false)
  assert.equal(capabilities.getHostCoverage({ engagement, asset_id: internalId }).coverage.complete, false)
  assert.equal(capabilities.planHostCoverage({ engagement }).pending_in_sample, 1)
  assert.equal(store.db(engagement).prepare('SELECT COUNT(*) AS n FROM asset_checklist').get().n, 0,
    'get and queue calls must remain read-only')

  const externalUpdates = ['surface', 'web', 'auth', 'cve', 'app'].map(field => ({ field, state: 'done' }))
  capabilities.updateAssetCoverage({ engagement, asset_id: externalId, updates: externalUpdates, actor: 'fixture' })
  assert.equal(capabilities.closeAssetCoverage({
    engagement, asset_id: externalId, status: 'closed', actor: 'fixture',
  }).coverage.complete, true)
  const internalUpdates = ['files', 'privesc', 'web', 'db', 'lateral'].map(field => ({ field, state: 'done' }))
  capabilities.updateHostCoverage({ engagement, asset_id: internalId, updates: internalUpdates, actor: 'fixture' })
  assert.equal(capabilities.closeHostCoverage({
    engagement, asset_id: internalId, status: 'closed', actor: 'fixture',
  }).coverage.complete, true)
  const phases = store.db(engagement).prepare(
    'SELECT phase FROM asset_checklist ORDER BY phase',
  ).all().map(row => row.phase)
  assert.deepEqual(phases, ['external', 'internal'])
  assert.equal(store.getAsset(engagement, internalId).test_status, 'untested')
})

function templateFixture(t, { git = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'purge-campaign-templates-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'nuclei-templates')
  mkdirSync(join(dir, 'http', 'cves'), { recursive: true })
  mkdirSync(join(dir, 'dns'), { recursive: true })
  if (git) mkdirSync(join(dir, '.git'))
  writeFileSync(join(dir, 'http', 'cves', 'CVE-2026-0001.yaml'), 'id: CVE-2026-0001\n', 'utf8')
  writeFileSync(join(dir, 'dns', 'fixture.yml'), 'id: dns-fixture\n', 'utf8')
  writeFileSync(join(dir, 'notes.txt'), 'not a template\n', 'utf8')
  return { root, dir }
}

test('template status reads real local counts and Git HEAD, while default refresh never pulls or reindexes', async t => {
  const { dir } = templateFixture(t)
  const gitCalls = []
  const indexCalls = []
  const runner = async (file, args, options) => {
    gitCalls.push({ file, args, options })
    return { code: 0, stdout: A + '\n', stderr: '' }
  }
  const store = {
    nucleiTemplatesDir: () => dir,
    templateStats: options => { indexCalls.push(options); return { dir, total: 2, cve: 1, reindexed: true } },
  }
  const capabilities = new CampaignCapabilities({ store, runner })
  assert.equal(gitCalls.length, 0, 'construction must not execute Git')

  const status = await capabilities.getTemplateStatus()
  assert.equal(status.ok, true)
  assert.equal(status.status, 'present')
  assert.equal(status.present, true)
  assert.equal(status.templates, 2)
  assert.equal(status.cveTemplates, 1)
  assert.equal(status.total, 2)
  assert.equal(status.cve, 1)
  assert.ok(status.bytes > 0)
  assert.equal(status.revision, A)
  assert.equal(status.version, A)
  assert.equal(status.gitRepository, true)
  assert.deepEqual(gitCalls.map(call => call.args), [['-C', dir, 'rev-parse', '--verify', 'HEAD']])
  assert.equal(gitCalls[0].options.shell, false)
  assert.equal(gitCalls[0].options.env.GIT_TERMINAL_PROMPT, '0')

  const refresh = await capabilities.refreshTemplates()
  assert.equal(refresh.action, 'status')
  assert.equal(refresh.updateExecuted, false)
  assert.equal(refresh.updated, false)
  assert.equal(gitCalls.filter(call => call.args.includes('pull')).length, 0)
  assert.equal(indexCalls.length, 0)
})

test('missing and non-Git template directories report state without executing an update', async t => {
  const { root, dir } = templateFixture(t, { git: false })
  let runnerCalls = 0
  const runner = async () => { runnerCalls++; return { code: 0, stdout: A } }
  const capabilities = new CampaignCapabilities({ runner })

  const missingDir = join(root, 'missing')
  const missing = await capabilities.getTemplateStatus({ dir: missingDir })
  assert.equal(missing.status, 'missing')
  assert.equal(missing.present, false)
  const missingUpdate = await capabilities.refreshTemplates({ dir: missingDir, update: true })
  assert.equal(missingUpdate.ok, false)
  assert.equal(missingUpdate.status, 'missing')
  assert.equal(missingUpdate.updateExecuted, false)

  const notGit = await capabilities.refreshTemplates({ dir, update: true })
  assert.equal(notGit.ok, false)
  assert.equal(notGit.status, 'not_git_repository')
  assert.equal(notGit.updateExecuted, false)
  assert.equal(runnerCalls, 0)
})

test('explicit template update runs git pull --ff-only, rereads HEAD and refreshes the existing index', async t => {
  const { dir } = templateFixture(t)
  const commands = []
  const indexCalls = []
  let pulled = false
  const runner = async (file, args, options) => {
    commands.push({ file, args, options })
    if (args.includes('pull')) {
      pulled = true
      return { code: 0, stdout: 'Updating fixture\n', stderr: '' }
    }
    return { code: 0, stdout: (pulled ? B : A) + '\n', stderr: '' }
  }
  const capabilities = new CampaignCapabilities({
    runner,
    store: { templateStats: options => { indexCalls.push(options); return { dir, total: 2, cve: 1, reindexed: true } } },
  })
  const result = await capabilities.refreshTemplates({ dir, update: true })
  assert.equal(result.ok, true)
  assert.equal(result.status, 'updated')
  assert.equal(result.updateExecuted, true)
  assert.equal(result.updated, true)
  assert.equal(result.changed, true)
  assert.equal(result.previousRevision, A)
  assert.equal(result.revision, B)
  assert.deepEqual(commands.map(call => call.args), [
    ['-C', dir, 'rev-parse', '--verify', 'HEAD'],
    ['-C', dir, 'pull', '--ff-only'],
    ['-C', dir, 'rev-parse', '--verify', 'HEAD'],
  ])
  assert.deepEqual(indexCalls, [{ refresh: true }])
  assert.equal(result.index.performed, true)
  assert.equal(result.index.stats.reindexed, true)
})

test('failed Git updates preserve a structured failure and do not touch the index', async t => {
  const { dir } = templateFixture(t)
  let indexCalls = 0
  const capabilities = new CampaignCapabilities({
    runner: async (_file, args) => args.includes('pull')
      ? { ok: false, code: 128, stderr: 'synthetic offline failure' }
      : { code: 0, stdout: A + '\n' },
    store: { templateStats: () => { indexCalls++; return {} } },
  })
  const result = await capabilities.refreshTemplates({ dir, update: true })
  assert.equal(result.ok, false)
  assert.equal(result.status, 'update_failed')
  assert.equal(result.updateExecuted, true)
  assert.equal(result.updated, false)
  assert.match(result.error, /synthetic offline failure/)
  assert.equal(indexCalls, 0)
})

test('directory inspection is local, read-only and counts only YAML templates', t => {
  const { dir } = templateFixture(t)
  const result = inspectNucleiTemplateDirectory(dir)
  assert.equal(result.templates, 2)
  assert.equal(result.cveTemplates, 1)
  assert.equal(result.partial, false)
  assert.equal(result.truncated, false)
})

function pivotFixture(probeImpl) {
  const calls = { connectors: [], probes: [] }
  const connector = async () => null
  const capabilities = new CampaignCapabilities({
    runner: unusedRunner,
    connectorFactory: (...args) => { calls.connectors.push(args); return connector },
    probe: async options => { calls.probes.push(options); return probeImpl(options) },
  })
  return { capabilities, calls, connector }
}

test('pivotProbe enforces targetInScope before creating a connector or sending packets', async () => {
  const { capabilities, calls, connector } = pivotFixture(async () => ({
    port: 80, verdict: 'REAL_SERVICE', service: 'ssh', evidence: 'SSH-2.0-fixture', note: null,
  }))
  const outside = await capabilities.pivotProbe({
    target: '198.51.100.8:80', proxyUrl: 'socks5://127.0.0.1:1080', scope: ['10.0.0.0/8'],
  })
  assert.equal(outside.ok, false)
  assert.equal(outside.status, 'out_of_scope')
  assert.equal(outside.reason, 'outside-scope')
  assert.equal(outside.executed, false)

  const direct = await capabilities.pivotProbe({
    target: '192.0.2.8:80', proxyUrl: 'socks5://127.0.0.1:1080', scope: [],
  })
  assert.equal(direct.ok, true)
  assert.equal(direct.status, 'reachable')
  assert.equal(direct.scope.reason, 'scope-empty-open')
  assert.equal(direct.executed, true)

  const allowed = await capabilities.pivotProbe({
    target: '192.0.2.8:80', proxyUrl: 'socks5://127.0.0.1:1080', scope: [], confirm: true,
  })
  assert.equal(allowed.ok, true)
  assert.equal(allowed.status, 'reachable')
  assert.equal(allowed.scope.reason, 'scope-empty-confirmed')
  assert.equal(allowed.executed, true)
  assert.deepEqual(calls.connectors, [
    ['127.0.0.1', 1080, { connectTimeout: 8000 }],
    ['127.0.0.1', 1080, { connectTimeout: 8000 }],
  ])
  assert.equal(calls.probes.length, 2)
  assert.equal(calls.probes[0].host, '192.0.2.8')
  assert.equal(calls.probes[0].port, 80)
  assert.equal(calls.probes[0].connect, connector)
})

test('pivotProbe reuses URL scope rules and reports real HTTP 2xx and non-2xx responses', async () => {
  const replies = ['HTTP/1.1 204 No Content', 'HTTP/1.1 503 Service Unavailable']
  const { capabilities, calls } = pivotFixture(async () => ({
    port: 8080, verdict: 'REAL_SERVICE', service: 'http', evidence: replies.shift(), note: null,
  }))
  const base = {
    target: 'http://lab.example.test:8080/', proxyUrl: 'socks5h://127.0.0.1:1080', scope: ['*.example.test'],
  }
  const success = await capabilities.pivotProbe(base)
  assert.equal(success.ok, true)
  assert.equal(success.reachable, true)
  assert.equal(success.status, 'reachable')
  assert.equal(success.httpStatus, 204)
  assert.equal(success.host, 'lab.example.test')
  assert.equal(success.port, 8080)

  const failure = await capabilities.pivotProbe(base)
  assert.equal(failure.ok, false)
  assert.equal(failure.reachable, true, 'non-2xx still proves an application service responded')
  assert.equal(failure.status, 'http_error')
  assert.equal(failure.httpStatus, 503)
  assert.equal(failure.error, 'HTTP 503')
  assert.equal(calls.probes.length, 2)
})

test('pivotProbe returns unreachable, silent, timeout and transport error states without real network I/O', async () => {
  const outcomes = [
    { result: { verdict: 'UNREACHABLE', service: null, evidence: '', note: '连接未建立' }, status: 'unreachable' },
    { result: { verdict: 'FAKE_OR_SILENT', service: null, evidence: '', note: 'silent fixture' }, status: 'no_l7_response' },
  ]
  for (const outcome of outcomes) {
    const { capabilities } = pivotFixture(async () => outcome.result)
    const result = await capabilities.pivotProbe({
      target: '192.0.2.20:80', proxyUrl: 'socks5://127.0.0.1:1080', scope: [], confirm: true,
    })
    assert.equal(result.ok, false)
    assert.equal(result.status, outcome.status)
    assert.equal(result.executed, true)
  }

  const timeoutFixture = pivotFixture(() => new Promise(() => {}))
  const timeout = await timeoutFixture.capabilities.pivotProbe({
    target: '192.0.2.20:80', proxyUrl: 'socks5://127.0.0.1:1080', scope: [], confirm: true, timeoutMs: 15,
  })
  assert.equal(timeout.ok, false)
  assert.equal(timeout.status, 'timeout')
  assert.equal(timeout.errorCode, 'ETIMEDOUT')
  assert.ok(timeout.durationMs >= 0)

  const errorFixture = pivotFixture(async () => {
    const error = new Error('synthetic socket reset')
    error.code = 'ECONNRESET'
    throw error
  })
  const failed = await errorFixture.capabilities.pivotProbe({
    target: '192.0.2.20:80', proxyUrl: 'socks5://127.0.0.1:1080', scope: [], confirm: true,
  })
  assert.equal(failed.ok, false)
  assert.equal(failed.status, 'error')
  assert.equal(failed.errorCode, 'ECONNRESET')
  assert.match(failed.error, /synthetic socket reset/)
})

test('invalid proxy/target inputs cannot fall back to a direct request', async () => {
  const { capabilities, calls } = pivotFixture(async () => ({ verdict: 'REAL_SERVICE' }))
  const invalidProxy = await capabilities.pivotProbe({
    target: '192.0.2.30:80', proxyUrl: 'http://127.0.0.1:8080', scope: ['192.0.2.0/24'],
  })
  assert.equal(invalidProxy.ok, false)
  assert.equal(invalidProxy.status, 'invalid_input')
  assert.equal(invalidProxy.executed, false)
  const invalidTarget = await capabilities.pivotProbe({
    target: '192.0.2.30', proxyUrl: 'socks5://127.0.0.1:1080', scope: ['192.0.2.0/24'],
  })
  assert.equal(invalidTarget.status, 'invalid_target')
  assert.equal(invalidTarget.executed, false)
  assert.equal(calls.connectors.length, 0)
  assert.equal(calls.probes.length, 0)
  assert.deepEqual(parsePivotTarget('[2001:db8::1]:443'), {
    target: '[2001:db8::1]:443', host: '2001:db8::1', port: 443,
    protocol: 'tcp:', scopeTarget: '2001:db8::1',
  })
})
