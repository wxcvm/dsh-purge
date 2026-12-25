/**
 * 谋士引擎：真实临时库种子事实 → 本地手法匹配/排序/抑制/经验调整/变异/升级链/外部合并。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RedteamStore } from '../lib/redteam/store-core.js'
import { RedteamPlanStore } from '../lib/redteam/plan-store.js'
import { loadIdeaKb } from '../lib/redteam/idea-kb.js'
import { ideate, collectIdeaContext, scoreIdea, buildChains } from '../lib/redteam/idea-engine.js'

function seed(t) {
  const home = mkdtempSync(join(tmpdir(), 'idea-engine-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const store = new RedteamStore(home, { home })
  t.after(() => {
    try { store.close() } catch { /* ignore */ }
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    rmSync(home, { recursive: true, force: true })
  })
  const { id: eng } = store.openEngagement('idea-engine-fixture', ['192.0.2.0/24'], { bindCurrent: false })
  store.importBundle(eng, {
    scan: { tool: 'fixture', argv: [] },
    assets: [{
      ip: '192.0.2.10', state: 'live', provenance: 'active', tool: 'fixture', primary_name: 'shop.example.test',
      ports: [
        { port: 80, proto: 'tcp', state: 'open', service: 'http', product: 'nginx', version: '1.18.0', provenance: 'active', tool: 'fixture',
          fingerprints: [
            { category: 'framework', vendor: 'vmware', product: 'spring boot', version: '2.6.0', provenance: 'active', tool: 'fixture' },
            { category: 'web', vendor: 'jquery', product: 'jquery', version: '3.4.1', provenance: 'active', tool: 'fixture' },
          ] },
        { port: 8080, proto: 'tcp', state: 'open', service: 'http', product: 'apache tomcat', version: '9.0', provenance: 'active', tool: 'fixture' },
      ],
    }],
  })
  const aid = store.planningSnapshot(eng).assets[0].id
  const jwt = store.addVuln(eng, { asset_id: aid, title: 'JWT weak HMAC on /api/admin', severity: 'high', status: 'candidate', evidence: 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig', target: '/api/users?id=1' }).id
  store.addVuln(eng, { asset_id: aid, title: 'IDOR on /api/orders?id=1', severity: 'high', status: 'candidate', evidence: 'order_id=1001 returns another user object', target: '/api/orders?id=1' })
  store.addVuln(eng, { asset_id: aid, title: 'Stored XSS in nickname comment', severity: 'medium', status: 'candidate', evidence: 'nickname=<img src=x onerror=alert(1)> rendered in comment html', target: '/profile' })
  const confirmed = store.addVuln(eng, { asset_id: aid, title: 'Spring actuator env exposure', severity: 'high', status: 'confirmed', evidence: '/actuator/env returns 200 with property sources', target: '/actuator/env' }).id
  return { store, plans: new RedteamPlanStore(store.root), eng, aid, jwt, confirmed, kb: loadIdeaKb(store.root) }
}

test('local ideation: matched cards are ranked with full fields and priority', async (t) => {
  const { store, plans, eng, aid, kb } = seed(t)
  const res = await ideate({ store, plans, id: eng, kb, env: {}, args: { topic: 'asset #' + aid, use_external: false } })
  assert.equal(res.ok, true)
  assert.equal(res.mode, 'auto')
  assert.ok(res.ideas.length >= 3, 'need multi-domain ideas, got ' + res.ideas.length)
  const ids = res.ideas.map((x) => x.technique_id)
  assert.ok(ids.includes('fw.spring-actuator') || ids.includes('web.jwt-weak') || ids.includes('web.idor-bola'))
  assert.ok(res.ideas.some((x) => x.technique_id === 'fw.spring-actuator'), 'spring fingerprint must match: ' + ids.join(','))
  assert.ok(res.ideas.some((x) => x.technique_id === 'web.ssrf-metadata') || res.ideas.some((x) => x.technique_id === 'web.idor-bola'))
  for (const idea of res.ideas) {
    for (const f of ['idea_id', 'title', 'lens', 'statement', 'entry', 'test_steps', 'payloads', 'expected_evidence', 'failure_signal', 'alternative', 'kill_criteria', 'source', 'confidence', 'impact', 'cost', 'noise', 'score', 'score_breakdown', 'prior_experience', 'references']) {
      assert.ok(Object.hasOwn(idea, f), 'missing field ' + f + ' on ' + idea.title)
    }
    assert.ok(Array.isArray(idea.test_steps) && idea.test_steps.length >= 3)
    assert.ok(idea.score >= 1 && idea.score <= 100)
    assert.deepEqual(Object.keys(idea.score_breakdown).sort(), ['cost_penalty', 'evidence_gain', 'experience', 'exploitability', 'impact', 'knowledge', 'noise_penalty', 'novelty', 'stage'])
    assert.equal(Object.hasOwn(idea, '_raw_hits'), false)
    assert.ok(idea.idea_id.startsWith('idea:'))
  }
  const scores = res.ideas.map((x) => x.score)
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a))
  assert.equal(res.priority.next_test, res.ideas[0].idea_id)
  assert.equal(res.priority.second, res.ideas[1].idea_id)
  assert.match(res.priority.stop_if, /refuted|连续|前置|版本/)
  assert.ok(res.context_digest.signals.includes('assets'))
  assert.ok(res.context_digest.signals.includes('live_http'))
  assert.ok(res.context_digest.signals.includes('candidates'))
  assert.ok(res.context_digest.signals.includes('confirmed'))
  assert.equal(res.knowledge.cards_available, 30)
  assert.ok(res.knowledge.cards_matched >= 3)
  assert.ok(Array.isArray(res.knowledge.references) && Array.isArray(res.knowledge.skills))
  assert.equal(res.meta.external.status, 'disabled')
  assert.match(res.note, /只读构思结果/)
  // Chains: confirmed present -> confirmed-to-access ready; credential chain missing credential_record.
  const ready = res.chains.find((c) => c.chain_id === 'chain:chain.confirmed-to-access')
  assert.ok(ready && ready.ready === true && ready.missing.length === 0)
  const allChains = buildChains({ signals: res.context_digest.signals }, kb, 12)
  const needsCred = allChains.find((c) => c.requires.includes('credential_record'))
  assert.ok(needsCred && !needsCred.ready && needsCred.missing.includes('credential_record'))
  assert.ok(res.chains.length <= 5)
  assert.ok(res.chains.every((c, i, arr) => i === 0 || arr[i - 1].ready || !c.ready))
})

