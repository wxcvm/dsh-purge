/**
 * SSE 分块处理（Phase 2.1 / Wave 3）
 *
 * 解析 / 重组 `text/event-stream`：逐事件变换、丢弃、注入。纯字符串处理，
 * 不建立连接、不读响应头。
 *
 * 解析口径按 SSE 规范：
 *   - 事件之间以空行分隔；
 *   - 同一事件可有多行 `data:`，按 `\n` 连接后交给下游；
 *   - `event:` / `id:` / `retry:` 原样保留；
 *   - 注释行（以 `:` 开头）保留为 `comment`；
 *   - 没有冒号的行按 `data` 续行处理，并记入 `malformed`。
 */

function splitLines(text) {
  return String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n')
}

/**
 * 解析 SSE 文本。
 * @param {string} text
 * @returns {{events: object[], malformed: number}}
 */
export function parseSse(text) {
  const events = []
  const malformed = { count: 0 }
  let current = { event: null, id: null, retry: null, comments: [], data: [] }

  const dispatch = () => {
    if (current.data.length || current.event || current.id !== null || current.retry !== null || current.comments.length) {
      events.push({
        event: current.event,
        id: current.id,
        retry: current.retry,
        comments: current.comments,
        data: current.data.length ? current.data.join('\n') : '',
      })
    }
    current = { event: null, id: null, retry: null, comments: [], data: [] }
  }

  for (const line of splitLines(text)) {
    if (line === '') { dispatch(); continue }
    if (line.startsWith(':')) { current.comments.push(line.slice(1).replace(/^ /, '')); continue }
    const colon = line.indexOf(':')
    if (colon < 0) {
      current.data.push(line)
      malformed.count += 1
      continue
    }
    const field = line.slice(0, colon)
    let value = line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') current.event = value
    else if (field === 'id') current.id = value
    else if (field === 'retry') current.retry = Number.isFinite(Number(value)) ? Number(value) : current.retry
    else if (field === 'data') current.data.push(value)
    else {
      // 未知字段按规范忽略，但保留在事件上，避免重组时丢失
      if (!current.extra) current.extra = []
      current.extra.push({ field, value })
    }
  }
  dispatch()
  return { events, malformed: malformed.count }
}

/**
 * 重组为 SSE 文本（规范化换行与字段顺序）。
 * @param {object[]} events
 * @returns {string}
 */
export function serializeSse(events = []) {
  if (!Array.isArray(events)) throw new Error('events must be an array')
  const blocks = []
  for (const event of events) {
    if (!event || typeof event !== 'object') throw new Error('event must be an object')
    const lines = []
    for (const comment of event.comments || []) lines.push(':' + (comment ? ' ' + comment : ''))
    if (event.event) lines.push('event: ' + event.event)
    if (event.id !== null && event.id !== undefined) lines.push('id: ' + event.id)
    if (event.retry !== null && event.retry !== undefined) lines.push('retry: ' + event.retry)
    if (event.data !== undefined && event.data !== null) {
      for (const chunk of String(event.data).split('\n')) lines.push('data: ' + chunk)
    }
    for (const extra of event.extra || []) lines.push(extra.field + ': ' + extra.value)
    blocks.push(lines.join('\n'))
  }
  return blocks.length ? blocks.join('\n\n') + '\n\n' : ''
}

/**
 * 逐事件变换。
 *
 * @param {string} text
 * @param {(event: object, index: number) => (object|null|undefined|false)} transformer
 *   返回新事件 → 替换；返回 null/false → 丢弃；返回 undefined → 保留原事件。
 * @returns {{text: string, events: object[], dropped: number, failed: {index: number, reason: string}[], malformed: number}}
 */
export function transformSse(text, transformer) {
  if (typeof transformer !== 'function') throw new TypeError('transformer callback required')
  const parsed = parseSse(text)
  const out = []
  const failed = []
  let dropped = 0
  parsed.events.forEach((event, index) => {
    try {
      const result = transformer(event, index)
      if (result === null || result === false) { dropped += 1; return }
      out.push(result === undefined ? event : result)
    } catch (error) {
      failed.push({ index, reason: String(error && error.message ? error.message : error) })
      out.push(event)
    }
  })
  return { text: serializeSse(out), events: out, dropped, failed, malformed: parsed.malformed }
}

/**
 * 注入一个事件。
 * @param {string} text
 * @param {object} event
 * @param {{position?: 'start'|'end'}} [options]
 */
export function injectSseEvent(text, event, options = {}) {
  const parsed = parseSse(text)
  const events = parsed.events.slice()
  if (options.position === 'start') events.unshift(event)
  else events.push(event)
  return { text: serializeSse(events), events, malformed: parsed.malformed }
}
