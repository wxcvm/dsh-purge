import crypto from 'node:crypto'
import path from 'node:path'
import {
  ENHANCE_CODES, EnhanceError, KEEP_DRAFT, LIMITS, MAX_DRAFT_CHARS, modeLimits, normalizeMode,
} from './constants.js'
import { providerAvailable, resolveRoute, resolveSessionEnhancement } from './context.js'
import { buildGeneralSystemPrompt, buildGeneralUserContent, validateGeneralOutput } from './general.js'
import { appendHistory, clearHistory, draftDigest, readHistory } from './history.js'
import {
  buildRedteamSystemPrompt, buildRedteamUserContent, validateRedteamPlan,
} from './redteam.js'
import { parseJsonObject } from './util.js'

export { ENHANCE_CODES, LIMITS, MAX_DRAFT_CHARS }
export { resolveMode, looksLikeRedteamDraft, hasTarget } from './mode.js'
export { resolveSessionEnhancement, resolveSessionPreset, resolveRoute, providerAvailable, buildRedteamContext } from './context.js'
export { buildGeneralSystemPrompt, buildGeneralUserContent, validateGeneralOutput, validateGeneralOrThrow } from './general.js'
export {
  buildRedteamSystemPrompt, buildRedteamUserContent, validateRedteamPlan, validateRedteamOrThrow, renderRedteamPlan,
} from './redteam.js'

function firstNonEmpty(...values) {
  return values.find((value) => typeof value === 'string' && value.trim()) || ''
}

function service(ctx, name) {
  try { return ctx?.get?.(name) } catch { return undefined }
}

function digest(text) {
  return crypto.createHash('sha256').update(String(text ?? '')).digest('hex').slice(0, 12)
}

function accumulateText(chunk, state) {
  if (chunk === null || typeof chunk !== 'object') return
  if (chunk.type === 'text-delta') {
    if (typeof chunk.text === 'string' && chunk.text !== '') {
      state.deltas.push(chunk.text)
      state.sawDelta = true
    }
    return
  }
  if (chunk.type === 'block-end') {
    const block = chunk.block
    if (block && block.type === 'text' && typeof block.text === 'string') state.blocks.push(block.text)
  }
}

async function readStream(stream, options = {}) {
  const state = { deltas: [], blocks: [], sawDelta: false, chars: 0 }
  const maxChars = options.maxChars ?? 100_000
  let finished = false
  let failure = null
  let truncated = false
  for await (const chunk of stream) {
    if (options.signal?.aborted) throw options.signal.reason ?? new EnhanceError(ENHANCE_CODES.ABORTED, '已取消。')
    try { options.onActivity?.() } catch { /* ignore */ }
    accumulateText(chunk, state)
    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
      state.chars += chunk.text.length
      if (state.chars > maxChars) {
        throw new EnhanceError(ENHANCE_CODES.TOO_LARGE, `模型返回超过 ${maxChars} 字符上限，已停止。${KEEP_DRAFT}`)
      }
    }
    if (chunk?.type !== 'finish') continue
    finished = true
    if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
      failure = chunk.reason.failure ?? { code: chunk.reason.kind, message: chunk.reason.kind }
    } else if (chunk.reason?.kind === 'max-tokens') truncated = true
    break
  }
  if (!finished) throw new EnhanceError(ENHANCE_CODES.MODEL_ERROR, '模型流未正常结束。' + KEEP_DRAFT)
  if (truncated) throw new EnhanceError(ENHANCE_CODES.TOO_LARGE, '模型输出达到上限仍未写完，请精简草稿或上下文后重试。' + KEEP_DRAFT)
  if (failure) {
    const detail = String(failure.message ?? failure.code ?? 'stream failed')
    const code = /timeout|timed ?out|ETIMEDOUT|deadline/i.test(detail + ' ' + String(failure.code ?? ''))
      ? ENHANCE_CODES.TIMEOUT : ENHANCE_CODES.MODEL_ERROR
    throw new EnhanceError(code, detail + '。' + KEEP_DRAFT)
  }
  return (state.sawDelta ? state.deltas.join('') : state.blocks.join('\n')).trim()
}

async function callModel({ llm, route, system, user, maxTokens, maxChars, signal, onActivity, purpose }) {
  const stream = llm.stream({
    provider: route.provider,
    model: route.model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
    temperature: 0.2,
    maxTokens,
    purpose: purpose || 'dsh-purge/prompt-enhance',
    signal,
  })
  return readStream(stream, { maxChars, signal, onActivity })
}

