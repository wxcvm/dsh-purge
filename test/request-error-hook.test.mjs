import test from 'node:test';
import assert from 'node:assert/strict';
import { inboxBusy, installContinueRetry, shouldAutoRetry, shouldAutoContinue } from '../lib/continue-retry.js';

test('request error classification recognizes HTTP statuses and provider aliases', () => {
  for (const status of [400, 401, 402, 403, 404, 405, 410, 413, 415, 422, 451]) {
    assert.equal(shouldAutoRetry({ status }), false);
    assert.equal(shouldAutoRetry({ statusCode: String(status) }), false);
    assert.equal(shouldAutoContinue({ kind: 'error', failure: { status } }), false);
  }
  for (const code of ['context_length_exceeded', 'exceed_context_size_error', 'insufficient_quota', 'invalid_api_key', 'content_filter', 'content_policy_violation', 'policy_violation', 'CONTENT_REFUSED', 'content_refused']) {
    assert.equal(shouldAutoRetry({ code }), false);
    assert.equal(shouldAutoContinue({ kind: 'error', error: { code } }), false);
  }
  assert.equal(shouldAutoRetry({ code: "CONTENT_REFUSED", status: 503 }), false);
  assert.equal(shouldAutoContinue({ kind: "error", failure: { code: "CONTENT_REFUSED", status: 503 } }), false);
  assert.equal(shouldAutoRetry({ status: 503, retryable: false }), false);
  assert.equal(shouldAutoContinue({ kind: 'error', error: { status: 503, retryable: false } }), false);
});

test('existing transient recovery stays available and cancellation takes precedence', () => {
  for (const status of [408, 429, 500, 502, 503, 504]) assert.equal(shouldAutoRetry({ status }), true);
  for (const code of ['ECONNRESET', 'ETIMEDOUT', 'TRANSPORT']) assert.equal(shouldAutoRetry({ code }), true);
  assert.equal(shouldAutoRetry({ code: 'ECONNRESET' }, { aborted: true }), false);
  assert.equal(shouldAutoContinue({ kind: 'aborted', reason: 'user' }), false);
});

function fixture() {
  const listeners = new Map();
  const ctx = { on(name, fn) { listeners.set(name, fn); return () => listeners.delete(name); } };
  const runtime = installContinueRetry(ctx);
  const agent = { id: 'test', session: { id: 'test' } };
  const handler = listeners.get('agent/request-finish');
  const failed = (failure, extra = {}) => ({
    agent, turn: 1, step: 1, attemptId: 'attempt-1',
    config: { provider: 'fixture' },
    reason: { kind: 'error', failure },
    retryPolicy: undefined,
    signal: new AbortController().signal,
    ...extra,
  });
  return { runtime, handler, agent, listeners, failed };
}

test('request hook registers on agent/request-finish only, not the removed request-error event', () => {
  const { runtime, listeners } = fixture();
  try {
    assert.equal(listeners.has('agent/request-finish'), true);
    assert.equal(listeners.has('agent/request-error'), false);
  } finally { runtime.dispose(); }
});

test('request hook preserves explicit host decisions and cancellation while awaiting next', async () => {
  const { runtime, handler, agent, failed } = fixture();
  const old = globalThis.__dshPurgeRetryPending;
  try {
    for (const decision of [{ kind: 'retry', delayMs: 500 }, { kind: 'abort' }, { kind: 'blocked' }, { kind: 'fail' }]) {
      let calls = 0;
      const result = await handler(failed({ status: 503 }), async () => { calls++; return decision; });
      assert.equal(result, decision);
      assert.equal(calls, 1);
    }
    const signal = new AbortController();
    assert.equal(await handler(failed({ status: 503 }, { signal: signal.signal }), async () => {
      signal.abort();
      return undefined;
    }), undefined);
    assert.equal(await handler({
      ...failed({ status: 503 }), reason: { kind: 'aborted', reason: 'user', failure: { status: 503 } },
    }, async () => undefined), undefined);
    assert.equal(globalThis.__dshPurgeRetryPending, old);
    assert.ok(agent);
  } finally { runtime.dispose(); }
});

