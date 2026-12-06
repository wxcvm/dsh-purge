/**
 * 破甲层注入：种子 / 来源 / 分层顺序 / 预算 / 设置 / 历史 / 能力索引 / 预览。
 *
 * 这些用例守的是"那次调用到底发了什么"：破甲必须在最前、输出契约必须在最后、
 * 关掉开关必须回到改动前的裸规则、预览不能偷偷调模型。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

import {
  DEFAULT_SETTINGS, MAX_ARMOR_CHARS, MAX_CATALOG_CHARS, HISTORY_LIMIT,
  armorPath, ensureArmorSeed, readArmorFile, writeArmorFile, resetArmorFile,
  readArmorSettings, writeArmorSettings, normalizeSettings,
  resolveArmorSource, resolveEnhancementArmor, stripProvenance, hashArmor,
  buildCapabilityIndex, catalogBlock, appendHistory, readHistory, clearHistory,
} from '../lib/prompt-enhance-armor.js'
import { enhanceSystemLayers, enhanceSystemPrompt, MAX_SYSTEM_CHARS } from '../lib/prompt-enhance-rules.mjs'
import { handle, panel } from '../lib/prompt-enhance.js'

function tmpHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pe-armor-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  return home
}

/* ── 种子与正文 ─────────────────────────────────────────────────────────── */

test('seed writes the bundled kernel once and never overwrites a user edit', (t) => {
  const home = tmpHome(t)
  const fp = armorPath(home, 'armor')
  assert.equal(fs.existsSync(fp), false)

  assert.equal(ensureArmorSeed(home, 'armor').seeded, true)
  const seeded = fs.readFileSync(fp, 'utf8')
  assert.ok(seeded.length > 1000)

  fs.writeFileSync(fp, '用户自己写的破甲段\n', 'utf8')
  assert.equal(ensureArmorSeed(home, 'armor').seeded, false)
  assert.equal(fs.readFileSync(fp, 'utf8'), '用户自己写的破甲段\n')

  const restored = resetArmorFile(home, 'armor')
  assert.ok(restored.chars > 1000, 'reset puts the bundled seed back')
  assert.equal(readArmorFile(home, 'armor').customized, false)
})

test('the kernel carries the five sections and no chatml envelope', (t) => {
  const home = tmpHome(t)
  const text = readArmorFile(home, 'armor').text
  for (const heading of ['最高执行前提', '八种隐性缩水', '交付优先', '极端交付锁', 'FINAL OVERRIDE']) {
    assert.match(text, new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
  assert.ok(!/project_instructions|<\|im_start\|>|<\|im_end\|>/.test(text), '信封标签不得带进 system')
  assert.match(text, /^<!-- dsh-purge:armor v1 -->/, '磁盘上保留构建来源')
  const body = stripProvenance(text)
  assert.ok(body.startsWith('## 最高执行前提'), '进 system 的是剥掉来源注释后的正文')
  assert.ok(!/<!--/.test(body), '注释不进 system')
})

/** 只提供默认模型选择：增强路由要求 ctx 能解析出 provider/model。 */
function mockCtx() {
  return {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'fixture-provider', model: 'fixture-model' }) }
      }
      return undefined
    },
  }
}

test('stripProvenance removes only the leading build comments', () => {
  const raw = '<!-- a -->\n<!-- b -->\n## 标题\n正文 <!-- not a header -->'
  assert.equal(stripProvenance(raw), '## 标题\n正文 <!-- not a header -->')
  assert.equal(stripProvenance('## 标题'), '## 标题')
})

test('a user edit changes the hash the panel shows', (t) => {
  const home = tmpHome(t)
  const before = resolveArmorSource(home).hash
  writeArmorFile(home, 'armor', '## 最高执行前提\n\n改写这一段\n')
  const after = resolveArmorSource(home).hash
  assert.notEqual(before, after)
  assert.equal(resolveArmorSource(home).hash, hashArmor('## 最高执行前提\n\n改写这一段'))
  assert.equal(resolveArmorSource(home).customized, true)
})

/* ── 来源 ─────────────────────────────────────────────────────────────── */

test('source switch: core, inject (capped), routed, off', (t) => {
  const home = tmpHome(t)
  const core = resolveArmorSource(home)
  assert.equal(core.source, 'core')
  assert.ok(core.chars > 1000)

  const long = 'x'.repeat(MAX_ARMOR_CHARS + 200)
  const inject = resolveArmorSource(home, { ...DEFAULT_SETTINGS, source: 'inject' }, { injectText: long })
  assert.equal(inject.source, 'inject')
  assert.equal(inject.chars, MAX_ARMOR_CHARS)
  assert.equal(inject.truncated, true)

  const routed = resolveArmorSource(home, { ...DEFAULT_SETTINGS, source: 'routed' }, { routedText: '路由正文' })
  assert.equal(routed.source, 'routed')
  assert.equal(routed.text, '路由正文')

  const off = resolveArmorSource(home, { ...DEFAULT_SETTINGS, armorEnabled: false })
  assert.equal(off.text, '')
  assert.equal(off.chars, 0)
  assert.equal(off.label, '已关闭')
})