function repairUserContent(base, issues) {
  const list = issues.slice(0, 12).map((item, index) => `${index + 1}. ${item}`).join('\n')
  return [
    base,
    '',
    '上一次输出未通过质量门，问题如下：',
    list,
    '请完整重写并只返回修正后的 JSON；不要解释，不要只列问题。',
  ].join('\n')
}

export async function enhanceDraft({
  llm, route, mode = 'general', draft, contextBlock = '', toolNames = [], limits = LIMITS, signal, onActivity = null,
}) {
  if (!llm || typeof llm.stream !== 'function') throw new EnhanceError(ENHANCE_CODES.LLM_UNAVAILABLE, '当前宿主未提供模型服务。' + KEEP_DRAFT)
  if (!route?.provider || !route?.model) throw new EnhanceError(ENHANCE_CODES.NO_MODEL, '当前没有可用的模型选择。' + KEEP_DRAFT)
  const limit = limits[mode] ?? LIMITS.general
  const isRedteam = mode === 'redteam'
  const system = isRedteam ? buildRedteamSystemPrompt() : buildGeneralSystemPrompt()
  const baseUser = isRedteam
    ? buildRedteamUserContent(draft, contextBlock, toolNames)
    : buildGeneralUserContent(draft, contextBlock)
  const maxStreamChars = Math.max(4000, Math.ceil(limit.maxChars * 2.2))
  const maxTokens = limit.maxTokens
  let attempt = 0
  let lastIssues = []
  while (attempt < 2) {
    attempt += 1
    const user = attempt === 1 ? baseUser : repairUserContent(baseUser, lastIssues)
    const raw = await callModel({ llm, route, system, user, maxTokens, maxChars: maxStreamChars, signal, onActivity, purpose: isRedteam ? 'dsh-purge/prompt-enhance/redteam' : 'dsh-purge/prompt-enhance/general' })
    const parsed = parseJsonObject(raw)
    if (isRedteam) {
      const report = validateRedteamPlan(parsed, { draft, contextBlock, toolNames, maxChars: limit.maxChars })
      if (report.passed) {
        return {
          unchanged: false,
          mode: 'redteam',
          engine: 'redteam-plan',
          text: report.rendered,
          quality: { passed: true, checks: report.checks, warnings: report.warnings },
        }
      }
      lastIssues = parsed ? report.issues : ['输出不是合法 JSON 对象']
      if (attempt === 2) {
        throw new EnhanceError(ENHANCE_CODES.QUALITY_REJECTED,
          '红队方案未通过质量门：' + lastIssues.slice(0, 5).join('；') + '。' + KEEP_DRAFT,
          { issues: lastIssues, checks: report.checks })
      }
    } else {
      if (!parsed) lastIssues = ['输出不是合法 JSON 对象']
      else {
        const checked = validateGeneralOutput(draft, parsed, contextBlock)
        if (!checked.issues.length) {
          const checks = [
            { id: 'shape', label: '输出为合法 JSON 且非空', passed: true },
            { id: 'intent', label: '保留原语言与意图，不新增具体事实', passed: true },
            { id: 'length', label: '未过度膨胀', passed: true },
          ]
          if (checked.unchanged) {
            return { unchanged: true, text: '', mode: 'general', engine: 'minimal-rewrite', quality: { passed: true, checks, warnings: [] } }
          }
          return {
            unchanged: false, mode: 'general', engine: 'minimal-rewrite', text: checked.text,
            quality: { passed: true, checks, warnings: [] },
          }
        }
        lastIssues = checked.issues
      }
      if (attempt === 2) {
        throw new EnhanceError(ENHANCE_CODES.QUALITY_REJECTED,
          '通用改写未通过质量门：' + lastIssues.slice(0, 5).join('；') + '。' + KEEP_DRAFT, { issues: lastIssues })
      }
    }
  }
  throw new EnhanceError(ENHANCE_CODES.QUALITY_REJECTED, '提示词增强未通过质量门。' + KEEP_DRAFT, { issues: lastIssues })
}

function statusFor(code) {
  return ({
    [ENHANCE_CODES.DRAFT_EMPTY]: 400,
    [ENHANCE_CODES.DRAFT_TOO_LONG]: 400,
    [ENHANCE_CODES.BAD_REQUEST]: 400,
    [ENHANCE_CODES.LLM_UNAVAILABLE]: 503,
    [ENHANCE_CODES.NO_MODEL]: 409,
    [ENHANCE_CODES.NO_ADAPTER]: 409,
    [ENHANCE_CODES.TIMEOUT]: 504,
    [ENHANCE_CODES.ABORTED]: 408,
    [ENHANCE_CODES.INVALID_OUTPUT]: 422,
    [ENHANCE_CODES.QUALITY_REJECTED]: 422,
    [ENHANCE_CODES.TOO_LARGE]: 413,
    [ENHANCE_CODES.MODEL_ERROR]: 502,
  })[code] ?? 500
}

