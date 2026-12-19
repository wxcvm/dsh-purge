import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const client = readFileSync(new URL('lib/redteam/client.js', root), 'utf8')
const workspace = readFileSync(new URL('lib/redteam/workspace-skin.css', root), 'utf8')
const responsive = readFileSync(new URL('lib/redteam/responsive-dock.css', root), 'utf8')
const overviewCss = readFileSync(new URL('lib/redteam/overview-workbench.css', root), 'utf8')
const polishCss = readFileSync(new URL('lib/redteam/polish.css', root), 'utf8')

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

test('overview and library pages style the actual embedded panel DOM', () => {
  assert.doesNotMatch(overviewCss, /\.rt-dock\.rt-studio,\.rt-full\.rt-studio/)
  assert.match(overviewCss, /\:is\(\.rt-dock,\.rt-full\) \.rt-ov-scroll/)
  assert.match(polishCss, /\.rt-pack-grid/)
  assert.match(polishCss, /\.rt-kc-workspace\.has-editor/)
  assert.match(client, /className: 'rt-pack-page'/)
  assert.match(client, /className: 'rt-kc-page'/)
})

test('intel refresh and scroll performance regressions stay fixed', () => {
  const ui = readFileSync(new URL('lib/redteam/ui.js', root), 'utf8')
  const shell = readFileSync(new URL('client.js', root), 'utf8')
  assert.match(ui, /resolveTool\('nuclei'/)
  assert.match(ui, /'-update-template-dir'/)
  assert.match(ui, /const templateRefreshes = new Map\(\)/)
  assert.match(client, /entry\.action === 'fresh' \? '已是最新'/)
  assert.match(client, /const requestSeq = React\.useRef\(0\)/)
  assert.match(polishCss, /\.rt-dock\.rt-embedded > \.rt-body\s*\{[^}]*overflow: hidden !important/)
  assert.match(polishCss, /@container rt \(max-width: 720px\)[\s\S]*?\.rt-library-skillbody > \.rt-skills-workspace \{ overflow: auto !important; \}/)
  assert.match(shell, /\.dshp-dock-body \.rt-dock\.rt-embedded \*\{backdrop-filter:none!important/)
})
