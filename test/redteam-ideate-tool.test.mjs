/**
 * redteam_ideate 真实注册 + redteam_plan 技术字段 + hypothesis_update 自动写 idea-outcome。
 * 临时 DSH_HOME + 假 dsh-tools；不触碰真实库、不访问真实目标。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('ideate tool is read-only, hypotheses keep technique_id, updates record experiences', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'purge-ideate-tool-'))
  const prev = { DSH_HOME: process.env.DSH_HOME, ARTEX_KB_DIR: process.env.ARTEX_KB_DIR, REDTEAM_IDEA_MODELS_JSON: process.env.REDTEAM_IDEA_MODELS_JSON, REDTEAM_IDEA_MODELS_FILE: process.env.REDTEAM_IDEA_MODELS_FILE }
  let redteam
  t.after(() => {
    try { redteam?.close() } catch { /* ignore */ }
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    rmSync(home, { recursive: true, force: true })
  })
  const moduleDir = join(home, 'node_modules', '@deepseek-ai', 'dsh-tools')
  mkdirSync(moduleDir, { recursive: true })
  writeFileSync(join(home, 'package.json'), '{}')
  writeFileSync(join(moduleDir, 'package.json'), '{"name":"@deepseek-ai/dsh-tools","main":"index.js"}')
  writeFileSync(join(moduleDir, 'index.js'), 'exports.defineTool = spec => spec\n')
  process.env.DSH_HOME = home
  process.env.ARTEX_KB_DIR = join(home, 'artkb')
  mkdirSync(process.env.ARTEX_KB_DIR, { recursive: true })
  delete process.env.REDTEAM_IDEA_MODELS_JSON
  delete process.env.REDTEAM_IDEA_MODELS_FILE

  const { apply } = await import('../lib/redteam/tools.js')
  const { RedteamStore } = await import('../lib/redteam/store-core.js')
  redteam = new RedteamStore(home, { home })
  const registered = new Map()
  const ctx = {
    redteam,
    tools: { register(tool) { registered.set(tool.name, tool) } },
    on: () => () => {},
    effect: (attach) => { const d = attach(); t.after(() => d?.()) },
  }
  apply(ctx)
  const ideateTool = registered.get('redteam_ideate')
  const planTool = registered.get('redteam_plan')
  assert.ok(ideateTool && planTool, 'redteam_ideate and redteam_plan must be registered')
  for (const p of ['topic', 'mode', 'failure', 'technique_id', 'limit', 'use_external']) assert.ok(Object.hasOwn(ideateTool.parameters, p), 'param ' + p)
  for (const p of ['technique_id', 'lens', 'kill_criteria', 'source_ref']) assert.ok(Object.hasOwn(planTool.parameters, p), 'plan param ' + p)
  const call = async (tool, args) => JSON.parse(await tool.execute(args, {}))

  const { id: eng } = redteam.openEngagement('ideate-tool-fixture', ['192.0.2.0/24'], { bindCurrent: false })
  redteam.importBundle(eng, {
    scan: { tool: 'fixture', argv: [] },
    assets: [{
      ip: '192.0.2.10', state: 'live', provenance: 'active', tool: 'fixture',
      ports: [{ port: 80, proto: 'tcp', state: 'open', service: 'http', product: 'nginx', version: '1.18.0', provenance: 'active', tool: 'fixture',
        fingerprints: [{ category: 'framework', vendor: 'vmware', product: 'spring boot', version: '2.6.0', provenance: 'active', tool: 'fixture' }] }],
    }],
  })
  const aid = redteam.planningSnapshot(eng).assets[0].id
  redteam.addVuln(eng, { asset_id: aid, title: 'IDOR on /api/orders?id=1', severity: 'high', status: 'candidate', evidence: 'order_id=1001 returns another user object', target: '/api/orders?id=1' })
  redteam.addVuln(eng, { asset_id: aid, title: 'JWT weak HMAC on /api/admin', severity: 'high', status: 'candidate', evidence: 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.e30.sig', target: '/api/users?id=1' })
  const db = redteam.db(eng)
  const snapshot = () => ['asset', 'vuln', 'http_evidence', 'credential', 'access', 'webshell', 'tunnel', 'task_block', 'operation_experience']
    .map((table) => { try { return table + ':' + db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n } catch { return table + ':na' } }).join('|')
  const before = snapshot()

  const res = await call(ideateTool, { engagement: eng, topic: 'asset #' + aid, use_external: false, limit: 12 })
  assert.equal(res.ok, true)
  assert.ok(res.ideas.length >= 3)
  assert.ok(res.ideas.some((x) => x.technique_id === 'fw.spring-actuator'))
  assert.ok(res.ideas.some((x) => x.technique_id === 'web.idor-bola' || x.technique_id === 'web.jwt-weak'))
  assert.equal(res.meta.external.status, 'disabled')
  assert.equal(snapshot(), before, 'redteam_ideate must not write engagement tables')

  // hypothesis with technique_id persists the extra fields
  const created = await call(planTool, {
    engagement: eng, op: 'hypothesis', statement: 'JWT 弱密钥可提权到管理员', technique_id: 'web.jwt-weak', lens: 'auth',
    kill_criteria: '离线爆破与 alg 混淆均失败即 refuted', source_ref: 'idea:fixture', asset_id: aid,
    entry: '/api/admin', expected_evidence: '管理员接口 200', failure_signal: '所有篡改均 401 signature invalid', alternative: '换 IDOR 路线',
  })
  assert.equal(created.ok, true)
  assert.equal(created.hypothesis.technique_id, 'web.jwt-weak')
  assert.equal(created.hypothesis.lens, 'auth')
  assert.equal(created.hypothesis.kill_criteria, '离线爆破与 alg 混淆均失败即 refuted')
  assert.equal(created.hypothesis.source_ref, 'idea:fixture')

  const updated = await call(planTool, { engagement: eng, op: 'hypothesis_update', hypothesis_id: created.hypothesis.id, status: 'refuted', evidence: '两次 401' })
  assert.equal(updated.ok, true)
  assert.equal(updated.status, 'refuted')
  assert.equal(updated.experience_recorded, true)
  const exps = redteam.searchExperiences({ task_type: 'idea-outcome' })
  assert.equal(exps.total, 1)
  assert.equal(exps.items[0].subject_key, 'web.jwt-weak')
  assert.equal(exps.items[0].outcome, 'failed')
  assert.match(exps.items[0].summary, /被证伪/)
  assert.match(exps.items[0].evidence_refs[0], new RegExp('hypothesis:' + created.hypothesis.id))

  // A confirmed technique produces a success experience and boosts the next ideation.
  const second = await call(planTool, {
    engagement: eng, op: 'hypothesis', statement: 'IDOR 可读他人订单', technique_id: 'web.idor-bola', lens: 'authz', asset_id: aid,
    entry: '/api/orders', expected_evidence: '他人订单对象', failure_signal: '统一 403', alternative: '换 JWT', kill_criteria: '10 个合法 ID 均为 403 即 refuted',
  })
  const confirmed = await call(planTool, { engagement: eng, op: 'hypothesis_update', hypothesis_id: second.hypothesis.id, status: 'confirmed', evidence: '订单 #1001 返回他人手机号' })
  assert.equal(confirmed.experience_recorded, true)
  const outcomes = redteam.searchExperiences({ task_type: 'idea-outcome' }).items.map((x) => [x.subject_key, x.outcome]).sort()
  assert.deepEqual(outcomes, [['web.idor-bola', 'success'], ['web.jwt-weak', 'failed']])

  const after = await call(ideateTool, { engagement: eng, topic: 'asset #' + aid, use_external: false, limit: 8 })
  const ids = after.ideas.map((x) => x.technique_id)
  assert.equal(ids.includes('web.jwt-weak'), false, 'refuted technique should be suppressed')
  assert.equal(ids.includes('web.idor-bola'), false, 'active confirmed hypothesis with same technique is a duplicate')
  const why = Object.fromEntries(after.suppressed.map((x) => [x.technique_id, x.reason]))
  assert.equal(why['web.jwt-weak'], 'prior_refuted_hypothesis')
  assert.equal(why['web.idor-bola'], 'duplicate_of_hypothesis')
  const expForIdor = redteam.searchExperiences({ task_type: 'idea-outcome', query: 'web.idor-bola' })
  assert.equal(expForIdor.items[0].outcome, 'success')
})
