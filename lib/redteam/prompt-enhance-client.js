/**
 * 提示词增强的客户端逻辑（与 UI 无关，纯函数 + 一次 fetch）。
 *
 * 约定：失败就是失败。模型不可用、超时、取消、输出不合格时保留草稿并返回结构化
 * 错误；绝不再用本地模板假装“已增强”。非 AI 整理是用户显式触发的独立动作。
 */

export const ENHANCE_STATES = Object.freeze(['idle', 'busy', 'undo', 'error'])
export const ENHANCE_MODES = Object.freeze(['auto', 'general', 'redteam'])

/** 状态机：纯函数，UI 只按返回值渲染。 */
export function enhanceReducer(state, action) {
  const current = ENHANCE_STATES.includes(state) ? state : 'idle'
  switch (action?.type) {
    case 'start': return 'busy'
    case 'success': return 'undo'
    case 'failure': return 'error'
    case 'undo': return 'idle'
    case 'reset': return 'idle'
    default: return current
  }
}

export function nextEnhanceMode(current) {
  const index = ENHANCE_MODES.indexOf(current)
  return ENHANCE_MODES[(index + 1 + ENHANCE_MODES.length) % ENHANCE_MODES.length]
}

export function enhanceModeLabel(mode, resolved = '') {
  if (mode === 'redteam') return '红队方案'
  if (mode === 'general') return '通用改写'
  const target = resolved === 'redteam' ? '红队方案' : resolved === 'general' ? '通用改写' : '自动'
  return '自动 → ' + target
}

/**
 * 确定性的非 AI 整理：只修剪行尾空白、统一换行、压缩多余空行，不新增内容。
 * 只有用户显式点击“非 AI 整理”时才调用，不作为增强失败的回退。
 */
export function basicTidy(draft) {
  const text = String(draft ?? '').replace(/\r\n?/g, '\n')
  return text.split('\n').map((line) => line.replace(/[ \t]+$/g, '')).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim()
}

function errorResult(code, message, extra = {}) {
  return { ok: false, state: 'error', text: '', code: String(code || 'ERROR'), message: String(message || code || '增强失败'), ...extra }
}

/**
 * 发一次增强请求。
 * @returns {Promise<{ok:boolean,state:string,text:string,code?:string,message?:string,mode?:string,engine?:string,quality?:object,issues?:string[]}>}
 */
export async function requestEnhance(options = {}) {
  const draft = String(options.draft ?? '').trim()
  if (!draft) return errorResult('DRAFT_EMPTY', '先输入需要增强的内容。')
  const fetchImpl = options.fetchImpl
  if (typeof fetchImpl !== 'function') return errorResult('NO_FETCH', '当前环境无法发起增强请求。')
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
    if (error?.name === 'AbortError') return errorResult('ABORTED', '已取消，草稿保持不变。')
    return errorResult('NETWORK', '请求失败（' + String(error?.message || 'NETWORK') + '），草稿保持不变。', { retryable: true })
  }
  if (response.status === 404) return errorResult('ROUTE_MISSING', '提示词增强路由未安装，请更新并重启插件。', { retryable: true })
  let payload = null
  try { payload = await response.json() } catch { return errorResult('BAD_JSON', '服务端返回不是 JSON，草稿保持不变。', { retryable: true }) }
  if (!response.ok || payload?.ok !== true) {
    const code = String(payload?.code || payload?.error || ('HTTP_' + response.status))
    const message = String(payload?.message || payload?.error || code)
    return errorResult(code, message, {
      retryable: payload?.retryable !== false && response.status >= 500,
      ...(Array.isArray(payload?.issues) ? { issues: payload.issues.map(String) } : {}),
      ...(Array.isArray(payload?.checks) ? { checks: payload.checks } : {}),
      requestId: payload?.requestId,
    })
  }
  const mode = String(payload.mode || payload.mode_resolved || '')
  const engine = String(payload.engine || '')
  const quality = payload.quality && typeof payload.quality === 'object' ? payload.quality : null
  if (payload.unchanged === true) {
    return { ok: true, state: 'idle', unchanged: true, text: '', code: 'UNCHANGED', mode, engine, quality: quality || { passed: true, checks: [], warnings: [] } }
  }
  const text = String(payload.text ?? '')
  if (!text) return errorResult('EMPTY_RESULT', '模型没有返回可用结果，草稿保持不变。', { retryable: true })
  return {
    ok: true, state: 'undo', text, code: 'ENHANCED', mode, engine,
    quality: quality || { passed: true, checks: [], warnings: [] },
    warnings: Array.isArray(quality?.warnings) ? quality.warnings.map(String) : [],
    requestId: payload.requestId,
  }
}
