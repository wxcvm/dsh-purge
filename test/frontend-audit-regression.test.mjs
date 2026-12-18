import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const client = readFileSync(new URL('lib/redteam/client.js', root), 'utf8')
const workspace = readFileSync(new URL('lib/redteam/workspace-skin.css', root), 'utf8')
const responsive = readFileSync(new URL('lib/redteam/responsive-dock.css', root), 'utf8')

test('full-window layout is not overwritten by legacy embedded-dock grid rules', () => {
  assert.doesNotMatch(workspace, /\.rt-full\{grid-template-columns:/)
  assert.doesNotMatch(workspace, /,\.rt-full>\.rt-body\{/)
  assert.doesNotMatch(workspace, /,\.rt-full>\.rt-foot\{/)
  assert.doesNotMatch(responsive, /\.rt-full \{ grid-template-columns: 148px/)
  assert.match(client, /data-theme': 'dusk'/)
  assert.match(client, /key: 'body-' \+ st\.tab \+ ':' \+ \(eng \|\| ''\)/)
})

test('screenshot zoom and token dialog expose keyboard-safe modal behavior', () => {
  assert.match(client, /className: 'rt-shot-open'/)
  assert.match(client, /role: 'dialog', 'aria-modal': 'true'/)
  assert.match(client, /document\.addEventListener\('keydown', onKey, true\)/)
  assert.match(client, /target\.closest\('\[role="dialog"\],\[aria-modal="true"\]/)
})