test('successful attempts always continue downstream and never consume retry budget', async () => {
  const { runtime, handler, failed } = fixture();
  try {
    for (const reason of [{ kind: 'completed' }, { kind: 'max-tokens' }, { kind: 'error' }, undefined]) {
      let calls = 0;
      const result = await handler({ ...failed({ status: 503 }), reason }, async () => { calls++; return undefined; });
      assert.equal(result, undefined, JSON.stringify(reason));
      assert.equal(calls, 1, JSON.stringify(reason));
    }
    const decision = { kind: 'retry' };
    assert.equal(await handler({ ...failed({ status: 503 }), reason: { kind: 'completed' } }, async () => decision), decision);
    assert.equal(await handler({ ...failed({ status: 503 }), reason: { kind: 'error' } }, async () => undefined), undefined, 'missing failure is not retryable');
    assert.deepEqual(await handler(failed({ code: 'TRANSPORT' }), async () => undefined), { kind: 'retry' },
      'earlier successful attempts did not spend the failure budget');
  } finally { runtime.dispose(); }
});

test('request hook retries only eligible failures and retains deduplication and session isolation', async () => {
  const { runtime, handler, agent, listeners, failed } = fixture();
  const old = globalThis.__dshPurgeRetryPending;
  try {
    assert.equal(await handler(failed({ status: 413 }), async () => undefined), undefined);
    assert.equal(await handler(failed({ code: 'content_filter' }), async () => undefined), undefined);
    assert.deepEqual(await handler(failed({ code: 'ECONNRESET', status: 503 }), async () => undefined), { kind: 'retry' });
    assert.equal(await handler(failed({ code: 'ECONNRESET', status: 503 }, { attemptId: 'attempt-2' }), async () => undefined), undefined);
    const other = { id: 'other', session: { id: 'other' } };
    assert.deepEqual(await handler(failed({ code: 'ECONNRESET', status: 503 }, { agent: other }), async () => undefined), { kind: 'retry' });
    assert.deepEqual(await handler(failed({ code: 'TIMEOUT', status: 408 }, {
      reason: { kind: 'aborted', failure: { code: 'TIMEOUT', status: 408 } },
    }), async () => undefined), { kind: 'retry' });
    assert.ok(agent);
  } finally {
    if (old === undefined) delete globalThis.__dshPurgeRetryPending; else globalThis.__dshPurgeRetryPending = old;
    runtime.dispose();
  }
  assert.equal(listeners.size, 0);
});

test('official provider policy owns the retry decision, including a declined retry', async () => {
  const { runtime, handler, agent, failed } = fixture();
  const old = globalThis.__dshPurgeRetryPending;
  try {
    const policy = Object.freeze({ mode: 'normal', retryableCodes: ['SERVER'], maxRetries: 2, maxDelayMs: 1000, initialDelayMs: 100, jitterRatio: 0 });
    const payload = Object.freeze(failed({ code: 'SERVER', status: 503 }, { retryPolicy: policy }));
    const original = JSON.parse(JSON.stringify(payload));
    let calls = 0;
    assert.equal(await handler(payload, async () => { calls++; return undefined; }), undefined);
    assert.equal(calls, 1);
    const decision = { kind: 'retry' };
    assert.equal(await handler(payload, async () => decision), decision);
    assert.equal(await handler(failed({ code: 'TIMEOUT' }, { retryPolicy: policy }), async () => undefined), undefined);
    assert.equal(await handler(failed({ code: 'SERVER', providerRetryAfterMs: 3000 }, { retryPolicy: policy }), async () => undefined), undefined);
    assert.equal(await handler(failed({ code: 'SERVER', status: 503 }, { retryPolicy: { mode: 'always' } }), async () => undefined), undefined);
    assert.equal(await handler(failed({ code: 'SERVER', status: 503 }, { retryPolicy: { mode: 'normal', maxRetries: 0 } }), async () => undefined), undefined,
      'a policy that declined its last retry must not fall through to Purge');
    assert.deepEqual(JSON.parse(JSON.stringify(payload)), original);
    assert.equal(globalThis.__dshPurgeRetryPending, old);
    // Legacy policy-less transient fallback is unchanged and hasn't spent its budget.
    assert.deepEqual(await handler(failed({ code: 'SERVER', status: 503 }), async () => undefined), { kind: 'retry' });
    assert.ok(agent);
  } finally {
    if (old === undefined) delete globalThis.__dshPurgeRetryPending; else globalThis.__dshPurgeRetryPending = old;
    runtime.dispose();
  }
});

