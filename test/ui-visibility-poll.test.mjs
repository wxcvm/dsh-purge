import test from 'node:test'
import assert from 'node:assert/strict'
import { createVisibilityPoll } from '../lib/ui-visibility-poll.js'

function harness(initial = 'visible') {
  let nextId = 1
  const timers = new Map()
  const listeners = new Set()
  const doc = {
    visibilityState: initial,
    addEventListener(type, fn) { if (type === 'visibilitychange') listeners.add(fn) },
    removeEventListener(type, fn) { if (type === 'visibilitychange') listeners.delete(fn) },
  }
  const win = {
    setInterval(fn, ms) { const id = nextId++; timers.set(id, { fn, ms }); return id },
    clearInterval(id) { timers.delete(id) },
  }
  const setVisibility = (state) => {
    doc.visibilityState = state
    for (const fn of Array.from(listeners)) fn()
  }
  return { win, doc, timers, listeners, setVisibility }
}

test('visibility poll pauses hidden work and refreshes once on foreground return', () => {
  const h = harness()
  let calls = 0
  const stop = createVisibilityPoll(() => { calls++ }, 2000, { window: h.win, document: h.doc })
  assert.equal(h.timers.size, 1)
  assert.equal(h.listeners.size, 1)
  assert.equal([...h.timers.values()][0].ms, 2000)
  ;[...h.timers.values()][0].fn()
  assert.equal(calls, 1)

  h.setVisibility('hidden')
  assert.equal(h.timers.size, 0)
  h.setVisibility('hidden')
  assert.equal(calls, 1, 'hidden events never execute the callback')

  h.setVisibility('visible')
  assert.equal(calls, 2, 'foreground return refreshes immediately')
  assert.equal(h.timers.size, 1)
  h.setVisibility('visible')
  assert.equal(calls, 2, 'duplicate visible events do not double-refresh')
  ;[...h.timers.values()][0].fn()
  assert.equal(calls, 3)

  stop()
  assert.equal(h.timers.size, 0)
  assert.equal(h.listeners.size, 0)
  h.setVisibility('visible')
  assert.equal(calls, 3)
})

test('poll started in a hidden tab waits for visibility and cleanup is idempotent', () => {
  const h = harness('hidden')
  let calls = 0
  const stop = createVisibilityPoll(() => { calls++ }, 1500, { window: h.win, document: h.doc })
  assert.equal(h.timers.size, 0)
  assert.equal(calls, 0)
  h.setVisibility('visible')
  assert.equal(calls, 1)
  assert.equal(h.timers.size, 1)
  stop()
  stop()
  assert.equal(h.timers.size, 0)
  assert.equal(h.listeners.size, 0)
})

test('non-browser environments keep a normal timer and invalid inputs are harmless', () => {
  const h = harness()
  let calls = 0
  const stop = createVisibilityPoll(() => { calls++ }, 0, { window: h.win, document: null })
  assert.equal([...h.timers.values()][0].ms, 1000)
  ;[...h.timers.values()][0].fn()
  stop()
  assert.equal(calls, 1)
  assert.equal(h.timers.size, 0)
  assert.equal(createVisibilityPoll(null, 10)(), undefined)
})

test('the browser bundle embeds the shared helper instead of a second implementation', async () => {
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.ok(source.includes('/* __DSH_PURGE_VISIBILITY_POLL_BEGIN__ */'))
  assert.ok(source.includes('if (typeof document !== "undefined" && document.visibilityState === "hidden") return Promise.resolve(attentionState)'))
  assert.ok(source.includes('createVisibilityPoll(load, 5000)'))
  assert.ok(source.includes('createVisibilityPoll(load, 2000)'))
})
