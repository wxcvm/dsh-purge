/**
 * 出口策略矩阵：按工具能力决定「这条命令能不能走代理、怎么走」。
 *
 * 锁住的诚实性约束：
 *   · nmap / masscan / netspy 永远不会被注入代理参数；
 *   · gogo / fscan 只认 SOCKS5，且 fscan 要 host:port 形式；
 *   · 没有可用入口时，非严格模式直连并说明原因，严格模式 blocked；
 *   · 未知工具不猜测。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EGRESS_TOOL_MATRIX,
  listToolCapabilities,
  normalizeEntries,
  planAllTools,
  planToolEgress,
  perCommandExamples,
} from '../lib/redteam/egress-policy.js'

const both = () => normalizeEntries({ httpPort: 8080, socksPort: 1080 })

test('normalizeEntries 只接受有效端口，且地址固定回环', () => {
  const entries = normalizeEntries({ httpPort: 7890, socksPort: 0 })
  assert.deepEqual(entries.http, { protocol: 'http', host: '127.0.0.1', port: 7890, url: 'http://127.0.0.1:7890' })
  assert.equal(entries.socks5, null)
  assert.equal(normalizeEntries({ httpPort: 70000 }).http, null)
  assert.equal(normalizeEntries().http, null)
})

test('curl 优先 HTTP，参数是 --proxy <url>', () => {
  const plan = planToolEgress('curl', both())
  assert.equal(plan.mode, 'proxy')
  assert.equal(plan.entry, 'http')
  assert.deepEqual(plan.args, ['--proxy', 'http://127.0.0.1:8080'])
})

test('gogo 只接受 SOCKS5：即使 HTTP 入口在，也必须走 socks', () => {
  const plan = planToolEgress('gogo', both())
  assert.equal(plan.entry, 'socks5')
  assert.deepEqual(plan.args, ['--proxy', 'socks5://127.0.0.1:1080'])

  const httpOnly = planToolEgress('gogo', normalizeEntries({ httpPort: 8080 }))
  assert.equal(httpOnly.mode, 'direct')
  assert.equal(httpOnly.args.length, 0)
  assert.match(httpOnly.reason, /没有可用的本地出口入口/)
})

test('fscan 用 host:port 形式而不是 URL', () => {
  const plan = planToolEgress('fscan', both())
  assert.deepEqual(plan.args, ['-socks5', '127.0.0.1:1080'])
})

test('nmap 永不注入代理参数，严格模式直接 blocked', () => {
  const plan = planToolEgress('nmap', both())
  assert.equal(plan.mode, 'direct')
  assert.equal(plan.supported, false)
  assert.deepEqual(plan.args, [])
  assert.match(plan.reason, /原始套接字/)

  const blocked = planToolEgress('nmap', both(), { requireProxy: true })
  assert.equal(blocked.mode, 'blocked')
  assert.equal(blocked.blocked, true)
})

test('masscan / netspy 同样属于不可代理的原始套接字工具', () => {
  for (const tool of ['masscan', 'netspy']) {
    const plan = planToolEgress(tool, both(), { requireProxy: true })
    assert.equal(plan.blocked, true, tool)
    assert.equal(plan.supported, false, tool)
  }
})

test('未知工具不猜测能力', () => {
  const plan = planToolEgress('brand-new-scanner', both())
  assert.equal(plan.mode, 'unsupported')
  assert.equal(plan.supported, false)
  assert.match(plan.reason, /未知工具/)
})

test('没有入口时：非严格直连并说明，严格 blocked', () => {
  const empty = normalizeEntries()
  const direct = planToolEgress('httpx', empty)
  assert.equal(direct.mode, 'direct')
  assert.match(direct.reason, /直连/)

  const blocked = planToolEgress('httpx', empty, { requireProxy: true })
  assert.equal(blocked.mode, 'blocked')
  assert.equal(blocked.blocked, true)
})

test('prefer=socks5 时先把 SOCKS5 入口排在前面', () => {
  const plan = planToolEgress('httpx', both(), { prefer: 'socks5' })
  assert.equal(plan.entry, 'socks5')
  assert.deepEqual(plan.args, ['-proxy', 'socks5://127.0.0.1:1080'])
})

test('planAllTools 汇总可代理与不可代理清单', () => {
  const summary = planAllTools(both())
  assert.equal(summary.entries.http, 'http://127.0.0.1:8080')
  assert.equal(summary.entries.socks5, 'socks5://127.0.0.1:1080')
  for (const tool of ['curl', 'ffuf', 'nuclei', 'httpx', 'sqlmap', 'gogo', 'fscan']) {
    assert.ok(summary.proxyable.includes(tool), tool + ' 应可代理')
  }
  for (const tool of ['nmap', 'masscan', 'netspy']) {
    assert.ok(summary.unsupported.includes(tool), tool + ' 不应出现在可代理清单')
  }
})

test('perCommandExamples 只用命令级写法，不含持久化 export', () => {
  const examples = perCommandExamples(both())
  const text = examples.lines.join('\n')
  assert.match(text, /curl -s --proxy/)
  assert.match(text, /fscan .* -socks5 127\.0\.0\.1:1080/)
  assert.doesNotMatch(text, /^\s*export /m)
  assert.match(text, /反例/)
  assert.equal(examples.inlineEnv.startsWith('http_proxy="http://127.0.0.1:8080"'), true)
  assert.deepEqual(examples.notProxyable.map((item) => item.tool), ['nmap', 'masscan', 'netspy'])
})

test('矩阵本身：每个可代理工具都有参数形状，不可代理的必须给出原因', () => {
  for (const [tool, entry] of Object.entries(EGRESS_TOOL_MATRIX)) {
    if (entry.http || entry.socks5) {
      const form = entry.http || entry.socks5
      assert.equal(typeof form.flag, 'string', tool)
      assert.ok(['url', 'hostport'].includes(form.style), tool)
    } else {
      assert.equal(typeof entry.note, 'string', tool)
      assert.ok(entry.note.length > 0, tool)
    }
  }
  assert.equal(listToolCapabilities().length, Object.keys(EGRESS_TOOL_MATRIX).length)
})
