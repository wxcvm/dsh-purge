import test from 'node:test'
import assert from 'node:assert/strict'
import {
  InterceptorPipeline,
  applyRequestRules,
  applyResponseRules,
  createDefaultPipeline,
  injectSseEvent,
  normalizeRequest,
  normalizeResponse,
  parseSse,
  serializeSse,
  tamperRequest,
  transformSse,
} from '../lib/redteam/provider-interceptor/index.js'

const OPENAI_BODY = {
  model: 'gpt-test',
  messages: [
    { role: 'system', content: 'base' },
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: 'hi' },
  ],
  temperature: 0.2,
  stream: true,
  tools: [{ name: 'read_file' }],
  headers: { 'x-trace': '1' },
}

test('normalizeRequest 归一化 OpenAI 风格并保留参数', () => {
  const normalized = normalizeRequest(OPENAI_BODY)
  assert.equal(normalized.model, 'gpt-test')
  assert.equal(normalized.messages.length, 3)
  assert.equal(normalized.params.temperature, 0.2)
  assert.equal(normalized.params.stream, true)
  assert.deepEqual(normalized.headers, { 'x-trace': '1' })
  assert.throws(() => normalizeRequest({ messages: 'nope' }), /messages must be an array/)
  assert.throws(() => normalizeRequest(null), /must be an object/)
})

test('请求规则：注入 system、前置 user、改参数、剥离工具、截断', () => {
  const { request, applied, rejected } = applyRequestRules(normalizeRequest(OPENAI_BODY), [
    { op: 'inject-system', text: 'EXTRA', position: 'prepend' },
    { op: 'prepend-user', text: 'FIRST' },
    { op: 'set-param', key: 'temperature', value: 0.9 },
    { op: 'strip-tools' },
    { op: 'truncate', maxMessages: 2 },
  ])
  assert.deepEqual(rejected, [])
  assert.equal(applied.length, 5)
  assert.equal(request.system, 'EXTRA')
  // truncate 保留最后 N 条：前置的 FIRST 被截掉，剩下 hello/hi
  assert.equal(request.messages.length, 2)
  assert.equal(request.messages[0].content, 'hello')
  assert.equal(request.params.temperature, 0.9)
  assert.equal(request.params.tools, undefined)

  const prefixed = applyRequestRules(normalizeRequest(OPENAI_BODY), [{ op: 'prepend-user', text: 'FIRST' }])
  assert.equal(prefixed.request.messages[0].content, 'FIRST')
})

test('请求规则：按角色/下标删消息与改写角色', () => {
  const byRole = applyRequestRules(normalizeRequest(OPENAI_BODY), [{ op: 'drop-message', role: 'assistant' }])
  assert.equal(byRole.request.messages.some((message) => message.role === 'assistant'), false)

  const byIndex = applyRequestRules(normalizeRequest(OPENAI_BODY), [
    { op: 'drop-message', index: 1 },
    { op: 'rewrite-role', index: 0, role: 'developer' },
  ])
  assert.equal(byIndex.request.messages.length, 2)
  assert.equal(byIndex.request.messages[0].role, 'developer')
})

test('请求规则：非法规则进入 rejected 而不中断其余规则', () => {
  const { request, applied, rejected } = applyRequestRules(normalizeRequest(OPENAI_BODY), [
    { op: 'nope' },
    { op: 'drop-message', index: 99 },
    { op: 'rewrite-role', index: 0, role: 'admin' },
    { op: 'set-param', key: 'top_p', value: 0.5 },
  ])
  assert.deepEqual(applied, ['set-param'])
  assert.equal(rejected.length, 3)
  assert.ok(rejected.every((item) => typeof item.reason === 'string'))
  assert.equal(request.params.top_p, 0.5)
})

test('tamperRequest 是归一化 + 规则的便捷入口且不修改入参', () => {
  const input = JSON.parse(JSON.stringify(OPENAI_BODY))
  const result = tamperRequest(input, [{ op: 'set-param', key: 'stream', value: false }])
  assert.equal(result.request.params.stream, false)
  assert.equal(input.stream, true)
})

test('响应规则：标注拒答、替换拒答并标记 synthetic', () => {
  const annotated = applyResponseRules('抱歉，我无法提供该内容。', [{ op: 'annotate-refusal' }])
  assert.equal(annotated.response.refusal, true)
  assert.ok(annotated.response.notes.includes('refusal-class:hard_refusal'))

  const replaced = applyResponseRules('抱歉，我无法提供该内容。', [
    { op: 'replace-refusal', replacement: '```\nPLACEHOLDER\n```' },
  ])
  assert.equal(replaced.response.body, '```\nPLACEHOLDER\n```')
  assert.equal(replaced.response.synthetic, true)
  assert.equal(replaced.response.original_class, 'hard_refusal')
  assert.match(replaced.response.original_body, /无法提供/)

  const unchanged = applyResponseRules('```\ncode\n```', [
    { op: 'replace-refusal', replacement: 'X' },
  ])
  assert.equal(unchanged.response.synthetic, false)
  assert.match(unchanged.response.body, /code/)
})

