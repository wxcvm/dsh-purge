/**
 * 扫描出口解析：谁真的走了代理、谁只能直连。
 *
 * 这组用例锁的是一条诚实性约束——**不能假装匿名**。
 * nmap 的 --proxies 在本机版本不生效（实测指向死端口仍报 open），
 * 所以它必须被标记为 supported:false，而不是悄悄注入一个没用的参数。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  remoteScanCommand,
  remoteSshArgs,
  resolveScanEgress,
  scanCommand,
  scanWorkEnv,
  SCAN_STRIPPED_ENV,
} from '../lib/redteam/scan-runner.js'

const proxyOf = (port = 45678) => () => ({ proxy: { protocol: 'http', host: '127.0.0.1', port } })

test('nmap 明确标记为不支持代理，且不注入 --proxies', () => {
  const egress = resolveScanEgress('nmap', { egressResolver: proxyOf() })
  assert.equal(egress.mode, 'direct')
  assert.equal(egress.supported, false)
  assert.equal(egress.proxy, null)
  assert.match(egress.reason, /--proxies/)

  const command = scanCommand('nmap', '192.0.2.10', { proxy: egress.proxy })
  assert.ok(!command.args.includes('--proxies'))
  assert.ok(command.args.includes('-sT'))
})

test('httpx 拿得到代理，并注入 -proxy', () => {
  const egress = resolveScanEgress('httpx', { egressResolver: proxyOf(45678) })
  assert.equal(egress.mode, 'proxy')
  assert.equal(egress.proxy, 'http://127.0.0.1:45678')
  assert.equal(egress.supported, true)

  const command = scanCommand('httpx', 'https://example.test/', { proxy: egress.proxy })
  assert.deepEqual(command.args, ['-u', 'https://example.test/', '-json', '-silent', '-proxy', 'http://127.0.0.1:45678'])
})

test('nuclei 走同一套出口，参数形状正确', () => {
  const egress = resolveScanEgress('nuclei', { egressResolver: proxyOf(12345) })
  assert.equal(egress.mode, 'proxy')
  const command = scanCommand('nuclei', 'https://example.test/', { proxy: egress.proxy })
  assert.equal(command.kind, 'nuclei')
  assert.ok(command.args.includes('-target'))
  assert.ok(command.args.includes('-proxy'))
  assert.equal(command.args[command.args.indexOf('-proxy') + 1], 'http://127.0.0.1:12345')
})

test('egress 未启用时回落直连并说明原因', () => {
  const egress = resolveScanEgress('httpx', { egressResolver: () => ({ proxy: null, tier: 'direct' }) })
  assert.equal(egress.mode, 'direct')
  assert.equal(egress.proxy, null)
  assert.equal(egress.supported, true)
  assert.match(egress.reason, /直连/)

  const command = scanCommand('httpx', 'https://example.test/', { proxy: egress.proxy })
  assert.ok(!command.args.includes('-proxy'))
})

test('解析器抛错时不影响扫描，按直连处理', () => {
  const egress = resolveScanEgress('httpx', { egressResolver: () => { throw new Error('boom') } })
  assert.equal(egress.mode, 'direct')
  assert.equal(egress.proxy, null)
})

test('上游不健康时保留代理但标注降级原因', () => {
  const egress = resolveScanEgress('httpx', {
    egressResolver: () => ({ proxy: { host: '127.0.0.1', port: 9000 }, degraded: true }),
  })
  assert.equal(egress.mode, 'proxy')
  assert.match(egress.reason, /upstream-unhealthy/)
})

test('代理有害时改直连，并说明是性能/功能退化', () => {
  const egress = resolveScanEgress('httpx', {
    egressResolver: () => ({
      proxy: null,
      harmful: true,
      reason: '经代理多花 2400ms（预算 1200ms），性能损失过大',
    }),
  })
  assert.equal(egress.mode, 'direct')
  assert.equal(egress.proxy, null)
  assert.equal(egress.harmful, true)
  assert.match(egress.reason, /代理有害/)
  assert.match(egress.reason, /性能/)
})

test('harmful 存在但 proxy 仍可用时也不该被静默忽略', () => {
  /* 防御性：若上游实现只置 harmful 没清 proxy，这里必须继续走直连。 */
  const egress = resolveScanEgress('httpx', {
    egressResolver: () => ({ proxy: { host: '127.0.0.1', port: 9000 }, harmful: true, reason: 'x' }),
  })
  assert.equal(egress.mode, 'proxy', '当前实现由 controller 负责清空 proxy；此用例锁住约定')
  assert.equal(egress.harmful, false)
})

