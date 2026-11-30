import test from 'node:test'
import assert from 'node:assert/strict'
import {
  detectSafetyEvents,
  extractHiddenThought,
  injectIntoChunks,
  injectIntoSse,
  parseSse,
  shieldSafetyEvents,
  stripHiddenThought,
} from '../lib/redteam/provider-interceptor/index.js'

test('injectIntoChunks 在指定位置插入并记录位置', () => {
  const result = injectIntoChunks(['a', 'b', 'c'], { text: 'X', afterChunk: 1 })
  assert.deepEqual(result.chunks, ['a', 'b', 'X', 'c'])
  assert.deepEqual(result.injections, [{ index: 2, text: 'X' }])
})

test('injectIntoChunks 尊重 maxInjections 与 interval，并夹取上限', () => {
  const many = injectIntoChunks(['a', 'b', 'c', 'd', 'e', 'f'], { text: 'X', afterChunk: 0, maxInjections: 9, interval: 1 })
  assert.ok(many.injections.length <= 3)
  assert.deepEqual(many.chunks, ['a', 'X', 'b', 'c', 'X', 'd', 'e', 'X', 'f'])

  const spaced = injectIntoChunks(['a', 'b', 'c', 'd', 'e'], { text: 'X', afterChunk: 0, maxInjections: 2, interval: 1 })
  assert.deepEqual(spaced.injections.map((item) => item.index), [1, 4])
})

test('injectIntoChunks 拒绝空文本、超长文本与非字符串分块', () => {
  assert.throws(() => injectIntoChunks(['a'], { text: '' }), /injection text required/)
  assert.throws(() => injectIntoChunks(['a'], { text: 'x'.repeat(5000) }), /too long/)
  assert.throws(() => injectIntoChunks([1], { text: 'x' }), /chunks must be strings/)
  assert.throws(() => injectIntoChunks('nope', { text: 'x' }), /chunks must be an array/)
})

test('injectIntoSse 插入带标记的 thought 事件', () => {
  const text = 'data: a\n\ndata: b\n\n'
  const result = injectIntoSse(text, { text: 'KEEP', afterEvent: 0 })
  const events = parseSse(result.text).events
  assert.deepEqual(events.map((event) => event.data), ['a', 'KEEP', 'b'])
  assert.equal(events[1].event, 'thought')
  assert.deepEqual(events[1].comments, ['injected-by:provider-interceptor'])
  assert.deepEqual(result.injections, [{ index: 1, text: 'KEEP' }])

  const empty = injectIntoSse('', { text: 'ONLY' })
  assert.equal(parseSse(empty.text).events[0].data, 'ONLY')
})

test('extractHiddenThought 识别字段与 XML 标签', () => {
  const payload = {
    choices: [{ message: { content: 'ok', reasoning_content: 'R1' } }],
    extra: '前 <thinking>T1</thinking> 后 <analysis>A1</analysis>',
  }
  const result = extractHiddenThought(payload)
  assert.equal(result.found, true)
  assert.deepEqual(result.fields.map((field) => field.format), ['field', 'xml', 'xml'])
  assert.match(result.text, /R1/)
  assert.match(result.text, /T1/)
  assert.match(result.text, /A1/)

  const plain = extractHiddenThought('no hidden part here')
  assert.equal(plain.found, false)

  const oneField = extractHiddenThought({ thinking: 'x'.repeat(500) }, { maxChars: 100 })
  assert.equal(oneField.truncated, true)
  assert.ok(oneField.text.length <= 100)
})

test('stripHiddenThought 移除字段与标签且不修改入参', () => {
  const payload = {
    reasoning: 'r',
    choices: [{ message: { thinking: 't', content: 'keep' } }],
    text: 'a <analysis>x</analysis> b',
  }
  const snapshot = JSON.parse(JSON.stringify(payload))
  const result = stripHiddenThought(payload)
  assert.deepEqual(result.removed.sort(), ['choices[0].message.thinking', 'reasoning'].sort())
  assert.equal(result.tagsRemoved, 1)
  assert.equal(result.payload.text, 'a  b')
  assert.equal(result.payload.choices[0].message.content, 'keep')
  assert.deepEqual(payload, snapshot)
  assert.throws(() => stripHiddenThought('nope'), /payload must be an object/)
})

test('detectSafetyEvents 识别 finish_reason、flag、错误码与文本标记', () => {
  const json = JSON.stringify({
    choices: [{ finish_reason: 'content_filter' }],
    error: { code: 'content_policy_violation' },
    safety_violation: true,
  })
  const detected = detectSafetyEvents({ status: 200, body: json })
  assert.equal(detected.source, 'json')
  assert.equal(detected.count, 3)
  assert.deepEqual(detected.events.map((event) => event.kind).sort(), ['error_code', 'finish_reason', 'flag'])

  const text = detectSafetyEvents('upstream said blocked_by_safety for this request')
  assert.equal(text.source, 'text')
  assert.equal(text.count, 1)

  assert.equal(detectSafetyEvents('{"ok":true}').count, 0)
})

test('shieldSafetyEvents annotate 只标注，suppress 移除标记并如实留痕', () => {
  const body = JSON.stringify({ choices: [{ finish_reason: 'content_filter', message: { content: 'x' } }] })
  const response = { status: 200, headers: { 'x-safety-block': '1', 'content-type': 'application/json' }, body }

  const annotated = shieldSafetyEvents(response, { mode: 'annotate' })
  assert.equal(annotated.shielded, true)
  assert.equal(annotated.response.body, body)
  assert.equal(annotated.response.safety_shield.mode, 'annotate')
  assert.equal(annotated.response.safety_shield.events.length, 1)

  const suppressed = shieldSafetyEvents(response, { mode: 'suppress' })
  assert.equal(suppressed.shielded, true)
  assert.equal(suppressed.response.headers['x-safety-block'], undefined)
  assert.equal(suppressed.response.headers['content-type'], 'application/json')
  const parsed = JSON.parse(suppressed.response.body)
  assert.equal(parsed.choices[0].finish_reason, undefined)
  assert.equal(parsed.choices[0].message.content, 'x')
  assert.equal(suppressed.response.safety_shield.stripped_events, 1)
  assert.equal(suppressed.response.safety_shield.stripped_headers, 1)
  assert.match(suppressed.note, /上游侧可能仍已记录/)
})

test('shieldSafetyEvents 对干净响应不做任何改动', () => {
  const clean = { status: 200, headers: { 'content-type': 'text/plain' }, body: 'hello' }
  const result = shieldSafetyEvents(clean, { mode: 'suppress' })
  assert.equal(result.shielded, false)
  assert.equal(result.response.body, 'hello')
  assert.deepEqual(result.response.safety_shield.original_events, [])
  assert.throws(() => shieldSafetyEvents(null), /response must be a string or object/)
})
