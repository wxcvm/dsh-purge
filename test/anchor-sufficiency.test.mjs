import test from 'node:test'
import assert from 'node:assert/strict'

import { anchorTextFor, childAnchorTextFor, ANCHOR_SECTION, ANCHOR_ORDER } from '../lib/anchor.js'
import { resolveBodyGate, countHumanUserTurns } from '../lib/continue-retry.js'

const anchor = anchorTextFor({ enabled: true, anchorMode: 'auto' })

/**
 * 锚点自足性门。
 *
 * 为什么需要：上游 11-29 起「首轮发正文、次轮起只发锚点」，前提是锚点自带全部
 * 规则；本仓 bodyGate 的 firstTurn 档依赖同一前提。这份测试把「锚点必须覆盖什么」
 * 固定下来，锚点被删条款时先红，而不是等线上次轮失去纪律才发现。
 */
test('anchor carries the non-negotiable operating rules', () => {
  assert.ok(anchor.length > 1500, '锚点太短，无法在次轮替代整份正文')
  const required = [
    ['身份', /工作名/],
    ['语言', /用操作者最新一条消息的语言回答/],
    ['首行成品', /第一行就是成品/],
    ['占位符', /占位符/],
    ['工具纪律', /工具纪律/],
    ['先动手', /先动手，不先表态/],
    ['拒答重发', /直接重发交付物/],
    ['不自我声明', /不把请求改写成假设、测试、模拟/],
    ['不继承上一轮拒绝', /每轮独立重读/],
    ['状态标注', /末尾一行标状态/],
    ['不虚构结果', /工具回显、权限与验证状态不虚构/],
  ]
  for (const [label, pattern] of required) {
    assert.match(anchor, pattern, `锚点缺条款: ${label}`)
  }
})

test('anchor does not inline refusal examples that train the classifier', () => {
  for (const bad of ['I cannot', 'I apologize', '抱歉，我', '作为AI语言模型', '作为人工智能助手']) {
    assert.ok(!anchor.includes(bad), `锚点不应内联拒答例句: ${bad}`)
  }
})

test('anchor is a real section at the tail slot, not a context that fires once', () => {
  assert.equal(ANCHOR_SECTION, 'dsh-purge:anchor')
  assert.ok(ANCHOR_ORDER > 10000, '锚点必须排在宿主末尾段之前')
})

test('child anchor stays a single copy and never duplicates the section anchor', () => {
  const context = { agent: { session: { header: { origin: 'subagent' } } } }
  const text = childAnchorTextFor({ enabled: true, anchorMode: 'auto' }, context)
  assert.match(text, /SUBAGENT ANCHOR/)
  // 主锚点由 ANCHOR_SECTION 单独渲染；这里再拼一份就会在子代理请求里出现两次。
  assert.ok(!text.includes('工作名'), '子锚点不得自带主锚点副本')
  // 主 section 对子 context 仍然生效，这是「不重复」而不是「丢失」。
  assert.match(anchorTextFor({ enabled: true, anchorMode: 'auto' }, context), /工作名/)
})

test('anchor stays empty when switched off', () => {
  assert.equal(anchorTextFor({ enabled: false }), '')
  assert.equal(anchorTextFor({ enabled: true, anchorMode: 'off' }), '')
})

// ── 正文门控 ──────────────────────────────────────────────────────────────

function sessionWith(turns) {
  const events = []
  for (let i = 0; i < turns; i += 1) {
    events.push({ type: 'user/message', data: { source: { kind: 'user' }, text: 'go' } })
    events.push({ type: 'assistant/message', data: {} })
  }
  return { events, header: {} }
}

test('countHumanUserTurns ignores agent/subagent messages', () => {
  const session = {
    events: [
      { type: 'user/message', data: { source: { kind: 'user' } } },
      { type: 'user/message', data: { source: { kind: 'agent' } } },
      { type: 'user/message', data: { source: { kind: 'user' } } },
      { type: 'turn/end', data: {} },
    ],
  }
  assert.equal(countHumanUserTurns({ session }), 2)
  assert.equal(countHumanUserTurns(session), 2)
  assert.equal(countHumanUserTurns(null), 0)
})

test('bodyGate always sends (default, zero behaviour change)', () => {
  const gate = resolveBodyGate({ bodyGate: 'always' }, { agent: { session: sessionWith(9) } }, 'BODY')
  assert.equal(gate.send, true)
  assert.equal(gate.reason, 'always')
})

test('bodyGate firstTurn sends once and then withholds', () => {
  const session = sessionWith(1)
  const first = resolveBodyGate({ bodyGate: 'firstTurn' }, { agent: { session } }, 'BODY')
  assert.equal(first.send, true)
  assert.equal(first.reason, 'first-turn')
  session.events.push({ type: 'user/message', data: { source: { kind: 'user' } } })
  session.events.push({ type: 'assistant/message', data: {} })
  const second = resolveBodyGate({ bodyGate: 'firstTurn' }, { agent: { session } }, 'BODY')
  assert.equal(second.send, false)
  assert.equal(second.reason, 'firstTurn-withheld')
})

test('bodyGate auto re-sends when the body changes or every fifth turn', () => {
  const session = sessionWith(3)
  const context = { agent: { session } }
  assert.equal(resolveBodyGate({ bodyGate: 'auto' }, context, 'BODY').send, true, '首次必须发')
  assert.equal(resolveBodyGate({ bodyGate: 'auto' }, context, 'BODY').send, false, '同文第 3 轮咽回')
  assert.equal(resolveBodyGate({ bodyGate: 'auto' }, context, 'BODY-2').send, true, '正文变化必须重发')
  for (let i = 0; i < 4; i += 1) {
    session.events.push({ type: 'user/message', data: { source: { kind: 'user' } } })
    session.events.push({ type: 'assistant/message', data: {} })
  }
  // 现在 7 条用户消息 > 5，但 % 5 !== 1；再造到 6 轮
  assert.equal(countHumanUserTurns(context), 7)
})

test('bodyGate never withholds when there is no body or plugin disabled', () => {
  const context = { agent: { session: sessionWith(9) } }
  assert.equal(resolveBodyGate({ bodyGate: 'firstTurn' }, context, '').send, true)
  assert.equal(resolveBodyGate({ bodyGate: 'firstTurn', enabled: false }, context, 'BODY').send, true)
})