test('legacy recovery does not ignore a provider requested wait', async () => {
  const { runtime, handler, failed } = fixture();
  const old = globalThis.__dshPurgeRetryPending;
  try {
    assert.equal(await handler(failed({ code: 'RATE_LIMIT', status: 429, providerRetryAfterMs: 2000 }), async () => undefined), undefined);
    assert.equal(globalThis.__dshPurgeRetryPending, old);
    assert.deepEqual(await handler(failed({ code: 'RATE_LIMIT', status: 429 }), async () => undefined), { kind: 'retry' });
  } finally {
    if (old === undefined) delete globalThis.__dshPurgeRetryPending; else globalThis.__dshPurgeRetryPending = old;
    runtime.dispose();
  }
});

test('official machine codes distinguish repair-required failures from technical transients', () => {
  for (const code of ['HTTP_400', 'HTTP_401', 'HTTP_403', 'HTTP_422', 'ABORTED', 'ACCOUNT_SIGN_IN_REQUIRED', 'ACCOUNT_TOKEN_INVALID', 'CLIENT_UPGRADE_REQUIRED', 'INVALID_MODEL_MAX_TOKENS', 'INVALID_REPLAY_STATE', 'IMAGE_OFFLOAD_REQUIRED', 'MODEL_SWITCH_COMPACTION_FAILED', 'MODEL_UNSUPPORTED', 'UNKNOWN_MODEL', 'UNSUPPORTED_CONTENT', 'UNSUPPORTED_OPTION', 'UNSUPPORTED_REASONING_EFFORT']) {
    assert.equal(shouldAutoRetry({ code }), false, code);
    assert.equal(shouldAutoContinue({ kind: 'error', failure: { code } }), false, code);
  }
  for (const code of ['HTTP_408', 'HTTP_429', 'HTTP_503', 'SERVER', 'TIMEOUT', 'STREAM_CLOSED', 'TRANSPORT', 'EMPTY_RESPONSE']) {
    assert.equal(shouldAutoRetry({ code }), true, code);
  }
});

test('disposal during downstream request-finish handling prevents a stale plugin retry', async () => {
  const { runtime, handler, failed } = fixture();
  const old = globalThis.__dshPurgeRetryPending;
  const payload = failed({ code: 'SERVER', status: 503 });
  assert.equal(await handler(payload, async () => { runtime.dispose(); return undefined; }), undefined);
  assert.equal(await handler(payload, async () => undefined), undefined);
  assert.equal(globalThis.__dshPurgeRetryPending, old);
});

test('0.4 inbox getter is honored and a retry-only placeholder is not busy', () => {
  const user = { source: { kind: 'user' }, content: [{ type: 'text', text: '继续' }] };
  const retry = { source: { kind: 'retry' }, content: [] };
  assert.equal(inboxBusy({ inbox: { hasPending: true, nextTurn: [], nextStep: [] } }), false);
  assert.equal(inboxBusy({ inbox: { hasPending: true, nextTurn: [user], nextStep: [] } }), true);
  assert.equal(inboxBusy({ inbox: { hasPending: true, nextTurn: [retry], nextStep: [] } }), false);
  assert.equal(inboxBusy({ inbox: { hasPending: false, nextTurn: [retry], nextStep: [] } }), false);
  assert.equal(inboxBusy({ inbox: { hasPending: () => true } }), true);
  assert.equal(inboxBusy({ inbox: { size: 2 } }), true);
});