/**
 * Hindsight HTTP 客户端（唯一会发网络请求的文件；纯逻辑仍在同目录其余模块）。
 *
 * 端点与参数取自本机 Hindsight 1.2.0 的 openapi.json：
 *   POST /v1/default/banks/{bank}/memories            retain（facts，需抽取 LLM）
 *   POST /v1/default/banks/{bank}/memories/recall     注入同路径检索
 *   GET  /v1/default/banks/{bank}/memories/list       快照
 *   PATCH /v1/default/banks/{bank}/memories/{id}      改文本 / 失效 / 恢复（不走抽取 LLM）
 *   POST /v1/default/banks/{bank}/consolidate         事实 → observation
 *   GET  /v1/default/banks/{bank}/operations          抽取失败原因
 */

export function classifyFailure(error) {
  const text = String(error && error.message ? error.message : error)
  if (/ProviderAuthError|401|403|api key|Authentication/i.test(text)) {
    return { kind: 'provider-auth', detail: text.slice(0, 400) }
  }
  if (/timeout|ETIMEDOUT|aborted/i.test(text)) return { kind: 'timeout', detail: text.slice(0, 400) }
  if (/ECONNREFUSED|fetch failed/i.test(text)) return { kind: 'offline', detail: text.slice(0, 400) }
  return { kind: 'error', detail: text.slice(0, 400) }
}

export function createMemoryClient(options) {
  const opts = options && typeof options === 'object' ? options : {}
  const baseUrl = String(opts.baseUrl || 'http://127.0.0.1:8888').replace(/\/+$/, '')
  const bank = String(opts.bank || 'coding-agent::purge')
  const token = opts.token ? String(opts.token) : ''
  const root = `${baseUrl}/v1/default/banks/${encodeURIComponent(bank)}`
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 60_000

  async function request(method, path, body) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(`${root}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      })
      const text = await response.text()
      let parsed = null
      try { parsed = text ? JSON.parse(text) : null } catch { parsed = { raw: text.slice(0, 2000) } }
      if (!response.ok) {
        const detail = parsed && (parsed.detail || parsed.error_message || parsed.error || parsed.raw)
        throw new Error(`HTTP ${response.status}: ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`)
      }
      return parsed
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    bank,
    baseUrl,
    health: async () => {
      const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(5000) })
      return response.ok ? response.json() : null
    },
    stats: () => request('GET', '/stats'),
    listMemories: (params) => {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries(params || {})) {
        if (value === undefined || value === null || value === '') continue
        query.set(key, String(value))
      }
      const suffix = query.toString() ? `?${query}` : ''
      return request('GET', `/memories/list${suffix}`)
    },
    recall: (body) => request('POST', '/memories/recall', body),
    retain: (items, extra) => request('POST', '/memories', { items, async: false, ...(extra || {}) }),
    getMemory: (id) => request('GET', `/memories/${encodeURIComponent(id)}`),
    patchMemory: (id, body) => request('PATCH', `/memories/${encodeURIComponent(id)}`, body),
    consolidate: () => request('POST', '/consolidate', {}),
    operations: (limit = 5) => request('GET', `/operations?limit=${Number(limit) || 5}`),
    pages: (params) => {
      const query = new URLSearchParams({ detail: 'metadata', limit: '50', ...(params || {}) })
      return request('GET', `/mental-models?${query.toString()}`)
    },
    directives: () => request('GET', '/directives?active_only=true'),
  }
}

/** 把 /memories/list 的不同返回形状收敛成数组。 */
export function asRecords(payload) {
  if (Array.isArray(payload)) return payload
  if (!payload || typeof payload !== 'object') return []
  for (const key of ['items', 'memories', 'results', 'data', 'records']) {
    if (Array.isArray(payload[key])) return payload[key]
  }
  return []
}
