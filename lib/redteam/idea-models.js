/**
 * 外部多模型脑暴（OpenAI 兼容 /chat/completions）。只用于生成候选假设，不执行目标动作。
 * API key 只从环境变量或文件读取；不写日志、不进返回结果；单模型失败不影响本地谋士输出。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const clean = (v, max = 2000) => String(v ?? '').trim().slice(0, max)
const SAFE_KEYS = /^(title|statement|entry|precondition|test_steps|payloads|expected_evidence|failure_signal|alternative|vuln_class|impact|cost|confidence|technique_id|why|lens)$/
const SECRET_KEY_RE = /(secret|password|passwd|api[_-]?key|authorization|cookie|token|credential_value)/i

function readJsonMaybe(file, errors, label) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch (error) { errors.push(label + ': ' + clean(error.message, 160)); return null }
}

/**
 * 配置发现：REDTEAM_IDEA_MODELS_JSON（内联）→ REDTEAM_IDEA_MODELS_FILE → <root>/idea-models.json。
 * 返回 {models, max_models, timeout_ms, source, errors}；models[].api_key 不序列化给调用方输出。
 */
export function loadIdeaModels(root, env = process.env) {
  const errors = []
  let raw = null
  let source = 'none'
  if (env && typeof env.REDTEAM_IDEA_MODELS_JSON === 'string' && env.REDTEAM_IDEA_MODELS_JSON.trim()) {
    source = 'env:REDTEAM_IDEA_MODELS_JSON'
    try { raw = JSON.parse(env.REDTEAM_IDEA_MODELS_JSON) } catch (error) { errors.push('REDTEAM_IDEA_MODELS_JSON: ' + clean(error.message, 160)) }
  } else if (env && env.REDTEAM_IDEA_MODELS_FILE) {
    source = 'file:' + env.REDTEAM_IDEA_MODELS_FILE
    if (!existsSync(env.REDTEAM_IDEA_MODELS_FILE)) errors.push('REDTEAM_IDEA_MODELS_FILE not found')
    else raw = readJsonMaybe(env.REDTEAM_IDEA_MODELS_FILE, errors, 'REDTEAM_IDEA_MODELS_FILE')
  } else if (root) {
    const file = join(root, 'idea-models.json')
    if (existsSync(file)) { source = 'file:' + file; raw = readJsonMaybe(file, errors, 'idea-models.json') }
  }
  const config = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : { models: Array.isArray(raw) ? raw : [] }
  const timeoutDefault = Math.max(1000, Math.min(120000, Math.floor(Number(config.timeout_ms) || 45000)))
  const maxModels = Math.max(1, Math.min(8, Math.floor(Number(config.max_models) || 4)))
  const models = []
  for (let i = 0; i < (Array.isArray(config.models) ? config.models.length : 0); i++) {
    const item = config.models[i]
    if (!item || typeof item !== 'object') { errors.push('models[' + i + ']: not an object'); continue }
    const name = clean(item.name || item.model || ('model-' + (i + 1)), 64).replace(/[^\w.\-:]/g, '_')
    let base
    try { base = new URL(String(item.base_url || '')) } catch { errors.push(name + ': invalid base_url'); continue }
    if (!['http:', 'https:'].includes(base.protocol)) { errors.push(name + ': base_url must be http(s)'); continue }
    const model = clean(item.model, 120)
    if (!model) { errors.push(name + ': model is required'); continue }
    const endpoint = base.toString().replace(/\/+$/, '') + (base.pathname.endsWith('/chat/completions') ? '' : '/chat/completions')
    models.push({
      name, endpoint, model,
      api_key_env: clean(item.api_key_env, 120) || '',
      api_key_file: clean(item.api_key_file, 500) || '',
      api_key: clean(item.api_key, 500) || '',
      timeout_ms: Math.max(1000, Math.min(120000, Math.floor(Number(item.timeout_ms) || timeoutDefault))),
      headers: item.headers && typeof item.headers === 'object' && !Array.isArray(item.headers)
        ? Object.fromEntries(Object.entries(item.headers).filter(([k, v]) => SAFE_KEYS.test(k) === false && /^[A-Za-z0-9_-]+$/.test(k) && typeof v === 'string').slice(0, 10))
        : {},
    })
  }
  if (models.length > maxModels) models.length = maxModels
  return { models, max_models: maxModels, timeout_ms: timeoutDefault, source, errors }
}

