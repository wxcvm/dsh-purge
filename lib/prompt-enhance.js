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

export const MAX_DRAFT_CHARS = 8000
export const MAX_OUTPUT_CHARS = 12000
export const MAX_TOKENS = 4096
export const TIMEOUT_MS = 60_000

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

/** 模式判定：显式 hint > 红队意图 > 官方。 */
export function resolveMode(draft, modeHint) {
  const hint = String(modeHint ?? '').trim().toLowerCase()
  if (hint === 'redteam' || hint === 'official') return hint
  return looksLikeRedteamDraft(draft) ? 'redteam' : 'official'
}

function service(ctx, name) {
  try { return ctx?.get?.(name) } catch { return undefined }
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

async function readStream(stream) {
  const { BlockAssembler } = await import('@deepseek-ai/dsh-llm')
  const assembler = new BlockAssembler()
  let finished = false
  let failure = null
  for await (const chunk of stream) {
    assembler.push(chunk)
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
  const blocks = assembler.blocks()
  return blocks.filter((block) => block?.type === 'text').map((block) => block.text).join('\n').trim()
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

  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
  const route = resolveRoute(ctx, sessionId)
  if (!route) {
    sendJson(response, 409, fail(ENHANCE_CODES.NO_MODEL, '当前没有可用的模型选择，请先在输入栏选择一个模型。' + KEEP))
    return
  }

  const mode = resolveMode(draft, body?.mode)
  const contextBlock = typeof body?.context === 'string' ? body.context.slice(0, 6000) : ''
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), TIMEOUT_MS)
  try {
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
  }
}
