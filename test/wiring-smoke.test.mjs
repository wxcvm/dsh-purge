import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

/**
 * 接通冒烟：确认两个半侧不是"文件存在但没人用"。
 * · host 入口可 import，导出 name/apply；
 * · 浏览器 bundle 能注册并执行 factory，导出 apply/inject；
 * · 嵌入的共享主题块能实例化并持久化选择；
 * · 两个 CSS 皮肤块都含共享设计令牌。
 */
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

const fakeDocument = {
  documentElement: { style: {}, setAttribute() {}, getAttribute: () => null, hasAttribute: () => false },
  body: { style: {}, setAttribute() {}, getAttribute: () => null, hasAttribute: () => false },
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
  head: { appendChild() {} },
  addEventListener() {},
  removeEventListener() {},
}
const baseGlobals = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
  URL, TextEncoder, TextDecoder,
  Blob: class {},
  Event: class { constructor(type) { this.type = type } },
  EventTarget: class { addEventListener() {} removeEventListener() {} dispatchEvent() { return true } },
  MutationObserver: class { observe() {} disconnect() {} },
  getComputedStyle: () => ({ colorScheme: 'light', getPropertyValue: () => 'light' }),
  fetch: () => Promise.reject(new Error('offline')),
}

function makeWindow(storage) {
  return {
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: fakeDocument,
  }
}

function fakeReact() {
  return {
    createElement: (...args) => ({ args }),
    Fragment: 'Fragment',
    Component: class {},
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {}, useLayoutEffect: () => {}, useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }), useCallback: (fn) => fn,
    useReducer: (reducer, initial) => [initial, () => {}], useContext: () => ({}),
    createContext: (value) => ({ Provider: null, Consumer: null, value }),
    forwardRef: (fn) => fn, memo: (fn) => fn,
  }
}

test('host entry imports and exposes the plugin surface', async () => {
  const host = await import('../lib/index.js')
  assert.equal(typeof host.name, 'string')
  assert.equal(typeof host.apply, 'function')
  assert.equal(host.name, 'dsh-purge')
})

test('browser bundle registers and its factory returns apply/inject', () => {
  const context = vm.createContext({ ...baseGlobals, window: makeWindow(new Map()), document: fakeDocument })
  let registered = null
  context.window.__ModuleLoader__ = { load: (spec) => { registered = spec } }
  vm.runInContext(source, context, { filename: 'client.js' })
  assert.equal(registered?.id, 'dsh-purge')
  assert.equal(typeof registered.factory, 'function')
  const react = fakeReact()
  const requireStub = (id) => {
    if (id === 'react') return react
    if (id === 'dsh-purge-prompt-enhance-client') {
      return { enhanceReducer: (state) => state, requestEnhance: async () => null }
    }
    return new Proxy({}, { get: () => () => ({}) })
  }
  const exported = registered.factory(requireStub)
  assert.ok(exported && typeof exported.apply === 'function')
  assert.ok(Array.isArray(exported.inject))
})

test('embedded shared theme module instantiates and persists a selection', () => {
  const begin = '/* __DSH_PURGE_THEME_BEGIN__ */'
  const end = '/* __DSH_PURGE_THEME_END__ */'
  const startAt = source.indexOf(begin)
  const endAt = source.indexOf(end)
  assert.ok(startAt >= 0 && endAt > startAt, 'theme markers must be embedded')
  const block = source.slice(startAt + begin.length, endAt).replace(/\nexport\s*\{[^}]+\};?\s*$/m, '')
  const storage = new Map()
  const win = makeWindow(storage)
  win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
  const context = vm.createContext({ ...baseGlobals, window: win, document: fakeDocument })
  vm.runInContext(block + '\n;globalThis.__theme = createProductTheme();', context)
  const theme = context.__theme
  assert.equal(theme.key, 'dsh-purge-safe-ui-theme')
  assert.equal(theme.mode(), 'system')
  theme.set('dusk')
  assert.equal(theme.mode(), 'dusk')
  assert.equal(storage.get('dsh-purge-safe-ui-theme'), 'dusk')
})

test('both product skins are embedded with shared design tokens', () => {
  for (const marker of ['DSH_PRODUCT_SHELL', 'DSH_PRODUCT_SKIN']) {
    const startAt = source.indexOf(`/* __${marker}_BEGIN__ */`)
    const endAt = source.indexOf(`/* __${marker}_END__ */`)
    assert.ok(startAt >= 0 && endAt > startAt, marker + ' markers must exist')
    const css = source.slice(startAt, endAt)
    assert.ok(css.includes('--ui-canvas:'), marker + ' must carry the shared palette')
    assert.ok(css.length > 20000, marker + ' must not be an empty shell')
  }
})