function resolveHome(deps) {
  try {
    const value = typeof deps?.home === 'function' ? deps.home() : deps?.home
    return typeof value === 'string' && value.trim() ? path.normalize(value.trim()) : ''
  } catch { return '' }
}

export async function handle(scope, ctx, readJsonBody, request, response, sendJson, deps = {}) {
  if (request.method !== 'POST') {
    response.writeHead(405, { allow: 'POST' })
    response.end()
    return
  }
  let body
  try { body = await readJsonBody(request) } catch {
    sendJson(response, 400, { ok: false, code: ENHANCE_CODES.BAD_REQUEST, message: '请求体不是合法 JSON。' + KEEP_DRAFT })
    return
  }
  const draft = String(body?.draft ?? '').trim()
  if (!draft) { sendJson(response, 400, { ok: false, code: ENHANCE_CODES.DRAFT_EMPTY, message: '先输入需要增强的内容。' + KEEP_DRAFT }); return }
  if (draft.length > MAX_DRAFT_CHARS) {
    sendJson(response, 400, { ok: false, code: ENHANCE_CODES.DRAFT_TOO_LONG, message: `草稿超过 ${MAX_DRAFT_CHARS} 字符，请精简后重试。` + KEEP_DRAFT })
    return
  }
  const requestId = crypto.randomUUID()
  const startedAt = Date.now()
  const home = resolveHome(deps)
  const sessionId = typeof body?.sessionId === 'string' && body.sessionId.length <= 200 ? body.sessionId.trim() : ''
  const modeHint = body?.mode !== undefined ? body.mode : body?.modeHint
  const resolved = resolveSessionEnhancement(ctx, sessionId, draft, modeHint, deps)
  const mode = resolved.mode
  const limits = modeLimits(mode, deps.limits?.[mode] ?? deps.limits)
  const llm = (typeof scope === 'function' ? scope() : scope)?.llm ?? service(ctx, 'llm')

  if (body?.preview === true) {
    const system = mode === 'redteam' ? buildRedteamSystemPrompt() : buildGeneralSystemPrompt()
    sendJson(response, 200, { ok: true, preview: true, mode, system, systemChars: system.length, systemHash: digest(system), engine: mode === 'redteam' ? 'redteam-plan' : 'minimal-rewrite' })
    return
  }
  if (!llm || typeof llm.stream !== 'function') {
    if (home) appendHistory(home, { requestId, mode, ok: false, code: ENHANCE_CODES.LLM_UNAVAILABLE, durationMs: Date.now() - startedAt, draftChars: draft.length, draftHash: draftDigest(draft) })
    sendJson(response, 503, { ok: false, code: ENHANCE_CODES.LLM_UNAVAILABLE, message: '当前宿主未提供模型服务。' + KEEP_DRAFT, retryable: true, requestId })
    return
  }
  const route = resolveRoute(ctx, sessionId)
  if (!route) { sendJson(response, 409, { ok: false, code: ENHANCE_CODES.NO_MODEL, message: '当前没有可用的模型选择，请先在输入栏选择一个模型。' + KEEP_DRAFT, retryable: true, requestId }); return }
  if (!providerAvailable(llm, route.provider)) {
    sendJson(response, 409, { ok: false, code: ENHANCE_CODES.NO_ADAPTER, message: `模型提供商「${route.provider}」未启用，请重新选择一个可用模型。` + KEEP_DRAFT, retryable: true, requestId })
    return
  }

  const controller = new AbortController()
  let timedOut = false
  let abortKind = ''
  const abortWith = (kind, error) => {
    if (controller.signal.aborted) return
    abortKind = kind
    controller.abort(error)
  }
  const onRequestAbort = () => abortWith('request', new EnhanceError(ENHANCE_CODES.ABORTED, '请求已取消。' + KEEP_DRAFT))
  const onResponseClose = () => { if (!response?.writableEnded) onRequestAbort() }
  const onSignalAbort = () => onRequestAbort()
  request?.once?.('aborted', onRequestAbort)
  response?.once?.('close', onResponseClose)
  if (request?.signal?.aborted) onSignalAbort()
  else request?.signal?.addEventListener?.('abort', onSignalAbort, { once: true })

  let idleTimer = null
  const touch = () => {
    if (controller.signal.aborted) return
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      timedOut = true
      abortWith('timeout', new EnhanceError(ENHANCE_CODES.TIMEOUT, `模型 ${limits.idleMs}ms 无响应，已停止。` + KEEP_DRAFT))
    }, limits.idleMs)
  }
  const totalTimer = setTimeout(() => {
    timedOut = true
    abortWith('timeout', new EnhanceError(ENHANCE_CODES.TIMEOUT, `增强超过 ${limits.totalMs}ms 总时限，已停止。` + KEEP_DRAFT))
  }, limits.totalMs)
  touch()

  try {
    const result = await enhanceDraft({
      llm, route, mode, draft, contextBlock: resolved.contextBlock, toolNames: resolved.toolNames,
      limits: { [mode]: limits }, signal: controller.signal, onActivity: touch,
    })
    const payload = { ok: true, requestId, mode: result.mode, engine: result.engine, text: result.text, unchanged: result.unchanged === true, quality: result.quality }
    appendHistory(home, {
      requestId, mode: result.mode, engine: result.engine, ok: true, code: result.unchanged ? 'UNCHANGED' : 'ENHANCED',
      durationMs: Date.now() - startedAt, draftChars: draft.length, draftHash: draftDigest(draft), outputChars: result.text.length,
      unchanged: result.unchanged === true, checks: result.quality?.checks,
    })
    sendJson(response, 200, payload)
  } catch (error) {
    let code = error?.code && ENHANCE_CODES[error.code] ? error.code : ENHANCE_CODES.INTERNAL
    if (timedOut || abortKind === 'timeout' || error?.code === ENHANCE_CODES.TIMEOUT) code = ENHANCE_CODES.TIMEOUT
    else if (abortKind === 'request' || error?.name === 'AbortError' || error?.code === ENHANCE_CODES.ABORTED) code = ENHANCE_CODES.ABORTED
    else if (!Object.values(ENHANCE_CODES).includes(code)) code = ENHANCE_CODES.MODEL_ERROR
    const message = code === ENHANCE_CODES.ABORTED ? '已取消，草稿保持不变。'
      : code === ENHANCE_CODES.TIMEOUT ? (String(error?.message || '模型响应超时。') + (String(error?.message || '').includes('草稿保持不变') ? '' : KEEP_DRAFT))
      : String(error?.message || '提示词增强失败。') + (String(error?.message || '').includes('草稿保持不变') ? '' : KEEP_DRAFT)
    const payload = { ok: false, code, message, retryable: ![ENHANCE_CODES.DRAFT_EMPTY, ENHANCE_CODES.DRAFT_TOO_LONG, ENHANCE_CODES.BAD_REQUEST].includes(code), requestId }
    if (Array.isArray(error?.issues)) payload.issues = error.issues
    if (Array.isArray(error?.checks)) payload.checks = error.checks
    appendHistory(home, {
      requestId, mode, engine: mode === 'redteam' ? 'redteam-plan' : 'minimal-rewrite', ok: false, code,
      durationMs: Date.now() - startedAt, draftChars: draft.length, draftHash: draftDigest(draft), issues: payload.issues,
    })
    sendJson(response, statusFor(code), payload)
  } finally {
    clearTimeout(totalTimer)
    clearTimeout(idleTimer)
    request?.removeListener?.('aborted', onRequestAbort)
    response?.removeListener?.('close', onResponseClose)
    request?.signal?.removeEventListener?.('abort', onSignalAbort)
  }
}

