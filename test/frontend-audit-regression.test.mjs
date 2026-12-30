import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const client = readFileSync(new URL('lib/redteam/client.js', root), 'utf8')
const workspace = readFileSync(new URL('lib/redteam/workspace-skin.css', root), 'utf8')
const responsive = readFileSync(new URL('lib/redteam/responsive-dock.css', root), 'utf8')
const overviewCss = readFileSync(new URL('lib/redteam/overview-workbench.css', root), 'utf8')
const polishCss = readFileSync(new URL('lib/redteam/polish.css', root), 'utf8')
const localCss = readFileSync(new URL('lib/redteam/local-overrides.css', root), 'utf8')
const buildScript = readFileSync(new URL('scripts/build-client.mjs', root), 'utf8')

test('full-window layout keeps the local 3-row grid; upstream rules are neutralised in local-overrides.css', () => {
  // 上游 3.0.0 的 workspace-skin.css / responsive-dock.css 带 .rt-full 旧网格（面向另一套 .rt-nav DOM）；
  // 本地 .rt-full 是 .rt-head/.rt-tabs/.rt-body/.rt-foot 三行网格，由 local-overrides.css 在层叠末尾恢复。
  assert.match(localCss, /\.rt-full\{grid-template-columns:224px minmax\(0,1fr\);grid-template-rows:68px minmax\(0,1fr\) 44px\}/);
  assert.match(localCss, /@media\(max-width:990px\)\{[\s\S]*?\.rt-full\{grid-template-columns:minmax\(0,1fr\);grid-template-rows:58px auto minmax\(0,1fr\) 44px\}/);
  assert.match(localCss, /\.rt-full>\.rt-body\{grid-column:2;grid-row:2;/);
  assert.match(localCss, /\.rt-full>\.rt-foot\{grid-column:1\/-1;grid-row:3;/);
  assert.match(buildScript, /"lib\/redteam\/local-overrides\.css", "lib\/redteam\/polish\.css"/, 'local-overrides 必须排在上游基线与 polish 之间');
  assert.match(client, /data-theme': 'dusk'/);
  assert.match(client, /key: 'body-' \+ st\.tab \+ ':' \+ \(eng \|\| ''\)/);
});

test('screenshot zoom and token dialog expose keyboard-safe modal behavior', () => {
  assert.match(client, /className: 'rt-shot-open'/)
  assert.match(client, /role: 'dialog', 'aria-modal': 'true'/)
  assert.match(client, /document\.addEventListener\('keydown', onKey, true\)/)
  assert.match(client, /target\.closest\('\[role="dialog"\],\[aria-modal="true"\]/)
})

test('overview and library pages style the actual embedded panel DOM', () => {
  // 上游 overview-workbench.css 基线按 .rt-studio 限定；本地全量作用域版本保留在 local-overrides.css。
  assert.match(localCss, /:is\(\.rt-dock,\.rt-full\) \.rt-ov \{ flex:1 1 auto; min-height:0; \}/);
  assert.match(localCss, /:is\(\.rt-dock,\.rt-full\) \.rt-ov-scroll/);
  assert.match(polishCss, /\.rt-pack-grid/);
  assert.match(polishCss, /\.rt-kc-workspace\.has-editor/);
  assert.match(client, /className: 'rt-pack-page'/);
  assert.match(client, /className: 'rt-kc-page'/);
});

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
