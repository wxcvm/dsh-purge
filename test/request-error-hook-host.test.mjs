import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { installContinueRetry } from '../lib/continue-retry.js';

// Real Cordis waterfall, inert request payloads. No Provider or model calls.
test('official Cordis request-finish middleware preserves native policy in both registration orders', {
  skip: !process.env.DSH_COMPAT_HOST_ROOT && 'requires pinned official host fixture',
}, async () => {
  const req = createRequire(join(process.env.DSH_COMPAT_HOST_ROOT, 'package.json'));
  const { Context } = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href);
  const old = globalThis.__dshPurgeRetryPending;
  try {
    for (const order of ['purge-first', 'native-first']) {
      const ctx = new Context();
      let runtime, offNative, nativeCalls = 0, terminalCalls = 0;
      let nativeDecision;
      const installNative = () => ctx.on('agent/request-finish', async (payload, next) => {
        nativeCalls++;
        // Like the official llm-retry plugin: successful attempts never retry;
        // an adapter policy that declines its budget does not fall through.
        if (payload.reason.kind !== 'error' && payload.reason.kind !== 'aborted') return next();
        if (payload.retryPolicy === undefined) return next();
        return nativeDecision === undefined ? next() : nativeDecision;
      }, { global: true });
      try {
        if (order === 'native-first') offNative = installNative();
        runtime = installContinueRetry(ctx);
        if (order === 'purge-first') offNative = installNative();
        const agent = Object.freeze({ id: order, session: Object.freeze({ id: order }) });
        const policy = Object.freeze({ mode: 'normal', retryableCodes: Object.freeze(['SERVER']),
          maxRetries: 1, initialDelayMs: 100, maxDelayMs: 1000, jitterRatio: 0 });
        const payload = Object.freeze({ agent, turn: 1, step: 1, attemptId: 'attempt-1',
          config: Object.freeze({ provider: 'fixture' }),
          reason: Object.freeze({ kind: 'error', failure: Object.freeze({ code: 'SERVER', status: 503 }) }), retryPolicy: policy,
          signal: new AbortController().signal });
        const dispatch = value => ctx.waterfall('agent/request-finish', value, async () => {
          terminalCalls++; return undefined;
        });
        const before = globalThis.__dshPurgeRetryPending;
        assert.equal(await dispatch(payload), undefined, order);
        assert.equal(nativeCalls, 1);
        assert.equal(terminalCalls, 1);
        assert.equal(globalThis.__dshPurgeRetryPending, before);
        nativeDecision = Object.freeze({ kind: 'retry' });
        assert.equal(await dispatch(payload), nativeDecision, order);
        assert.equal(nativeCalls, 2);
        assert.equal(terminalCalls, 1);
        nativeDecision = undefined;
        assert.deepEqual(await dispatch({ ...payload, retryPolicy: undefined }), { kind: 'retry' });
        assert.equal(nativeCalls, 3);
        assert.equal(terminalCalls, 2);
        // The legacy fallback retains its per-request deduplication. That dispatch
        // still runs through both middlewares (native 4, terminal 3) even though
        // Purge declines to schedule another retry.
        assert.equal(await dispatch({ ...payload, retryPolicy: undefined }), undefined);
        assert.equal(nativeCalls, 4);
        assert.equal(terminalCalls, 3);
        // A successful attempt reaches downstream once and is never retried.
        const completed = Object.freeze({ ...payload, reason: Object.freeze({ kind: 'completed' }) });
        assert.equal(await dispatch(completed), undefined, order);
        assert.equal(nativeCalls, 5);
        assert.equal(terminalCalls, 4);
        runtime.dispose();
        // With Purge unregistered, both dispatches go straight to the terminal.
        assert.equal(await dispatch({ ...payload, retryPolicy: undefined }), undefined);
        assert.equal(await dispatch(completed), undefined);
        assert.equal(nativeCalls, 7);
        assert.equal(terminalCalls, 6);
      } finally {
        runtime?.dispose();
        offNative?.();
        await ctx.fiber.dispose();
      }
    }
  } finally {
    if (old === undefined) delete globalThis.__dshPurgeRetryPending;
    else globalThis.__dshPurgeRetryPending = old;
  }
});
