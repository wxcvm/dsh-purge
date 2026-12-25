/**
 * PoC 失败后的确定性变异建议：按手法卡/失败回显选变异族，把族内模板填上已知目标信息。
 * 纯函数；不做任何请求，不保证变体一定有效——每条都带为什么与预期信号。
 */
import { createHash } from 'node:crypto'
import { getIdeaCard, getMutationFamily } from './idea-kb.js'

const clean = (v, max = 2000) => String(v ?? '').trim().slice(0, max)
const lower = (v) => clean(v, 4000).toLowerCase()

export function classifyFailure(failure = '') {
  const f = lower(failure)
  if (/waf|cloudflare|modsecurity|安全狗|拦截|blocked|block|403|406|406 not|forbidden|not acceptable/.test(f)) return 'waf_block'
  if (/429|rate.?limit|too many requests|限速|频率/.test(f)) return 'rate_limit'
  if (/timeout|timed out|超时|deadline/.test(f)) return 'timeout'
  if (/401|unauthori[sz]ed|invalid token|token expired|鉴权失败|认证失败/.test(f)) return 'auth_failed'
  if (/500|502|503|internal server error|bad gateway/.test(f)) return 'server_error'
  if (/econnrefused|dns|resolve|unreachable|network|连接失败|无法连接/.test(f)) return 'network'
  if (/no (response|output|echo)|empty|回显为空|无回显/.test(f)) return 'no_echo'
  return 'other'
}

/** 选出最可能的变异族：技法卡映射 > technique_id 直接命中族 > 失败文本关键词命中 > WAF 兜底。 */
export function detectMutationFamily({ technique_id = '', failure = '', kb = null } = {}) {
  const families = kb && Array.isArray(kb.mutations) ? kb.mutations : []
  if (!families.length) return { family: null, reason: 'no_mutation_kb' }
  const card = technique_id ? getIdeaCard(kb, clean(technique_id, 120)) : null
  if (card && card.mutation_family) {
    const hit = getMutationFamily(kb, card.mutation_family)
    if (hit) return { family: hit, reason: 'technique_card' }
  }
  const tid = lower(technique_id)
  if (tid) {
    const direct = families.find((f) => tid === f.id || tid.endsWith('.' + f.id) || tid.includes(f.id))
    if (direct) return { family: direct, reason: 'technique_id' }
  }
  const text = lower(failure)
  let best = null
  let bestScore = 0
  for (const f of families) {
    let score = 0
    for (const kw of Array.isArray(f.match) ? f.match : []) {
      const k = lower(kw)
      if (k && text.includes(k)) score += k.length >= 4 ? 2 : 1
    }
    if (score > bestScore) { best = f; bestScore = score }
  }
  if (best && bestScore > 0) return { family: best, reason: 'failure_keywords' }
  const kind = classifyFailure(failure)
  if (['waf_block', 'rate_limit', 'timeout'].includes(kind)) {
    const waf = getMutationFamily(kb, 'waf-bypass')
    if (waf) return { family: waf, reason: 'failure_fallback' }
  }
  return { family: null, reason: 'no_match' }
}

/** 只替换已知的非空占位符；未知占位符按任务约定保留为 {{NAME}}。 */
export function fillPlaceholders(template, vars = {}) {
  return String(template ?? '').replace(/\{\{([A-Z0-9_]+)\}\}/g, (whole, key) => {
    const value = vars && vars[key] !== undefined && vars[key] !== null ? String(vars[key]).trim() : ''
    return value ? value : whole
  })
}

export function suggestMutations({ technique_id = '', failure = '', attempt = null, context = {}, kb = null, limit = 12 } = {}) {
  const max = Math.max(1, Math.min(30, Math.floor(Number(limit) || 12)))
  const detected = detectMutationFamily({ technique_id, failure, kb })
  const kind = classifyFailure(failure)
  if (!detected.family) {
    return {
      family: null, family_title: null, failure_kind: kind, reason: detected.reason,
      variants: [], note: '没有匹配的变异族：补充 technique_id（见 redteam_ideate 的 knowledge.cards）或更具体的失败回显后重试。',
    }
  }
  const fam = detected.family
  const a = attempt && typeof attempt === 'object' ? attempt : {}
  const ctx = context && typeof context === 'object' ? context : {}
  const vars = {
    TARGET: ctx.target || a.target || '',
    ENDPOINT: ctx.endpoint || a.endpoint || a.url || '',
    PARAM: a.param || ctx.param || '',
    PAYLOAD: a.payload || ctx.payload || '',
    BASE64: a.base64 || '',
    CALLBACK_HOST: ctx.callback_host || '',
    ...(ctx.vars && typeof ctx.vars === 'object' ? ctx.vars : {}),
  }
  const variants = (Array.isArray(fam.variants) ? fam.variants : []).slice(0, max).map((v, index) => {
    const payload = fillPlaceholders(v.template, vars)
    const mutation_id = 'mut:' + fam.id + ':' + createHash('sha1').update([v.axis, v.title, payload].join('|')).digest('hex').slice(0, 10)
    return {
      mutation_id, rank: index + 1, family: fam.id, axis: v.axis, title: v.title,
      payload, why: v.why, expected_signal: v.expected_signal,
    }
  })
  return {
    family: fam.id, family_title: fam.title, failure_kind: kind, reason: detected.reason,
    variants,
    note: '按失败类型生成的方向性变体：必须对照上一轮原始响应逐条验证，命中前不要同时扩大请求量；失败就记录信号并换下一条。',
  }
}