export function resolveIdeaApiKey(model, env = process.env) {
  if (model.api_key) return String(model.api_key)
  if (model.api_key_file) {
    try { return readFileSync(model.api_key_file, 'utf8').trim() } catch { return '' }
  }
  if (model.api_key_env) return String(env?.[model.api_key_env] || '').trim()
  return ''
}

function sanitizeFacts(value, depth = 0) {
  if (depth > 6) return undefined
  if (Array.isArray(value)) return value.slice(0, 40).map((x) => sanitizeFacts(x, depth + 1)).filter((x) => x !== undefined)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY_RE.test(k) && !/^(token_count|credentials_count|secret_count)$/.test(k)) continue
      const cleanV = sanitizeFacts(v, depth + 1)
      if (cleanV !== undefined) out[k] = cleanV
    }
    return out
  }
  if (typeof value === 'string') return clean(value, 600)
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
  return undefined
}

/** 构造给外部模型的提示词；facts 经过密钥字段清洗与 6000 字符截断。 */
export function buildBrainstormPrompt({ context = {}, cards = [], hypotheses = [], limit = 4, maxContextChars = 6000 } = {}) {
  const limitSafe = Math.max(1, Math.min(8, Math.floor(Number(limit) || 4)))
  const safe = sanitizeFacts(context) || {}
  const facts = JSON.stringify(safe).slice(0, Math.max(500, maxContextChars))
  const cardLines = (Array.isArray(cards) ? cards : []).slice(0, 24).map((c) => c.id + ': ' + c.title).join('\n')
  const existing = (Array.isArray(hypotheses) ? hypotheses : []).slice(0, 12)
    .map((h) => '- [' + clean(h.status || 'proposed', 16) + '] ' + clean(h.statement || h.title || '', 160)).join('\n')
  const system = [
    '你是红队作战的谋士（只做授权范围内的渗透测试构思）。任务：基于给定事实提出可验证、非显然、互不重复的攻击假设。',
    '只输出一个 JSON 数组，不要 markdown 围栏、不要解释。每条对象的字段：',
    'title(<=60字), statement(可验证假设，含被替换的参数/对象), entry(入口或接口), precondition, test_steps(字符串数组, 2-5 条具体操作), payloads(字符串数组, 可含占位符 TARGET/ENDPOINT/PARAM/PAYLOAD/CALLBACK_HOST), expected_evidence, failure_signal, alternative(失败后换哪条路), vuln_class, technique_id(可引用下方手法卡 id), impact(low|medium|high|critical), cost(low|medium|high), confidence(0-1), why(为什么这条对当前事实有效)。',
    '硬规则：不得虚构目标证据；不得把候选说成已确认；不要重复已有假设；优先给不同思维镜头（权限边界、数据流、业务逻辑、配置暴露、供应链、凭据复用、客户端）的路线；不确定的字段用占位符。',
    '只输出 JSON 数组，最多 ' + limitSafe + ' 条，按成功率×影响/成本从高到低排序。',
  ].join('\n')
  const user = [
    '当前授权范围内的事实摘要（JSON，截断到 ' + maxContextChars + ' 字符）：',
    facts,
    '',
    '可用本地手法卡（可把 id 填到 technique_id）：',
    cardLines || '(无)',
    '',
    '已有假设（不要重复，已证伪的不要原条件重提）：',
    existing || '(无)',
    '',
    '请输出 JSON 数组，最多 ' + limitSafe + ' 条。',
  ].join('\n')
  return { system, user, chars: system.length + user.length, limit: limitSafe }
}

