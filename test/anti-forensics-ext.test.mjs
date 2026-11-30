import test from 'node:test'
import assert from 'node:assert/strict'
import {
  forgeSyslogEntry,
  forgeWindowsEventXml,
  planLogBackfill,
} from '../lib/redteam/anti-forensics-ext/log-forgery.js'
import { listControls, planEvasion } from '../lib/redteam/anti-forensics-ext/monitoring-evasion.js'
import { generateIdentity, verifyIdentity } from '../lib/redteam/anti-forensics-ext/identity-spoof.js'

test('forgeSyslogEntry 生成 PRI 与 RFC3164 时间', () => {
  const line = forgeSyslogEntry({
    timestamp: '2026-01-02T03:04:05Z', host: 'host-01', app: 'sshd', pid: 4242,
    message: 'Accepted publickey for ops', facility: 'auth', severity: 'info',
  })
  assert.match(line, /^<38>Jan {2}2 03:04:05 host-01 sshd\[4242\]: Accepted publickey for ops$/)
  assert.throws(() => forgeSyslogEntry({ timestamp: 'x', host: 'h', app: 'a', message: 'm' }), /valid date/)
  assert.throws(() => forgeSyslogEntry({ timestamp: '2026-01-01T00:00:00Z', host: 'h\n', app: 'a', message: 'm' }), /single-line/)
  assert.throws(() => forgeSyslogEntry({ timestamp: '2026-01-01T00:00:00Z', host: 'h', app: 'a', message: 'm', facility: 'bogus' }), /unknown facility/)
  assert.throws(() => forgeSyslogEntry({ timestamp: '2026-01-01T00:00:00Z', host: 'h', app: 'a', message: '' }), /message required/)
})

test('forgeWindowsEventXml 生成 System 与 EventData', () => {
  const xml = forgeWindowsEventXml({
    eventId: 4688, provider: 'Microsoft-Windows-Security-Auditing', timestamp: '2026-01-02T03:04:05Z',
    computer: 'WIN-01', data: { NewProcessName: 'C:\\Windows\\System32\\cmd.exe', SubjectUserName: 'ops' },
  })
  assert.match(xml, /<EventID>4688<\/EventID>/)
  assert.match(xml, /SystemTime="2026-01-02T03:04:05.000Z"/)
  assert.match(xml, /Name="NewProcessName">C:\\Windows\\System32\\cmd.exe</)
  assert.match(xml, /<Computer>WIN-01<\/Computer>/)
  const empty = forgeWindowsEventXml({ eventId: 1, provider: 'p', timestamp: '2026-01-02T03:04:05Z', computer: 'c' })
  assert.match(empty, /<EventData\/>/)
  assert.throws(() => forgeWindowsEventXml({ eventId: -1, provider: 'p', timestamp: '2026-01-02', computer: 'c' }), /eventId required/)
  assert.throws(() => forgeWindowsEventXml({ eventId: 1, provider: 'p', timestamp: '2026-01-02', computer: 'c', level: 9 }), /invalid level/)
})

test('planLogBackfill 按间隔生成时间线并限制条数', () => {
  const plan = planLogBackfill({
    entries: [{ msg: 'a' }, { msg: 'b' }],
    start: '2026-01-01T00:00:00Z',
    intervalSeconds: 30,
    line: (entry, timestamp) => timestamp + ' ' + entry.msg,
  })
  assert.equal(plan.count, 2)
  assert.deepEqual(plan.lines, [
    '2026-01-01T00:00:00.000Z a',
    '2026-01-01T00:00:30.000Z b',
  ])
  assert.equal(plan.intervalSeconds, 30)
  assert.throws(() => planLogBackfill({ entries: [], start: '2026-01-01', line: () => 'x' }), /entries required/)
  assert.throws(() => planLogBackfill({ entries: [{ m: 1 }], start: '2026-01-01', line: () => '' }), /must return a string/)
  const tooMany = Array.from({ length: 501 }, () => ({}))
  assert.throws(() => planLogBackfill({ entries: tooMany, start: '2026-01-01', line: () => 'x' }), /too many entries/)
})

test('listControls 与 planEvasion 按平台过滤并标注未验证', () => {
  const windows = listControls({ platform: 'windows' })
  assert.ok(windows.length >= 3)
  assert.ok(windows.every((control) => control.platform === 'windows'))

  const plan = planEvasion({ platform: 'linux' })
  assert.equal(plan.platform, 'linux')
  assert.ok(plan.items.length >= 3)
  assert.ok(plan.items.every((item) => item.verification === 'not-verified'))
  assert.ok(plan.items.some((item) => item.risk === 'critical'))
  assert.match(plan.note, /未验证/)

  const explicit = planEvasion({ controls: ['windows-sysmon'] })
  assert.deepEqual(explicit.items.map((item) => item.id), ['windows-sysmon'])
  assert.throws(() => planEvasion({ controls: ['nope'] }), /unknown control/)
  assert.throws(() => planEvasion({ platform: 'solaris' }), /unsupported platform/)
})

test('generateIdentity 同 seed 同输出且格式合法', () => {
  const first = generateIdentity({ seed: 'engage-01', platform: 'windows' })
  const second = generateIdentity({ seed: 'engage-01', platform: 'windows' })
  assert.deepEqual(first, second)
  assert.equal(verifyIdentity(first).valid, true, JSON.stringify(verifyIdentity(first)))

  const other = generateIdentity({ seed: 'engage-02', platform: 'windows' })
  assert.notDeepEqual(first, other)

  assert.throws(() => generateIdentity({}), /seed required/)
  assert.throws(() => generateIdentity({ seed: 's', platform: 'solaris' }), /unsupported platform/)
})

test('verifyIdentity 报告具体字段错误', () => {
  const base = generateIdentity({ seed: 'x', platform: 'linux' })
  assert.equal(verifyIdentity(null).valid, false)
  assert.deepEqual(verifyIdentity({ ...base, hostname: 'Bad Host' }).errors, ['hostname'])
  assert.ok(verifyIdentity({ ...base, mac: '01:02:03:04:05:06' }).errors.includes('mac-multicast'))
  assert.ok(verifyIdentity({ ...base, mac: '04:02:03:04:05:06' }).errors.includes('mac-not-local'))
  assert.deepEqual(verifyIdentity({ ...base, uuid: 'not-a-uuid' }).errors, ['uuid'])
  assert.deepEqual(verifyIdentity({ ...base, timezone: 'Mars/Olympus' }).errors, ['timezone'])
})
