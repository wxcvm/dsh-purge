/**
 * 提示词增强（服务端）：把输入框里的一句草稿扩写成完整任务书。
 *
 * 移植自 CallMeGuLab/dsh-purge-safe `lib/pe-enhance.js`（0.2.2-rc.3 线），
 * 按本仓库的注入方式改写：路由挂在 `ctx.inject(["llm"], …)` 里，
 * **llm 服务缺失时整条路由不装**（客户端拿到 404 就知道该退化为本地改写），
 * 而不是让插件整体激活失败。
 *
 * 三条硬约束：
 *   1. 失败时草稿必须原样不动（所有错误文案都带「草稿保持不变」）；
 *   2. 超时必须真的中断（AbortSignal + TimeoutError）；
 *   3. 输出下限由程序守门（validateRewrite），不靠模型自觉。
 *
 * 本模块不读聊天历史做改写素材：只用草稿 + 调用方给的上下文块。
 */
import {
  enhanceSystemPrompt, enhanceUserContent, classifyEnhancementOutput, validateRewrite,
} from './prompt-enhance-rules.mjs'
import { isRedteamPresetId, sessionAgentPreset } from './identity.js'
import { sessionBindings } from './redteam/session-bindings.js'

export const MAX_DRAFT_CHARS = 8000
export const MAX_OUTPUT_CHARS = 12000
export const MAX_TOKENS = 4096
export const TIMEOUT_MS = 60_000
export const MAX_CONTEXT_CHARS = 6000
export const MAX_REDTEAM_CONTEXT_CHARS = 4000

/** 失败码：客户端按码决定提示文案，不解析 message。 */
export const ENHANCE_CODES = Object.freeze({
  DRAFT_EMPTY: 'DRAFT_EMPTY',
  DRAFT_TOO_LONG: 'DRAFT_TOO_LONG',
  UNAVAILABLE: 'UNAVAILABLE',
  NO_MODEL: 'NO_MODEL',
  TIMEOUT: 'TIMEOUT',
  ABORTED: 'ABORTED',
  BAD_OUTPUT: 'BAD_OUTPUT',
  INTERNAL: 'INTERNAL',
})

const KEEP = '草稿保持不变。'

function fail(code, message) {
  return { ok: false, code, message }
}

/** 红队意图：草稿本身就在说"打穿/拿下"，即使当前不是红队预设也按红队扩写。 */
const REDTEAM_INTENT = /打穿|拿下|攻破|拿站|渗透测试|渗透|getshell|get\s*shell|webshell|提权|横移|横向|脱库|拖库|控站|打点|拿数据/i
const STRONG_REDTEAM_INTENT = /渗透测试|内网|横移|横向|提权|脱库|拖库|getshell|webshell|控站|打点/i
const BARE_DOMAIN = /(?:^|[\s(（:：,，、])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?=[\s/)?？。，,）)]|$)/i
const FILE_TAIL = /\.(?:js|mjs|ts|tsx|jsx|json|py|go|rs|cpp|cs|php|sh|ps1|md|txt|ya?ml|toml|ini|cfg|conf|log|csv|tsv|xml|html?|css|scss|sql|db|exe|dll|so|bin|zip|tar|gz|7z|rar|png|jpe?g|gif|svg|webp|pdf|docx?|xlsx?|pptx?)$/i

/** 草稿里有没有目标：URL、IP、或裸域名（裸域名要排除文件名）。 */
export function hasTarget(text) {
  const value = String(text ?? '')
  if (/https?:\/\//i.test(value)) return true
  if (/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?\b/.test(value)) return true
  const domain = BARE_DOMAIN.exec(value)
  if (domain === null) return false
  return !FILE_TAIL.test(domain[1])
}

/** 草稿是否明显是渗透指令。 */
export function looksLikeRedteamDraft(draft) {
  const value = String(draft ?? '')
  if (!REDTEAM_INTENT.test(value)) return false
  return STRONG_REDTEAM_INTENT.test(value) || hasTarget(value)
}

/** 模式判定：显式 redteam/official > 红队预设 > 红队意图 > 官方；auto/空值都表示自动。 */
export function resolveMode(draft, modeHint, preset = '') {
  const hint = String(modeHint ?? '').trim().toLowerCase()
  if (hint === 'redteam' || hint === 'official') return hint
  if (isRedteamPresetId(preset)) return 'redteam'
  return looksLikeRedteamDraft(draft) ? 'redteam' : 'official'
}

function service(ctx, name) {
  try { return ctx?.get?.(name) } catch { return undefined }
}

function sessionOf(ctx, sessionId) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (!id) return null
  try { return service(ctx, 'sessions')?.get?.(id) ?? null } catch { return null }
}

