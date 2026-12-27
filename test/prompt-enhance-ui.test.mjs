import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('增强引擎页面由 JSX 源码经 esbuild 打包并接入主客户端', () => {
  const jsx = read('src/client/prompt-enhance-panel.jsx')
  const build = read('scripts/build-client.mjs')
  const client = read('client.js')
  const pkg = JSON.parse(read('package.json'))
  assert.match(jsx, /export function PromptEnhancePanel/)
  assert.match(jsx, /只读系统提示词预览/)
  assert.match(jsx, /非 AI 整理/)
  assert.match(build, /from "esbuild"/)
  assert.match(build, /src", "client", "prompt-enhance-panel\.jsx"/)
  assert.ok(pkg.devDependencies?.esbuild, 'esbuild must be a devDependency')
  assert.match(client, /window\.__ModuleLoader__\.load\(\{ id: "dsh-purge-prompt-enhance-ui"/)
  assert.match(client, /require\("dsh-purge-prompt-enhance-ui"\)/)
  assert.match(client, /return h\(PromptEnhancePanel, \{/)
})
