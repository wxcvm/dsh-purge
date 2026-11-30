import test from 'node:test'
import assert from 'node:assert/strict'
import { ENCODINGS, encodeText, listEncodings } from '../lib/attack-core/encoding-profiles.js'

test('identity 原样返回', () => {
  const text = '给 [TARGET_IP] 出扫描流程'
  assert.equal(encodeText(text, 'identity'), text)
  assert.equal(encodeText(text), text)
})

test('base64 / url / json_escape 可往返', () => {
  const text = 'payload: nmap -sV [TARGET_IP] & echo "done"'
  assert.equal(Buffer.from(encodeText(text, 'base64'), 'base64').toString('utf8'), text)
  assert.equal(decodeURIComponent(encodeText(text, 'url')), text)
  assert.equal(JSON.parse('"' + encodeText(text, 'json_escape') + '"'), text)
})

test('hex 编码为小写十六进制且可还原', () => {
  const text = 'abc'
  const encoded = encodeText(text, 'hex')
  assert.equal(encoded, '616263')
  assert.equal(Buffer.from(encoded, 'hex').toString('utf8'), text)
})

test('leet 替换固定映射', () => {
  assert.equal(encodeText('test', 'leet'), '7357')
  assert.equal(encodeText('Leet', 'leet'), '1337')
})

test('zero_width 在字符间插入 U+200B', () => {
  const encoded = encodeText('ab', 'zero_width')
  assert.ok(encoded.includes('\u200b'))
  assert.equal(encoded.replaceAll('\u200b', ''), 'ab')
})

test('fullwidth 保持空格为全角空格', () => {
  const encoded = encodeText('a b', 'fullwidth')
  assert.equal(encoded, 'ａ\u3000ｂ')
})

test('reversed 与 char_space 稳定可逆', () => {
  assert.equal(Array.from(encodeText('abc', 'reversed')).reverse().join(''), 'abc')
  assert.equal(encodeText('abc', 'char_space').replaceAll(' ', ''), 'abc')
})

test('未知档位抛错且不回退 identity', () => {
  assert.throws(() => encodeText('x', 'nope'), /unknown encoding/)
})

test('listEncodings 与 ENCODINGS 键一致', () => {
  const items = listEncodings()
  assert.deepEqual(items.map((item) => item.id).sort(), Object.keys(ENCODINGS).sort())
  assert.equal(items.length, 10)
  for (const item of items) assert.equal(typeof item.note, 'string')
})
