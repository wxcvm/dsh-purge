import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

/** 上游 dsh-purge-safe 3.0.0（upstream/main 8302b2e2 / 491c37e5）新增的模块与资源。 */
const upstreamNewModules = [
  'armor-rules', 'assembly-diagnostics', 'auto-file', 'compaction-guard', 'cot-guard',
  'delivery-shapes', 'escape-text', 'escape', 'fs-atomic', 'lexicon', 'normalize', 'notation',
  'outbound', 'preheat', 'probe', 'prompt-history', 'reframe', 'refusal-resample', 'refusal-retry',
  'reminder', 'rollback-settings', 'runtime-diagnostics', 'session-adaptation', 'thinking-effort',
  'tool-pair-clean',
]
const upstreamNewFiles = [
  ...upstreamNewModules.map((name) => 'lib/' + name + '.js'),
  'lib/patches.json', 'lib/preheat-card.md', 'lib/v8-gateway.mjs',
  'presets/redteam/workers/_template/agent.cordis.yml',
  'scripts/corpus-refusals.json', 'scripts/repair-corrupt-surface.mjs', 'scripts/verify.mjs',
  'scripts/dump-pe-prompt.mjs', 'scripts/export-patches-json.mjs',
]

test('上游 3.0.0 新增文件全部落地', () => {
  const missing = upstreamNewFiles.filter((file) => !existsSync(repo + file))
  assert.deepEqual(missing, [])
})

test('上游 3.0.0 新模块全部可 import 且有导出', async () => {
  for (const name of upstreamNewModules) {
    const mod = await import(new URL('../lib/' + name + '.js', import.meta.url))
    assert.ok(Object.keys(mod).length > 0, name + ' 必须有导出')
  }
  const gateway = await import(new URL('../lib/v8-gateway.mjs', import.meta.url))
  assert.ok(Object.keys(gateway).length > 0)
})

test('补丁表保持本地唯一数据源，patches.json 是同步镜像', () => {
  const core = read('lib/core.js')
  assert.match(core, /from "\.\/patches-definitions\.js"/)
  assert.match(read('lib/patches.json'), /"name": "WORKSPACE_CONTEXT_INTRO"/)
  const mirror = JSON.parse(read('lib/patches.json'))
  assert.ok(mirror.some((p) => p.name === 'SESSION_LOG_UPLOAD_DEFAULT_OFF'), '本地补丁不得被上游 79 条表覆盖')
})

test('模板/工具优先/转写等 3.0.0 能力已接线到宿主入口', () => {
  const index = read('lib/index.js')
  for (const needle of ['refusal-resample.js', 'auto-file.js', 'session-adaptation.js', 'reminder.js', 'probe.js', 'preheat.js']) {
    assert.ok(index.includes(needle), 'lib/index.js 缺少 ' + needle + ' 接线')
  }
  const reminder = read('lib/reminder.js')
  assert.match(reminder, /toolFirst/)
  assert.match(read('lib/auto-file.js'), /from "\.\/delivery-shapes\.js"/, 'delivery-shapes 由 auto-file/continue-retry 接线')
})

test('红线：不引入上游 WelcomeNotice/AuthGate 授权门', () => {
  const root = read('client.js')
  assert.ok(!root.includes('AuthGate'), '前端不得重新引入授权门')
  assert.ok(!root.includes('WelcomeNotice'), '前端不引入上游 WelcomeNotice')
})
