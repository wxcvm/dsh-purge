import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CLEAN_NAV_GROUPS, CLEAN_PAGES, WORKBENCH_NAV_GROUPS, WORKBENCH_PAGES, findNavigationIssues,
} from '../lib/redteam/navigation-model.js'

test('navigation model has no ungrouped or duplicated pages', () => {
  assert.deepEqual(findNavigationIssues(), [])
  assert.equal(CLEAN_PAGES.some((page) => page.id === 'skills'), false, '技能库只在作战台维护')
  assert.equal(WORKBENCH_PAGES.some((page) => page.id === 'skills'), true)
  assert.equal(CLEAN_PAGES.some((page) => page.id === 'enhance'), true)
  assert.ok(CLEAN_NAV_GROUPS.find((group) => group.id === 'prompt').items.includes('enhance'))
  assert.ok(CLEAN_NAV_GROUPS.find((group) => group.id === 'host').items.includes('patches'))
  assert.ok(WORKBENCH_NAV_GROUPS.find((group) => group.id === 'resources').items.includes('skills'))
})
