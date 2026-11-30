import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeExposure,
  emitLoader,
  listForensicTools,
  planCounter,
  planObfuscation,
  xorDecode,
  xorEncode,
} from '../lib/redteam/anti-forensics-ext/index.js'

test('analyzeExposure 识别取证工具进程与镜像文件', () => {
  const report = analyzeExposure({
    processes: ['C:\\Tools\\volatility.exe -f mem.raw', '/usr/bin/fls image.dd', 'C:\\Windows\\explorer.exe'],
    files: ['C:\\case\\mem.raw', '/cases/disk.E01', '/tmp/notes.txt'],
  })
  assert.equal(report.findings.filter((item) => item.kind === 'tool-process').length, 2)
  assert.equal(report.findings.filter((item) => item.kind === 'image-or-dump').length, 2)
  assert.equal(report.summary.byKind['tool-process'], 2)
  assert.equal(report.score, Math.max(0, 100 - report.findings.length * 15))
  assert.ok(listForensicTools().includes('volatility'))
})

test('analyzeExposure 对空输入返回零发现', () => {
  const report = analyzeExposure()
  assert.deepEqual(report.findings, [])
  assert.equal(report.score, 100)
  assert.deepEqual(report.summary, { processes: 0, files: 0, findings: 0, byKind: {} })
})

test('planCounter 按发现类型去重给出处置建议', () => {
  const plan = planCounter({
    findings: [
      { kind: 'tool-process', value: 'volatility.exe' },
      { kind: 'tool-process', value: 'fls' },
      { kind: 'image-or-dump', value: 'mem.raw' },
    ],
  })
  assert.equal(plan.steps.length, 2)
  assert.deepEqual(plan.steps.map((step) => step.kind), ['tool-process', 'image-or-dump'])
  assert.ok(plan.steps[0].actions.length >= 2)
  assert.match(plan.note, /未验证/)
})

test('xorEncode / xorDecode 往返一致且拒绝空 key', () => {
  const input = Buffer.from('payload-bytes-123', 'utf8')
  const encoded = xorEncode(input, 'k3y')
  assert.notDeepEqual(encoded, input)
  assert.deepEqual(xorDecode(encoded, 'k3y'), input)
  assert.deepEqual(xorDecode(xorEncode('abc', Buffer.from([1])), Buffer.from([1])), Buffer.from('abc'))
  assert.deepEqual(xorEncode('abc', 'k'), xorEncode('abc', 'k'))
  assert.throws(() => xorEncode(input, ''), /key required/)
  assert.throws(() => xorEncode(123, 'k'), /must be a string, Buffer or Uint8Array/)
  assert.throws(() => xorEncode(input, 'k'.repeat(65)), /key too long/)
})

test('emitLoader 生成可读骨架并校验参数', () => {
  const loader = emitLoader({ arch: 'x64', technique: 'xor', keyHex: 'deadbeef', payloadHex: '00112233' })
  assert.equal(loader.language, 'c')
  assert.match(loader.source, /arch: x64 \| technique: xor/)
  assert.match(loader.source, /0xde, 0xad, 0xbe, 0xef/)
  assert.match(loader.source, /xor_decode\(g_payload, sizeof\(g_payload\)\)/)
  assert.deepEqual(loader.bytes, { key: 4, payload: 4 })

  assert.throws(() => emitLoader({ keyHex: 'abc', payloadHex: '00' }), /even-length hex/)
  assert.throws(() => emitLoader({ keyHex: '00', payloadHex: '0g' }), /even-length hex/)
  assert.throws(() => emitLoader({ arch: 'mips', keyHex: '00', payloadHex: '00' }), /unsupported arch/)
  assert.throws(() => emitLoader({ technique: 'nope', keyHex: '00', payloadHex: '00' }), /unknown technique/)
})

test('planObfuscation 生成有序计划并拒绝未知项', () => {
  const plan = planObfuscation({ format: 'elf', techniques: ['xor', 'string-encryption'] })
  assert.equal(plan.format, 'elf')
  assert.deepEqual(plan.steps.map((step) => step.id), ['xor', 'string-encryption'])
  assert.deepEqual(plan.steps.map((step) => step.order), [1, 2])
  assert.ok(plan.steps.every((step) => step.requires && step.produces && step.verify))
  assert.match(plan.note, /未编译/)

  const defaults = planObfuscation()
  assert.equal(defaults.format, 'pe')
  assert.ok(defaults.steps.length >= 2)
  assert.throws(() => planObfuscation({ format: 'macho' }), /unsupported format/)
  assert.throws(() => planObfuscation({ techniques: ['nope'] }), /unknown technique/)
})