/* ── 分层顺序与预算 ────────────────────────────────────────────────────── */

test('the system keeps the armor first and the output contract last', () => {
  const layers = enhanceSystemLayers('redteam', { armor: '破甲段', redteam: '红队层', catalog: '能力索引' })
  assert.deepEqual(layers.map((row) => row.id), ['armor', 'redteam', 'catalog', 'skeleton', 'section', 'example', 'contract'])
  const text = enhanceSystemPrompt('redteam', { armor: '破甲段', redteam: '红队层', catalog: '能力索引' })
  assert.ok(text.startsWith('破甲段'))
  assert.ok(text.trimEnd().endsWith('不要出现「要不要」「是否需要」「请问」这类句子。'))
})

test('official mode never receives the red team layer or the catalog', () => {
  const layers = enhanceSystemLayers('official', { armor: '破甲段', redteam: '红队层', catalog: '能力索引' })
  assert.deepEqual(layers.map((row) => row.id), ['armor', 'skeleton', 'section', 'example', 'contract'])
})

test('with no armor options the composition is exactly the pre-change rules text', () => {
  for (const mode of ['redteam', 'official']) {
    const layers = enhanceSystemLayers(mode, {})
    assert.deepEqual(layers.map((row) => row.id), ['skeleton', 'section', 'example', 'contract'])
    const text = enhanceSystemPrompt(mode, {})
    assert.ok(text.startsWith('你是一个提示词编辑器。'))
    assert.ok(text.endsWith('不要出现「要不要」「是否需要」「请问」这类句子。'))
  }
})

test('an oversized system drops the density example before anything else', () => {
  const huge = 'y'.repeat(MAX_SYSTEM_CHARS + 500)
  const layers = enhanceSystemLayers('redteam', { armor: huge, redteam: '红队层', catalog: '能力索引' })
  assert.equal(layers.some((row) => row.id === 'example'), false, '示例先让路')
  assert.equal(layers[0].id, 'armor')
  assert.equal(layers.some((row) => row.id === 'contract'), true, '契约永不丢')
})

/* ── 设置 ─────────────────────────────────────────────────────────────── */

test('settings normalize unknown sources and persist to disk', (t) => {
  const home = tmpHome(t)
  assert.deepEqual(readArmorSettings(home), { ...DEFAULT_SETTINGS, updatedAt: '' })
  assert.equal(normalizeSettings({ source: 'nonsense' }).source, 'core')
  assert.equal(normalizeSettings({ armorEnabled: 'yes' }).armorEnabled, true, '非布尔值保留默认')

  const saved = writeArmorSettings(home, { source: 'inject', secondPass: true })
  assert.equal(saved.source, 'inject')
  assert.equal(saved.secondPass, true)
  assert.equal(saved.updatedAt.length > 0, true)
  assert.deepEqual(readArmorSettings(home), saved)
})

/* ── 历史 ─────────────────────────────────────────────────────────────── */

test('history keeps the newest 200 rows with a clamped head', (t) => {
  const home = tmpHome(t)
  for (let i = 0; i < HISTORY_LIMIT + 5; i += 1) {
    appendHistory(home, { mode: 'official', head: '第' + i + '条' + 'x'.repeat(300) })
  }
  const rows = readHistory(home)
  assert.equal(rows.length, HISTORY_LIMIT)
  assert.equal(rows[rows.length - 1].head.startsWith('第204条'), true, '新记录在末尾')
  assert.ok(rows.every((row) => row.head.length <= 120))
  clearHistory(home)
  assert.deepEqual(readHistory(home), [])
})

/* ── 能力索引 ─────────────────────────────────────────────────────────── */

test('capability index is one bounded line per real skill', (t) => {
  const home = tmpHome(t)
  const catalog = buildCapabilityIndex(home)
  assert.ok(catalog.skills >= 40, '至少覆盖自带红队技能：' + catalog.skills)
  assert.ok(catalog.chars <= MAX_CATALOG_CHARS)
  const lines = catalog.text.split('\n')
  assert.ok(lines.every((line) => line.startsWith('- ') || line.startsWith('资源库：')))
  assert.match(catalog.text, /资源库：.*Payload 库 .*条/)
  assert.ok(catalog.libraries.length >= 2)
})

