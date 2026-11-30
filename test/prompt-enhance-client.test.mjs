import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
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

const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

function browserEnhanceClient() {
  const registrations = [];
  const mainAt = clientSource.indexOf('window.__ModuleLoader__.load({ id: "dsh-purge",');
  assert.ok(mainAt > 0, 'the standalone enhancement client is registered before the main client');
  vm.runInNewContext(clientSource.slice(0, mainAt), {
    window: { __ModuleLoader__: { load: (entry) => registrations.push(entry) } },
  });
  const registration = registrations.find((entry) => entry.id === 'dsh-purge-prompt-enhance-client');
  assert.ok(registration, 'enhancement client factory is registered');
  return registration.factory();
}

function nodesOf(tree) {
  const nodes = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    nodes.push(node);
    for (const child of node.children || []) Array.isArray(child) ? child.forEach(visit) : visit(child);
  };
  visit(tree);
  return nodes;
}

function buttonNamed(tree, label) {
  return nodesOf(tree).find((node) => node.type === 'button' && node.children.includes(label));
}

function statusOf(tree) {
  return nodesOf(tree).filter((node) => node.props?.role === 'status')
    .flatMap((node) => node.children).join('');
}

function dockHarness(browserClient, fetchImpl, sessionId = 'session-42') {
  const states = [];
  const refs = [];
  let stateCursor = 0;
  let refCursor = 0;
  let mounted = false;
  let cleanup;
  let tree;
  const writes = [];
  const React = {
    useState(initial) {
      const index = stateCursor++;
      if (!(index in states)) states[index] = initial;
      return [states[index], (next) => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
    },
    useRef(initial) {
      const index = refCursor++;
      if (!(index in refs)) refs[index] = { current: initial };
      return refs[index];
    },
    useEffect(fn) { if (!mounted) { mounted = true; cleanup = fn(); } },
  };
  const props = {
    sessionId,
    input: { draft: '整理当前计划', phase: 'plain' },
    setDraft(text) {
      writes.push(text);
      props.input = { ...props.input, draft: text };
    },
  };
  const context = {
    React,
    h: (type, props, ...children) => ({ type, props: props || {}, children }),
    enhanceReducer: browserClient.enhanceReducer,
    requestEnhance: browserClient.requestEnhance,
    fetch: fetchImpl,
    AbortController,
  };
  const start = clientSource.indexOf('function PurgePromptEnhanceDock(props)');
  const end = clientSource.indexOf('function apply(ctx)', start);
  assert.ok(start >= 0 && end > start, 'dock component source is available');
  const component = vm.runInNewContext(clientSource.slice(start, end) + '\nPurgePromptEnhanceDock', context);
  return {
    props, writes,
    render() { stateCursor = 0; refCursor = 0; tree = component(props); return tree; },
    tree: () => tree,
    edit(text) { props.input = { ...props.input, draft: text }; },
    unmount() { if (typeof cleanup === 'function') cleanup(); },
  };
}

test('the composer dock sends its slot sessionId, auto mode and AbortSignal', async () => {
  const browserClient = browserEnhanceClient();
  let request;
  const harness = dockHarness(browserClient, async (url, init) => {
    request = { url, init, body: JSON.parse(init.body) };
    return { ok: true, status: 200, json: async () => ({ ok: true, changed: true, text: '目标：x\n方法：y' }) };
  });
  await buttonNamed(harness.render(), '提示词增强').props.onClick();
  assert.equal(request.url, '/dsh-purge/prompt-enhance');
  assert.deepEqual(request.body, { draft: '整理当前计划', sessionId: 'session-42', mode: 'auto' });
  assert.equal(request.init.signal.aborted, false, 'a real AbortController signal is supplied');
  assert.deepEqual(harness.writes, ['目标：x\n方法：y']);
  const rendered = harness.render();
  assert.equal(statusOf(rendered), '已增强');
  const undo = buttonNamed(rendered, '撤销增强');
  assert.ok(undo, 'model success retains the undo state');

  harness.edit('用户后续编辑');
  const edited = harness.render();
  assert.equal(buttonNamed(edited, '撤销增强'), undefined, 'stale undo is no longer offered');
  undo.props.onClick();
  assert.deepEqual(harness.writes, ['目标：x\n方法：y'], 'a stale handler cannot overwrite the user edit');
  assert.equal(harness.props.input.draft, '用户后续编辑');
});

test('the composer dock labels a 404 as local fallback rather than model success', async () => {
  const browserClient = browserEnhanceClient();
  const harness = dockHarness(browserClient, async () => ({ ok: false, status: 404, json: async () => ({}) }));
  await buttonNamed(harness.render(), '提示词增强').props.onClick();
  assert.equal(harness.writes.length, 1);
  assert.match(harness.writes[0], /^目标：整理当前计划/);
  const status = statusOf(harness.render());
  assert.match(status, /本地机械扩写/);
  assert.match(status, /未调用模型/);
  assert.ok(!status.includes('已增强'));
  assert.ok(buttonNamed(harness.tree(), '撤销增强'), 'local fallback remains undoable');
});

test('unmount aborts the in-flight mocked request without changing the draft', async () => {
  const browserClient = browserEnhanceClient();
  let signal;
  const harness = dockHarness(browserClient, (_url, init) => new Promise((_resolve, reject) => {
    signal = init.signal;
    signal.addEventListener('abort', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
    }, { once: true });
  }));
  const pending = buttonNamed(harness.render(), '提示词增强').props.onClick();
  assert.ok(signal, 'fetch received the request signal');
  harness.unmount();
  await pending;
  assert.equal(signal.aborted, true);
  assert.deepEqual(harness.writes, []);
});
