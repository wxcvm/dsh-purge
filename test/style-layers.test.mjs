import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const repo = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('build-client 声明唯一 STYLE_LAYERS 并包含全部皮肤源文件', () => {
  const src = read('scripts/build-client.mjs')
  assert.match(src, /const STYLE_LAYERS = Object\.freeze\(/)
  for (const file of [
    'lib/ui-theme.css', 'lib/product-shell.css', 'lib/glass-skin.css', 'lib/redteam/polish.css', 'lib/redteam/local-overrides.css',
    'lib/redteam/workbench-layout.css', 'lib/redteam/detail-surfaces.css', 'studio-skin.css',
  ]) assert.ok(src.includes(file), 'STYLE_LAYERS 缺少 ' + file)
  assert.match(src, /function buildLayerCss\(layers\)/, '必须由层叠函数统一拼装样式')
})

test('共享 JS（主题/全屏/可见性轮询）只在主模块工厂注入一次，演练台不再重复嵌入', () => {
  const client = read('client.js')
  for (const marker of ['__DSH_PURGE_THEME_BEGIN__', '__DSH_PURGE_FULLSCREEN_BEGIN__', '__DSH_PURGE_VISIBILITY_POLL_BEGIN__']) {
    const hits = client.split('/* ' + marker + ' */').length - 1
    assert.equal(hits, 1, marker + ' 应只嵌入一次，实际 ' + hits)
  }
  const drill = read('lib/redteam/client.js')
  for (const marker of ['__DSH_PURGE_THEME_BEGIN__', '__DSH_PURGE_FULLSCREEN_BEGIN__', '__DSH_PURGE_VISIBILITY_POLL_BEGIN__']) {
    assert.ok(!drill.includes(marker), '演练台源文件不应再携带共享 JS 副本: ' + marker)
  }
})

test('壳层内联 CSS 全部来自源 CSS 文件，由构建脚本注入', () => {
  const client = read('client.js')
  const names = ['REWIND_CSS', 'PURGE_PROMPT_PAGE_CSS', 'PURGE_WORKSPACE_THEME_CSS', 'PURGE_WORKSPACE_PAINT_CSS']
  for (const name of names) {
    assert.ok(client.includes('/* __DSH_INLINE_' + name + '_BEGIN__ */'), name + ' 必须带构建注入的 CSS 标记')
  }
  for (const file of ['rewind.css', 'prompt-page.css', 'workspace-theme.css', 'workspace-paint.css']) {
    assert.ok(existsSync(repo + 'lib/redteam/' + file), '缺少样式源文件 lib/redteam/' + file)
  }
  const src = read('scripts/build-client.mjs')
  assert.match(src, /const INLINE_CSS = Object\.freeze\(/)
})

test('演练台样式只拼装一次且带层叠标记', () => {
  const drill = read('lib/redteam/client.js')
  assert.equal(drill.split('/* __DSH_PRODUCT_SKIN_BEGIN__ */').length - 1, 1)
  assert.match(drill, /__DSH_PRODUCT_SKIN_BEGIN__[\s\S]*--ui-canvas:[\s\S]*__DSH_PRODUCT_SKIN_END__/)
})

test('lib/patches.json 与本地补丁表同步', () => {
  const r = spawnSync(process.execPath, ['scripts/export-patches-json.mjs', '--check'], { cwd: repo, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr || r.stdout)
  const mirror = JSON.parse(read('lib/patches.json'))
  assert.ok(Array.isArray(mirror) && mirror.length >= 95, 'patches.json 应覆盖本地 95 条补丁')
  assert.equal(new Set(mirror.map((p) => p.id)).size, mirror.length, '补丁 id 必须唯一')
})