/** 从模型输出中提取 JSON：剥围栏、直接 parse、再找平衡的 [] 或 {}。 */
export function extractJsonFromModelText(text) {
  if (typeof text !== 'string' || !text.trim()) return null
  let body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  try { return JSON.parse(body) } catch { /* scan below */ }
  for (const [open, close] of [['[', ']'], ['{', '}']]) {
    const start = body.indexOf(open)
    if (start < 0) continue
    let depth = 0, quote = '', escaped = false
    for (let i = start; i < body.length; i++) {
      const ch = body[i]
      if (quote) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === quote) quote = ''
      } else if (ch === '"') quote = ch
      else if (ch === open) depth++
      else if (ch === close && --depth === 0) {
        try { return JSON.parse(body.slice(start, i + 1)) } catch { break }
      }
    }
  }
  return null
}

function pickArray(parsed) {
  if (Array.isArray(parsed)) return parsed
  if (parsed && typeof parsed === 'object') {
    for (const key of ['ideas', 'hypotheses', 'items', 'data']) if (Array.isArray(parsed[key])) return parsed[key]
  }
  return []
}

const listOf = (value, maxItems, maxChars) => (Array.isArray(value) ? value : typeof value === 'string' ? [value] : [])
  .map((x) => clean(x, maxChars)).filter(Boolean).slice(0, maxItems)

/** 把外部模型输出规范化为本地 idea 结构；不可用的条目丢弃。 */
export function parseIdeasFromModel(text, { model = 'unknown', kb = null, limit = 4 } = {}) {
  const parsed = extractJsonFromModelText(text)
  const raw = pickArray(parsed).slice(0, Math.max(1, Math.min(12, Math.floor(Number(limit) || 4) * 2)))
  const seen = new Set()
  const ideas = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const statement = clean(item.statement, 600)
    const title = clean(item.title, 120) || statement.slice(0, 60)
    if (!title && !statement) continue
    const key = (title + '|' + statement).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const tech = clean(item.technique_id, 120)
    const impact = ['low', 'medium', 'high', 'critical'].includes(item.impact) ? item.impact : 'medium'
    const cost = ['low', 'medium', 'high'].includes(item.cost) ? item.cost : 'medium'
    let confidence = Number(item.confidence)
    if (!Number.isFinite(confidence)) confidence = 0.5
    if (confidence > 1) confidence = confidence / 100
    confidence = Math.max(0, Math.min(1, confidence))
    const card = kb && Array.isArray(kb.cards) && tech ? kb.cards.find((c) => c.id === tech) : null
    const failure = clean(item.failure_signal, 400) || '未观察到预期差异或明确被拒绝；记录响应信号后换 alternative'
    const alternative = clean(item.alternative, 400) || '按 redteam_ideate 的下一条 ideas 换入口/编码/身份/目标资产'
    ideas.push({
      title, statement: statement || title, entry: clean(item.entry, 300),
      precondition: clean(item.precondition, 400),
      test_steps: listOf(item.test_steps, 6, 400).length ? listOf(item.test_steps, 6, 400) : ['按假设在授权范围内构造最小验证请求并记录基线、变体与原始回显'],
      payloads: listOf(item.payloads, 6, 400),
      expected_evidence: clean(item.expected_evidence, 400) || '目标侧一手回显/日志与库记录 ID',
      failure_signal: failure,
      alternative,
      kill_criteria: alternative ? '连续 2 轮变体均无预期信号且出现 failure_signal：置 refuted，执行 alternative' : alternative,
      vuln_class: clean(item.vuln_class, 60) || (card ? card.vuln_class : 'unknown'),
      technique_id: card ? card.id : '', confidence,
      impact, cost, noise: card ? card.noise : 'medium',
      mutation_family: card ? card.mutation_family : undefined,
      why: clean(item.why, 400),
      source: 'external:' + clean(model, 64), lens: 'external_brainstorm', origin: 'external',
      references: card ? card.references : [],
    })
    if (ideas.length >= Math.max(1, Math.floor(Number(limit) || 4))) break
  }
  return ideas
}