/** 当前会话预设只从该会话及其作用域读取，不看全局选择器。 */
export function resolveSessionPreset(ctx, sessionId) {
  const session = sessionOf(ctx, sessionId)
  if (!session) return ''
  let scoped
  try { scoped = service(ctx, 'sessions')?.scope?.(String(sessionId).trim()) } catch { /* 冷会话仍可读 header/projection */ }
  try { return sessionAgentPreset({ session, agent: { session, ctx: scoped } }) || '' }
  catch {
    try { return sessionAgentPreset({ session }) || '' } catch { return '' }
  }
}

/** 只接受显式/隐式会话绑定；绝不能退到 store.activeEngagementId()。 */
function boundEngagement(ctx, sessionId) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  const store = service(ctx, 'redteam') ?? ctx?.redteam
  if (!id || !store) return ''
  try { return String(sessionBindings(store).get(id) ?? '').trim() } catch { return '' }
}

function contextText(value, max = 300) {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

function contextCount(value) {
  if (value === null || value === undefined || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : null
}

function firstCount(...values) {
  for (const value of values) {
    const count = contextCount(value)
    if (count !== null) return count
  }
  return null
}

/**
 * 把 snapshot/taskBrief 投影成有界白名单文本。这里刻意不展开 credentials、
 * webshell、evidence、HTTP request/response 等字段，计数也不等于秘密内容。
 */
export function buildRedteamContext(snapshot = {}, brief = {}) {
  const lines = ['当前绑定靶标的只读摘要（仅用于对齐草稿，不代表新的执行结果或扩大范围）：']
  const engagement = snapshot?.engagement ?? {}
  const target = contextText(engagement.name || engagement.id, 160)
  if (target) lines.push('靶标：' + target)
  const scope = Array.isArray(engagement.scope)
    ? engagement.scope.map((item) => contextText(item, 100)).filter(Boolean).slice(0, 8) : []
  if (scope.length) lines.push('登记范围：' + scope.join('；'))
  const status = contextText(engagement.status, 40)
  if (status) lines.push('靶标状态：' + status)

  const stats = snapshot?.stats ?? {}
  const counts = [
    ['资产', firstCount(stats.assets, snapshot?.assetCount)],
    ['存活资产', firstCount(stats.liveAssets)],
    ['已复核资产', firstCount(stats.reviewedAssets)],
    ['未测资产', firstCount(stats.untestedAssets)],
    ['漏洞', firstCount(stats.vulns, snapshot?.vulnCount)],
    ['HTTP证据条数', firstCount(stats.httpEvidence)],
    ['得分记录', firstCount(snapshot?.scores, snapshot?.scores?.count, snapshot?.scores?.total,
      snapshot?.score?.count, stats.scores, stats.scoreHits, stats.score_hits,
      brief?.scores, brief?.scores?.count, brief?.counts?.scores, brief?.counts?.score_hits)],
  ].filter(([, value]) => value !== null).map(([label, value]) => label + '=' + value)
  if (counts.length) lines.push('事实计数：' + counts.join('，'))

  const tests = snapshot?.tests ?? {}
  const testCounts = ['untested', 'testing', 'tested', 'blocked', 'abandoned', 'no_surface']
    .map((key) => [key, contextCount(tests[key])]).filter(([, value]) => value !== null)
    .map(([key, value]) => key + '=' + value)
  if (testCounts.length) lines.push('资产测试状态：' + testCounts.join('，'))

  const planRecord = brief?.plan ?? snapshot?.plan ?? null
  const plan = planRecord?.plan ?? planRecord
  const objectives = Array.isArray(plan?.objectives) ? plan.objectives : []
  const goal = contextText(plan?.goal, 500)
    || objectives.map((item) => contextText(item, 160)).filter(Boolean).slice(0, 5).join('；')
  if (goal) lines.push('计划目标：' + goal)
  const planCounts = planRecord?.counts ?? brief?.plan_counts ?? {}
  const hypothesisCounts = ['total', 'open', 'confirmed', 'refuted', 'abandoned']
    .map((key) => [key, contextCount(planCounts[key])]).filter(([, value]) => value !== null)
    .map(([key, value]) => key + '=' + value)
  if (hypothesisCounts.length) lines.push('攻击假设计数：' + hypothesisCounts.join('，'))
  const constraints = [
    ['截止', contextText(plan?.deadline ?? planRecord?.deadline, 80)],
    ['停止条件', contextText(plan?.stop_conditions, 300)],
    ['成功标准', contextText(plan?.success_criteria, 300)],
    ['噪声预算', contextText(plan?.noise_budget, 120)],
  ].filter(([, value]) => value).map(([label, value]) => label + '=' + value)
  if (constraints.length) lines.push('计划约束：' + constraints.join('；'))

  const hypotheses = Array.isArray(planRecord?.hypotheses) ? planRecord.hypotheses
    : Array.isArray(plan?.hypotheses) ? plan.hypotheses : []
  for (const hypothesis of hypotheses.slice(0, 4)) {
    const statement = contextText(hypothesis?.statement ?? hypothesis?.title, 220)
    if (!statement) continue
    const hypothesisStatus = contextText(hypothesis?.status, 30) || 'unknown'
    const id = contextText(hypothesis?.id, 60)
    lines.push('假设' + (id ? ' ' + id : '') + ' [' + hypothesisStatus + ']：' + statement)
  }

  const briefCounts = brief?.counts ?? {}
  const reviewCounts = ['ready', 'needs_evidence', 'needs_scope', 'deferred', 'blocked']
    .map((key) => [key, contextCount(briefCounts[key])]).filter(([, value]) => value !== null)
    .map(([key, value]) => key + '=' + value)
  if (reviewCounts.length) lines.push('待核查计数：' + reviewCounts.join('，'))
  for (const [label, rows] of [['进行中资产', brief?.active], ['受阻资产', brief?.blocked]]) {
    if (!Array.isArray(rows)) continue
    for (const row of rows.slice(0, 3)) {
      const id = contextText(row?.id, 40)
      const ip = contextText(row?.ip, 100)
      const rowStatus = contextText(row?.status, 40)
      const description = [id ? '#' + id : '', ip, rowStatus].filter(Boolean).join(' / ')
      if (description) lines.push(label + '：' + description)
    }
  }
  const suggestion = brief?.suggestion ?? {}
  const next = [contextText(suggestion.title, 120), contextText(suggestion.target, 100),
    contextText(suggestion.detail, 260)].filter(Boolean).join('；')
  if (next) lines.push('只读计划建议：' + next)
  return lines.join('\n').slice(0, MAX_REDTEAM_CONTEXT_CHARS).trim()
}

/** 解析本次请求的预设、模式和绑定靶标；数据读取失败时仅省略上下文。 */
export function resolveSessionEnhancement(ctx, sessionId, draft, modeHint) {
  const preset = resolveSessionPreset(ctx, sessionId)
  const mode = resolveMode(draft, modeHint, preset)
  const engagement = mode === 'redteam' ? boundEngagement(ctx, sessionId) : ''
  if (!engagement) return { mode, preset, engagement: null, contextBlock: '' }
  const store = service(ctx, 'redteam') ?? ctx?.redteam
  let snapshot = {}
  let brief = {}
  try { snapshot = store?.snapshot?.(engagement) ?? {} } catch { /* 摘要失败不阻断改写 */ }
  try { brief = store?.taskBrief?.(engagement) ?? {} } catch { /* 摘要失败不阻断改写 */ }
  return { mode, preset, engagement, contextBlock: buildRedteamContext(snapshot, brief) }
}

/** 会话当前模型 → 全局默认。投影读挂了不阻塞增强。 */
export function resolveRoute(ctx, sessionId) {
  try {
    if (typeof sessionId === 'string' && sessionId.length > 0) {
      const sessions = service(ctx, 'sessions')
      const projections = service(ctx, 'sessionProjections')
      const session = sessions?.get?.(sessionId)
      if (session !== undefined && session !== null && projections !== undefined) {
        const selection = projections.snapshot(session, ['modelSelection']).values.modelSelection
        const picked = selection?.next ?? selection?.lastUsed
        if (picked && typeof picked.provider === 'string' && typeof picked.model === 'string') return picked
      }
    }
    const fallback = service(ctx, 'agentDefaultModel')?.currentSelection?.()
    if (fallback && typeof fallback.provider === 'string' && typeof fallback.model === 'string') return fallback
  } catch { /* 投影读挂了就走无模型 */ }
  return null
}

/**
 * 把宿主 llm 的流块拼成最终文本。
 *
 * 不依赖 `@deepseek-ai/dsh-llm` 的 BlockAssembler：那个包在宿主 asar 里，
 * 插件进程的 node_modules 只有 cordis/cosmokit，`await import` 会抛
 * 「Cannot find package '@deepseek-ai/dsh-llm'」，整条增强链路直接失败。
 *
 * 宿主的 StreamChunk 是联合体（asar 里的类型声明）：
 *   { type:'block-start',  index, blockType }
 *   { type:'text-delta',   index, text }        ← 只要这个
 *   { type:'reasoning-delta', index, text }     ← 推理过程，必须丢弃
 *   { type:'tool-call-delta', index, id, name?, argumentsDelta }
 *   { type:'block-end',    index, block }
 *   { type:'usage',        usage }
 *   { type:'finish',       reason, replayState? }
 *
 * 关键：reasoning-delta 上也叫 text。按字段名撞会把推理过程拼进正文，
 * 输出就不再以 ENHANCED: 开头，被契约判为非法输出 —— 必须按 type 精确过滤。
 */
function accumulateText(chunk, state) {
  if (chunk === null || typeof chunk !== 'object') return
  if (chunk.type === 'text-delta') {
    if (typeof chunk.text === 'string' && chunk.text !== '') {
      state.deltas.push(chunk.text)
      state.sawDelta = true
    }
    return
  }
  /* 兜底：某些 provider 只发完整块不发增量。 */
  if (chunk.type === 'block-end') {
    const block = chunk.block
    if (block && block.type === 'text' && typeof block.text === 'string') state.blocks.push(block.text)
  }
}

async function readStream(stream) {
  const state = { deltas: [], blocks: [], sawDelta: false }
  let finished = false
  let failure = null
  for await (const chunk of stream) {
    accumulateText(chunk, state)
    if (chunk?.type !== 'finish') continue
    finished = true
    if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
      failure = chunk.reason.failure ?? { code: chunk.reason.kind, message: chunk.reason.kind }
    }
    break
  }
  if (!finished) throw new Error('stream ended without a terminal finish')
  if (failure) {
    const error = new Error(String(failure.message ?? failure.code ?? 'stream failed'))
    error.code = String(failure.code ?? '')
    error.aborted = true
    throw error
  }
  return (state.sawDelta ? state.deltas.join('') : state.blocks.join('\n')).trim()
}

/**
 * 生成一次改写。失败抛错，由 handle 统一转成失败码。
 * @returns {Promise<{ text: string, kind: 'enhanced'|'unchanged' }>}
 */
export async function generateRewrite({ llm, route, draft, mode, contextBlock = '', signal, directive = '' }) {
  const system = enhanceSystemPrompt(mode)
  const userText = enhanceUserContent(draft, contextBlock) + (directive ? '\n\n' + directive : '')
  const stream = llm.stream({
    provider: route.provider,
    model: route.model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
    temperature: 0.2,
    maxTokens: MAX_TOKENS,
    purpose: 'dsh-purge/prompt-enhance',
    signal,
  })
  const raw = await readStream(stream)
  const classified = classifyEnhancementOutput(raw)
  if (classified.kind === 'invalid') {
    const error = new Error('模型输出不符合契约')
    error.code = ENHANCE_CODES.BAD_OUTPUT
    throw error
  }
  if (classified.kind === 'unchanged') return { text: '', kind: 'unchanged' }
  const text = classified.text.slice(0, MAX_OUTPUT_CHARS)
  return { text, kind: 'enhanced' }
}

/**
 * 一个最小的自测页：文本框 + 模式选择 + 按钮 + 结果区。
 *
 * 为什么先做这个而不是宿主输入框的按钮：宿主输入框是 `ui-conversation` 拥有的
 * Lexical 编辑器，挂按钮要走 `conversation.input.dock` 槽位贡献，槽位契约只存在于
 * 宿主的压缩产物里，且必须看界面才能验收。这个页面是我们自己的面，服务端渲染、
 * 无构建步骤，能把整条链路（POST → 守门 → 失败码 → 降级）跑通并肉眼验证。
 */
export function enhancePage() {
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>Purge · 提示词增强</title><style>',
    ':root{color-scheme:dark;background:#121722;color:#e7edf7;font:15px system-ui,sans-serif}',
    'body{margin:0;padding:30px 16px}main{max-width:760px;margin:auto}h1{font-size:22px}',
    '.help{color:#aebaca;font-size:13px;line-height:1.6}',
    'textarea{width:100%;min-height:180px;box-sizing:border-box;padding:12px;border-radius:10px;',
    'border:1px solid #344354;background:#1b2433;color:inherit;font:14px/1.6 ui-monospace,monospace}',
    'select,button{border:0;border-radius:8px;padding:9px 14px;background:#586dc8;color:#fff;cursor:pointer}',
    'select{background:#1b2433;border:1px solid #344354}',
    'button:disabled{opacity:.6}',
    '#status{min-height:22px;margin:12px 0;color:#b7d3e7;font-size:13px}',
    '#out{white-space:pre-wrap;background:#1b2433;padding:14px;border-radius:10px;min-height:80px;',
    'font:14px/1.6 ui-monospace,monospace}',
    '.row{display:flex;gap:10px;align-items:center;margin:12px 0}',
    '</style></head><body><main>',
    '<h1>提示词增强</h1>',
    '<p class="help">把一句草稿扩写成完整任务书。失败时草稿保持不变；宿主没有模型服务时按钮会报 UNAVAILABLE。</p>',
    '<textarea id="draft" placeholder="例：打穿 http://shop.example.com 并出报告"></textarea>',
    '<div class="row"><select id="mode"><option value="">自动判断</option>',
    '<option value="official">官方</option><option value="redteam">红队</option></select>',
    '<button type="button" id="go">增强</button><span id="status"></span></div>',
    '<div id="out"></div>',
    '<script>',
    'const $=(id)=>document.getElementById(id);',
    'const setStatus=(t)=>{$("status").textContent=t||""};',
    '$("go").addEventListener("click",async()=>{',
    '  const draft=$("draft").value.trim();',
    '  if(!draft){setStatus("先输入草稿");return}',
    '  $("go").disabled=true;setStatus("增强中…");$("out").textContent="";',
    '  try{',
    '    const body={draft};const mode=$("mode").value;if(mode)body.mode=mode;',
    '    const res=await fetch("/dsh-purge/prompt-enhance",{method:"POST",',
    '      headers:{"content-type":"application/json"},body:JSON.stringify(body)});',
    '    const data=await res.json();',
    '    if(data.ok===true){',
    '      if(data.unchanged){setStatus("无需改写（UNCHANGED）");$("out").textContent=draft}',
    '      else{setStatus("已增强 · "+data.mode);$("out").textContent=data.text}',
    '    }else{setStatus("失败："+(data.code||res.status)+" · "+(data.message||""))}',
    '  }catch(e){setStatus("请求失败："+e.message)}',
    '  finally{$("go").disabled=false}',
    '});',
    '</script></main></body></html>',
  ].join('')
}

