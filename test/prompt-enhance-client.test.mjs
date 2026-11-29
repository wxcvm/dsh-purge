import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENHANCE_STATES, enhanceReducer, localFallbackRewrite, requestEnhance,
} from '../lib/redteam/prompt-enhance-client.js';

const ok = (payload, status = 200) => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
});

test('the four states transition as documented', () => {
  assert.deepEqual([...ENHANCE_STATES], ['idle', 'busy', 'undo', 'error']);
  assert.equal(enhanceReducer('idle', { type: 'start' }), 'busy');
  assert.equal(enhanceReducer('busy', { type: 'success' }), 'undo');
  assert.equal(enhanceReducer('busy', { type: 'failure' }), 'error');
  assert.equal(enhanceReducer('undo', { type: 'undo' }), 'idle');
  assert.equal(enhanceReducer('error', { type: 'reset' }), 'idle');
  assert.equal(enhanceReducer('busy', { type: 'nonsense' }), 'busy', 'unknown action keeps state');
  assert.equal(enhanceReducer('bogus', { type: 'start' }), 'busy', 'unknown state falls back to idle first');
});

test('the local fallback is a mechanical expansion, not a model call', () => {
  assert.equal(localFallbackRewrite(''), '');
  const text = localFallbackRewrite('打穿 http://shop.example.com');
  for (const label of ['目标：', '输入：', '输出：', '验收：']) assert.ok(text.includes(label), label);
  assert.ok(text.includes('打穿 http://shop.example.com'), 'the draft survives verbatim');
});

test('an empty draft never reaches the network', async () => {
  let called = 0;
  const result = await requestEnhance({ fetchImpl: async () => { called += 1; }, baseUrl: 'http://x', draft: '   ' });
  assert.equal(result.code, 'DRAFT_EMPTY');
  assert.equal(called, 0);
});

test('a missing fetch implementation is reported, not thrown', async () => {
  assert.equal((await requestEnhance({ baseUrl: 'http://x', draft: 'hi' })).code, 'NO_FETCH');
});

test('a 404 means the route is not installed: degrade locally and say so', async () => {
  const result = await requestEnhance({ fetchImpl: ok({}, 404), baseUrl: 'http://x/', draft: '打穿 x.com' });
  assert.equal(result.ok, true);
  assert.equal(result.degraded, true);
  assert.equal(result.code, 'ROUTE_MISSING');
  assert.equal(result.state, 'undo');
  assert.ok(result.text.includes('打穿 x.com'));
});

test('a successful enhance returns the rewrite in undo state', async () => {
  const result = await requestEnhance({
    fetchImpl: ok({ ok: true, mode: 'official', changed: true, text: '目标：x\n方法：y' }),
    baseUrl: 'http://x',
    draft: 'x',
  });
  assert.equal(result.ok, true);
  assert.equal(result.state, 'undo');
  assert.equal(result.code, 'ENHANCED');
  assert.equal(result.text, '目标：x\n方法：y');
});

test('UNCHANGED keeps the draft and returns to idle', async () => {
  const result = await requestEnhance({
    fetchImpl: ok({ ok: true, unchanged: true, text: '' }),
    baseUrl: 'http://x',
    draft: '已经写得很完整了',
  });
  assert.equal(result.ok, true);
  assert.equal(result.state, 'idle');
  assert.equal(result.code, 'UNCHANGED');
  assert.equal(result.text, '');
});

test('server failures surface their code and never rewrite the draft', async () => {
  const result = await requestEnhance({
    fetchImpl: ok({ ok: false, code: 'TIMEOUT', message: '超时' }, 504),
    baseUrl: 'http://x',
    draft: 'x',
  });
  assert.equal(result.ok, false);
  assert.equal(result.state, 'error');
  assert.equal(result.code, 'TIMEOUT');
  assert.equal(result.text, '');
});

test('network errors, aborts, bad json and empty results are distinguished', async () => {
  const boom = async () => { throw new Error('offline'); };
  assert.equal((await requestEnhance({ fetchImpl: boom, baseUrl: 'http://x', draft: 'x' })).code, 'NETWORK');

  const abort = async () => { const error = new Error('aborted'); error.name = 'AbortError'; throw error; };
  assert.equal((await requestEnhance({ fetchImpl: abort, baseUrl: 'http://x', draft: 'x' })).code, 'ABORTED');

  const badJson = async () => ({ ok: true, status: 200, json: async () => { throw new Error('nope'); } });
  assert.equal((await requestEnhance({ fetchImpl: badJson, baseUrl: 'http://x', draft: 'x' })).code, 'BAD_JSON');

  assert.equal((await requestEnhance({ fetchImpl: ok({ ok: true, text: '' }), baseUrl: 'http://x', draft: 'x' })).code, 'EMPTY_RESULT');
});