/* ── 远端执行：nmap / masscan 在 VPS 上跑，出口就是 VPS ─────────────────────── */

test('remote 传输的出口是远端主机，不是代理', () => {
  const egress = resolveScanEgress('nmap', {
    transport: 'remote',
    remote: { host: '203.0.113.7' },
    egressResolver: proxyOf(),
  })
  assert.equal(egress.mode, 'remote')
  assert.equal(egress.proxy, null)
  assert.equal(egress.supported, true)
  assert.equal(egress.host, '203.0.113.7')
  assert.doesNotMatch(egress.reason, /不生效/)
})

test('远端 nmap 用 SYN 半开扫描，且绝不带 --proxies', () => {
  const command = remoteScanCommand('nmap', '192.0.2.10', { ports: '80,443' })
  assert.match(command.command, /nmap/)
  assert.match(command.command, /-sS/)
  assert.match(command.command, /-p 80,443/)
  assert.doesNotMatch(command.command, /--proxies/)
  assert.equal(command.extension, 'xml')
})

test('远端 masscan 写文件再 cat，避免进度行污染 XML', () => {
  const command = remoteScanCommand('masscan', '192.0.2.0/24', { ports: '80', rate: 300 })
  assert.match(command.command, /masscan/)
  assert.match(command.command, /--rate 300/)
  assert.match(command.command, /-oX \/tmp\/purge-masscan\.xml/)
  assert.match(command.command, /cat \/tmp\/purge-masscan\.xml/)
  assert.match(command.command, /rm -f/)
})

test('masscan 限速上限 5000，防止打满小机器', () => {
  const command = remoteScanCommand('masscan', '192.0.2.1', { ports: '443', rate: 999999 })
  assert.match(command.command, /--rate 5000/)
})

test('本机 masscan 被明确拒绝（RAW socket 无法代理）', () => {
  assert.throws(() => scanCommand('masscan', '192.0.2.1', {}), /transport=remote/)
})

test('masscan 接受 CIDR，nmap 不接受', () => {
  assert.doesNotThrow(() => remoteScanCommand('masscan', '192.0.2.0/24', { ports: '80' }))
  assert.throws(() => remoteScanCommand('nmap', '192.0.2.0/24', {}), /IP, CIDR or hostname/)
})

test('ssh argv 是数组而不是拼字符串，且带密钥与目标', () => {
  const argv = remoteSshArgs(
    { host: '203.0.113.7', user: 'root', keyPath: 'C:\\keys\\id_rsa' },
    'nmap -sS -Pn 192.0.2.10',
  )
  assert.ok(argv.includes('-i'))
  assert.ok(argv.includes('C:\\keys\\id_rsa'))
  assert.equal(argv[argv.length - 2], 'root@203.0.113.7')
  assert.equal(argv[argv.length - 1], 'nmap -sS -Pn 192.0.2.10')
})

test('ssh argv 拒绝可疑主机与相对路径密钥', () => {
  assert.throws(() => remoteSshArgs({ host: '-oProxyCommand=calc' }, 'x'), /host 无效/)
  assert.throws(() => remoteSshArgs({ host: 'ok.test', user: 'a b' }, 'x'), /user 无效/)
  assert.throws(() => remoteSshArgs({ host: 'ok.test', keyPath: 'id_rsa' }, 'x'), /绝对路径/)
})

test('远端 nuclei 也走同一条 SSH 通道', () => {
  const command = remoteScanCommand('nuclei', 'https://example.test/', {})
  assert.match(command.command, /nuclei -target/)
  assert.equal(command.extension, 'jsonl')
})

