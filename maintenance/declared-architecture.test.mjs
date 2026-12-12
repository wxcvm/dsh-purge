import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeDeclaredArchitecture as summarize } from './declared-architecture.mjs'

const row = (id, kind) => ({ id, kind })

test('four known declaration types remain distinct', () => {
  for (const kind of ['cdn', 'reverse_proxy', 'load_balancer', 'direct']) {
    const result = summarize([row('a', kind)])
    assert.equal(result.classification, kind)
    assert.equal(result.incomplete, false)
  }
})
test('different declarations yield mixed architecture', () => {
  const result = summarize([row('a', 'cdn'), row('b', 'load_balancer')])
  assert.equal(result.classification, 'mixed')
  assert.deepEqual(result.declaredKinds, ['cdn', 'load_balancer'])
})
test('unknown entries prevent an unsupported overall classification', () => {
  const result = summarize([row('a', 'cdn'), row('b', 'unknown')])
  assert.equal(result.classification, 'unknown')
  assert.equal(result.counts.unknown, 1)
  assert.deepEqual(result.declaredKinds, ['cdn'])
})
test('conflicting declarations for one identity remain unresolved', () => {
  const result = summarize([row('a', 'cdn'), row('a', 'direct')])
  assert.equal(result.classification, 'unknown')
  assert.equal(result.counts.conflicts, 1)
  assert.deepEqual(result.declaredKinds, [])
})
test('duplicates do not increase distinct counts', () => {
  const result = summarize([row('a', 'cdn'), row('a', 'cdn')])
  assert.equal(result.classification, 'cdn')
  assert.equal(result.counts.distinctIds, 1)
  assert.deepEqual(result.issues, [{ index: 1, code: 'duplicate_declaration' }])
})
test('empty or invalid records preserve uncertainty', () => {
  assert.equal(summarize([]).classification, 'unknown')
  const result = summarize([row('a', 'direct'), null, row('b', 'unsupported')])
  assert.equal(result.classification, 'unknown')
  assert.equal(result.issues.length, 2)
  assert.throws(() => summarize({}), TypeError)
})
test('ordering and repeat evaluation do not change summary or input', () => {
  const input = Object.freeze([Object.freeze(row('a', 'reverse_proxy')), Object.freeze(row('b', 'cdn'))])
  assert.deepEqual(summarize(input), summarize([...input].reverse()))
  assert.deepEqual(summarize(input), summarize(input))
})

test('conflicts identify the row that introduces a distinct declaration', () => {
  const result = summarize([row('a', 'cdn'), row('a', 'reverse_proxy')])
  assert.deepEqual(result.issues, [{ index: 1, code: 'conflicting_declaration' }])
  assert.equal(result.counts.conflicts, 1)
  assert.equal(result.classification, 'unknown')
})
test('duplicate and contradictory rows receive distinct diagnostics', () => {
  const result = summarize([row('a', 'direct'), row('a', 'direct'), row('a', 'cdn'), row('a', 'cdn'), row('a', 'unknown')])
  assert.deepEqual(result.issues, [
    { index: 1, code: 'duplicate_declaration' },
    { index: 2, code: 'conflicting_declaration' },
    { index: 3, code: 'duplicate_declaration' },
    { index: 4, code: 'conflicting_declaration' },
  ])
  assert.equal(result.counts.conflicts, 1)
})
test('multiple conflicting identities are counted separately', () => {
  const result = summarize([row('a', 'cdn'), row('b', 'load_balancer'), row('a', 'unknown'), row('b', 'reverse_proxy')])
  assert.equal(result.counts.conflicts, 2)
  assert.equal(result.classification, 'unknown')
  assert.deepEqual(result.issues, [
    { index: 2, code: 'conflicting_declaration' },
    { index: 3, code: 'conflicting_declaration' },
  ])
})

test('mixed known declarations and unknown rows retain partial information', () => {
  const result = summarize([row('a', 'cdn'), row('b', 'reverse_proxy'), row('c', 'unknown')])
  assert.equal(result.classification, 'unknown')
  assert.deepEqual(result.declaredKinds, ['cdn', 'reverse_proxy'])
  assert.deepEqual(result.counts, { records: 3, distinctIds: 3, unknown: 1, conflicts: 0 })
  assert.equal(result.incomplete, true)
})
test('distinct declared components do not imply their connection order', () => {
  const records = [row('component-a', 'cdn'), row('component-b', 'load_balancer'), row('component-c', 'reverse_proxy')]
  assert.deepEqual(summarize(records), summarize([...records].reverse()))
  assert.equal(summarize(records).classification, 'mixed')
})
test('sparse and invalid rows cannot inflate distinct identities', () => {
  const records = Array(3)
  records[1] = row('a', 'direct')
  const result = summarize(records)
  assert.deepEqual(result.counts, { records: 3, distinctIds: 1, unknown: 0, conflicts: 0 })
  assert.deepEqual(result.issues, [{ index: 0, code: 'invalid_declaration' }, { index: 2, code: 'invalid_declaration' }])
  assert.equal(result.classification, 'unknown')
})
test('special and case-sensitive identifiers remain distinct', () => {
  const result = summarize(['__proto__', 'constructor', 'A', 'a'].map(id => row(id, 'direct')))
  assert.equal(result.counts.distinctIds, 4)
  assert.equal(result.classification, 'direct')
  assert.deepEqual(result.issues, [])
})
