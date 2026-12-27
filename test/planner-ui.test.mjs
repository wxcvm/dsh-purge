import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const client = readFileSync(new URL('../lib/redteam/client.js', import.meta.url), 'utf8')
const embedded = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const store = readFileSync(new URL('../lib/redteam/store-core.js', import.meta.url), 'utf8')

test('作战台注册「计划」页签并渲染 PlannerTab', () => {
  assert.match(client, /id: 'planner', title: '计划'/)
  assert.match(client, /function PlannerTab\(props\)/)
  assert.match(client, /st\.tab === 'planner'\) body = h\(PlannerTab/)
})

test('计划页签按分域调用三个 planSuite，不直接发起网络请求', () => {
  const start = client.indexOf('function PlannerTab(props)')
  assert.ok(start > 0)
  const body = client.slice(start, start + 9000)
  assert.match(body, /'planSuite'/)
  assert.match(body, /'attackPlanSuite'/)
  assert.match(body, /'agentPlanSuite'/)
  assert.match(body, /const suiteOp = /)
  assert.equal(/fetch\(|XMLHttpRequest/.test(body), false, '规划页签不应自行发起网络请求')
})

test('三个 planSuite 分支在 store-core 中都先于靶标依赖处理', () => {
  const guardIndex = store.indexOf("items: [], total: 0, stats: null, segments: []")
  assert.ok(guardIndex > 0)
  for (const op of ['planSuite', 'attackPlanSuite', 'agentPlanSuite']) {
    const opIndex = store.indexOf("op === '" + op + "'")
    assert.ok(opIndex > 0, op + ' 分支必须存在')
    assert.ok(opIndex < guardIndex, op + ' 不能排在「无靶标」兜底之后')
    assert.equal((store.match(new RegExp("op === '" + op + "'", 'g')) || []).length, 1, op + ' 只保留一处分支')
  }
})

test('嵌入客户端与源文件一致地包含计划页签', () => {
  assert.match(embedded, /id: 'planner', title: '计划'/)
  assert.match(embedded, /'attackPlanSuite'/)
  assert.match(embedded, /'agentPlanSuite'/)
})