import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const start = client.indexOf('function SettingsRoot(')
const end = client.indexOf('const REWIND_CSS', start)
assert.ok(start >= 0 && end > start)

// Exercise the shipped navigation and layout effect without starting a host
// or mounting any of the content panes and their host requests.
function workspace() {
  let stateIndex, refIndex, tree
  let layoutIndex, pendingLayout = [], attached = []
  const layoutDeps = [], scroller = { scrollTop: 0 }
  const state = [], refs = [], focused = []
  const scope = {
    h(tag, props, ...children) { return { tag, props: props ?? {}, children: children.flat() } },
    useState(initial) {
      const index = stateIndex++
      if (index >= state.length) state[index] = typeof initial === 'function' ? initial() : initial
      return [state[index], (next) => { state[index] = next }]
    },
    useRef(initial) { return refs[refIndex++] ??= { current: initial } },
    useEffect() {},
    useLayoutEffect(effect, deps) {
      const index = layoutIndex++
      if (!layoutDeps[index] || deps.some((dep, i) => !Object.is(dep, layoutDeps[index][i]))) {
        pendingLayout.push(effect)
        layoutDeps[index] = deps
      }
    },
    readTheme: () => 'dusk',
    PURGE_CSS: '',
    PurgifySection: Symbol('PurgifySection'),
    PromptProfilesSection: Symbol('PromptProfilesSection'),
    PromptEnhanceSection: Symbol('PromptEnhanceSection'),
    RulesSection: Symbol('RulesSection'),
    SkillsSection: Symbol('SkillsSection'),
    RuntimeObservationsSection: Symbol('RuntimeObservationsSection'),
    HttpStatusObservationPanel: Symbol('HttpStatusObservationPanel'),
  }
  const SettingsRoot = new Function(...Object.keys(scope),
    'let translate;\n' + client.slice(start, end) + '\nreturn SettingsRoot;')(...Object.values(scope))
  function nodes(node = tree) {
    return typeof node === 'object' && node
      ? [node, ...node.children.flatMap(child => nodes(child || false))] : []
  }
  function render() {
    stateIndex = refIndex = layoutIndex = 0
    pendingLayout = []
    tree = SettingsRoot({ workspace: true })
    for (const ref of attached) ref.current = null
    attached = []
    for (const node of nodes()) {
      if (node.props.ref) {
        attached.push(node.props.ref)
        node.props.ref.current = node.props.className === 'dshp-clean-content' ? scroller
          : { focus() { focused.push({ tag: node.tag, label: node.children[0] }) } }
      }
    }
    pendingLayout.forEach(effect => effect())
  }
  render()
  return {
    render, focused, scroller,
    button: label => nodes().find(node => node.tag === 'button' && node.children[0] === label),
    page: (id) => nodes().find(node => node.tag === scope[id]),
    visiblePane: (id) => nodes().some(node => node.props.className === 'dshp-clean-pane' && !node.props.hidden && node.children.some(child => child?.tag === scope[id])),
    sidebar: () => nodes().filter(node => node.props.className === 'dshp-clean-nav-item'),
  }
}

test('clean workspace keeps keyboard focus on a visible destination after a content shortcut', () => {
  const root = workspace()
  assert.deepEqual(root.focused, [], 'first render must not steal focus')
  root.page('PurgifySection').props.onNavigate('runtime')
  root.render()
  assert.deepEqual(root.focused.pop(), { tag: 'h2', label: '诊断中心' })
  root.page('RuntimeObservationsSection').props.onNavigate('diagnostics')
  root.render()
  assert.deepEqual(root.focused.pop(), { tag: 'button', label: '宿主与故障' })
  assert.equal(root.button('宿主与故障').props['aria-pressed'], true)
  assert.equal(root.page('RuntimeObservationsSection').props.active, false)

  root.button('Provider 与运行记录').props.onClick()
  root.render()
  assert.deepEqual(root.focused, [], 'a visible toggle keeps its normal button focus')
  root.scroller.scrollTop = 650
  root.button('HTTP 响应观察').props.onClick()
  root.render()
  assert.equal(root.scroller.scrollTop, 0, 'switching from a long log starts the new pane at its heading')
  assert.equal(root.page('HttpStatusObservationPanel').props.active, true)
  assert.equal(root.page('RuntimeObservationsSection').props.active, false)
  root.page('HttpStatusObservationPanel').props.onNavigate('runtime')
  root.render()
  assert.deepEqual(root.focused.pop(), { tag: 'button', label: 'Provider 与运行记录' })
  root.sidebar()[1].props.onClick()
  root.render()
  assert.deepEqual(root.focused.pop(), { tag: 'h2', label: '提示词管理' })
  root.page('PromptProfilesSection').props.onRedteam()
  root.render()
  assert.equal(root.button('收起红队专用提示词').props['aria-expanded'], true)
  assert.deepEqual(root.focused.pop(), { tag: 'button', label: '收起红队专用提示词' })
  root.render()
  assert.deepEqual(root.focused, [], 'ordinary re-render does not steal focus')
})