test('suppression: existing/refuted hypotheses remove duplicates; experience shifts scores', async (t) => {
  const { store, plans, eng, aid, kb } = seed(t)
  const proposed = plans.hypothesis(eng, { statement: 'JWT 弱密钥路线', technique_id: 'web.jwt-weak', asset_id: aid, alternative: '换默认口令' })
  const refuted = plans.hypothesis(eng, { statement: 'Spring actuator 管理端暴露', technique_id: 'fw.spring-actuator', asset_id: aid, alternative: '换 SQL 注入候选' })
  plans.updateHypothesis(eng, refuted.id, 'refuted', 'actuator 404 on all paths')
  store.recordExperience(eng, { task_type: 'idea-outcome', outcome: 'success', subject_key: 'web.idor-bola', summary: 'IDOR worked', lesson: 'same API shape', source_tool: 'test', evidence_ref: 'e1' })
  store.recordExperience(eng, { task_type: 'idea-outcome', outcome: 'failed', subject_key: 'web.xss-context', summary: 'XSS encoded', lesson: 'html encoded', source_tool: 'test', evidence_ref: 'e2' })
  const res = await ideate({ store, plans, id: eng, kb, env: {}, args: { topic: 'asset #' + aid, use_external: false } })
  const ids = res.ideas.map((x) => x.technique_id)
  assert.equal(ids.includes('web.jwt-weak'), false, 'proposed duplicate must be suppressed')
  assert.equal(ids.includes('fw.spring-actuator'), false, 'refuted technique must be suppressed')
  const reasons = Object.fromEntries(res.suppressed.map((s) => [s.technique_id, s.reason]))
  assert.equal(reasons['web.jwt-weak'], 'duplicate_of_hypothesis')
  assert.equal(reasons['fw.spring-actuator'], 'prior_refuted_hypothesis')
  const idor = res.ideas.find((x) => x.technique_id === 'web.idor-bola')
  assert.ok(idor, 'idor idea expected')
  assert.ok(idor.experience_adjustment > 0)
  assert.equal(idor.prior_experience.length, 1)
  assert.equal(idor.prior_experience[0].outcome, 'success')
  const xss = res.ideas.find((x) => x.technique_id === 'web.xss-context')
  assert.ok(xss, 'xss idea expected')
  assert.ok(xss.experience_adjustment < 0)
  assert.equal(xss.prior_experience[0].outcome, 'failed')
  // Pure helper: hypothesis list does not need storage.
  const pure = scoreIdea({
    technique_id: 'web.idor-bola', confidence: 0.9, impact: 'high', cost: 'low', noise: 'low', knowledge_match: 0.8, _stage_match: true,
  }, { signals: ['candidates'], experiences: [{ task_type: 'idea-outcome', outcome: 'failed', subject_key: 'web.idor-bola', validation_status: 'validated' }] })
  assert.ok(pure.experience_adjustment < 0)
  assert.ok(pure.prior_experience.length === 1)
})

