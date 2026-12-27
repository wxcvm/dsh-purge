import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { WORKBENCH_PAGES } from '../lib/redteam/navigation-model.js'

test('main workbench navigation excludes anti-forensics', () => {
  const pageIds = WORKBENCH_PAGES.map((page) => page.id)
  assert.equal(pageIds.includes('antiforensics'), false)
  for (const id of ['overview', 'sessions', 'intel', 'knowledge-center', 'guide', 'env', 'agents', 'report']) {
    assert.ok(pageIds.includes(id), id)
  }
  for (const file of ['../lib/redteam/client.js', '../client.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    assert.match(source, /const tabSections = workbenchGroupsModel\.map/, file)
    assert.doesNotMatch(source, /\['antiforensics',/, file)
  }
})
