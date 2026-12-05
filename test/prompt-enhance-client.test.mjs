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

test('a model-side failure degrades to the local rewrite and says why', async () => {
  /* 增强按钮不是必需品，但它必须"按下去有结果"。模型链路挂了就本地机械扩写，
     把服务端原因原样带进 message，而不是只回一个 TIMEOUT 让用户无从下手。 */
  const result = await requestEnhance({
    fetchImpl: ok({ ok: false, code: 'TIMEOUT', message: '模型超时' }, 504),
    baseUrl: 'http://x',
    draft: '整理当前计划',
  });
  assert.equal(result.ok, true);
  assert.equal(result.state, 'undo');
  assert.equal(result.degraded, true);
  assert.equal(result.code, 'DEGRADED');
  assert.match(result.text, /^目标：整理当前计划/);
  assert.match(result.message, /模型超时/);
  assert.match(result.message, /本地机械扩写/);
});

test('network errors, aborts, bad json and empty results are distinguished', async () => {
  const boom = async () => { throw new Error('offline'); };
  const network = await requestEnhance({ fetchImpl: boom, baseUrl: 'http://x', draft: 'x' });
  assert.equal(network.code, 'DEGRADED', 'a dead endpoint still yields a local rewrite');
  assert.equal(network.degraded, true);

  const abort = async () => { const error = new Error('aborted'); error.name = 'AbortError'; throw error; };
  assert.equal((await requestEnhance({ fetchImpl: abort, baseUrl: 'http://x', draft: 'x' })).code, 'ABORTED',
    'an explicit abort must never be rewritten');

  const badJson = async () => ({ ok: true, status: 200, json: async () => { throw new Error('nope'); } });
  assert.equal((await requestEnhance({ fetchImpl: badJson, baseUrl: 'http://x', draft: 'x' })).code, 'DEGRADED');

  assert.equal((await requestEnhance({ fetchImpl: ok({ ok: true, text: '' }), baseUrl: 'http://x', draft: 'x' })).code, 'EMPTY_RESULT',
    'an empty model result is a real failure, not a degrade');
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

/* 增强按钮现在是一枚图标按钮（对齐上游 conversation.input.right）：
   没有文字子节点，靠 aria-label / data 属性 / title 识别。 */
function enhanceButton(tree) {
  return nodesOf(tree).find((node) => node.type === 'button'
    && node.props?.['data-dsh-purge-prompt-enhance'] !== undefined);
}

function titleOf(tree) {
  return String(enhanceButton(tree)?.props?.title || '');
}

/* 组件通过 data-state 暴露四态，状态文案并进 title（槽位太窄放不下独立状态行）。 */
function stateOf(tree) {
  return String(enhanceButton(tree)?.props?.['data-state'] || '');
}

function dockHarness(browserClient, fetchImpl, sessionId = 'session-42') {
  const states = [];
  const refs = [];
  let stateCursor = 0;
  let refCursor = 0;
  let effectCursor = 0;
  /* 组件现在有两个 effect（订阅草稿 + 卸载时中止请求），必须都执行并都收集清理函数，
     否则 unmount 只清掉订阅、不会 abort 请求，测试会挂住。 */
  const effectRan = new Set();
  const cleanups = [];
  let tree;
  /* 宿主会话通道替身：草稿在宿主侧，组件只能经 liveDraft/hostSetDraft 触碰。 */
  let hostDraft = '整理当前计划';
  const writes = [];
  const React = {
    useState(initial) {
      const index = stateCursor++;
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      return [states[index], (next) => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
    },
    useRef(initial) {
      const index = refCursor++;
      if (!(index in refs)) refs[index] = { current: initial };
      return refs[index];
    },
    useEffect(fn) {
      const index = effectCursor++;
      if (effectRan.has(index)) return;
      effectRan.add(index);
      const cleanup = fn();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    },
  };
  const props = { sessionId };
  const context = {
    React,
    /* 组件用的是解构出来的 hooks（模块工厂顶部 `const { useState, ... } = react`），
       不是 React.useState —— 外壳作用域里没有 React 这个绑定。 */
    useState: React.useState,
    useRef: React.useRef,
    useEffect: React.useEffect,
    h: (type, props, children) => ({ type, props: props || {}, children: children === undefined ? [] : [children] }),
    enhanceReducer: browserClient.enhanceReducer,
    requestEnhance: browserClient.requestEnhance,
    fetch: fetchImpl,
    AbortController,
    /* 会话侧通道：与 installRewindUi 之后宿主提供的同名函数同契约。 */
    liveDraft: () => hostDraft,
    hostSetDraft: (_sid, text) => { writes.push(text); hostDraft = String(text ?? ''); return true; },
    conversationInput: () => ({ state: null }),
    rewindSessions: null,
    currentSessionId: () => sessionId,
    setInterval: () => 0,
    clearInterval: () => {},
  };
  const start = clientSource.indexOf('function PurgePromptEnhanceDock(props)');
  const end = clientSource.indexOf('class PurgePromptEnhanceSafe', start);
  assert.ok(start >= 0 && end > start, 'dock component source is available');
  const component = vm.runInNewContext(clientSource.slice(start, end) + '\nPurgePromptEnhanceDock', context);
  return {
    props, writes,
    get hostDraft() { return hostDraft; },
    render() { stateCursor = 0; refCursor = 0; effectCursor = 0; tree = component(props); return tree; },
    tree: () => tree,
    edit(text) { hostDraft = text; },
    unmount() { for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } } },
  };
}

test('the enhance button sends the slot sessionId, auto mode and an AbortSignal', async () => {
  const browserClient = browserEnhanceClient();
  let request;
  const harness = dockHarness(browserClient, async (url, init) => {
    request = { url, init, body: JSON.parse(init.body) };
    return { ok: true, status: 200, json: async () => ({ ok: true, changed: true, text: '目标：x\n方法：y' }) };
  });
  await enhanceButton(harness.render()).props.onClick();
  assert.equal(request.url, '/dsh-purge/prompt-enhance');
  assert.deepEqual(request.body, { draft: '整理当前计划', sessionId: 'session-42', mode: 'auto' });
  assert.equal(request.init.signal.aborted, false, 'a real AbortController signal is supplied');
  assert.deepEqual(harness.writes, ['目标：x\n方法：y'], 'the rewrite is written back through the host draft channel');
  assert.equal(harness.hostDraft, '目标：x\n方法：y');

  const rendered = harness.render();
  assert.equal(stateOf(rendered), 'undo', 'model success retains the undo state');
  assert.match(titleOf(rendered), /已增强/);

  /* 外部改过草稿后再点撤销：不得覆盖用户的编辑。 */
  harness.edit('用户后续编辑');
  const edited = harness.render();
  await enhanceButton(edited).props.onClick();
  assert.deepEqual(harness.writes, ['目标：x\n方法：y'], 'a stale undo cannot overwrite the user edit');
  assert.equal(harness.hostDraft, '用户后续编辑');
});

test('the enhance button labels a 404 as local fallback rather than model success', async () => {
  const browserClient = browserEnhanceClient();
  const harness = dockHarness(browserClient, async () => ({ ok: false, status: 404, json: async () => ({}) }));
  await enhanceButton(harness.render()).props.onClick();
  assert.equal(harness.writes.length, 1);
  assert.match(harness.writes[0], /^目标：整理当前计划/);
  const title = titleOf(harness.render());
  assert.match(title, /本地机械扩写/);
  assert.match(title, /模型增强不可用|未提供模型服务/);
  assert.ok(!title.includes('已增强'));
  assert.equal(stateOf(harness.tree()), 'undo', 'local fallback remains undoable');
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
  const pending = enhanceButton(harness.render()).props.onClick();
  assert.ok(signal, 'fetch received the request signal');
  harness.unmount();
  await pending;
  assert.equal(signal.aborted, true);
  assert.deepEqual(harness.writes, []);
});

/* ── v2：告警透传与进行中取消 ─────────────────────────────────────── */

test('gate warnings travel with the rewrite instead of being swallowed', async () => {
  const result = await requestEnhance({
    fetchImpl: ok({
      ok: true, mode: 'redteam', changed: true, text: '目标：x\n方法：y',
      warnings: ['必须逐字保留原文里的：http://x.com'],
    }),
    baseUrl: 'http://x',
    draft: '打穿 http://x.com',
  });
  assert.equal(result.ok, true);
  assert.equal(result.state, 'undo');
  assert.equal(result.mode, 'redteam');
  assert.deepEqual(result.warnings, ['必须逐字保留原文里的：http://x.com'],
    'the body is usable, but the caller must be able to say it is not a clean pass');
});

test('the button reports gate warnings in its title', async () => {
  const browserClient = browserEnhanceClient();
  const harness = dockHarness(browserClient, async () => ({
    ok: true, status: 200,
    json: async () => ({ ok: true, changed: true, text: '目标：x\n方法：y', warnings: ['总长度不得超过 900 字符'] }),
  }));
  await enhanceButton(harness.render()).props.onClick();
  assert.deepEqual(harness.writes, ['目标：x\n方法：y']);
  assert.match(titleOf(harness.render()), /校验提醒/);
});

test('a second click while busy cancels the in-flight enhance', async () => {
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
  const pending = enhanceButton(harness.render()).props.onClick();
  assert.equal(stateOf(harness.render()), 'busy');
  enhanceButton(harness.render()).props.onClick();
  await pending;
  assert.equal(signal.aborted, true, 'the in-flight request was aborted');
  assert.deepEqual(harness.writes, [], 'a cancelled enhance never touches the draft');
});