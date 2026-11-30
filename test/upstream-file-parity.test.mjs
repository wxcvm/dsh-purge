import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

/**
 * 上游 dsh-purge-safe（upstream/main 8fa05a0c）有、本仓曾经完全没有的文件。
 * 这份清单是"全部要有"的可核对口径：文件存在 + 有实际接线，不是只放一份孤本。
 */
const upstreamFiles = [
  'lib/ui-theme.css',
  'lib/product-shell.css',
  'lib/glass-skin.css',
  'lib/ui-theme.js',
  'lib/ui-fullscreen.js',
  'lib/redteam/workspace-skin.css',
  'lib/redteam/assets-view.css',
  'lib/redteam/collaboration-view.css',
  'lib/redteam/settings-view.css',
  'lib/redteam/skills-view.css',
  'lib/redteam/sessions-view.css',
  'lib/redteam/unified-layout.css',
  'lib/redteam/unified-components.css',
  'lib/redteam/studio-skin.css',
  'lib/redteam/overview-workbench.css',
  'lib/redteam/responsive-dock.css',
  'lib/redteam/detail-surfaces.css',
  'lib/redteam/workbench-layout.css',
  'lib/redteam/kev.js',
  'lib/redteam/team-mode.js',
  'lib/send-json.js',
  'lib/text-utils.js',
  'lib/pe-enhance.js',
  'lib/pe-rules.mjs',
  'lib/drill-grant.js',
  'lib/subagent-control.js',
  'bin/dsh-purge-safe.js',
  'verify-patches.js',
  'scripts/build-intel-manifest.mjs',
  'scripts/check-redteam-preset.mjs',
  'scripts/dump-pe-prompt.mjs',
  'scripts/install-local.ps1',
  'scripts/install-local.sh',
  'test/redteam-core.mjs',
  'docs/drill-auth-legal.html',
]

test('upstream-only files are present in the repository', () => {
  const missing = upstreamFiles.filter((file) => !existsSync(repo + '/' + file))
  assert.deepEqual(missing, [])
})

test('frontend skin is embedded in both browser halves, not shipped as dead CSS', () => {
  const rootClient = read('client.js')
  const drillClient = read('lib/redteam/client.js')
  for (const [label, source] of [['client.js', rootClient], ['lib/redteam/client.js', drillClient]]) {
    assert.match(source, /__DSH_PRODUCT_SKIN_BEGIN__/, label + ' must embed the studio skin')
    assert.match(source, /--ui-canvas:/, label + ' must embed the shared theme tokens')
    assert.match(source, /__DSH_PURGE_THEME_BEGIN__/, label + ' must embed ui-theme.js')
    assert.match(source, /__DSH_PURGE_FULLSCREEN_BEGIN__/, label + ' must embed ui-fullscreen.js')
    assert.match(source, /const productTheme = createProductTheme\(\)/, label + ' must instantiate the shared theme')
  }
  assert.match(rootClient, /__DSH_PRODUCT_SHELL_BEGIN__/, 'outer shell must embed product-shell.css')
})

test('shared theme module is the source of the theme selection, legacy key still honoured', () => {
  const client = read('client.js')
  const choose = client.indexOf('function choosePurgeTheme(')
  const readMode = client.indexOf('function readThemeMode(')
  assert.ok(readMode > 0 && choose > readMode)
  const readBody = client.slice(readMode, choose)
  assert.match(readBody, /productTheme\.mode\(\)/, 'legacy key absent must fall back to the upstream key')
  const chooseBody = client.slice(choose, client.indexOf('function usePurgeTheme()'))
  assert.match(chooseBody, /productTheme\.set\(next\)/, 'choosing a theme must update the upstream key too')
  assert.match(client, /productTheme\.subscribe\(sync\)/, 'external theme changes must reach both mounts')
})

test('upstream module entrypoints delegate to the local implementations', () => {
  assert.match(read('lib/redteam/kev.js'), /from '\.\/kev-intel\.js'/)
  assert.match(read('lib/redteam/team-mode.js'), /from '\.\/native-team-mode\.js'/)
  assert.match(read('lib/pe-enhance.js'), /from '\.\/prompt-enhance\.js'/)
  assert.match(read('lib/pe-rules.mjs'), /from '\.\/prompt-enhance-rules\.mjs'/)
  assert.match(read('lib/index.js'), /installSubagentControl\(ctx, cfg\)/)
})

test('upstream tool and CLI names resolve', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.bin['dsh-purge'], 'bin/dsh-purge.js')
  assert.equal(pkg.bin['dsh-purge-safe'], 'bin/dsh-purge-safe.js')
  assert.equal(pkg.scripts['test:core'], 'node test/redteam-core.mjs')
  assert.equal(pkg.scripts['verify:patches'], 'node verify-patches.js')
  const tools = read('lib/redteam/tools.js')
  assert.match(tools, /name: 'redteam_batch'/)
  assert.match(tools, /name: 'redteam_asset_batch'/)
  const fixture = JSON.parse(read('test/fixtures/tool-surface.json'))
  assert.ok(fixture.includes('redteam_batch'))
})
