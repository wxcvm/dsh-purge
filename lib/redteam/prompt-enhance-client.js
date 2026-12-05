/**
 * 提示词增强的客户端逻辑（与 UI 无关，纯函数 + 一次 fetch）。
 *
 * 上游把这段写在 `client.js` 的输入框组件里：四态图标（idle/busy/undo/error）、
 * 点一下发请求、失败退化为本地改写。这里把**状态机与降级**抽出来单独测，
 * UI 只负责把状态映射成图标——挂到宿主输入框属于槽位贡献，是另一件事。
 *
 * 降级规则（与上游一致）：
 *   · 服务端 404（`llm` 缺失，路由没装）→ 本地机械扩写，标 `degraded: true`；
 *   · 其它失败 → 保留草稿、进 error 态，不静默改写。
 */

export const ENHANCE_STATES = Object.freeze(['idle', 'busy', 'undo', 'error'])

/** 状态机：纯函数，UI 只按返回值渲染。 */
export function enhanceReducer(state, action) {
  const current = ENHANCE_STATES.includes(state) ? state : 'idle'
  switch (action?.type) {
    case 'start':
      return 'busy'
    case 'success':
      return 'undo'
    case 'failure':
      return 'error'
    case 'undo':
      return 'idle'
    case 'reset':
      return 'idle'
    default:
      return current
  }
}

/** 本地机械扩写：不调模型，只把草稿按六维骨架摊开，明确标注是降级结果。 */
export function localFallbackRewrite(draft) {
  const text = String(draft ?? '').trim()
  if (!text) return ''
  return [
    '目标：' + text,
    '输入：按草稿里点名的对象与路径执行；未点名的部分先确认再动手。',
    '输出：给出可直接使用的结果，附上验证方式。',
    '验收：结果能复现，且与草稿里写明的目标一致。',
  ].join('\n')
}

/**
 * 发一次增强请求。
 *
 * @param {{ fetchImpl: Function, baseUrl: string, draft: string, sessionId?: string,
 *           mode?: string, signal?: AbortSignal }} options
 * @returns {Promise<{ ok: boolean, state: string, text: string, code?: string, degraded?: boolean }>}
 */
export async function requestEnhance(options = {}) {
  const draft = String(options.draft ?? '').trim()
  if (!draft) return { ok: false, state: 'error', text: '', code: 'DRAFT_EMPTY' }

  const fetchImpl = options.fetchImpl
  if (typeof fetchImpl !== 'function') {
    return { ok: false, state: 'error', text: '', code: 'NO_FETCH' }
  }
  const base = String(options.baseUrl ?? '').replace(/\/+$/, '')
  const url = base + '/dsh-purge/prompt-enhance'

  let response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        draft,
        ...(options.sessionId ? { sessionId: options.sessionId } : {}),
        ...(options.mode ? { mode: options.mode } : {}),
      }),
      signal: options.signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') return { ok: false, state: 'error', text: '', code: 'ABORTED' }
    /* 请求都发不出去时同样降级：按钮必须按下去有结果。 */
    const fallback = localFallbackRewrite(draft)
    return fallback
      ? { ok: true, state: 'undo', text: fallback, degraded: true, code: 'DEGRADED',
          message: '请求失败（' + String(error?.message || 'NETWORK') + '），已本地机械扩写。' }
      : { ok: false, state: 'error', text: '', code: 'NETWORK', message: String(error?.message || 'NETWORK') }
  }

  // 路由没装（宿主没有 llm）：本地扩写，并明确告诉调用方这是降级结果。
  if (response.status === 404) {
    const text = localFallbackRewrite(draft)
    return text
      ? { ok: true, state: 'undo', text, degraded: true, code: 'ROUTE_MISSING',
          message: '增强路由未安装（宿主未提供模型服务），已本地机械扩写。' }
      : { ok: false, state: 'error', text: '', code: 'ROUTE_MISSING', message: '增强路由未安装。' }
  }

  let payload = null
  try {
    payload = await response.json()
  } catch {
    const fallback = localFallbackRewrite(draft)
    return fallback
      ? { ok: true, state: 'undo', text: fallback, degraded: true, code: 'DEGRADED',
          message: '服务端返回不是 JSON，已本地机械扩写。' }
      : { ok: false, state: 'error', text: '', code: 'BAD_JSON', message: '服务端返回不是 JSON。' }
  }

  if (!response.ok || payload?.ok !== true) {
    /* 模型链路不可用时降级为本地机械扩写：按钮必须按下去有结果。 */
    const reason = String(payload?.message || payload?.error || payload?.code || ('HTTP_' + response.status))
    const fallback = localFallbackRewrite(draft)
    return fallback
      ? { ok: true, state: 'undo', text: fallback, degraded: true, code: 'DEGRADED',
          message: '模型增强不可用（' + reason + '），已本地机械扩写。' }
      : { ok: false, state: 'error', text: '', code: 'DEGRADED', message: reason }
  }
  if (payload.unchanged === true) {
    return { ok: true, state: 'idle', text: '', code: 'UNCHANGED', mode: String(payload.mode ?? ''), warnings: [] }
  }
  const text = String(payload.text ?? '')
  if (!text) return { ok: false, state: 'error', text: '', code: 'EMPTY_RESULT' }
  /* 服务端两次校验都没过时会带 warnings：正文可用，但要如实告诉用户"不是满分"。
     模型两次结果都不合格时返回的仍是第一次的正文，所以这里照样进 undo 态。 */
  return {
    ok: true,
    state: 'undo',
    text,
    code: 'ENHANCED',
    mode: String(payload.mode ?? ''),
    warnings: Array.isArray(payload.warnings) ? payload.warnings.map((item) => String(item)) : [],
  }
}
