import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { projectSessionRelationships } from '../lib/workspace/session-relationships.js'

const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

test('session map stays in the selected host family with direct metadata and no task text', () => {
  const byId = {
    unrelated: { title: 'Other session', running: true },
    root: { title: 'Review draft', running: false, updatedAt: 15 },
    child: { title: 'Skim headings', parentId: 'root', origin: 'subagent', running: true,
      cwd: 'private/path', projectionValues: { todos: ['Contents outside list metadata'] } },
    grandchild: { title: 'Count lines', parentId: 'child', origin: 'subagent' },
    fork: { title: 'Ordinary fork', parentId: 'root' },
    retained: { title: 'Retained fallback', parentId: 'root', origin: 'subagent' },
  }
  const snapshot = { ids: ['unrelated', 'root', 'child', 'grandchild', 'fork'], byId, phase: 'ready' }
  const result = projectSessionRelationships(snapshot, 'child')
  assert.equal(result.phase, 'ready')
  assert.deepEqual(result.rows.map(row => [row.id, row.depth, row.current, row.status]), [
    ['root', 0, false, 'idle'], ['child', 1, true, 'running'], ['grandchild', 2, false, 'unknown'],
  ])
  assert.doesNotMatch(JSON.stringify(result), /private|Contents|retained|fork|unrelated/)
  assert.deepEqual(projectSessionRelationships(snapshot, 'fork').rows.map(row => row.id), ['fork'])
  assert.equal(projectSessionRelationships({ ...snapshot, phase: 'pending' }, 'root').phase, 'pending')
  assert.equal(projectSessionRelationships(snapshot, 'retained').phase, 'empty')
  assert.equal(projectSessionRelationships(null, 'root').phase, 'unavailable')
})

test('session map renders each catalog member once with cycles or missing parent records', () => {
  const snapshot = { ids: ['a', 'b', 'a', 'orphan'], byId: {
    a: { origin: 'subagent', parentId: 'b' },
    b: { origin: 'subagent', parentId: 'a' },
    orphan: { origin: 'subagent', parentId: 'missing' },
  } }
  assert.deepEqual(projectSessionRelationships(snapshot, 'a').rows.map(row => row.id), ['b', 'a'])
  const orphan = projectSessionRelationships(snapshot, 'orphan').rows[0]
  assert.equal(orphan.parentId, 'missing')
  assert.equal(orphan.status, 'unknown')
})

test('both workbench mounts update from the same theme preference and system change event', () => {
  const start = client.indexOf('function detectHostTheme()')
  const end = client.indexOf('/* __DSH_PURGE_RUNTIME_BEGIN__ */')
  assert.ok(start >= 0 && end > start)
  const media = Object.assign(new EventTarget(), { matches: false })
  const storage = new Map()
  const window = Object.assign(new EventTarget(), {
    matchMedia: () => media, setTimeout, clearTimeout,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  })
  const { usePurgeTheme, choosePurgeTheme } = new Function('window', 'document', 'useState', 'useEffect',
    client.slice(start, end) + '\nreturn { usePurgeTheme, choosePurgeTheme }')(
    window, { documentElement: null, body: null },
    initial => {
      const use = cursor++
      if (use === rendered.state.length) rendered.state.push(initial())
      const mount = rendered
      return [mount.state[use], next => { mount.state[use] = next }]
    },
    effect => { if (!rendered.stop) rendered.stop = effect() },
  )
  let rendered, cursor
  const mount = () => ({ state: [], stop: null })
  const render = node => {
    rendered = node
    cursor = 0
    return usePurgeTheme()
  }
  const main = mount(), dock = mount()
  try {
    assert.deepEqual(render(main), { mode: 'system', theme: 'white' })
    render(dock)
    choosePurgeTheme('dusk')
    assert.deepEqual(render(main), { mode: 'dusk', theme: 'dusk' })
    assert.deepEqual(render(dock), { mode: 'dusk', theme: 'dusk' })
    assert.equal(storage.get('dshp-theme-mode'), 'dusk')
    choosePurgeTheme('system')
    media.matches = true
    media.dispatchEvent(new Event('change'))
    assert.deepEqual(render(dock), { mode: 'system', theme: 'dusk' })
    storage.set('dshp-theme-mode', 'white')
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'dshp-theme-mode' }))
    assert.deepEqual(render(main), { mode: 'white', theme: 'white' })
    assert.deepEqual(render(dock), { mode: 'white', theme: 'white' })
  } finally {
    main.stop?.()
    dock.stop?.()
  }
})
