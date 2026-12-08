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