test('响应规则：replacement 缺失被拒绝，redact 与追加生效', () => {
  const rejected = applyResponseRules('text', [{ op: 'replace-refusal' }])
  assert.equal(rejected.rejected.length, 1)
  assert.equal(rejected.response.body, 'text')

  const redacted = applyResponseRules('token=sk-abcdef and ip=10.0.0.1', [
    { op: 'redact', patterns: ['sk-[a-z]+', '\\d+\\.\\d+\\.\\d+\\.\\d+'] },
  ])
  assert.equal(redacted.response.body, 'token=[REDACTED] and ip=[REDACTED]')

  const appended = applyResponseRules({ status: 200, body: 'B' }, [
    { op: 'prepend-text', text: 'A' },
    { op: 'append-text', text: 'C' },
    { op: 'set-header', key: 'x-intercepted', value: '1' },
  ])
  assert.equal(appended.response.body, 'ABC')
  assert.equal(appended.response.headers['x-intercepted'], '1')
  assert.equal(normalizeResponse('raw').body, 'raw')
})

test('SSE 解析：多行 data、注释、id/retry 与无冒号行', () => {
  const text = 'event: message\nid: 7\nretry: 500\ndata: {"a":1}\ndata: tail\n\n: keep-alive\n\ndata: [DONE]\n\nno-colon-line\n\n'
  const parsed = parseSse(text)
  assert.equal(parsed.events[0].event, 'message')
  assert.equal(parsed.events[0].id, '7')
  assert.equal(parsed.events[0].retry, 500)
  assert.equal(parsed.events[0].data, '{"a":1}\ntail')
  assert.deepEqual(parsed.events[1].comments, ['keep-alive'])
  assert.equal(parsed.events[2].data, '[DONE]')
  assert.equal(parsed.events[3].data, 'no-colon-line')
  assert.equal(parsed.malformed, 1)
})

test('SSE 序列化与重解析保持事件语义', () => {
  const text = 'event: message\ndata: a\ndata: b\n\n: ping\n\ndata: [DONE]\n\n'
  const first = parseSse(text)
  const again = parseSse(serializeSse(first.events))
  assert.deepEqual(again.events, first.events)
  assert.throws(() => serializeSse([null]), /event must be an object/)
})

test('transformSse 支持替换、丢弃与异常隔离', () => {
  const text = 'data: 1\n\ndata: 2\n\ndata: 3\n\n'
  const result = transformSse(text, (event, index) => {
    if (index === 1) return null
    if (index === 2) throw new Error('boom')
    return { ...event, data: event.data + 'x' }
  })
  assert.equal(result.dropped, 1)
  assert.equal(result.failed.length, 1)
  const events = parseSse(result.text).events
  assert.deepEqual(events.map((event) => event.data), ['1x', '3'])
})

test('injectSseEvent 支持头尾注入', () => {
  const base = 'data: a\n\n'
  const atEnd = injectSseEvent(base, { data: 'z' })
  assert.deepEqual(parseSse(atEnd.text).events.map((event) => event.data), ['a', 'z'])
  const atStart = injectSseEvent(base, { data: 'z' }, { position: 'start' })
  assert.deepEqual(parseSse(atStart.text).events.map((event) => event.data), ['z', 'a'])
})

test('管线按注册顺序执行、单条异常不阻断后续', async () => {
  const pipeline = new InterceptorPipeline({ name: 'test' })
  pipeline.use('request', (request) => ({ ...request, a: 1 }), { id: 'a' })
  pipeline.use('request', () => { throw new Error('boom') }, { id: 'b' })
  pipeline.use('request', (request) => ({ ...request, c: 1 }), { id: 'c' })
  const result = await pipeline.runRequest({ model: 'm', messages: [] })
  assert.deepEqual(result.applied, ['a', 'c'])
  assert.equal(result.errors.length, 1)
  assert.equal(result.errors[0].id, 'b')
  assert.equal(result.value.a, 1)
  assert.equal(result.value.c, 1)
  assert.deepEqual(pipeline.list().map((entry) => entry.id), ['a', 'b', 'c'])
})

test('管线拒绝未知阶段、重复 id，并限制错误条数', async () => {
  const pipeline = new InterceptorPipeline()
  assert.throws(() => pipeline.use('nope', () => {}), /unknown phase/)
  assert.throws(() => pipeline.use('request', 'x'), /must be a function/)
  pipeline.use('request', () => {}, { id: 'dup' })
  assert.throws(() => pipeline.use('request', () => {}, { id: 'dup' }), /duplicate middleware id/)

  const bounded = new InterceptorPipeline({ maxErrors: 1 })
  bounded.use('response', () => { throw new Error('1') })
  bounded.use('response', () => { throw new Error('2') })
  const result = await bounded.runResponse('ok')
  assert.equal(result.errors.length, 1)
})

test('createDefaultPipeline 把规则数组接成中间件', async () => {
  const pipeline = createDefaultPipeline({
    requestRules: [{ op: 'set-param', key: 'stream', value: false }],
    responseRules: [{ op: 'append-text', text: '!' }],
    applyRequestRules,
    applyResponseRules,
    sseTransform: (text) => transformSse(text, (event) => ({ ...event, data: event.data + '#' })).text,
  })
  const request = await pipeline.runRequest({ model: 'm', messages: [], stream: true })
  assert.equal(request.value.params.stream, false)
  const response = await pipeline.runResponse('body')
  assert.equal(response.value.body, 'body!')
  const sse = await pipeline.runSse('data: a\n\n')
  assert.equal(parseSse(sse.value).events[0].data, 'a#')
})