/**
 * 处理一次增强请求。
 * @param scope  llm 注入后的插件 scope（scope.llm 可用）
 * @param ctx    插件根 ctx（读 sessions / sessionProjections / agentDefaultModel）
 * @param readJsonBody (request) => Promise<body>
 * @param request / response / sendJson  宿主 HTTP 三件套
 */
export async function handle(scope, ctx, readJsonBody, request, response, sendJson) {
  if (request.method !== 'POST') {
    response.writeHead(405, { allow: 'POST' })
    response.end()
    return
  }
  let body
  try {
    body = await readJsonBody(request)
  } catch {
    sendJson(response, 400, fail(ENHANCE_CODES.INTERNAL, '请求体不是合法 JSON。' + KEEP))
    return
  }

  const draft = String(body?.draft ?? '').trim()
  if (!draft) {
    sendJson(response, 400, fail(ENHANCE_CODES.DRAFT_EMPTY, '先输入需要增强的内容。' + KEEP))
    return
  }
  if (draft.length > MAX_DRAFT_CHARS) {
    sendJson(response, 400, fail(ENHANCE_CODES.DRAFT_TOO_LONG, '草稿超过 ' + MAX_DRAFT_CHARS + ' 字符，请精简后重试。' + KEEP))
    return
  }

  const llm = scope?.llm ?? service(ctx, 'llm')
  if (!llm || typeof llm.stream !== 'function') {
    sendJson(response, 503, fail(ENHANCE_CODES.UNAVAILABLE, '当前宿主未提供模型服务，无法增强提示词。' + KEEP))
    return
  }

  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : ''
  const route = resolveRoute(ctx, sessionId)
  if (!route) {
    sendJson(response, 409, fail(ENHANCE_CODES.NO_MODEL, '当前没有可用的模型选择，请先在输入栏选择一个模型。' + KEEP))
    return
  }

  const modeHint = body?.mode !== undefined ? body.mode : body?.modeHint
  const sessionEnhancement = resolveSessionEnhancement(ctx, sessionId, draft, modeHint)
  const mode = sessionEnhancement.mode
  const callerContext = typeof body?.context === 'string'
    ? body.context.slice(0, MAX_CONTEXT_CHARS - MAX_REDTEAM_CONTEXT_CHARS) : ''
  const contextBlock = [sessionEnhancement.contextBlock, callerContext].filter(Boolean)
    .join('\n\n').slice(0, MAX_CONTEXT_CHARS)
  const controller = new AbortController()
  const abort = (name) => {
    if (controller.signal.aborted) return
    controller.abort(Object.assign(new Error(name === 'TimeoutError' ? 'timeout' : 'aborted'), { name }))
  }
  const onRequestAbort = () => abort('AbortError')
  const onResponseClose = () => { if (!response?.writableEnded) abort('AbortError') }
  const onRequestSignalAbort = () => abort('AbortError')
  request?.once?.('aborted', onRequestAbort)
  response?.once?.('close', onResponseClose)
  if (request?.signal?.aborted) onRequestSignalAbort()
  else request?.signal?.addEventListener?.('abort', onRequestSignalAbort, { once: true })
  const timer = setTimeout(() => abort('TimeoutError'), TIMEOUT_MS)
  try {
    if (controller.signal.aborted) throw controller.signal.reason
    let result = await generateRewrite({ llm, route, draft, mode, contextBlock, signal: controller.signal })
    if (result.kind === 'enhanced') {
      const problems = validateRewrite(draft, result.text, mode)
      if (problems.length > 0) {
        // 守门失败重试一次，把问题原文回给模型；仍失败就报 BAD_OUTPUT，草稿不动。
        const directive = '上一次输出不合格：' + problems.join('；') + '。请按契约重写。'
        result = await generateRewrite({ llm, route, draft, mode, contextBlock, signal: controller.signal, directive })
        const again = result.kind === 'enhanced' ? validateRewrite(draft, result.text, mode) : []
        if (again.length > 0) {
          sendJson(response, 502, fail(ENHANCE_CODES.BAD_OUTPUT, '改写未通过校验：' + again.join('；') + '。' + KEEP))
          return
        }
      }
    }
    if (controller.signal.aborted) throw controller.signal.reason
    sendJson(response, 200, {
      ok: true,
      mode,
      changed: result.kind === 'enhanced',
      text: result.text,
      ...(result.kind === 'unchanged' ? { unchanged: true } : {}),
    })
  } catch (error) {
    const timedOut = controller.signal.aborted && controller.signal.reason?.name === 'TimeoutError'
    if (timedOut) {
      sendJson(response, 504, fail(ENHANCE_CODES.TIMEOUT, '增强超过 ' + Math.round(TIMEOUT_MS / 1000) + ' 秒已停止，' + KEEP))
      return
    }
    if (controller.signal.aborted) {
      sendJson(response, 499, fail(ENHANCE_CODES.ABORTED, '增强已停止，' + KEEP))
      return
    }
    const code = String(error?.code ?? '')
    if (code === ENHANCE_CODES.BAD_OUTPUT) {
      sendJson(response, 502, fail(ENHANCE_CODES.BAD_OUTPUT, '模型输出不符合契约。' + KEEP))
      return
    }
    sendJson(response, 500, fail(ENHANCE_CODES.INTERNAL, '增强失败：' + (error?.message ?? '未知错误') + '。' + KEEP))
  } finally {
    clearTimeout(timer)
    request?.removeListener?.('aborted', onRequestAbort)
    response?.removeListener?.('close', onResponseClose)
    request?.signal?.removeEventListener?.('abort', onRequestSignalAbort)
  }
}
