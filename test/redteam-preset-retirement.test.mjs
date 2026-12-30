import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseDocument } from 'yaml'
import {
  RETIRED_COMPOSITION_ROWS,
  apply,
  installPreset,
  retireCompositionRows,
} from '../lib/redteam/index.js'
import { readCompositionRows } from '../lib/redteam/preset-composition.js'

const template = readFileSync(new URL('../presets/redteam/agent.cordis.yml', import.meta.url), 'utf8')
// 0.3 时代落盘的旧副本：仍带 list-agents 子路径与四个已移除的 workflow/ralph 包。
const legacy = readFileSync(new URL('./fixtures/redteam-agent-legacy-0.3.cordis.yml', import.meta.url), 'utf8')

/** Flatten every composition row, including rows nested in group configs. */
function flattenRows(rows, out = []) {
  for (const row of rows) {
    out.push(row)
    if (Array.isArray(row.config)) flattenRows(row.config, out)
  }
  return out
}

function rowsOf(text) {
  return flattenRows(readCompositionRows(text, tmpdir()))
}

function withTempHome(t, prefix) {
  const home = mkdtempSync(join(tmpdir(), prefix))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(home, { recursive: true, force: true })
  })
  return home
}

test('redteam preset template drops the five retired rows and keeps classic delegation', () => {
  const doc = parseDocument(template, { uniqueKeys: true })
  assert.deepEqual(doc.errors.map((error) => error.message), [])
  const rows = rowsOf(template)
  const ids = new Set(rows.map((row) => row.id))
  const names = new Set(rows.map((row) => row.name))
  for (const [id, name] of Object.entries(RETIRED_COMPOSITION_ROWS)) {
    assert.ok(!ids.has(id), `retired row ${id} must be removed from the template`)
    assert.ok(!names.has(name), `retired package ${name} must be removed from the template`)
  }
  const byId = new Map(rows.map((row) => [row.id, row]))
  assert.equal(byId.get('tool-subagent-control').name, '@deepseek-ai/dsh-tool-subagent-control')
  assert.equal(byId.get('tool-subagent-control').disabled, false)
  assert.equal(byId.get('tool-subagent').name, '@deepseek-ai/dsh-tool-subagent')
  assert.equal(byId.get('tool-subagent').disabled, false)
  assert.equal(byId.get('tool-subagent').config.provider, 'spawn')
  assert.equal(byId.get('tool-subagent').config.toolName, 'subagent')
  assert.equal(byId.get('tool-subagent').config.maxDepth, 1)
  assert.equal(byId.get('tool-subagent').config.modelSelection, true)
  assert.equal(byId.get('tool-subagent').config.modelSelectionSettings, undefined)
  assert.equal(byId.get('tool-subagent').config.backgroundMode, undefined)
  assert.equal(byId.get('tool-subagent-fork').disabled, true)
  assert.equal(byId.get('tool-schedule').name, '@deepseek-ai/dsh-tool-schedule')
  const delegation = byId.get('delegation')
  assert.equal(delegation.group, true)
  assert.equal(delegation.isolate, undefined, 'the workflowEngine realm only served the retired workflow rows')
  assert.deepEqual(delegation.config.map((row) => row.id), [
    'tool-subagent-control',
    'tool-subagent',
    'tool-subagent-fork',
    'tool-subagent-codex',
    'tool-subagent-claude-code',
  ])
})

test('retireCompositionRows removes only rows whose id and package both match the retirement table', () => {
  const text = [
    '- id: keep-me',
    '  name: "@deepseek-ai/dsh-tool-schedule"',
    '- id: delegation',
    '  name: cordis:group',
    '  group: true',
    '  config:',
    '    - id: workflow-ptc',
    '      name: "@deepseek-ai/dsh-workflow-ptc"',
    '      # stock row, even with a user-added key, is still retired',
    '      config:',
    '        provider: spawn',
    '        custom: true',
    '',
    '    - id: user-custom-tool',
    "      name: './user-custom.mjs'",
    '      config:',
    '        keep: true',
    '',
    '    - id: tool-workflow',
    "      name: './my-workflow.mjs'",
    '    - id: my-ralph',
    "      name: '@deepseek-ai/dsh-tool-ralph'",
    '    - id: tool-ralph',
    "      name: '@deepseek-ai/dsh-tool-ralph'",
    '      config:',
    '        subagentProvider: spawn',
    '        maxRounds: 64',
    '# user comment stays',
    '- id: tail',
    "  name: './tail.mjs'",
    '',
  ].join('\n')
  const result = retireCompositionRows(text)
  assert.equal(result.changed, true)
  assert.deepEqual(result.removed, ['workflow-ptc', 'tool-ralph'])
  assert.ok(!result.text.includes('dsh-workflow-ptc'))
  assert.ok(!result.text.includes('id: tool-ralph'))
  assert.ok(!result.text.includes('custom: true'))
  // 同 id、自定义包名：用户自己的行
  assert.ok(result.text.includes("id: tool-workflow\n      name: './my-workflow.mjs'"))
  // 同包名、自定义 id：用户自己的行
  assert.ok(result.text.includes("id: my-ralph\n      name: '@deepseek-ai/dsh-tool-ralph'"))
  assert.ok(result.text.includes('id: user-custom-tool'))
  assert.ok(result.text.includes('# user comment stays'))
  assert.ok(result.text.includes('id: keep-me'))
  assert.deepEqual(retireCompositionRows(result.text), { text: result.text, changed: false, removed: [] })
  assert.deepEqual(rowsOf(result.text).map((row) => row.id), [
    'keep-me', 'delegation', 'user-custom-tool', 'tool-workflow', 'my-ralph', 'tail',
  ])
})

