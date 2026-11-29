import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('main workbench navigation excludes ARTEX and anti-forensics', () => {
  for (const file of ['../lib/redteam/client.js', '../client.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    const start = source.indexOf('const tabSections = [')
    const end = source.indexOf('const tabs = tabSections.flatMap', start)
    assert.ok(start >= 0 && end > start, file)
    const nav = source.slice(start, end)
    assert.doesNotMatch(nav, /\['(?:artex|antiforensics)',/, file)
    for (const id of ['overview', 'sessions', 'intel', 'knowledge-center', 'guide', 'env', 'agents', 'report']) {
      assert.ok(nav.includes("['" + id + "',"), file + ': ' + id)
    }
  }
})
