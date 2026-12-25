import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRewind } from '../lib/rewind.js';

const CWD = 'D:\\project';
const OTHER = 'D:\\other';

const event = (seq, type, data) => Object.freeze({ seq, type, data: Object.freeze(data) });
const user = (seq, text) => event(seq, 'user/message', { source: { kind: 'user' }, content: [{ type: 'text', text }] });
const BLANK_EVENTS = Object.freeze([user(0, 'Draft to restore')]);

function workspace(id, options = {}) {
  const record = {
    id,
    title: id,
    defaultEnvironmentId: options.environment ?? `env-${id}`,
    sessionIds: options.sessionIds ?? [],
  };
  if ('path' in options) record.path = options.path;
  if (options.detach) {
    record.detached = [];
    record.detachSession = async (sessionId) => { record.detached.push(sessionId); };
  }
  return record;
}

function legacyWorkspace(id, options = {}) {
  return { id, title: id, path: options.path, sessionIds: options.sessionIds ?? [] };
}

/** 0.4 registry double: list()/environments.mainDirectory()/findByMainDirectory()/get()/archiveSession(). */
function registry040(workspaces, directories, options = {}) {
  const calls = [];
  const record = (method, detail = {}) => calls.push({ method, ...detail });
  const byId = new Map(workspaces.map((entry) => [entry.id, entry]));
  const registry = {
    calls,
    list() {
      record('list');
      if (options.listError) throw new Error('registry unavailable');
      return workspaces;
    },
  };
  if (options.get !== false) {
    registry.get = (id) => {
      record('get', { id });
      return byId.get(id);
    };
  }
  if (options.archive !== false) {
    registry.archiveSession = async (sessionId) => { record('archiveSession', { sessionId }); };
  }
  if (options.environments !== false) {
    registry.environments = {
      mainDirectory(id) {
        record('mainDirectory', { id });
        if (options.mainDirectoryError?.(id)) throw new Error(`EnvironmentUnknownError: ${id}`);
        const directory = directories[id];
        if (directory === undefined) throw new Error(`EnvironmentUnknownError: ${id}`);
        return directory;
      },
    };
  }
  if (options.findByMainDirectory !== false) {
    registry.findByMainDirectory = async (path) => {
      record('findByMainDirectory', { path });
      if (options.findByMainDirectoryError) throw new Error('realpath failed');
      if (options.findByMainDirectoryResult) return options.findByMainDirectoryResult(path);
      return workspaces.filter((entry) => directories[entry.defaultEnvironmentId] === path);
    };
  }
  return registry;
}

/** rc.4 registry double: only list()/get()/archiveSession(), no environments or findByMainDirectory. */
function registryRc4(workspaces) {
  const calls = [];
  const record = (method, detail = {}) => calls.push({ method, ...detail });
  const byId = new Map(workspaces.map((entry) => [entry.id, entry]));
  return {
    calls,
    list() { record('list'); return workspaces; },
    get(id) { record('get', { id }); return byId.get(id); },
    async archiveSession(sessionId) { record('archiveSession', { sessionId }); },
  };
}

function fixture(options = {}) {
  const { events = BLANK_EVENTS, registry } = options;
  const cwd = 'cwd' in options ? options.cwd : CWD;
  const calls = [];
  const registryCallsAtCreate = [];
  const header = cwd === undefined ? {} : { cwd };
  const sessions = new Map([['source', { id: 'source', header, snapshotEvents: () => events }]]);
  const controller = {
    async create(request) {
      calls.push({ kind: 'create', request });
      if (registry) registryCallsAtCreate.push(...registry.calls.map((call) => call.method));
      return { sessionId: 'child' };
    },
    async fork(request) {
      calls.push({ kind: 'fork', request });
      return { sessionId: 'child' };
    },
  };
  const ctx = {
    get(name) {
      if (name === 'sessions') return sessions;
      if (name === 'sessionController') return controller;
      if (name === 'workspaceRegistry') return registry;
      return undefined;
    },
  };
  return { ctx, calls, registryCallsAtCreate };
}