test('mutations on failure and chains helper', async (t) => {
  const { store, plans, eng, aid, kb, jwt } = seed(t)
  const sqli = await ideate({ store, plans, id: eng, kb, env: {}, args: { mode: 'mutate', failure: 'MySQL syntax error 1064 while testing id parameter', limit: 6 } })
  assert.equal(sqli.mutations.family, 'sqli')
  assert.equal(sqli.mutations.failure_kind, 'other')
  assert.ok(sqli.mutations.variants.length >= 6)
  assert.ok(new Set(sqli.mutations.variants.map((v) => v.axis)).size >= 3)
  assert.ok(sqli.mutations.variants.every((v) => v.payload && v.why && v.expected_signal && v.mutation_id.startsWith('mut:')))
  assert.deepEqual(sqli.ideas, [])
  assert.equal(sqli.priority, null)
  const byCard = await ideate({ store, plans, id: eng, kb, env: {}, args: { mode: 'mutate', topic: 'vuln #' + jwt, technique_id: 'web.ssrf-metadata', failure: '403 blocked by WAF' } })
  assert.equal(byCard.mutations.family, 'ssrf')
  assert.equal(byCard.mutations.failure_kind, 'waf_block')
  assert.ok(byCard.mutations.variants.some((v) => /169\.254\.169\.254|gopher:/.test(v.payload)))
  const waf = await ideate({ store, plans, id: eng, kb, env: {}, args: { mode: 'mutate', failure: '406 Not Acceptable', limit: 6 } })
  assert.equal(waf.mutations.family, 'waf-bypass')
  const chainOnly = await ideate({ store, plans, id: eng, kb, env: {}, args: { mode: 'chain' } })
  assert.ok(chainOnly.chains.length > 0)
  assert.deepEqual(chainOnly.ideas, [])
  const synthetic = buildChains({ signals: ['assets', 'confirmed'] }, kb, 12)
  assert.ok(synthetic.some((c) => c.ready && c.requires.includes('confirmed')))
  assert.ok(synthetic.some((c) => !c.ready && c.missing.includes('credential_record')))
  assert.ok(synthetic.filter((c) => c.ready).every((c, i, arr) => i === 0 || arr[i - 1].ready))
})

test('external merge: ideas join ranking; failures do not break local result', async (t) => {
  const { store, plans, eng, aid, kb } = seed(t)
  const env = {
    REDTEAM_IDEA_MODELS_JSON: JSON.stringify({ models: [{ name: 'mock', base_url: 'https://mock.test/v1', model: 'm1', api_key_env: 'MOCK_KEY' }] }),
    MOCK_KEY: 'sk-mock-secret-value',
  }
  let seen = null
  const okFetch = async (url, init) => {
    seen = { url, body: JSON.parse(init.body), auth: init.headers.authorization }
    return { ok: true, status: 200, async json() { return { choices: [{ message: { content: JSON.stringify([
      { title: '外脑：GraphQL 内省到越权', statement: '对 /graphql 用 alias 批量读他人订单', entry: '/graphql', technique_id: 'web.graphql', test_steps: ['内省', 'alias 遍历'], payloads: ['{a:order(id:2){amount}}'], expected_evidence: '他人订单金额', failure_signal: '统一 403', alternative: '换 REST 越权', impact: 'high', cost: 'low', confidence: 0.8, why: 'mock' },
    ]) } }] } } }
  }
  const res = await ideate({ store, plans, id: eng, kb, env, fetchImpl: okFetch, args: { topic: 'asset #' + aid, limit: 8 } })
  assert.equal(res.meta.external.status, 'ok')
  assert.deepEqual(res.meta.external.models_used, ['mock'])
  const ext = res.ideas.find((x) => x.source === 'external:mock')
  assert.ok(ext, 'external idea must be merged into ranked ideas')
  assert.equal(ext.technique_id, 'web.graphql')
  assert.equal(ext.lens, 'external_brainstorm')
  assert.ok(ext.score >= 1 && ext.score <= 100)
  assert.ok(res.ideas.some((x) => x.source === 'technique_matrix'), 'local ideas must remain')
  const scores = res.ideas.map((x) => x.score)
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a))
  assert.equal(seen.url, 'https://mock.test/v1/chat/completions')
  assert.equal(seen.auth, 'Bearer sk-mock-secret-value')
  assert.equal(seen.body.messages[1].content.includes('sk-mock-secret-value'), false)
  assert.equal(JSON.stringify(res).includes('sk-mock-secret-value'), false)
  const failFetch = async () => { throw new Error('dial tcp: timeout') }
  const degraded = await ideate({ store, plans, id: eng, kb, env, fetchImpl: failFetch, args: { topic: 'asset #' + aid, limit: 8 } })
  assert.equal(degraded.meta.external.status, 'failed')
  assert.equal(degraded.meta.external.errors.length, 1)
  assert.ok(degraded.ideas.length >= 3, 'local ideas must survive external failure')
  assert.equal(degraded.ideas.some((x) => String(x.source).startsWith('external:')), false)
})