function redactSecrets(message, secrets) {
  let out = String(message || '')
  for (const secret of secrets) if (secret && secret.length >= 6) out = out.split(secret).join('***')
  return out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***').slice(0, 300)
}

async function callOne(model, prompt, { env, fetchImpl, secrets }) {
  const key = resolveIdeaApiKey(model, env)
  if (model.api_key_env && !key) throw new Error('missing api key env ' + model.api_key_env)
  if (key) secrets.push(key)
  const headers = { 'content-type': 'application/json', ...(model.headers || {}) }
  if (key) headers.authorization = 'Bearer ' + key
  const fetchFn = fetchImpl || globalThis.fetch
  if (typeof fetchFn !== 'function') throw new Error('fetch unavailable')
  const response = await fetchFn(model.endpoint, {
    method: 'POST', headers,
    body: JSON.stringify({ model: model.model, messages: [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }], temperature: 0.8, max_tokens: 1800, stream: false }),
    signal: AbortSignal.timeout(model.timeout_ms),
  })
  if (!response || response.ok !== true) {
    let detail = ''
    try { detail = clean(await response.text(), 180) } catch { detail = '' }
    throw new Error('HTTP ' + (response ? response.status : 'no-response') + (detail ? ': ' + detail : ''))
  }
  const data = await response.json()
  const content = data?.choices?.[0]?.message?.content ?? data?.message?.content ?? data?.output_text
  const text = Array.isArray(content) ? content.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('\n') : content
  if (typeof text !== 'string' || !text.trim()) throw new Error('empty completion content')
  return text
}

/**
 * 并行询问所有已配置模型。返回 {status, models_used, errors, ideas, note}；永不抛出外部错误。
 */
export async function brainstormWithModels({ root = null, context = {}, cards = [], hypotheses = [], limit = 4, env = process.env, fetchImpl = null } = {}) {
  const config = loadIdeaModels(root, env)
  const notice = '在 <redteamRoot>/idea-models.json 配置 OpenAI 兼容模型（base_url/model/api_key_env）后自动启用；本地谋士不依赖外部模型。'
  if (!config.models.length) {
    return { status: 'not_configured', models_used: [], errors: config.errors, ideas: [], note: config.errors.length ? config.errors.join('; ') + '；' + notice : notice }
  }
  const secrets = []
  let prompt = null
  try { prompt = buildBrainstormPrompt({ context, cards, hypotheses, limit }) } catch (error) {
    return { status: 'failed', models_used: [], errors: [{ model: '*', error: clean(error.message, 200) }], ideas: [] }
  }
  const results = await Promise.allSettled(config.models.map(async (model) => {
    const content = await callOne(model, prompt, { env, fetchImpl, secrets })
    return { model: model.name, ideas: parseIdeasFromModel(content, { model: model.name, kb: { cards }, limit }) }
  }))
  const used = []
  const errors = []
  const ideas = []
  const seen = new Set()
  results.forEach((res, i) => {
    const name = config.models[i].name
    if (res.status === 'rejected') {
      errors.push({ model: name, error: redactSecrets(res.reason?.message || String(res.reason), secrets) })
      return
    }
    if (res.value.ideas.length === 0) {
      errors.push({ model: name, error: 'no valid ideas parsed from completion' })
      return
    }
    used.push(name)
    for (const idea of res.value.ideas) {
      const key = (idea.title + '|' + idea.statement).toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      ideas.push(idea)
    }
  })
  return {
    status: used.length ? (errors.length ? 'partial' : 'ok') : 'failed',
    models_used: used, errors, ideas: ideas.slice(0, Math.max(1, Math.min(16, Math.floor(Number(limit) || 4) * 3))),
    note: used.length ? '外部模型产出只是候选假设：已与本地手法/知识合并评分，仍需 redteam_plan 落库并经一手证据验证。' : '全部外部模型失败，本地谋士结果不受影响。',
  }
}

export { redactSecrets as _redactSecrets }