export function panel({ ctx = null, llm = null, home = '', op = 'state', body = {} } = {}) {
  const operation = String(op || 'state')
  if (operation === 'history') return { ok: true, history: readHistory(home, body?.limit) }
  if (operation === 'clearHistory') return { ok: clearHistory(home), history: [] }
  if (operation === 'preview') {
    const mode = normalizeMode(body?.mode) === 'redteam' ? 'redteam' : 'general'
    const system = mode === 'redteam' ? buildRedteamSystemPrompt() : buildGeneralSystemPrompt()
    return { ok: true, mode, system, systemChars: system.length, systemHash: digest(system) }
  }
  if (operation !== 'state') return { ok: false, status: 400, error: 'unknown op' }
  const available = Boolean(llm && typeof llm.stream === 'function')
  return {
    ok: true,
    llmAvailable: available,
    defaults: { autoMode: 'auto', modes: ['auto', 'general', 'redteam'] },
    limits: { general: { ...LIMITS.general }, redteam: { ...LIMITS.redteam } },
    prompts: {
      general: { chars: buildGeneralSystemPrompt().length, hash: digest(buildGeneralSystemPrompt()) },
      redteam: { chars: buildRedteamSystemPrompt().length, hash: digest(buildRedteamSystemPrompt()) },
    },
    history: readHistory(home, body?.limit ?? 20),
  }
}