const READ_ONLY = new Set(['list', 'mainDirectory', 'findByMainDirectory']);
function assertReadOnly(methods, message) {
  for (const method of methods) {
    assert.equal(READ_ONLY.has(method), true, `${message ?? 'resolution'} called non-read registry API: ${method}`);
  }
}

test('0.4 blank rewind joins the workspace accounting the session even without path', async () => {
  const owner = workspace('ws-owner', { sessionIds: ['source'], detach: true });
  assert.equal('path' in owner, false);
  const registry = registry040([owner], { 'env-ws-owner': CWD });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.equal(result.sessionId, 'child');
  assert.equal(result.text, 'Draft to restore');
  assert.equal(result.archived, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-owner' } }]);
  assert.deepEqual(f.registryCallsAtCreate, ['list']);
  assert.deepEqual(owner.detached, ['source']);
});

test('0.4 several workspaces sharing a directory: membership wins over registry order', async () => {
  const first = workspace('ws-first', { environment: 'env-first' });
  const member = workspace('ws-member', { environment: 'env-member', sessionIds: ['source'] });
  const registry = registry040([first, member], { 'env-first': CWD, 'env-member': CWD });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-member' } }]);
  assertReadOnly(f.registryCallsAtCreate);
  assert.deepEqual(f.registryCallsAtCreate, ['list']);
});

test('0.4 membership wins even when the session cwd is not the workspace main directory', async () => {
  const cwdOwner = workspace('ws-cwd', { environment: 'env-cwd' });
  const member = workspace('ws-member', { environment: 'env-member', sessionIds: ['source'] });
  const registry = registry040([cwdOwner, member], { 'env-cwd': CWD, 'env-member': OTHER });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-member' } }]);
});

test('0.4 unowned session joins the unique workspace starting in cwd via defaultEnvironmentId/mainDirectory', async () => {
  const other = workspace('ws-other', { environment: 'env-other' });
  const target = workspace('ws-target', { environment: 'env-target' });
  const registry = registry040([other, target], { 'env-other': OTHER, 'env-target': CWD }, { findByMainDirectory: false });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-target' } }]);
  assert.deepEqual(
    registry.calls.filter((call) => call.method === 'mainDirectory').map((call) => call.id),
    ['env-other', 'env-target'],
  );
  assert.equal(registry.calls.some((call) => call.method === 'findByMainDirectory'), false);
  assertReadOnly(f.registryCallsAtCreate);
});

test('0.4 unowned session prefers the official findByMainDirectory lookup when present', async () => {
  const target = workspace('ws-target');
  const registry = registry040([target], { 'env-ws-target': CWD });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-target' } }]);
  assert.deepEqual(
    registry.calls.filter((call) => call.method === 'findByMainDirectory'),
    [{ method: 'findByMainDirectory', path: CWD }],
  );
  assert.equal(registry.calls.some((call) => call.method === 'mainDirectory'), false);
  assertReadOnly(f.registryCallsAtCreate);
});

test('0.4 a rejecting findByMainDirectory falls back to mainDirectory comparison', async () => {
  const target = workspace('ws-target');
  const registry = registry040([target], { 'env-ws-target': CWD }, { findByMainDirectoryError: true });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-target' } }]);
  assert.equal(registry.calls.some((call) => call.method === 'mainDirectory' && call.id === 'env-ws-target'), true);
});

test('0.4 unowned session with several workspaces starting in cwd keeps cwd-only create', async () => {
  const a = workspace('ws-a', { environment: 'env-a' });
  const b = workspace('ws-b', { environment: 'env-b' });
  const registry = registry040([a, b], { 'env-a': CWD, 'env-b': CWD });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { cwd: CWD } }]);
  assert.equal('workspaceId' in f.calls[0].request, false);
  assertReadOnly(f.registryCallsAtCreate);
});

test('0.4 ambiguous mainDirectory matches without findByMainDirectory also keep cwd-only create', async () => {
  const a = workspace('ws-a', { environment: 'env-a' });
  const b = workspace('ws-b', { environment: 'env-b' });
  const registry = registry040([a, b], { 'env-a': CWD, 'env-b': CWD }, { findByMainDirectory: false });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { cwd: CWD } }]);
});

