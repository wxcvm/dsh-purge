/**
 * 外部多模型脑暴：配置发现、提示词脱敏、JSON 解析、并行容错与密钥不泄漏。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadIdeaKb } from '../lib/redteam/idea-kb.js'
import {
  loadIdeaModels, resolveIdeaApiKey, buildBrainstormPrompt, extractJsonFromModelText,
  parseIdeasFromModel, brainstormWithModels,
} from '../lib/redteam/idea-models.js'

const kb = loadIdeaKb(null)

test('loadIdeaModels: inline env JSON, endpoint normalization, validation and caps', () => {
  const env = {
    REDTEAM_IDEA_MODELS_JSON: JSON.stringify({
      timeout_ms: 9000, max_models: 2,
      models: [
        { name: 'ds', base_url: 'https://api.example.test/v1/', model: 'deepseek-chat', api_key_env: 'DS_KEY' },
        { name: 'local', base_url: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:14b' },
        { name: 'third', base_url: 'https://api.example.test/v1', model: 'extra' },
        { name: 'bad', base_url: 'ftp://x', model: 'bad' },
      ],
    }),
  }
  const cfg = loadIdeaModels(null, env)
  assert.equal(cfg.source, 'env:REDTEAM_IDEA_MODELS_JSON')
  assert.equal(cfg.models.length, 2)
  assert.equal(cfg.models[0].endpoint, 'https://api.example.test/v1/chat/completions')
  assert.equal(cfg.models[0].api_key_env, 'DS_KEY')
  assert.ok(cfg.errors.some((e) => /bad: base_url must be http/.test(e)))
  assert.equal(resolveIdeaApiKey(cfg.models[0], { DS_KEY: 'sk-test' }), 'sk-test')
  assert.equal(resolveIdeaApiKey(cfg.models[1], {}), '')
  const inline = loadIdeaModels(null, { REDTEAM_IDEA_MODELS_JSON: JSON.stringify([{ name: 'a', base_url: 'https://x.test/v1/chat/completions', model: 'm' }]) })
  assert.equal(inline.models[0].endpoint, 'https://x.test/v1/chat/completions')
  const missing = loadIdeaModels(null, {})
  assert.deepEqual(missing.models, [])
  assert.equal(missing.source, 'none')
})

test('loadIdeaModels: file discovery under root and missing env file', () => {
  const root = mkdtempSync(join(tmpdir(), 'idea-models-'))
  try {
    writeFileSync(join(root, 'idea-models.json'), JSON.stringify({ timeout_ms: 5000, models: [{ name: 'file-model', base_url: 'http://127.0.0.1:9999/v1', model: 'm' }] }))
    const cfg = loadIdeaModels(root, {})
    assert.equal(cfg.models[0].name, 'file-model')
    assert.equal(cfg.models[0].timeout_ms, 5000)
    assert.match(cfg.source, /idea-models\.json$/)
    const override = loadIdeaModels(root, { REDTEAM_IDEA_MODELS_JSON: JSON.stringify([{ name: 'inline', base_url: 'https://x.test/v1', model: 'm' }]) })
    assert.equal(override.models[0].name, 'inline')
    const missingFile = loadIdeaModels(root, { REDTEAM_IDEA_MODELS_FILE: join(root, 'nope.json') })
    assert.deepEqual(missingFile.models, [])
    assert.ok(missingFile.errors.some((e) => /not found/.test(e)))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('buildBrainstormPrompt: secrets are stripped and context is bounded', () => {
  const prompt = buildBrainstormPrompt({
    context: {
      target: 'asset #8', api_key: 'sk-secret-XYZ', password: 'p@ssw0rd!', authorization: 'Bearer topsecret',
      token: 'tkn-123456', credentials: ['should-not-appear'], safe: 'spring boot 2.6.0',
      assets: [{ ip: '192.0.2.10', open_ports: [80, 443] }], junk: 'x'.repeat(5000),
    },
    cards: kb.cards, hypotheses: [{ status: 'refuted', statement: '旧路已证伪' }], limit: 4,
  })
  assert.equal(prompt.limit, 4)
  assert.ok(prompt.user.length < 6000 + 2500, 'prompt must be bounded, got ' + prompt.user.length)
  for (const secret of ['sk-secret-XYZ', 'p@ssw0rd!', 'topsecret', 'tkn-123456']) {
    assert.equal(prompt.user.includes(secret), false, 'leaked ' + secret)
    assert.equal(prompt.system.includes(secret), false)
  }
  assert.match(prompt.user, /spring boot 2\.6\.0/)
  assert.match(prompt.user, /web\.idor-bola: /)
  assert.match(prompt.user, /旧路已证伪/)
  assert.match(prompt.system, /只输出一个 JSON 数组/)
  assert.match(prompt.system, /不得虚构目标证据/)
})

test('extractJsonFromModelText and parseIdeasFromModel tolerate prose/fences and reject junk', () => {
  const fenced = 'Here is the result:\n```json\n[{"title":"T1","statement":"S1","technique_id":"web.jwt-weak","test_steps":["a","b"],"impact":"high","cost":"low","confidence":0.8,"payloads":["x"]}]\n```\n'
  const parsed = extractJsonFromModelText(fenced)
  assert.ok(Array.isArray(parsed) && parsed.length === 1)
  assert.equal(extractJsonFromModelText('not json at all'), null)
  const viaObject = extractJsonFromModelText('prefix {"ideas":[{"title":"T2","statement":"S2"}]} suffix')
  const viaList = Array.isArray(viaObject) ? viaObject : viaObject.ideas
  assert.equal(viaList[0].title, 'T2')
  const ideas = parseIdeasFromModel(fenced, { model: 'm1', kb, limit: 4 })
  assert.equal(ideas.length, 1)
  const idea = ideas[0]
  assert.equal(idea.source, 'external:m1')
  assert.equal(idea.lens, 'external_brainstorm')
  assert.equal(idea.origin, 'external')
  assert.equal(idea.technique_id, 'web.jwt-weak')
  assert.equal(idea.vuln_class, 'auth-jwt')
  assert.equal(idea.mutation_family, 'auth-jwt')
  assert.ok(idea.references.length > 0)
  assert.equal(idea.impact, 'high')
  assert.equal(idea.confidence, 0.8)
  assert.ok(Array.isArray(idea.test_steps) && idea.test_steps.length === 2)
  const defaulted = parseIdeasFromModel(JSON.stringify([{ title: 'x', technique_id: 'invented.card', confidence: 85, test_steps: 'single' }]), { model: 'm2', kb })
  assert.equal(defaulted[0].source, 'external:m2')
  assert.equal(defaulted[0].technique_id, '')
  assert.equal(defaulted[0].confidence, 0.85)
  assert.equal(defaulted[0].vuln_class, 'unknown')
  assert.equal(defaulted[0].test_steps.length, 1)
  assert.match(defaulted[0].failure_signal, /未观察到预期差异/)
  assert.deepEqual(parseIdeasFromModel('garbage', { model: 'm3', kb }), [])
  const many = Array.from({ length: 8 }, (_, i) => ({ title: 'T' + i, statement: 'S' + i }))
  assert.equal(parseIdeasFromModel(JSON.stringify(many), { model: 'm4', limit: 2 }).length, 2)
})

test('brainstormWithModels: partial failures, timeout, key redaction and local fallback', async () => {
  const env = {
    REDTEAM_IDEA_MODELS_JSON: JSON.stringify({
      timeout_ms: 3000, max_models: 4,
      models: [
        { name: 'good', base_url: 'https://good.test/v1', model: 'm-good', api_key_env: 'K_GOOD' },
        { name: 'junk', base_url: 'https://junk.test/v1', model: 'm-junk', api_key_env: 'K_JUNK' },
        { name: 'down', base_url: 'https://down.test/v1', model: 'm-down', api_key_env: 'K_DOWN' },
        { name: 'slow', base_url: 'https://slow.test/v1', model: 'm-slow', api_key_env: 'K_SLOW' },
      ],
    }),
    K_GOOD: 'sk-good-secret-111', K_JUNK: 'sk-junk-secret-222', K_DOWN: 'sk-down-secret-333', K_SLOW: 'sk-slow-secret-444',
  }
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (url.startsWith('https://good.test/')) {
      return { ok: true, status: 200, async json() { return { choices: [{ message: { content: '```json\n' + JSON.stringify([
        { title: '外脑：JWT 到管理员', statement: '用弱 HMAC 密钥重新签发管理员 token', entry: '/api/admin', technique_id: 'web.jwt-weak', test_steps: ['离线爆破', '重放'], payloads: ['alg=HS256'], expected_evidence: '管理接口 200', failure_signal: '验签失败', alternative: '换默认口令', impact: 'high', cost: 'low', confidence: 0.7, why: '弱签名线索' },
      ]) + '\n```' } }] } } }
    }
    if (url.startsWith('https://junk.test/')) return { ok: true, status: 200, async json() { return { choices: [{ message: { content: 'I cannot answer that.' } }] } } }
    if (url.startsWith('https://down.test/')) return { ok: false, status: 500, async text() { return 'server exploded with sk-down-secret-333 inside' } }
    throw new Error('aborted: timeout after 3000ms')
  }
  const result = await brainstormWithModels({
    root: null, env, fetchImpl, limit: 4,
    context: { target: 'asset #3', safe: 'ok', api_key: 'sk-context-secret' }, cards: kb.cards,
    hypotheses: [{ status: 'refuted', statement: '旧假设' }],
  })
  assert.equal(result.status, 'partial')
  assert.deepEqual(result.models_used, ['good'])
  assert.equal(result.ideas.length, 1)
  assert.equal(result.ideas[0].source, 'external:good')
  assert.equal(result.ideas[0].technique_id, 'web.jwt-weak')
  assert.equal(result.errors.length, 3)
  const errModels = result.errors.map((e) => e.model).sort()
  assert.deepEqual(errModels, ['down', 'junk', 'slow'])
  const serialized = JSON.stringify(result)
  for (const key of [env.K_GOOD, env.K_JUNK, env.K_DOWN, env.K_SLOW, 'sk-context-secret']) assert.equal(serialized.includes(key), false, 'leaked ' + key)
  assert.match(result.errors.find((e) => e.model === 'down').error, /HTTP 500/)
  assert.match(result.errors.find((e) => e.model === 'slow').error, /timeout/)
  assert.match(result.errors.find((e) => e.model === 'junk').error, /no valid ideas/)
  const goodCall = calls.find((c) => c.url.startsWith('https://good.test/'))
  assert.equal(goodCall.url, 'https://good.test/v1/chat/completions')
  assert.equal(goodCall.init.method, 'POST')
  assert.equal(goodCall.init.headers.authorization, 'Bearer ' + env.K_GOOD)
  assert.equal(goodCall.init.headers['content-type'], 'application/json')
  const body = JSON.parse(goodCall.init.body)
  assert.equal(body.model, 'm-good')
  assert.equal(body.stream, false)
  assert.equal(body.messages.length, 2)
  assert.equal(body.messages[1].content.includes('sk-context-secret'), false)
  assert.ok(goodCall.init.signal, 'must pass timeout signal')
  assert.equal(calls.length, 4, 'all four models queried in parallel')
})

test('brainstormWithModels: not configured never throws and never calls fetch', async () => {
  let calls = 0
  const result = await brainstormWithModels({ root: null, env: {}, fetchImpl: async () => { calls++; throw new Error('must not call') } })
  assert.equal(result.status, 'not_configured')
  assert.deepEqual(result.models_used, [])
  assert.deepEqual(result.ideas, [])
  assert.match(result.note, /idea-models\.json/)
  assert.equal(calls, 0)
  const missingKey = await brainstormWithModels({ root: null, env: { REDTEAM_IDEA_MODELS_JSON: JSON.stringify([{ name: 'x', base_url: 'https://x.test/v1', model: 'm', api_key_env: 'MISSING' }]) }, fetchImpl: async () => { calls++; throw new Error('must not call') } })
  assert.equal(missingKey.status, 'failed')
  assert.equal(calls, 0)
  assert.match(missingKey.errors[0].error, /missing api key env MISSING/)
})
