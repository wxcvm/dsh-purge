import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

function mountAssets(file, items = []) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const start = source.indexOf('    function AssetsTab(props) {')
  const end = source.indexOf('    function DiscoveryView(props) {', start)
  assert.ok(start >= 0 && end > start)

  let cursor = 0
  const state = []
  let seeded = false
  const scope = {
    React: {
      useState(initial) {
        const i = cursor++
        if (i >= state.length) {
          state[i] = typeof initial === 'function' ? initial() : initial
          if (!seeded && initial?.total === 0 && Array.isArray(initial.items)) {
            state[i] = { ...initial, items, total: items.length }
            seeded = true
          }
        }
        return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next }]
      },
      useEffect() {},
      useRef: current => ({ current }),
    },
    h: (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity) }),
    clickable: (onClick, options) => ({ onClick, 'aria-label': options?.label, 'aria-expanded': options?.expanded }),
    useCollapse: () => ({ isOpen: () => true }),
    pageControls: () => null,
    DiscoveryView: Symbol('DiscoveryView'),
    PriTag: Symbol('PriTag'),
    TestTag: Symbol('TestTag'),
    api: () => { throw new Error('Asset rendering must not call transport synchronously') },
  }
  const AssetsTab = new Function(...Object.keys(scope),
    source.slice(start, end) + '\nreturn AssetsTab')(...Object.values(scope))
  const render = () => {
    cursor = 0
    return AssetsTab({ engagement: 'fixture', snapshot: { segments: [] } })
  }
  return { render, timeline: scope.DiscoveryView }
}

const walk = node => node && typeof node === 'object'
  ? [node, ...node.children.flatMap(walk)] : []
const text = node => node && typeof node === 'object'
  ? node.children.map(text).join('') : typeof node === 'string' ? node : ''

for (const file of ['../lib/redteam/client.js', '../client.js']) {
  test(file + ': assets opens on the list and switches between inventory views', () => {
    const { render, timeline } = mountAssets(file)
    let tree = render()
    const select = label => {
      const button = walk(tree).find(node => node.tag === 'button' && text(node) === label)
      assert.ok(button, 'Missing view button: ' + label)
      button.props.onClick()
      tree = render()
    }

    assert.match(text(tree), /没有匹配的资产/)
    select('新鲜度')
    assert.match(text(tree), /最近观察/)
    select('数据质量')
    assert.ok(walk(tree).some(node => node.props.className === 'rt-pane'))
    assert.doesNotMatch(text(tree), /没有匹配的资产/)
    select('关系图谱')
    assert.match(text(tree), /先从左侧选择一个 C 段/)
    select('域名')
    assert.match(text(tree), /加载中/)
    assert.doesNotMatch(text(tree), /URL（可点击）/)
    select('Web')
    assert.match(text(tree), /URL（可点击）/)
    select('发现时间')
    assert.ok(walk(tree).some(node => node.tag === timeline))
    select('列表')
    assert.match(text(tree), /没有匹配的资产/)
  })
}

for (const file of ['../lib/redteam/client.js', '../client.js']) {
  test(file + ': asset filters, segment sidebar and detail close act on the current page', () => {
    const { render } = mountAssets(file, [{ id: 7, ip: '192.0.2.7', ports: [], fingerprints: [] }])
    let tree = render()
    const find = (tag, label) => walk(tree).find(node => node.tag === tag && text(node) === label)
    assert.ok(find('summary', '更多筛选'))
    const service = walk(tree).find(node => node.props['aria-label'] === '按服务筛选')
    service.props.onChange({ target: { value: 'https' } })
    tree = render()
    assert.ok(find('summary', '更多筛选（1）'))

    find('button', '隐藏网段视图').props.onClick()
    tree = render()
    assert.equal(find('button', '网段视图').props['aria-expanded'], false)
    assert.equal(walk(tree).some(node => node.tag === 'aside' && node.props['aria-label'] === '网段视图与筛选'), false)
    find('button', '网段视图').props.onClick()
    tree = render()
    assert.ok(walk(tree).some(node => node.tag === 'aside' && node.props['aria-label'] === '网段视图与筛选'))

    walk(tree).find(node => node.props['aria-label'] === '展开资产 192.0.2.7').props.onClick()
    tree = render()
    let restored = false
    find('button', '关闭资产详情').props.onClick({
      currentTarget: { closest: () => ({ previousElementSibling: { focus: () => { restored = true } } }) },
    })
    tree = render()
    assert.equal(restored, true)
    assert.equal(find('button', '关闭资产详情'), undefined)
  })
}