test('sidebar arrow keys and Home/End move focus without activating a page', () => {
  const root = workspace()
  const sidebar = root.sidebar()
  const moves = []
  const nodes = sidebar.map((button, i) => ({ focus: () => moves.push(i) }))
  for (const node of nodes) node.parentElement = { querySelectorAll: () => nodes }
  function key(index, key, options = {}) {
    let prevented = false
    sidebar[index].props.onKeyDown({ key, currentTarget: nodes[index], ...options,
      preventDefault: () => { prevented = true } })
    return prevented
  }
  assert.equal(key(0, 'ArrowUp'), true)
  assert.equal(key(7, 'ArrowRight'), true)
  assert.equal(key(1, 'End'), true)
  assert.equal(key(4, 'Home'), true)
  assert.equal(key(0, 'ArrowDown'), true)
  assert.equal(key(1, 'ArrowLeft'), true)
  assert.equal(key(4, 'ArrowDown', { altKey: true }), false)
  assert.equal(key(3, 'Enter'), false)
  assert.deepEqual(moves, [7, 0, 7, 0, 1, 0])
  root.render()
  assert.equal(root.sidebar()[0].props['aria-current'], 'page')
  assert.deepEqual(root.focused, [], 'page is not activated by focus movements')
  root.sidebar()[6].props.onClick()
  root.render()
  assert.deepEqual(root.focused, [{ tag: 'h2', label: '诊断中心' }])
})


test('clean navigation groups pages by owner and removes the duplicate skill page', () => {
  const root = workspace()
  const sidebar = root.sidebar()
  assert.deepEqual(sidebar.map(node => node.children[0].children[0]), [
    '概览', '提示词管理', '增强引擎', '规则集', '补丁管理', '版本与恢复', '诊断中心', '自己的服务器',
  ])
  assert.equal(sidebar.some(node => node.children[0].children[0] === 'Skill'), false, '技能库只在作战台维护')
  root.sidebar()[7].props.onClick()
  root.render()
  assert.equal(root.sidebar()[7].props['aria-current'], 'page')
  assert.deepEqual(root.focused.pop(), { tag: 'h2', label: '自己的服务器' })
  assert.equal(root.page('PurgifySection').props.section, 'servers')
  assert.equal(root.visiblePane('PurgifySection'), true)
  root.sidebar()[3].props.onClick()
  root.render()
  assert.deepEqual(root.focused.pop(), { tag: 'h2', label: '规则集' })
  assert.equal(root.page('PurgifySection').props.section, 'rules')
  assert.equal(root.visiblePane('RulesSection'), true)
  root.sidebar()[4].props.onClick()
  root.render()
  assert.equal(root.page('PurgifySection').props.section, 'patches')
  assert.equal(root.visiblePane('PurgifySection'), true)
  root.sidebar()[2].props.onClick()
  root.render()
  assert.equal(root.sidebar()[2].props['aria-current'], 'page')
  assert.deepEqual(root.focused.pop(), { tag: 'h2', label: '增强引擎' })
  assert.equal(root.visiblePane('PromptEnhanceSection'), true)
  assert.equal(root.page('PromptEnhanceSection').props.active, true)
})

test('overview is a real page instead of redirecting to patch management', () => {
  const root = workspace()
  assert.equal(root.page('PurgifySection').props.section, 'overview')
  root.page('PurgifySection').props.onNavigate('diagnostics')
  root.render()
  assert.equal(root.page('PurgifySection').props.section, 'diagnostics')
  root.page('PurgifySection').props.onNavigate('overview')
  root.render()
  assert.equal(root.page('PurgifySection').props.section, 'overview')
  assert.deepEqual(root.focused.pop(), { tag: 'h2', label: '概览' })
})
