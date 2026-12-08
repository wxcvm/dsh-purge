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

test('emitLoader 生成完整加载器并校验参数', () => {
  const loader = emitLoader({ arch: 'x64', technique: 'xor', keyHex: 'deadbeef', payloadHex: '00112233' })
  assert.equal(loader.language, 'c')
  assert.equal(loader.schemaVersion, 2)
  assert.match(loader.source, /arch: x64 \| technique: xor/)
  assert.match(loader.source, /0xde, 0xad, 0xbe, 0xef/)
  assert.match(loader.source, /VirtualAlloc/)
  assert.match(loader.source, /xor_decode\(\(unsigned char \*\)mem, len\)/)
  assert.match(loader.source, /CreateThread/)
  assert.doesNotMatch(loader.source, /skeleton only/)
  assert.deepEqual(loader.bytes, { key: 4, payload: 4 })
  assert.equal(loader.run.signature, 'int run(void)')

  assert.throws(() => emitLoader({ keyHex: 'abc', payloadHex: '00' }), /even-length hex/)
  assert.throws(() => emitLoader({ keyHex: '00', payloadHex: '0g' }), /even-length hex/)
  assert.throws(() => emitLoader({ arch: 'mips', keyHex: '00', payloadHex: '00' }), /unsupported arch/)
  assert.throws(() => emitLoader({ technique: 'nope', keyHex: '00', payloadHex: '00' }), /unknown technique/)
})

test('五种加载器技术各自生成独立执行路径', () => {
  const base = { arch: 'x64', keyHex: 'deadbeef', payloadHex: '00112233' }
  const sources = {}
  for (const technique of ['xor', 'indirect-syscall', 'apc-injection', 'thread-hijack', 'module-stomp']) {
    sources[technique] = emitLoader({ ...base, technique })
  }
  // 每条路径的 source 互不相同（旧骨架对五种技术输出同一份代码）
  const uniq = new Set(Object.values(sources).map((r) => r.source))
  assert.equal(uniq.size, 5)

  assert.match(sources['indirect-syscall'].source, /NtAllocateVirtualMemory/)
  assert.match(sources['indirect-syscall'].source, /extract_ssn/)
  assert.match(sources['apc-injection'].source, /QueueUserAPC/)
  assert.equal(sources['apc-injection'].run.signature, 'int run(unsigned long target_pid)')
  assert.match(sources['thread-hijack'].source, /SuspendThread/)
  assert.match(sources['thread-hijack'].source, /SetThreadContext/)
  assert.match(sources['module-stomp'].source, /LoadLibraryW/)
  assert.match(sources['module-stomp'].source, /VirtualProtect/)

  // 每条路径都必须带 main，可直接编译成可执行体
  for (const [technique, loader] of Object.entries(sources)) {
    assert.match(loader.source, /int main\(/, technique + ' 缺少 main')
  }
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