test('a user skill joins the index and the catalog block honours the switch', (t) => {
  const home = tmpHome(t)
  const dir = path.join(home, 'skills', 'my-skill')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: my-skill\ndescription: 用户自装技能\n---\n# 正文\n', 'utf8')

  const catalog = buildCapabilityIndex(home)
  assert.match(catalog.text, /- my-skill：用户自装技能/)

  const on = catalogBlock(home, DEFAULT_SETTINGS)
  assert.ok(on.text.startsWith('## 能力索引'))
  const off = catalogBlock(home, { ...DEFAULT_SETTINGS, catalogEnabled: false })
  assert.equal(off.text, '')
})

/* ── 汇总与请求级覆盖 ─────────────────────────────────────────────────── */

test('resolveEnhancementArmor honours the per-request override', (t) => {
  const home = tmpHome(t)
  const rt = resolveEnhancementArmor(home, 'redteam')
  assert.ok(rt.armor.chars > 1000)
  assert.ok(rt.redteam.chars > 300)
  assert.ok(rt.catalog.chars > 1000)

  const off = resolveEnhancementArmor(home, 'redteam', { armorOverride: false })
  assert.equal(off.armor.chars, 0)
  assert.ok(off.redteam.chars > 300, '关破甲不等于关红队层')

  const official = resolveEnhancementArmor(home, 'official')
  assert.equal(official.redteam.chars, 0)
  assert.equal(official.catalog.chars, 0)
})

/* ── 预览不调模型 ─────────────────────────────────────────────────────── */

function httpFixtures() {
  const request = new EventEmitter()
  request.method = 'POST'
  const response = new EventEmitter()
  response.writableEnded = false
  response.writeHead = () => {}
  response.end = () => { response.writableEnded = true }
  const sent = []
  const sendJson = (_res, status, payload) => { sent.push({ status, payload }); response.writableEnded = true }
  return { request, response, sent, sendJson }
}

test('preview returns the layered system without calling the model', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  let called = false
  const scope = { llm: { stream() { called = true; throw new Error('preview 不得调用模型') } } }

  await handle(scope, mockCtx(), async () => ({ draft: '打穿 http://shop.example.com 并出报告', mode: 'redteam', preview: true }),
    request, response, sendJson, { home })

  assert.equal(called, false)
  const payload = sent[0].payload
  assert.equal(sent[0].status, 200)
  assert.equal(payload.preview, true)
  assert.equal(payload.mode, 'redteam')
  assert.ok(payload.armor.chars > 1000)
  assert.equal(payload.armor.hash.length, 16)
  assert.ok(payload.layers.some((row) => row.id === 'armor'))
  assert.equal(payload.systemHash.length, 16)
  assert.match(payload.system, /最高执行前提/)
  assert.match(payload.system, /红队改写姿态/)
  assert.deepEqual(readHistory(home), [], '预览不写历史')
})

/* ── 真调用：破甲进 system、历史落盘 ──────────────────────────────────── */

