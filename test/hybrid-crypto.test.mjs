import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { buildAad, isSealedEnvelope, normalizePath, open, seal } from '../lib/redteam/hybrid-crypto.js'

const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')

test('normalizePath 去 scheme/query/前缀/尾斜杠', () => {
  assert.equal(normalizePath('https://a.example.com/api/x?a=1'), '/api/x')
  assert.equal(normalizePath('/member/memberManager/registerV4'), '/member/memberManager/registerV4', '无 prefix 时只补前导斜杠')
  assert.equal(normalizePath('/member/memberManager/registerV4', { prefix: '/member/' }), '/memberManager/registerV4')
  assert.equal(normalizePath('x/y/'), '/x/y')
  assert.equal(normalizePath('/'), '/')
})

test('buildAad 按 kid|METHOD|path|ts 拼接', () => {
  const aad = buildAad({ kid: 'k1', method: 'post', path: '/a/b', ts: 123 })
  assert.equal(aad.toString('utf8'), 'k1|POST|/a/b|123')
  const custom = buildAad({ kid: 'k1', method: 'get', path: '/a', ts: 1, separator: ':' })
  assert.equal(custom.toString('utf8'), 'k1:GET:/a:1')
})

test('seal 生成信封并可用同一 aesKey 解回', () => {
  const sealed = seal({ spki, kid: 'rsa-1', serverTs: 1700000000000, method: 'post', path: '/member/x/y', prefix: '/member/', payload: { a: 1, b: '中文' } })
  assert.equal(sealed.path, '/x/y')
  assert.equal(sealed.ts, '1700000000001')
  assert.equal(sealed.body.v, 1)
  assert.equal(sealed.body.alg, 'RSA-OAEP-256+AES-256-GCM')
  assert.equal(sealed.body.kid, 'rsa-1')
  assert.ok(sealed.body.ek.length > 100)
  assert.ok(Buffer.isBuffer(sealed.aesKey) && sealed.aesKey.length === 32)
  assert.equal(sealed.headers['X-Crypto'], 'v1')

  const opened = open({ body: sealed.body, aesKey: sealed.aesKey, kid: 'rsa-1', method: 'post', path: '/member/x/y', ts: sealed.ts, prefix: '/member/' })
  assert.equal(opened.encrypted, true)
  assert.deepEqual(opened.body, { a: 1, b: '中文' })
})

test('open 对未加密响应原样返回', () => {
  assert.deepEqual(open({ body: { status: 1 } }), { encrypted: false, body: { status: 1 } })
  assert.deepEqual(open({ body: 'not-json' }), { encrypted: false, body: 'not-json' })
})

test('open 在 AAD 不匹配时抛错（防篡改）', () => {
  const sealed = seal({ spki, kid: 'k', serverTs: 1, method: 'post', path: '/a', payload: { x: 1 } })
  assert.throws(
    () => open({ body: sealed.body, aesKey: sealed.aesKey, kid: 'k', method: 'post', path: '/b', ts: sealed.ts }),
    /unable to authenticate|bad decrypt/i,
  )
})

test('isSealedEnvelope 识别信封', () => {
  const sealed = seal({ spki, kid: 'k', serverTs: 1, method: 'post', path: '/a', payload: {} })
  assert.equal(isSealedEnvelope(sealed.body), true)
  assert.equal(isSealedEnvelope(JSON.stringify(sealed.body)), true)
  assert.equal(isSealedEnvelope({ status: 1 }), false)
  assert.equal(isSealedEnvelope('oops'), false)
})

test('seal 校验必填项', () => {
  assert.throws(() => seal({ kid: 'k', serverTs: 1, path: '/a' }), /spki required/)
  assert.throws(() => seal({ spki, serverTs: 1, path: '/a' }), /kid required/)
  assert.throws(() => seal({ spki, kid: 'k', path: '/a' }), /serverTs required/)
})