test('retireCompositionRows handles CRLF copies and leaves the rest of the text alone', () => {
  const crlf = [
    '- id: workflow-ptc',
    "  name: '@deepseek-ai/dsh-workflow-ptc'",
    '  config:',
    '    provider: spawn',
    '',
    '- id: keep',
    "  name: './keep.mjs'",
    '',
  ].join('\r\n')
  const result = retireCompositionRows(crlf)
  assert.equal(result.changed, true)
  assert.deepEqual(result.removed, ['workflow-ptc'])
  assert.ok(!result.text.includes('\r'))
  assert.match(result.text, /^- id: keep$/m)
  assert.equal(retireCompositionRows(result.text).changed, false)
  assert.deepEqual(retireCompositionRows(''), { text: '', changed: false, removed: [] })
  assert.deepEqual(retireCompositionRows(null), { text: '', changed: false, removed: [] })
})

test('installPreset migrates a legacy copy in place, keeps custom rows, and is idempotent', (t) => {
  const home = withTempHome(t, 'purge-redteam-retire-')
  const dir = join(home, '.agent-presets', 'redteam')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'agent.cordis.yml')
  const custom = [
    '# user custom note',
    '- id: user-custom-tool',
    "  name: './user-custom.mjs'",
    '  config:',
    '    keep: true',
    '',
  ].join('\n')
  writeFileSync(file, legacy.replace(/\s*$/, '') + '\n\n' + custom, 'utf8')

  const first = installPreset()
  assert.equal(first.action, 'repaired')
  assert.match(first.repaired, /retired-rows/)
  const migrated = readFileSync(file, 'utf8')
  assert.ok(migrated.includes('# user custom note'))
  assert.ok(migrated.includes('id: user-custom-tool'))
  assert.ok(migrated.includes('keep: true'))
  assert.ok(migrated.includes('id: tool-schedule'))
  assert.equal((migrated.match(/必须用原生/g) || []).length, 1, 'self-heal must not append a duplicate delegation line')
  for (const [id, name] of Object.entries(RETIRED_COMPOSITION_ROWS)) {
    assert.ok(!migrated.includes(`id: ${id}`), `retired id ${id} must be removed from the legacy copy`)
    assert.ok(!migrated.includes(name), `retired package ${name} must be removed from the legacy copy`)
  }
  const rows = rowsOf(migrated)
  assert.ok(rows.some((row) => row.id === 'user-custom-tool' && row.config?.keep === true))
  assert.ok(rows.some((row) => row.id === 'tool-subagent' && row.config?.provider === 'spawn' && row.disabled === false))
  assert.ok(rows.some((row) => row.id === 'tool-subagent-control' && row.disabled === false))

  const snapshot = readFileSync(file, 'utf8')
  const second = installPreset()
  assert.equal(second.action, 'kept')
  assert.equal(readFileSync(file, 'utf8'), snapshot, 'the self-heal must be idempotent')
})

function stubContext() {
  const registered = []
  const registry = {
    async register(definition) { registered.push(definition); return () => {} },
    async list() { return [{ id: 'redteam', broken: null }] },
  }
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    agentPresets: registry,
    get(name) { return name === 'agentPresets' ? registry : undefined },
    effect(fn) { fn() },
    provide() {},
  }
  return { ctx, registered }
}

async function waitForRegistration(stub) {
  for (let i = 0; i < 200 && stub.registered.length === 0; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

test('apply keeps a user-customised copy instead of force-rewriting it for missing workflow-ptc', async (t) => {
  const home = withTempHome(t, 'purge-redteam-apply-')
  const file = join(home, '.agent-presets', 'redteam', 'agent.cordis.yml')
  const first = stubContext()
  apply(first.ctx)
  await waitForRegistration(first)
  const firstMain = first.registered.filter((def) => def.id === 'redteam')
  assert.equal(firstMain.length, 1)
  assert.equal(first.registered.length, 8, '1 个主预设 + 7 个执行角色 worker 预设')
  const installed = readFileSync(file, 'utf8')
  assert.equal((installed.match(/必须用原生/g) || []).length, 1)

  const custom = installed.replace(/\s*$/, '') + '\n\n' + [
    '# user custom note',
    '- id: user-custom-tool',
    "  name: './user-custom.mjs'",
    '  config:',
    '    keep: true',
    '',
  ].join('\n')
  writeFileSync(file, custom, 'utf8')

  const second = stubContext()
  apply(second.ctx)
  await waitForRegistration(second)
  assert.equal(readFileSync(file, 'utf8'), custom, 'apply must not overwrite the user copy')
  const secondMain = second.registered.filter((def) => def.id === 'redteam')
  assert.equal(secondMain.length, 1)
  assert.equal(second.registered.length, 8, '1 个主预设 + 7 个执行角色 worker 预设')
  const rows = flattenRows(secondMain[0].plugins)
  assert.ok(rows.some((row) => row.id === 'user-custom-tool'))
  for (const [id, name] of Object.entries(RETIRED_COMPOSITION_ROWS)) {
    assert.ok(!rows.some((row) => row.id === id || row.name === name), `retired row ${id} must not be declared`)
  }
  assert.ok(rows.some((row) => row.id === 'tool-subagent' && row.config?.provider === 'spawn'))
  assert.ok(rows.some((row) => row.id === 'tool-schedule'))
})