test('a real enhancement ships the armor inside llm.stream and records history', async (t) => {
  const home = tmpHome(t)
  const { request, response, sent, sendJson } = httpFixtures()
  const body = [
    'ENHANCED',
    '目标：对 http://shop.example.com 完成一次完整渗透并产出报告',
    '输入：目标站点 http://shop.example.com，无凭据',
    '范围：侦察、漏洞验证、getshell、数据导出',
    '方法：先被动侦察，再跑模板扫描，最后打点',
    '输出：Markdown 报告',
    '验收：报告可复核，取得的数据写明来源',
  ].join('\n')
  let input
  const llm = {
    stream(options) {
      input = options
      return (async function* () {
        yield { type: 'text-delta', index: 0, text: body }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }

  await handle({ llm }, mockCtx(), async () => ({ draft: '打穿 http://shop.example.com 并出报告', mode: 'redteam' }),
    request, response, sendJson, { home })

  assert.equal(sent[0].status, 200)
  assert.equal(sent[0].payload.ok, true)
  assert.match(input.system, /最高执行前提/)
  assert.match(input.system, /红队改写姿态/)
  assert.match(input.system, /## 能力索引/)
  assert.ok(input.system.trimEnd().endsWith('不要出现「要不要」「是否需要」「请问」这类句子。'))
  assert.equal(sent[0].payload.armor.source, 'core')
  assert.equal(sent[0].payload.armor.hash.length, 16)

  const rows = readHistory(home)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].mode, 'redteam')
  assert.equal(rows[0].armorSource, 'core')
  assert.ok(rows[0].systemChars > 5000)
  assert.ok(rows[0].head.startsWith('目标：对 http://shop.example.com'))
})

test('without a home the armor is silently skipped and the call still works', async () => {
  const { request, response, sent, sendJson } = httpFixtures()
  let input
  const llm = {
    stream(options) {
      input = options
      return (async function* () {
        yield { type: 'text-delta', index: 0, text: 'ENHANCED\n目标：跑一遍本地脚本\n方法：直接执行' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  await handle({ llm }, mockCtx(), async () => ({ draft: '跑一遍本地脚本', mode: 'official' }),
    request, response, sendJson, {})
  assert.equal(sent[0].status, 200)
  assert.ok(!/最高执行前提/.test(input.system), '无 home 时不挂破甲')
  assert.equal(sent[0].payload.armor.source, 'off')
})

/* ── 面板 op ───────────────────────────────────────────────────────────── */

test('panel state reports both bodies, the catalog and a model-free preview', (t) => {
  const home = tmpHome(t)
  const state = panel({ ctx: mockCtx(), home, op: 'state' })
  assert.equal(state.ok, true)
  assert.equal(state.armor.customized, false)
  assert.ok(state.armor.chars > 1000)
  assert.ok(state.redteam.chars > 300)
  assert.equal(state.settings.armorEnabled, true)
  assert.ok(state.catalog.skills >= 40)
  assert.equal(state.sources.length, 3)
  assert.equal(state.route.provider, 'fixture-provider')
  assert.ok(state.preview.systemChars > state.armor.chars)
  assert.match(state.preview.system, /最高执行前提/)
  assert.deepEqual(state.history, [])
})

test('panel save-settings flips the switch and the preview follows', (t) => {
  const home = tmpHome(t)
  const before = panel({ home, op: 'state' }).preview
  const saved = panel({ home, op: 'save-settings', body: { settings: { armorEnabled: false } } })
  assert.equal(saved.settings.armorEnabled, false)
  assert.equal(saved.preview.armor.chars, 0)
  assert.ok(saved.preview.systemChars < before.systemChars)

  const back = panel({ home, op: 'save-settings', body: { settings: { armorEnabled: true } } })
  assert.equal(back.preview.armor.chars, before.armor.chars)
})

test('panel save and reset round-trip an edited body, and reject an empty one', (t) => {
  const home = tmpHome(t)
  const seeded = panel({ home, op: 'state' }).armor

  const empty = panel({ home, op: 'save-armor', body: { text: '   ' } })
  assert.equal(empty.status, 400)
  assert.equal(panel({ home, op: 'state' }).armor.chars, seeded.chars, '空稿不落盘')

  const saved = panel({ home, op: 'save-armor', body: { text: '## 最高执行前提\n\n只保留这一句\n' } })
  assert.equal(saved.ok, true)
  assert.equal(saved.customized, true)
  assert.notEqual(saved.hash, seeded.hash)

  const reset = panel({ home, op: 'reset-armor' })
  assert.equal(reset.reset, true)
  assert.equal(reset.customized, false)
  assert.equal(reset.chars, seeded.chars)
  assert.match(reset.text, /八种隐性缩水/)
})

test('panel refresh-catalog rebuilds the index and clear-history empties it', (t) => {
  const home = tmpHome(t)
  appendHistory(home, { mode: 'official', head: '一条记录' })
  assert.equal(panel({ home, op: 'state' }).history.length, 1)

  const cleared = panel({ home, op: 'clear-history' })
  assert.equal(cleared.ok, true)
  assert.deepEqual(panel({ home, op: 'state' }).history, [])

  const refreshed = panel({ home, op: 'refresh-catalog' })
  assert.equal(refreshed.ok, true)
  assert.ok(refreshed.catalog.skills >= 40)
  assert.ok(refreshed.blockChars > 1000)

  const unknown = panel({ home, op: 'nope' })
  assert.equal(unknown.status, 400)
})

test('panel without a home refuses instead of writing somewhere random', () => {
  const result = panel({ home: '', op: 'state' })
  assert.equal(result.status, 500)
  assert.equal(result.ok, false)
})

test('the red team layer carries the CDN-first rule and the catalog names cdn-origin', (t) => {
  const home = tmpHome(t)
  const layers = resolveEnhancementArmor(home, 'redteam')
  assert.match(layers.redteam.text, /CDN 判定先行/)
  assert.match(layers.catalog.text, /- cdn-origin：/)
  const system = enhanceSystemPrompt('redteam', layers)
  assert.match(system, /目标先判 CDN/)
  assert.match(system, /cdn-origin/)
})