test('0.4 unowned session whose cwd matches no workspace keeps cwd-only create', async () => {
  const registry = registry040([workspace('ws-a')], { 'env-ws-a': OTHER });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { cwd: CWD } }]);
});

test('0.4 conflicting session accounting is not guessed and keeps cwd-only create', async () => {
  const a = workspace('ws-a', { sessionIds: ['source'] });
  const b = workspace('ws-b', { sessionIds: ['source'] });
  const registry = registry040([a, b], { 'env-ws-a': CWD, 'env-ws-b': CWD });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { cwd: CWD } }]);
});

test('rc.4 without the new workspace APIs still falls back to workspace.path', async () => {
  const legacy = legacyWorkspace('ws-legacy', { path: CWD });
  const registry = registryRc4([legacy]);
  assert.equal('environments' in registry, false);
  assert.equal('findByMainDirectory' in registry, false);
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-legacy' } }]);
  assert.deepEqual(f.registryCallsAtCreate, ['list']);
});

test('rc.4 session membership still wins over path', async () => {
  const cwdWorkspace = legacyWorkspace('ws-cwd', { path: CWD });
  const member = legacyWorkspace('ws-member', { path: OTHER, sessionIds: ['source'] });
  const registry = registryRc4([cwdWorkspace, member]);
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-member' } }]);
});

test('rc.4 duplicate path matches are ambiguous and keep cwd-only create', async () => {
  const registry = registryRc4([legacyWorkspace('ws-a', { path: CWD }), legacyWorkspace('ws-b', { path: CWD })]);
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { cwd: CWD } }]);
});

test('0.4 workspaces ignore a leftover path field when the new APIs resolve nothing', async () => {
  const entry = workspace('ws-a', { environment: 'env-a', path: CWD });
  const registry = registry040([entry], { 'env-a': OTHER });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { cwd: CWD } }]);
});

test('a broken environment record is skipped instead of blocking rewind', async () => {
  const broken = workspace('ws-broken', { environment: 'env-missing' });
  const healthy = workspace('ws-healthy', { environment: 'env-healthy' });
  const registry = registry040([broken, healthy], { 'env-healthy': CWD }, { findByMainDirectory: false });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-healthy' } }]);
});

test('0.4 workspaces with a missing or malformed sessionIds still resolve by cwd', async () => {
  const malformed = { id: 'ws-malformed', title: 'x', defaultEnvironmentId: 'env-malformed' };
  const registry = registry040([malformed], { 'env-malformed': CWD });
  const f = fixture({ registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: { workspaceId: 'ws-malformed' } }]);
});

test('a session without cwd and without workspace ownership keeps the empty create call', async () => {
  const registry = registry040([workspace('ws-a')], { 'env-ws-a': CWD });
  const f = fixture({ cwd: undefined, registry });
  const result = await applyRewind(f.ctx, 'source', 'once');
  assert.equal(result.ok, true);
  assert.deepEqual(f.calls, [{ kind: 'create', request: {} }]);
});

test('missing or unreadable workspace APIs degrade to the original create calls without throwing', async (t) => {
  const cases = [
    ['no registry service', undefined],
    ['registry without list', { calls: [] }],
    ['registry.list throws', { calls: [], list() { throw new Error('registry unavailable'); } }],
    ['0.4-shaped workspaces without any read API', {
      calls: [],
      list: () => [workspace('ws-a', { environment: 'env-a' })],
    }],
    ['workspace whose sessionIds getter throws', {
      calls: [],
      list: () => [{
        id: 'ws-throwing',
        title: 'x',
        defaultEnvironmentId: 'env-throwing',
        get sessionIds() { throw new Error('broken workspace record'); },
      }],
    }],
    ['mainDirectory throws for every environment', registry040([workspace('ws-a')], {}, {
      findByMainDirectory: false,
      mainDirectoryError: () => true,
    })],
  ];
  for (const [name, registry] of cases) {
    await t.test(name, async () => {
      const f = fixture({ registry });
      const result = await applyRewind(f.ctx, 'source', 'once');
      assert.equal(result.ok, true, name);
      assert.deepEqual(f.calls, [{ kind: 'create', request: { cwd: CWD } }], name);
    });
  }
});
