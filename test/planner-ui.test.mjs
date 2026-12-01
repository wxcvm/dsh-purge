import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const client = readFileSync(new URL('../lib/redteam/client.js', import.meta.url), 'utf8')
const embedded = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const store = readFileSync(new URL('../lib/redteam/store-core.js', import.meta.url), 'utf8')

test('作战台注册「计划」页签并渲染 PlannerTab', () => {
  assert.match(client, /\['planner', '计划'\]/)
  assert.match(client, /function PlannerTab\(props\)/)
  assert.match(client, /st\.tab === 'planner'\) body = h\(PlannerTab/)
})

test('计划页签调用 planSuite，不直接发起网络请求', () => {
  const start = client.indexOf('function PlannerTab(props)')
  assert.ok(start > 0)
  const body = client.slice(start, start + 4000)
  assert.match(body, /op: 'planSuite'/)
  assert.equal(/fetch\(|XMLHttpRequest/.test(body), false, '规划页签不应自行发起网络请求')
})

test('planSuite 在 store-core 中先于靶标依赖处理', () => {
  const opIndex = store.indexOf("op === 'planSuite'")
  const guardIndex = store.indexOf("items: [], total: 0, stats: null, segments: []")
  assert.ok(opIndex > 0)
  assert.ok(guardIndex > 0)
  assert.ok(opIndex < guardIndex, 'planSuite 不能排在「无靶标」兜底之后')
  assert.equal((store.match(/op === 'planSuite'/g) || []).length, 1, '只保留一处 planSuite 分支')
})

test('嵌入客户端与源文件一致地包含计划页签', () => {
  assert.match(embedded, /\['planner', '计划'\]/)
  assert.match(embedded, /op: 'planSuite'/)
})
