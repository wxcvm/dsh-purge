import test from 'node:test';
import assert from 'node:assert/strict';
import { installContinueRetry } from '../lib/continue-retry.js';

// Fixture-only regressions for the 0.4 `agent/request-finish` waterfall that
// run without an installed official host. The real Cordis counterpart lives in
// request-error-hook-host.test.mjs and needs DSH_COMPAT_HOST_ROOT.

const POLICY = Object.freeze({
  mode: 'normal', retryableCodes: ['SERVER'], maxRetries: 1,
  initialDelayMs: 10, maxDelayMs: 100, jitterRatio: 0,
});

function agentOf(id) {
  return { id, session: { id } };
}

function failedPayload(agent, failure, extra = {}) {
  return {
    agent, turn: 1, step: 1, attemptId: 'attempt-1',
    config: { provider: 'fixture' },
    reason: { kind: 'error', failure },
    retryPolicy: undefined,
    signal: new AbortController().signal,
    ...extra,
  };
}

// Cordis runs the first registered listener outermost: it decides whether later
// listeners run by calling next(). Returning { kind: 'retry' } without calling
// next() ends the chain.
function waterfallContext() {
  const listeners = new Map();
  const ctx = {
    on(name, fn) {
      const list = listeners.get(name) || [];
      list.push(fn);
      listeners.set(name, list);
      return () => {
        const index = list.indexOf(fn);
        if (index >= 0) list.splice(index, 1);
      };
    },
  };
  const dispatch = (name, payload, terminal) => {
    const chain = (listeners.get(name) || []).slice();
    const run = (index) => (index >= chain.length ? terminal() : chain[index](payload, () => run(index + 1)));
    return run(0);
  };
  return { ctx, dispatch };
}

function mount(order, native) {
  const host = waterfallContext();
  const state = { nativeCalls: 0, terminalCalls: 0 };
  const installNative = () => host.ctx.on('agent/request-finish', async (payload, next) => {
    state.nativeCalls += 1;
    return native(payload, next, state);
  });
  let offNative;
  if (order === 'native-first') offNative = installNative();
  const runtime = installContinueRetry(host.ctx);
  if (order === 'purge-first') offNative = installNative();
  const dispatch = (payload) => host.dispatch('agent/request-finish', payload, async () => {
    state.terminalCalls += 1;
    return undefined;
  });
  return {
    dispatch, state, runtime,
    dispose() { runtime.dispose(); offNative?.(); },
  };
}

for (const order of ['purge-first', 'native-first']) {
  test(`native policy owns a declined retry in ${order} order`, async () => {
    // Native middleware delegates to the terminal and reports no retry; the
    // transient SERVER failure would be retried by Purge without a policy.
    const m = mount(order, async (payload, next) => next());
    try {
      const payload = failedPayload(agentOf(order), { code: 'SERVER', status: 503 }, { retryPolicy: POLICY });
      assert.equal(await m.dispatch(payload), undefined);
      assert.equal(m.state.nativeCalls, 1);
      assert.equal(m.state.terminalCalls, 1);
      // Repeating the same failed attempt still adds no Purge retry.
      assert.equal(await m.dispatch(payload), undefined);
      assert.equal(m.state.nativeCalls, 2);
      assert.equal(m.state.terminalCalls, 2);
    } finally { m.dispose(); }
  });

  test(`native policy retry survives in ${order} order without a second attempt`, async () => {
    const m = mount(order, async () => ({ kind: 'retry' }));
    try {
      const payload = failedPayload(agentOf(order), { code: 'SERVER', status: 503 }, { retryPolicy: POLICY });
      assert.deepEqual(await m.dispatch(payload), { kind: 'retry' });
      assert.equal(m.state.nativeCalls, 1);
      assert.equal(m.state.terminalCalls, 0);
    } finally { m.dispose(); }
  });

  test(`completed attempts reach the terminal once and never spend the fallback budget in ${order} order`, async () => {
    // Mimics official llm-retry: every non-failure finish delegates untouched.
    const m = mount(order, async (payload, next) => {
      if (payload.reason.kind !== 'error' && payload.reason.kind !== 'aborted') return next();
      return next();
    });
    try {
      const agent = agentOf(order);
      const completed = {
        ...failedPayload(agent, { code: 'SERVER', status: 503 }),
        reason: { kind: 'completed' },
      };
      assert.equal(await m.dispatch(completed), undefined);
      assert.equal(m.state.nativeCalls, 1);
      assert.equal(m.state.terminalCalls, 1);
      // The failed request after a completed one still has its full budget.
      assert.deepEqual(await m.dispatch(failedPayload(agent, { code: 'TRANSPORT' })), { kind: 'retry' });
      assert.equal(m.state.nativeCalls, 2);
      assert.equal(m.state.terminalCalls, 2);
    } finally { m.dispose(); }
  });

  test(`policy-less transient fallback propagates through the host middleware in ${order} order`, async () => {
    // Native has no policy to apply, so it delegates; Purge's legacy fallback
    // decides and keeps its per-request deduplication.
    const m = mount(order, async (payload, next) => next());
    try {
      const payload = failedPayload(agentOf(order), { code: 'TRANSPORT', status: 503 });
      assert.deepEqual(await m.dispatch(payload), { kind: 'retry' });
      assert.equal(m.state.nativeCalls, 1);
      assert.equal(m.state.terminalCalls, 1);
      assert.equal(await m.dispatch({ ...payload, attemptId: 'attempt-2' }), undefined);
      assert.equal(m.state.nativeCalls, 2);
      assert.equal(m.state.terminalCalls, 2);
    } finally { m.dispose(); }
  });
}
