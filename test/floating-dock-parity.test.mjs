import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import YAML from 'yaml'

const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')

function slice(start, endMarker) {
  const at = client.indexOf(start)
  assert.notEqual(at, -1, start + ' missing')
  const end = client.indexOf(endMarker, at)
  assert.ok(end > at, endMarker + ' missing')
  return client.slice(at, end)
}

test('the floating Purge window keeps its launcher and its chip entry', () => {
  /* 原生主工作区替代的是「整页看」，不该顺手把浮窗摘掉 —— 上游两条入口都在。 */
  assert.match(client, /h\(react\.Fragment, null, h\(AttentionToast\), h\(PurgeLauncher\), h\(PurgeDock\)/)
  const launcher = slice('function PurgeLauncher() {', '\n\t\t/** 首页：模式旁挂')
  assert.match(launcher, /className: "dshp-launch"/)
  assert.match(launcher, /onClick: \(\) => toggleDock\(\)/)
})

test('chips and the launcher open the floating window instead of navigating away', () => {
  const openers = slice('function openPurgeDock(tab) {', '\n\t\tconst DOCK_GEOM_KEY')
  assert.match(openers, /setDock\(\{ open: true, tab: tab === "drill" \? "drill" : "clean", maximized: false, pending: "tab" \}\)/)
  /* openDockClean / requestDrill 必须回到浮窗；再走 showPurgeWorkspace 就等于把浮窗入口又关死。 */
  assert.match(openers, /function openDockClean\(\) \{\s*openPurgeDock\("clean"\);/)
  assert.match(openers, /function requestDrill\(kind\) \{[\s\S]*?openPurgeDock\("drill"\);\s*\}/)
  assert.doesNotMatch(openers, /showPurgeWorkspace\(/)
  assert.match(openers, /if \(dockBus\.open\) setDock\(\{ open: false, maximized: false, pending: "tab" \}\);/)
})

test('both shells can hand the same page to the other window', () => {
  /* 浮窗头部 → 原生主工作区；原生主工作区导航 → 浮窗。 */
  assert.match(client, /onClick: \(\) => showPurgeWorkspace\(st\.tab\) \}, t\("dock\.page"\)\)/)
  assert.match(client, /className: "dshp-workspace-window"[\s\S]{0,160}?onClick: \(\) => openPurgeDock\(page\)/)
  assert.match(client, /\.dshp-workspace \.dshp-workspace-window,/)
})

test('the attention capsule reads our store shape and keeps upstream stage names', () => {
  const source = slice('\t\tfunction attentionStageOf(item) {', '\t\tfunction refreshAttention() {')
  const helpers = new Function(source + '\nreturn { attentionStageOf, attentionItems };')()
  assert.equal(helpers.attentionStageOf({ status: 'waiting' }), 'person/answer')
  assert.equal(helpers.attentionStageOf({ status: 'ready' }), 'person/review')
  assert.equal(helpers.attentionStageOf({ status: 'blocked' }), 'person/blocked')
  assert.equal(helpers.attentionStageOf({ status: 'failed' }), 'person/failed')
  assert.equal(helpers.attentionStageOf({ status: 'progress' }), 'working')
  assert.equal(helpers.attentionStageOf({ stage: 'person/review', status: 'progress' }), 'person/review')
  const [row] = helpers.attentionItems([{ session_id: 'sub-1', status: 'blocked', blocked_reason: '缺凭据', needs: [] }])
  assert.equal(row.stage, 'person/blocked')
  assert.equal(row.reason, '缺凭据')
  assert.equal(row.label, 'sub-1')
})

test('the capsule polls the bridge, ports to body and exposes the fill hook', () => {
  assert.match(client, /api\(sid \? \{ op: "attention", session: sid \} : \{ op: "attention" \}\)/)
  assert.match(client, /attentionState\.timer = window\.setInterval\(refreshAttention, ATTENTION_POLL_MS\)/)
  assert.match(client, /window\.__dshPurgeAttentionGo = handleAttention/)
  assert.match(client, /className: "dshp-root dshp-attn-portal"/)
  assert.match(client, /\.dshp-attn-capsule\.is-quiet/)
  /* 提醒只填输入框，不替人发送。 */
  const fill = slice('function fillAttentionPrompt(text) {', '\n\t\tfunction openAttention() {')
  assert.match(fill, /input\.setDraft\(text\)/)
  assert.doesNotMatch(fill, /submit\(/)
})

test('both dictionaries carry the floating window and capsule labels', () => {
  for (const key of ['attn.toast.title', 'attn.toast.go', 'attn.toast.later', 'attn.toast.restore', 'dock.window', 'dock.page']) {
    const hits = client.split('"' + key + '":').length - 1
    assert.equal(hits, 2, key + ' should exist in zh and en')
  }
})

test('the bundle patch inserts the plugin body so the parts list matches upstream', () => {
  const doc = YAML.parse(patch.replace(/!!js .*/g, 'null'))
  const rows = doc.filter(entry => entry.insert).flatMap(entry => entry.insert.map(row => row.id))
  assert.deepEqual(rows, ['dsh-purge', 'dsh-purge-redteam', 'dsh-purge-redteam-store', 'dsh-purge-redteam-ui'])
  const body = doc.filter(entry => entry.insert).flatMap(entry => entry.insert).find(row => row.id === 'dsh-purge')
  assert.deepEqual(body.inject, ['systemPrompt', 'tools'])
  assert.equal(body.config.enabled, true)
})

test('hosts without a native main panel get the panel opened for them', () => {
  /* DSH Go 的「聊天页浮层」和没装 UI 的老宿主都没有 main 槽位与左侧栏：
     浮层里既没有芯片也没有启动器可点，不主动铺开就是一块空白。 */
  const source = slice('\t\tlet purgeHasNativePanel = false;', '\t\tfunction showPurgeWorkspace(page) {')
  const make = (ctx) => new Function('ctx', 'console', 'let purgeWorkspaceCtx = ctx;\n' + source + '\nreturn hostHasNativePanel;')(ctx, console)
  assert.equal(make({ get: () => ({ selectPanel() {} }) })(), true)
  assert.equal(make({ layout: { selectPanel() {} } })(), true)
  assert.equal(make({ get: () => null })(), false)
  assert.equal(make({ get: () => ({}) })(), false)
  assert.equal(make({})(), false)
  assert.equal(make(null)(), false)

  assert.match(client, /purgeWorkspaceCtx = ctx;\n\t\t\tpurgeHasNativePanel = hostHasNativePanel\(\);/)
  assert.match(client, /if \(!purgeHasNativePanel\) \{\s*try \{ setDock\(\{ open: true, maximized: true, tab: "clean" \}\); \} catch \{ \/\* ignore \*\/ \}/)
})

test('the floating layer keeps no dead controls: no full-page, close or maximize', () => {
  const head = slice('className: "dshp-dock-head"', 'className: "dshp-dock-tabs"')
  assert.match(head, /purgeHasNativePanel \? h\("button", \{ type: "button", title: "在原生主工作区里打开同一页"/)
  assert.match(head, /purgeHasNativePanel \? h\("button", \{ type: "button", title: "在当前窗口最大化或还原"/)
  assert.match(head, /purgeHasNativePanel \? h\("button", \{ type: "button", onClick: \(\) => setDock\(\{ open: false/)
})

test('a host without the native workspace slots still mounts the floating layer', () => {
  /* 注册 main / sidebar.panellist 抛错时不能连累后面的 shell.overlay —— 否则
     DSH Go 的浮层里连 dock 都不会挂载，表现就是一块空白。 */
  assert.match(client, /try \{\n\t\t\t\tctx\.slots\.inject\("main", \(\) => ctx\.slots\.register\(\{/)
  assert.match(client, /catch \(error\) \{\n\t\t\t\ttry \{ console\.warn\("\[dsh-purge\] native workspace slots skipped:", error\); \} catch \{ \/\* ignore \*\/ \}\n\t\t\t\}/)
  const overlay = client.indexOf('ctx.slots.inject("shell.overlay"')
  const guard = client.indexOf('native workspace slots skipped')
  assert.ok(overlay > 0 && guard > 0 && overlay < guard, 'shell.overlay 必须最先注册，不能被可选服务挡住')
})

test('顶部入口芯片采用上游 3.0.0 的 NativeChipMount（hero/tab 共用 portal 注入）', () => {
  /* 与上游 3.0.0 对齐：hero 与 tab 共用 NativeChipMount；tab 芯片插到最后一个官方页签之后，
     由 MutationObserver + 2s 轮询持续校正；按钮是中性胶囊样式（32px、currentColor 22% 边框）。 */
  assert.ok(client.includes('function NativeChipMount(props) {'))
  assert.ok(client.includes('return h(NativeChipMount, { kind: "hero" });'))
  assert.ok(client.includes('return h(NativeChipMount, { kind: "tab" });'))
  assert.ok(client.includes('placeInConversationRow(el)'))
  assert.ok(client.includes('rd.createPortal(btn, host)'))
  assert.ok(!client.includes('data-dsh-purge-tab-host'))
  assert.ok(client.includes('.dshp-hero-chip-btn,.dshp-tab-btn{appearance:none;display:inline-flex;align-items:center;height:32px;padding:0 14px;border:1px solid color-mix(in srgb,currentColor 22%,transparent)'))
})

test('the overlay still mounts when locale, effect and inject are missing or throwing', () => {
  /* 实测踩过：侧栏「Purge 作战台」在（说明 apply 跑到了 sidebar.panellist），
     但页签排里始终没有 dsh-purge —— 因为后面的 ctx.locale / ctx.effect 抛错，
     apply 在注册 shell.overlay 之前就断了。入口必须最先注册、每一步都要能失败。 */
  const registrations = []
  const sandbox = {
    window: { __ModuleLoader__: { load: (entry) => registrations.push(entry) } },
    document: { head: { append() {} }, body: { appendChild() {}, append() {} }, documentElement: {}, createElement: () => ({ style: {}, setAttribute() {}, append() {}, remove() {}, querySelector: () => null }), querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, activeElement: null },
    navigator: { userAgent: 'test' },
    location: { origin: 'http://x', href: 'http://x', hostname: 'x', port: '' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    MutationObserver: class { observe() {} disconnect() {} },
    Event: class {}, CustomEvent: class {},
    URL, URLSearchParams, AbortController,
    fetch: async () => ({ ok: true, json: async () => ({ ok: true }) }),
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(client, sandbox)
  const registration = registrations.find((entry) => entry.id === 'dsh-purge')
  assert.ok(registration, 'the main client factory should register')

  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect() {}, useLayoutEffect() {}, useCallback: (fn) => fn,
    useRef: (value) => ({ current: value }), Component: class { constructor(props) { this.props = props } },
    Fragment: Symbol('Fragment'),
  }
  const module = registration.factory((name) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node) => node }
    if (name === 'dsh-purge-prompt-enhance-client') return { enhanceReducer: (state) => state, requestEnhance: async () => ({}) }
    throw new Error('unexpected require ' + name)
  })

  const calls = []
  const hostile = {
    slots: {
      inject: (name, callback) => {
        calls.push(name)
        if (name !== 'shell.overlay') throw new Error('slot ' + name + ' unavailable')
        callback()
      },
      register: (options) => options,
    },
    /* 故意不给 locale / effect / inject / get */
  }
  module.apply(hostile)
  assert.ok(calls.includes('shell.overlay'), 'shell.overlay must be registered: ' + calls.join(','))
  assert.equal(calls[0], 'shell.overlay', 'the overlay must be registered first: ' + calls.join(','))
})

test('PurgeDock renders without the removed authorization gate', () => {
  /* 实机报错：ReferenceError: authNode is not defined at PurgeDock
     → 整个 shell.overlay 槽位崩掉，芯片/启动器/浮窗/胶囊一个都挂不上。
     授权门在 df6a093d 删掉后，渲染路径里还留着两个指向它的自由变量。 */
  const start = client.indexOf('function PurgeDock() {')
  assert.ok(start > 0, 'PurgeDock 应在打包产物里')
  const end = client.indexOf('function isAutoPushedFlexChild(', start)
  assert.ok(end > start, 'PurgeDock 边界')
  const body = client.slice(start, end)
  assert.doesNotMatch(body, /authNode/, 'PurgeDock 不得引用已删除的 authNode')
  assert.doesNotMatch(body, /authPortal/, 'PurgeDock 不得引用已删除的 authPortal')
  assert.doesNotMatch(body, /AuthGate|readDrillAuth|writeDrillAuth|syncDrillGrant/, '授权门已整体移除')
  assert.match(body, /return portal \|\| panel;/, 'PurgeDock 只返回自己的面板')
})
