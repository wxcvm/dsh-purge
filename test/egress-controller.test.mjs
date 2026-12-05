/**
 * egress-controller 的作用域与不变式。
 *
 * 重点验证三件事：
 *   · 默认不碰 global dispatcher
 *   · 接管可逆（detach 精确恢复原 dispatcher）
 *   · stop() 无条件解除接管——purge 卸载后 dsh 不能指向死端口
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createEgressController,
  isLoopbackHostname,
  normalizeEgressConfig,
} from '../lib/redteam/egress-controller.js'

/** 假的 undici：记录 dispatcher 的安装历史，不建任何真实连接。 */
function makeFakeUndici() {
  const original = { name: 'original-dispatcher' }
  const history = []
  let current = original
  const module = {
    Agent: class {
      constructor(options) { this.options = options; this.closed = false }
      close() { this.closed = true; return Promise.resolve() }
    },
    Pool: class {
      constructor(origin, options) { this.origin = origin; this.options = options }
    },
    ProxyAgent: class {
      constructor(options) { this.options = options }
    },
    getGlobalDispatcher: () => current,
    setGlobalDispatcher: (dispatcher) => { current = dispatcher; history.push(dispatcher) },
  }
  return {
    module,
    get current() { return current },
    get original() { return original },
    get history() { return history },
  }
}

test('normalizeEgressConfig：默认关闭、auto、无上游', () => {
  const { config, warnings } = normalizeEgressConfig({})
  assert.equal(config.enabled, false)
  assert.equal(config.mode, 'auto')
  assert.equal(config.upstream, null)
  assert.equal(config.attachHarness, false)
  assert.deepEqual(warnings, [])
})

test('normalizeEgressConfig：attachHarness 在 enabled=false 时被忽略并告警', () => {
  const { config, warnings } = normalizeEgressConfig({ enabled: false, attachHarness: true })
  assert.equal(config.attachHarness, false)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /attachHarness=true 但 enabled=false/)
})

test('normalizeEgressConfig：非法 upstream 端口被丢弃', () => {
  const { config, warnings } = normalizeEgressConfig({ enabled: true, upstream: { port: 99999 } })
  assert.equal(config.upstream, null)
  assert.equal(warnings.length, 1)
})

test('isLoopbackHostname 覆盖整段 127/8 与 IPv6 回环', () => {
  for (const host of ['localhost', 'LOCALHOST.', '127.0.0.1', '127.5.5.5', '::1', '[::1]', 'app.localhost']) {
    assert.equal(isLoopbackHostname(host), true, host + ' 应判定为回环')
  }
  for (const host of ['example.com', '10.0.0.1', '192.168.1.1', '8.8.8.8']) {
    assert.equal(isLoopbackHostname(host), false, host + ' 不应判定为回环')
  }
})

test('不变式 1a：没有 start 时 attachHarness 拒绝接管', async () => {
  const controller = createEgressController({ importUndici: async () => makeFakeUndici().module })
  await assert.rejects(() => controller.attachHarness(), /guardian 未运行/)
})

test('不变式 1b：attach 后 detach 精确恢复原 dispatcher', async () => {
  const fake = makeFakeUndici()
  const controller = createEgressController({ importUndici: async () => fake.module })
  await controller.apply({ enabled: true, listenPort: 0, upstream: { host: '127.0.0.1', port: 9 } })
  await controller.start()
  try {
    assert.equal(fake.current, fake.original, 'start 后默认不应改变 dispatcher')
    await controller.attachHarness()
    assert.notEqual(fake.current, fake.original)
    assert.equal(fake.history.length, 1)

    await controller.detachHarness()
    assert.equal(fake.current, fake.original, 'detach 后必须恢复原 dispatcher')
  } finally {
    await controller.stop()
  }
})

test('不变式 1b：stop 无条件解除接管，不留悬空端口', async () => {
  const fake = makeFakeUndici()
  const controller = createEgressController({ importUndici: async () => fake.module })
  await controller.apply({
    enabled: true, listenPort: 0, attachHarness: true,
    upstream: { host: '127.0.0.1', port: 9 },
    healthTimeoutMs: 200,
  })
  await controller.start()
  assert.equal(controller.status().harness.attached, true)
  assert.notEqual(fake.current, fake.original)

  await controller.stop()
  assert.equal(fake.current, fake.original, 'stop 必须把 dispatcher 还回去')
  assert.equal(controller.status().harness.attached, false)
})

test('不变式 2：resolve 在 guardian 未运行时不抛，降级直连', async () => {
  const controller = createEgressController({ importUndici: async () => makeFakeUndici().module })
  const resolved = controller.resolve()
  assert.equal(resolved.proxy, null)
  assert.equal(resolved.tier, 'direct')
})

test('resolve 在 guardian 运行时给出 loopback HTTP 代理', async () => {
  const fake = makeFakeUndici()
  const controller = createEgressController({ importUndici: async () => fake.module })
  await controller.apply({
    enabled: true, listenPort: 0, upstream: { host: '127.0.0.1', port: 9 },
    healthTimeoutMs: 200,
  })
  await controller.start()
  try {
    const resolved = controller.resolve()
    assert.equal(resolved.proxy.protocol, 'http')
    assert.equal(resolved.proxy.host, '127.0.0.1')
    assert.ok(resolved.proxy.port > 0)
    assert.ok(['loopback', 'loopback-degraded'].includes(resolved.tier))
  } finally {
    await controller.stop()
  }
})

test('status 汇总包含审计记录，档位变化可见', async () => {
  const fake = makeFakeUndici()
  const controller = createEgressController({ importUndici: async () => fake.module })
  await controller.apply({ enabled: true, listenPort: 0 })
  await controller.start()
  try {
    controller.setMode('direct')
    const status = controller.status()
    assert.equal(status.config.mode, 'direct')
    assert.ok(status.audits.some((entry) => entry.type === 'mode-changed'))
  } finally {
    await controller.stop()
  }
})

test('setMode 拒绝非法值', async () => {
  const controller = createEgressController({ importUndici: async () => makeFakeUndici().module })
  assert.throws(() => controller.setMode('socks'), /mode must be one of/)
})

/* ── failurePolicy / verified：严格出口的判定口径 ───────────────────────────── */

test('failurePolicy 默认 direct；strictEgress=true 映射为 fail', () => {
  assert.equal(normalizeEgressConfig({}).config.failurePolicy, 'direct')
  assert.equal(normalizeEgressConfig({ strictEgress: true }).config.failurePolicy, 'fail')
  assert.equal(normalizeEgressConfig({ failurePolicy: 'fail' }).config.failurePolicy, 'fail')
  assert.equal(normalizeEgressConfig({ failurePolicy: 'nonsense' }).config.failurePolicy, 'direct')
})

test('fail 策略下上游不可用：resolve 返回 blocked，不给出可用代理', async () => {
  const controller = createEgressController({ importUndici: async () => makeFakeUndici().module })
  await controller.apply({
    enabled: true, listenPort: 0, failurePolicy: 'fail',
    upstream: { host: '127.0.0.1', port: 9 }, healthTimeoutMs: 200,
  })
  await controller.start()
  try {
    const status = controller.status()
    assert.equal(status.guardian.failurePolicy, 'fail')
    assert.equal(status.guardian.strictListening, true)
    const resolved = controller.resolve()
    assert.equal(resolved.blocked, true)
    assert.equal(resolved.proxy, null, '严格出口不得把「只会 502 的端口」当成可用代理')
    assert.equal(resolved.verified, false)
    assert.equal(resolved.failurePolicy, 'fail')
  } finally {
    await controller.stop()
  }
})
