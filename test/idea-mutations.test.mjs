/**
 * PoC 失败后的确定性变异建议。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadIdeaKb } from '../lib/redteam/idea-kb.js'
import { classifyFailure, detectMutationFamily, fillPlaceholders, suggestMutations } from '../lib/redteam/idea-mutations.js'

const kb = loadIdeaKb(null)

test('classifyFailure maps the common PoC failure signals', () => {
  assert.equal(classifyFailure('HTTP 403 blocked by Cloudflare WAF'), 'waf_block')
  assert.equal(classifyFailure('406 Not Acceptable'), 'waf_block')
  assert.equal(classifyFailure('429 Too Many Requests'), 'rate_limit')
  assert.equal(classifyFailure('request timeout after 10s'), 'timeout')
  assert.equal(classifyFailure('401 invalid token'), 'auth_failed')
  assert.equal(classifyFailure('502 bad gateway'), 'server_error')
  assert.equal(classifyFailure('no output returned'), 'no_echo')
  assert.equal(classifyFailure('something odd'), 'other')
})

test('detectMutationFamily: card mapping wins, then failure keywords, then WAF fallback', () => {
  const byCard = detectMutationFamily({ technique_id: 'web.jwt-weak', failure: '403 blocked', kb })
  assert.equal(byCard.family.id, 'auth-jwt')
  assert.equal(byCard.reason, 'technique_card')
  const byCard2 = detectMutationFamily({ technique_id: 'web.ssrf-metadata', failure: '', kb })
  assert.equal(byCard2.family.id, 'ssrf')
  const byFailure = detectMutationFamily({ failure: 'MySQL syntax error 1064 while injecting id', kb })
  assert.equal(byFailure.family.id, 'sqli')
  assert.equal(byFailure.reason, 'failure_keywords')
  const fallback = detectMutationFamily({ failure: '403 blocked by WAF', kb })
  assert.equal(fallback.family.id, 'waf-bypass')
  assert.ok(['failure_keywords', 'failure_fallback'].includes(fallback.reason))
  const none = detectMutationFamily({ failure: 'weird response', kb })
  assert.equal(none.family, null)
  assert.equal(detectMutationFamily({ failure: '403', kb: { mutations: [] } }).reason, 'no_mutation_kb')
})

test('suggestMutations: concrete variants across axes with placeholder fill', () => {
  const sqli = suggestMutations({ failure: 'MySQL syntax error 1064', attempt: { param: 'id' }, context: { endpoint: '/api/items' }, kb })
  assert.equal(sqli.family, 'sqli')
  assert.equal(sqli.failure_kind, 'other')
  assert.ok(sqli.variants.length >= 6)
  const axes = new Set(sqli.variants.map((v) => v.axis))
  assert.ok(axes.size >= 3, 'variants must span at least 3 axes')
  assert.ok(sqli.variants.every((v) => v.mutation_id.startsWith('mut:sqli:') && v.payload && v.why && v.expected_signal))
  assert.match(sqli.variants[0].payload, /^id=%27%20OR%201%3D1--%20$/)
  assert.match(sqli.variants[1].payload, /id=1'\/\*\*\/OR\/\*\*\/1=1-- -/)
  assert.ok(sqli.variants.every((v) => !v.payload.includes('{{PARAM}}')), 'known PARAM must be filled')
  // Unknown placeholders stay as task material.
  const xss = suggestMutations({ technique_id: 'web.xss-context', failure: 'reflected', kb })
  assert.equal(xss.family, 'xss')
  assert.ok(xss.variants.some((v) => v.payload.includes('{{CALLBACK_HOST}}')))
  assert.ok(xss.variants.some((v) => v.payload.includes('<svg/onload=')))
  // limit and ordering
  const limited = suggestMutations({ technique_id: 'web.xss-context', kb, limit: 3 })
  assert.equal(limited.variants.length, 3)
  assert.deepEqual(limited.variants.map((v) => v.rank), [1, 2, 3])
  // deterministic ids
  const again = suggestMutations({ technique_id: 'web.xss-context', kb, limit: 3 })
  assert.deepEqual(limited.variants.map((v) => v.mutation_id), again.variants.map((v) => v.mutation_id))
})

test('suggestMutations: WAF fallback, per-family coverage and no-KB safety', () => {
  const waf = suggestMutations({ failure: '403 blocked by WAF', kb })
  assert.equal(waf.family, 'waf-bypass')
  assert.equal(waf.failure_kind, 'waf_block')
  assert.ok(waf.variants.length >= 6)
  for (const family of kb.mutations) {
    const res = suggestMutations({ technique_id: family.id, kb })
    assert.equal(res.family, family.id)
    assert.equal(res.variants.length, family.variants.length)
  }
  const none = suggestMutations({ failure: 'odd', kb: { mutations: [] } })
  assert.deepEqual(none.variants, [])
  assert.equal(none.family, null)
  const noMatch = suggestMutations({ failure: 'weird response', kb })
  assert.deepEqual(noMatch.variants, [])
  assert.match(noMatch.note, /补充 technique_id/)
})

test('fillPlaceholders leaves unknown placeholders intact and fills known ones', () => {
  assert.equal(fillPlaceholders('{{TARGET}} {{ENDPOINT}} {{UNKNOWN}}', { TARGET: '192.0.2.1', ENDPOINT: '/api' }), '192.0.2.1 /api {{UNKNOWN}}')
  assert.equal(fillPlaceholders('{{A}}/{{A}}', { A: 'x' }), 'x/x')
  assert.equal(fillPlaceholders('plain', {}), 'plain')
})
