import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const code = readFileSync(new URL('../client.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const visibilityPoll = readFileSync(new URL('../lib/ui-visibility-poll.js', import.meta.url), 'utf8').replace('export function', 'function')
const record = { sessionId: 'rewound', parentId: 'parent', at: 17, text: 'ordinary draft' }
function functionSource(start) {
  const at = code.indexOf(start)
  assert.notEqual(at, -1)
  const end = code.indexOf('\n\t\t}', at)
  assert.ok(end > at)
  return code.slice(at, end + '\n\t\t}'.length)
}
function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}
function browserFixture() {
  const state = { panel: false, selected: 'parent', known: true, draft: '', refresh: null, onRefresh: null, onDrop: null, pending: null, tick: null }
  const calls = { reads: 0, opened: [], arms: [], fills: [], cleared: 0 }
  const timers = []
  const workspace = { openSession: sessionId => {
    calls.opened.push(sessionId)
    state.selected = sessionId
  }, selection: { getSnapshot: () => ({ sessionId: state.selected }) } }
  const context = vm.createContext({
    document: { querySelector: selector => selector === '[data-global-panel]' && state.panel ? {} : null },
    window: {
      setInterval: fn => { state.tick = fn; return 6 },
      clearInterval: n => { assert.equal(n, 6); calls.cleared++ },
      setTimeout: fn => { timers.push(fn); return timers.length }, clearTimeout: () => {},
    },
    apiJson: () => { calls.reads++; return state.pending || Promise.resolve(record) },
    currentSessionId: () => state.selected,
    sessionKnown: () => state.known,
    dropInheritedQueue: async () => state.onDrop?.(), waitMs: async () => {},
    rewindWorkspace: workspace,
    sessions: { refresh: () => { state.onRefresh?.(); return state.refresh || Promise.resolve() } },
    isPluginDraft: () => false, liveDraft: () => state.draft,
    armComposerFill: (_, text) => calls.arms.push(text),
    FILL_DELAYS: [0, 50], fillComposer: (_, text) => { calls.fills.push(text); state.draft = text },
    hostSetDraft: () => {},
  })
  const dispose = vm.runInContext([
    'let rewindSeenAt = 0;',
    visibilityPoll,
    functionSource('function scheduleComposerFill'),
    functionSource('async function openRewoundSession'),
    functionSource('function installRewindWatch'),
    'installRewindWatch({sessions});',
  ].join('\n'), context)
  return { state, calls, timers, context, dispose, seen: () => vm.runInContext('rewindSeenAt', context) }
}

test('background rewind does not fetch or consume a record while a global panel owns the screen', async () => {
  const f = browserFixture()
  f.state.panel = true
  await f.state.tick()
  assert.equal(f.calls.reads, 0)
  assert.equal(f.seen(), 0)
  f.state.panel = false
  await f.state.tick()
  assert.deepEqual(f.calls.opened, ['rewound'])
  assert.deepEqual(f.calls.arms, [record.text])
  assert.equal(f.seen(), record.at)
  // A scheduled draft fill cannot write into the next foreground panel.
  f.state.panel = true
  for (const timer of f.timers) timer()
  assert.deepEqual(f.calls.fills, [])
})

test('late poll response and duplicate ticks leave the foreground and rewind record untouched', async () => {
  const f = browserFixture()
  const d = deferred()
  f.state.pending = d.promise
  const tick = f.state.tick()
  await f.state.tick()
  assert.equal(f.calls.reads, 1)
  f.state.panel = true
  d.resolve(record)
  await tick
  assert.equal(f.seen(), 0)
  assert.deepEqual(f.calls.opened, [])
  assert.deepEqual(f.calls.arms, [])
  f.state.panel = false
  await f.state.tick()
  assert.deepEqual(f.calls.opened, ['rewound'])
})

test('switching panels during native session refresh does not navigate or arm a draft', async () => {
  const f = browserFixture()
  f.state.known = false
  const d = deferred()
  const started = deferred()
  f.state.onRefresh = started.resolve
  f.state.refresh = d.promise
  const tick = f.state.tick()
  await started.promise
  f.state.panel = true
  f.state.known = true
  d.resolve()
  await tick
  assert.equal(f.seen(), 0)
  assert.deepEqual(f.calls.opened, [])
  assert.deepEqual(f.calls.arms, [])
})

test('a panel that opens just after navigation defers only the draft and does not reopen the session', async () => {
  const f = browserFixture()
  f.state.onDrop = () => { f.state.panel = true }
  await f.state.tick()
  assert.deepEqual(f.calls.opened, ['rewound'])
  assert.deepEqual(f.calls.arms, [])
  assert.equal(f.seen(), 0)
  f.state.panel = false
  await f.state.tick()
  assert.deepEqual(f.calls.opened, ['rewound'])
  assert.deepEqual(f.calls.arms, [record.text])
  assert.equal(f.seen(), record.at)
})

test('dispose and a direct rewind have separate behavior', async () => {
  const f = browserFixture()
  const d = deferred()
  f.state.pending = d.promise
  const tick = f.state.tick()
  f.dispose()
  d.resolve(record)
  await tick
  assert.equal(f.calls.cleared, 1)
  assert.deepEqual(f.calls.opened, [])
  f.state.panel = true
  assert.equal(await vm.runInContext('openRewoundSession(sessions, "explicit-undo")', f.context), true)
  assert.deepEqual(f.calls.opened, ['explicit-undo'])
})

test('a newly typed draft is not replaced by background replay', async () => {
  const f = browserFixture()
  f.state.draft = 'newer typing'
  await f.state.tick()
  assert.deepEqual(f.calls.opened, ['rewound'])
  assert.deepEqual(f.calls.arms, [])
  assert.equal(f.state.draft, 'newer typing')
})

test('narrow view styles and drag guard belong to the shared floating shell only', () => {
  const at = code.indexOf('@media (max-width:560px){\n  .dshp-dock.dshp-floating-dock')
  assert.ok(at > 0)
  const css = code.slice(at, code.indexOf('\n}', at) + 2)
  assert.match(css, /height:100dvh/)
  assert.match(css, /\.dshp-floating-dock \.dshp-dock-tabs[^\n]+overflow-x:auto/)
  assert.match(css, /\.dshp-floating-dock \.dshp-dock-head button[^\n]+flex:0 0 auto/)
  assert.match(css, /touch-action:auto/)
  assert.doesNotMatch(css, /data-workspace|\.dshp-clean-workspace|\.rt-/)
  const dragAt = code.indexOf('const startDrag = (e) => {\n\t\t\t\tif (st.maximized')
  assert.ok(dragAt > 0)
  const drag = code.slice(dragAt, code.indexOf('\n\t\t\t};', dragAt) + '\n\t\t\t};'.length)
  const calls = []
  const f = { st: { maximized: false }, geom: { x: 0, y: 0 }, editGeom: () => {},
    window: { matchMedia: query => { assert.equal(query, '(max-width:560px)'); return { matches: true } },
      addEventListener: type => calls.push(type) } }
  const start = vm.runInNewContext(drag + '\nstartDrag', f)
  start({ button: 0, preventDefault: () => calls.push('preventDefault') })
  assert.deepEqual(calls, [])
  f.window.matchMedia = () => ({ matches: false })
  start({ button: 0, preventDefault: () => calls.push('preventDefault') })
  assert.deepEqual(calls, ['preventDefault', 'mousemove', 'mouseup'])
})
