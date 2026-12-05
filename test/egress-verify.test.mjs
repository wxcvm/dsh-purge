/**
 * 出口验证：只回这一次请求的真实出口，不外推、不外带正文。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_VERIFY_URL, parseExitIp, verifyEgress } from '../lib/redteam/egress-verify.js'

test('parseExitIp 只接受裸 IPv4/IPv6', () => {
  assert.equal(parseExitIp('203.0.113.9\n'), '203.0.113.9')
  assert.equal(parseExitIp('2001:db8::1'), '2001:db8::1')
  assert.equal(parseExitIp('999.1.1.1'), null)
  assert.equal(parseExitIp('<html>203.0.113.9</html>'), null)
  assert.equal(parseExitIp(''), null)
  assert.equal(parseExitIp('203.0.113.9, 10.0.0.1'), null)
})

test('无代理时直连验证，返回 via=direct 与出口地址', async () => {
  const calls = []
  const result = await verifyEgress({
    request: async (url, options, config) => {
      calls.push({ url, config, method: options.method })
      return { statusCode: 200, body: '203.0.113.9' }
    },
  })
  assert.equal(result.ok, true)
  assert.equal(result.verified, true)
  assert.equal(result.via, 'direct')
  assert.equal(result.exitIp, '203.0.113.9')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].config, null)
  assert.equal(calls[0].url, DEFAULT_VERIFY_URL)
})

test('指定代理时把代理配置传给请求层', async () => {
  let seen = null
  const result = await verifyEgress({
    proxy: { host: '127.0.0.1', port: 8080 },
    request: async (url, options, config) => {
      seen = config
      return { statusCode: 200, body: '198.51.100.7' }
    },
  })
  assert.equal(result.ok, true)
  assert.equal(result.via, 'proxy')
  assert.equal(result.proxy, '127.0.0.1:8080')
  assert.deepEqual(seen, { protocol: 'http', host: '127.0.0.1', port: 8080 })
})

test('响应不是裸 IP 时不给结论，也不回显正文', async () => {
  const result = await verifyEgress({
    request: async () => ({ statusCode: 200, body: '<html>your ip is 203.0.113.9</html>' }),
  })
  assert.equal(result.ok, false)
  assert.equal(result.verified, false)
  assert.equal(result.exitIp, null)
  assert.match(result.error, /不是可识别的出口地址/)
  assert.doesNotMatch(JSON.stringify(result), /your ip is/)
})

test('请求失败只回稳定错误码，不抛', async () => {
  const error = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })
  const result = await verifyEgress({ request: async () => { throw error } })
  assert.equal(result.ok, false)
  assert.equal(result.verified, false)
  assert.match(result.error, /ECONNRESET/)
})

test('结果自带边界说明，避免被当作全局出口证明', async () => {
  const result = await verifyEgress({
    request: async () => ({ statusCode: 200, body: '203.0.113.9' }),
  })
  assert.match(result.note, /只证明这一次请求/)
  assert.match(result.note, /不代表/)
})

test('单一回显站点失败不会判定出口不可用：按清单继续试并记录每次尝试', async () => {
  const seen = []
  const result = await verifyEgress({
    request: async (url) => {
      seen.push(url)
      if (seen.length === 1) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' })
      return { statusCode: 200, body: '198.51.100.7' }
    },
  })
  assert.equal(result.ok, true)
  assert.equal(result.exitIp, '198.51.100.7')
  assert.equal(result.attempts.length, 2)
  assert.match(result.attempts[0].error, /ECONNRESET/)
  assert.equal(result.url, result.attempts[1].url)
})

test('全部回显站点失败时才报错，且错误里带每个站点的原因', async () => {
  const result = await verifyEgress({
    urls: ['https://a.example/', 'https://b.example/'],
    request: async () => { throw Object.assign(new Error('boom'), { code: 'EPROTO' }) },
  })
  assert.equal(result.ok, false)
  assert.equal(result.attempts.length, 2)
  assert.match(result.error, /所有回显站点均失败/)
  assert.match(result.error, /a\.example/)
  assert.match(result.error, /b\.example/)
})