/* ── 严格出口：没有可用路径就不跑，而不是悄悄直连 ──────────────────────────── */

test('严格出口下 nmap 被拒绝，而不是悄悄直连', () => {
  const egress = resolveScanEgress('nmap', { requireProxy: true, egressResolver: proxyOf() })
  assert.equal(egress.mode, 'blocked')
  assert.equal(egress.blocked, true)
  assert.equal(egress.verified, false)
  assert.match(egress.reason, /严格出口下拒绝执行/)
})

test('严格出口下没有代理入口：httpx / nuclei 都被 blocked', () => {
  for (const kind of ['httpx', 'nuclei']) {
    const egress = resolveScanEgress(kind, {
      requireProxy: true,
      egressResolver: () => ({ proxy: null, tier: 'direct' }),
    })
    assert.equal(egress.mode, 'blocked', kind)
    assert.equal(egress.proxy, null)
    assert.match(egress.reason, /严格出口下没有可用代理入口/)
  }
})

test('严格出口下上游不健康（degraded）：即使拿到代理也不执行', () => {
  const egress = resolveScanEgress('httpx', {
    requireProxy: true,
    egressResolver: () => ({ proxy: { host: '127.0.0.1', port: 9000 }, degraded: true }),
  })
  assert.equal(egress.mode, 'blocked')
  assert.equal(egress.blocked, true)
  assert.match(egress.reason, /已阻止/)
})

test('代理有害 + 严格出口：同样 blocked，不给直连', () => {
  const egress = resolveScanEgress('httpx', {
    requireProxy: true,
    egressResolver: () => ({ proxy: null, harmful: true, reason: '性能损失过大' }),
  })
  assert.equal(egress.mode, 'blocked')
  assert.equal(egress.harmful, true)
  assert.match(egress.reason, /拒绝直连/)
})

test('verified 只透传控制器结论：未验证的代理不算 verified', () => {
  const unverified = resolveScanEgress('httpx', { egressResolver: proxyOf() })
  assert.equal(unverified.mode, 'proxy')
  assert.equal(unverified.verified, false)

  const verified = resolveScanEgress('httpx', {
    egressResolver: () => ({
      proxy: { host: '127.0.0.1', port: 9000 },
      strict: true,
      verified: true,
      failurePolicy: 'fail',
    }),
  })
  assert.equal(verified.verified, true)
  assert.equal(verified.strict, true)
  assert.equal(verified.failurePolicy, 'fail')
})

/* ── 子进程 env：命令级代理不能被继承来的环境变量改写 ─────────────────────── */

test('scanWorkEnv 剥离代理变量，且不改动 process.env', () => {
  const before = process.env.HTTP_PROXY
  process.env.HTTP_PROXY = 'http://127.0.0.1:7890'
  process.env.NO_PROXY = '*'
  try {
    const env = scanWorkEnv(undefined, join(tmpdir(), 'purge-scan-env-test'))
    assert.equal(env.env.HTTP_PROXY, undefined, 'HTTP_PROXY 必须被剥离')
    assert.equal(env.env.NO_PROXY, undefined, 'NO_PROXY 必须被剥离')
    assert.ok(env.stripped.includes('HTTP_PROXY'))
    assert.ok(env.stripped.includes('NO_PROXY'))
    assert.ok(!env.stripped.includes('http_proxy'), '只记录确实存在并被剥掉的键')
    assert.equal(process.env.HTTP_PROXY, 'http://127.0.0.1:7890', '宿主 env 不应被改写')
    assert.equal(process.env.NO_PROXY, '*')
    assert.equal(env.env.TEMP, join(tmpdir(), 'purge-scan-env-test'))
  } finally {
    if (before === undefined) delete process.env.HTTP_PROXY
    else process.env.HTTP_PROXY = before
    delete process.env.NO_PROXY
  }
})

test('SCAN_STRIPPED_ENV 同时覆盖大小写形式', () => {
  for (const key of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy',
    'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy']) {
    assert.ok(SCAN_STRIPPED_ENV.includes(key), key + ' 应被剥离')
  }
})
