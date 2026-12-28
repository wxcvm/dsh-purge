/**
 * 「谋士」本地构思引擎：目标事实 → 手法矩阵匹配 / CVE 候选 / 外部模型脑暴 → 统一评分排序。
 * 只读库与知识文件、可选调用已配置的外部模型；不访问目标、不写库、不执行任何 payload。
 */
import { createHash } from 'node:crypto'
import { taskContext } from './task-context.js'
import { loadIdeaKb } from './idea-kb.js'
import { suggestMutations } from './idea-mutations.js'
import { brainstormWithModels } from './idea-models.js'
import { buildExploitPlan, matchExploitRecipes } from './exploit-advisor.js'
import { lootSummary } from './monetize.js'

const clean = (v, max = 2000) => String(v ?? '').trim().slice(0, max)
const norm = (v) => clean(v, 800).replace(/\s+/g, ' ').toLowerCase()
const clamp = (lo, hi, n) => Math.max(lo, Math.min(hi, n))
const IMPACT = { low: 40, medium: 65, high: 85, critical: 100 }
const COST_PENALTY = { low: 0, medium: 4, high: 10 }
const NOISE_PENALTY = { low: 0, medium: 3, high: 8 }
const pickList = (value) => Array.isArray(value) ? value : (value && (value.items || value.profiles)) || []

export function fillIdeaVars(text, vars = {}) {
  return String(text ?? '').replace(/\{\{([A-Z0-9_]+)\}\}/g, (whole, key) => {
    const value = vars[key] === undefined || vars[key] === null ? '' : String(vars[key]).trim()
    return value || whole
  })
}

function assetSummary(a) {
  if (!a) return null
  const arr = (v) => Array.isArray(v) ? v : []
  return {
    id: a.id, ip: a.ip, state: a.state || 'unknown', test_status: a.test_status || 'untested',
    priority: a.priority || null, title: clean(a.title || a.primary_name || '', 120),
    names: arr(a.names).slice(0, 8).map((n) => clean(typeof n === 'string' ? n : (n.name || n.domain || ''), 120)).filter(Boolean),
    ports: arr(a.ports).slice(0, 16).map((p) => typeof p === 'string' ? p : [p.port ? p.port + '/' + (p.proto || 'tcp') : '', p.service, p.product, p.version].filter(Boolean).join(' ')).filter(Boolean),
    fingerprints: [...arr(a.fingerprints), ...arr(a.ports).flatMap((p) => p && typeof p === 'object' ? arr(p.fingerprints) : [])]
      .slice(0, 24).map((f) => typeof f === 'string' ? f : [f.vendor, f.product, f.version, f.category].filter(Boolean).join(' ')).filter(Boolean),
  }
}

function vulnSummary(v) {
  if (!v) return null
  return {
    id: v.id, asset_id: v.asset_id ?? null, title: clean(v.title, 120), severity: v.severity || 'info',
    status: v.status || 'candidate', cve: v.cve || null, target: clean(v.target, 160),
    evidence_present: !!(v.evidence && String(v.evidence).trim()) || v.has_http_evidence === 1 || v.has_http_evidence === true,
  }
}

function parseTarget(topic) {
  const m = /^(asset|vuln|资产|漏洞)\s*#?\s*(\d+)$/i.exec(clean(topic, 200))
  if (!m) return null
  const kind = /资产/.test(m[1]) ? 'asset' : /漏洞/.test(m[1]) ? 'vuln' : m[1].toLowerCase()
  const id = Number(m[2])
  return Number.isSafeInteger(id) && id > 0 ? { kind, id, record: kind + ' #' + id } : null
}

/** 收集紧凑、无凭据明文的目标上下文。 */
export function collectIdeaContext({ store, plans = null, id, topic = '' }) {
  const plan = (() => { try { return plans && typeof plans.read === 'function' ? plans.read(id) : null } catch { return null } })()
  const hypotheses = Array.isArray(plan?.hypotheses) ? plan.hypotheses : []
  const planning = store.planningSnapshot(id)
  const assets = Array.isArray(planning.assets) ? planning.assets : []
  const vulns = Array.isArray(planning.vulns) ? planning.vulns : []
  let blocks = []
  try { const page = store.listTaskBlocks(id, { limit: 100 }); blocks = Array.isArray(page?.items) ? page.items : [] } catch { blocks = [] }
  let experiences = []
  try { experiences = pickList(store.searchExperiences({ limit: 30 })) } catch { experiences = [] }
  const count = (fn) => { try { return pickList(fn()).length } catch { return 0 } }
  const counts = {
    assets: assets.length, live_assets: assets.filter((a) => a.state === 'live').length,
    candidates: vulns.filter((v) => v.status === 'candidate').length,
    confirmed: vulns.filter((v) => v.status === 'confirmed').length,
    credential_records: count(() => store.listCredentials(id, {})),
    access_records: count(() => store.listAccess(id, {})),
    webshell_records: count(() => store.listWebshells(id, {})),
    tunnel_records: count(() => store.listTunnels(id, {})),
  }
  const parsed = parseTarget(topic)
  let targetKind = 'engagement'
  let record = 'engagement overview'
  let task = null
  let assetSummaries = []
  let vulnSummaries = []
  let references = []
  let skills = []
  let cveCandidates = []
  let endpoint = ''
  if (parsed) {
    targetKind = parsed.kind
    record = parsed.record
    try { task = taskContext(store, id, parsed.record) } catch { task = null }
    if (task && task.ok !== false) {
      if (parsed.kind === 'asset') {
        let full = null; try { full = store.getAsset(id, parsed.id) } catch { full = null }
        assetSummaries = [assetSummary(full || task.asset)].filter(Boolean)
      } else {
        let fullAsset = null
        try {
          const aid = task.vuln?.asset_id ?? task.asset?.id
          if (aid != null) fullAsset = store.getAsset(id, aid)
        } catch { fullAsset = null }
        assetSummaries = [assetSummary(fullAsset || task.asset)].filter(Boolean)
        vulnSummaries = [vulnSummary(task.vuln)].filter(Boolean)
      }
      const h = task.hints || task
      references = (Array.isArray(h.bundled_knowledge?.items) ? h.bundled_knowledge.items : []).slice(0, 6).map((r) => ({
        source: 'bundled', id: r.id, title: clean(r.title, 140), reason: clean(r.match_reason || 'task-context', 80), reference: r.reference,
      }))
      skills = (Array.isArray(h.related_skills) ? h.related_skills : []).slice(0, 6).map((s) => ({ key: s.key || s.id || s.name, title: clean(s.title || s.name || '', 120), reason: 'task-context' }))
      cveCandidates = (Array.isArray(h.knowledge_candidates) ? h.knowledge_candidates : []).slice(0, 5).map((c) => ({
        cve: Array.isArray(c.cve) ? c.cve.join(', ') : clean(c.cve, 40), product: clean(c.product, 80),
        title: clean(c.title || '', 140), status: c.version_applicability?.status || 'unknown',
        source_url: c.source_url || '', cves: Array.isArray(c.version_applicability?.cves) ? c.version_applicability.cves : [],
      }))
      endpoint = parsed.kind === 'vuln' ? clean(task.vuln?.target || '', 200) : ''
    }
  } else if (clean(topic, 200)) {
    targetKind = 'text'; record = clean(topic, 200)
  }
  if (targetKind !== 'vuln') {
    // 全局或单资产任务：带上该靶标全部漏洞摘要（上限 20 条），供关键词与信号判断。
    vulnSummaries = vulnSummaries.length ? vulnSummaries : vulns.slice(0, 20).map(vulnSummary)
  }
  if (!assetSummaries.length) {
    const ids = assets.filter((a) => a.state === 'live').slice(0, 8).map((a) => a.id)
    for (const aid of ids) {
      try { const full = store.getAsset(id, aid); const s = assetSummary(full); if (s) assetSummaries.push(s) } catch { /* skip */ }
    }
    if (!assetSummaries.length) assetSummaries = assets.slice(0, 8).map((a) => assetSummary(a)).filter(Boolean)
  }
  const signals = []
  if (counts.assets > 0) signals.push('assets')
  if (counts.live_assets > 0) signals.push('live_http')
  if (counts.candidates > 0) signals.push('candidates')
  if (counts.confirmed > 0) signals.push('confirmed')
  if (counts.credential_records > 0) signals.push('credential_record')
  if (counts.access_records > 0) signals.push('access_record')
  if (counts.webshell_records > 0) signals.push('shell_record')
  if (counts.tunnel_records > 0) signals.push('tunnel_record')
  if (blocks.length > 0) signals.push('soft_block')
  const privateIp = assetSummaries.some((a) => /^(10\.|192\.168\.|127\.|172\.(1[6-9]|2\d|3[01])\.)/.test(String(a.ip || '')))
  if (privateIp || (Array.isArray(plan?.scope) && plan.scope.some((s) => /internal|内网|10\.|172\.|192\.168/i.test(String(s))))) signals.push('internal_scope')
  const keywords = []
  for (const a of assetSummaries) for (const x of [...a.names, ...a.ports, ...a.fingerprints, a.title]) if (x) keywords.push(clean(x, 120))
  for (const v of vulnSummaries) if (v.title) keywords.push(v.title)
  for (const c of cveCandidates) { if (c.product) keywords.push(c.product); if (c.title) keywords.push(c.title) }
  for (const w of clean(topic, 200).split(/[\s,，/|]+/)) if (w.length >= 2) keywords.push(w)
  const uniqueKeywords = [...new Set(keywords.map((k) => k.toLowerCase()).filter(Boolean))].slice(0, 40)
  const rawEvidence = vulns.slice(0, 20).map((v) => clean(v.evidence, 1200)).filter(Boolean).join(' ')
  const haystack = [record, clean(topic, 200), JSON.stringify(assetSummaries), JSON.stringify(vulnSummaries), rawEvidence, uniqueKeywords.join(' ')]
    .join(' ').toLowerCase()
  return {
    engagement: id, target_kind: targetKind, record, topic: clean(topic, 200), plan,
    hypotheses, counts, signals, keywords: uniqueKeywords, haystack, asset_summaries: assetSummaries,
    vuln_summaries: vulnSummaries, soft_blocks: blocks.slice(0, 30).map((b) => ({ task_key: b.task_key, reason: clean(b.reason, 200), blocker_kind: b.blocker_kind || null })),
    references, skills, cve_candidates: cveCandidates, endpoint,
    experiences: experiences.map((e) => ({ task_type: e.task_type, outcome: e.outcome, subject_key: e.subject_key, summary: clean(e.summary, 200), lesson: clean(e.lesson, 200), validation_status: e.validation_status, created_at: e.created_at })),
  }
}

/** 只把脱敏摘要交给外部模型（无凭据明文/无完整请求响应）。 */
function modelContext(ctx) {
  return {
    engagement: ctx.engagement, target: ctx.record, signals: ctx.signals, keywords: ctx.keywords.slice(0, 24),
    assets: ctx.asset_summaries, vulns: ctx.vuln_summaries.slice(0, 12),
    hypotheses: ctx.hypotheses.slice(0, 12).map((h) => ({ status: h.status, statement: clean(h.statement, 200), technique_id: h.technique_id || undefined })),
    failures: ctx.soft_blocks.slice(0, 8), experience_summary: ctx.experiences.slice(0, 8).map((e) => ({ task_type: e.task_type, outcome: e.outcome, lesson: e.lesson })),
    cve_candidates: ctx.cve_candidates.map((c) => ({ cve: c.cve, product: c.product, status: c.status })),
  }
}

function experienceStats(ctx, techniqueId) {
  if (!techniqueId) return { adjustment: 0, prior: [] }
  const prior = ctx.experiences.filter((e) => e.task_type === 'idea-outcome' && e.subject_key === techniqueId).slice(0, 8)
  let adjustment = 0
  for (const e of prior) {
    const w = e.validation_status === 'validated' ? 1 : 0.5
    if (e.outcome === 'success' || e.outcome === 'completed') adjustment += 8 * w
    else if (e.outcome === 'failed') adjustment -= 10 * w
    else if (e.outcome === 'dropped' || e.outcome === 'blocked') adjustment -= 5 * w
  }
  return { adjustment: Math.round(clamp(-25, 20, adjustment)), prior }
}

export function scoreIdea(idea, ctx) {
  const knowledge = Math.round(clamp(0, 1, Number(idea.knowledge_match) || 0.5) * 100)
  const exploit = Math.round(clamp(0, 1, Number(idea.confidence) || 0.5) * 100)
  const impact = IMPACT[idea.impact] ?? 65
  const evidenceGain = ctx.signals.includes('confirmed') ? 70 : ctx.signals.includes('candidates') ? 65 : 50
  const expStats = experienceStats(ctx, idea.technique_id)
  idea.prior_experience = expStats.prior
  idea.experience_adjustment = expStats.adjustment
  const novelty = Math.round(clamp(0, 100, 80 + Math.min(0, expStats.adjustment)))
  const experience = clamp(0, 100, 50 + expStats.adjustment)
  const stage = idea._stage_match === false ? 50 : 100
  const costPenalty = COST_PENALTY[idea.cost] ?? 4
  const noisePenalty = NOISE_PENALTY[idea.noise] ?? 3
  const breakdown = {
    knowledge, exploitability: exploit, impact, evidence_gain: evidenceGain, novelty, experience, stage,
    cost_penalty: costPenalty, noise_penalty: noisePenalty,
  }
  const score = Math.round(clamp(1, 100,
    0.30 * knowledge + 0.20 * exploit + 0.15 * impact + 0.10 * evidenceGain + 0.10 * novelty + 0.10 * experience + 0.05 * stage - costPenalty - noisePenalty))
  idea.score = score
  idea.score_breakdown = breakdown
  return idea
}

function fillList(list, vars) { return (Array.isArray(list) ? list : []).map((x) => fillIdeaVars(x, vars)) }

/** 本地手法卡 + CVE 候选 → 候选 ideas（未评分/未去重前）。 */
export function generateLocalIdeas(ctx, kb, { limit = 24, stage = '' } = {}) {
  const vars = { TARGET: ctx.asset_summaries[0]?.ip || '', ENDPOINT: ctx.endpoint || (ctx.topic.includes('/') ? ctx.topic : '') }
  const targetTag = ctx.record
  const ideas = []
  for (const card of (kb?.cards || [])) {
    let hits = 0
    const matched = []
    for (const term of card.match || []) {
      const t = String(term).toLowerCase()
      if (t && ctx.haystack.includes(t)) { hits += t.length >= 6 ? 3 : t.length >= 4 ? 2 : 1; matched.push(term) }
    }
    if (hits < 2) continue
    const idea = {
      idea_id: 'idea:' + createHash('sha1').update(card.id + '|' + targetTag).digest('hex').slice(0, 10),
      title: card.title, lens: card.lenses[0], lenses: [...card.lenses], technique_id: card.id, vuln_class: card.vuln_class,
      statement: fillIdeaVars(card.statement, vars), entry: fillIdeaVars(card.entry || '', vars),
      precondition: fillIdeaVars(card.precondition || '', vars),
      test_steps: fillList(card.test_steps, vars), payloads: fillList(card.payloads, vars),
      expected_evidence: card.expected_evidence, failure_signal: card.failure_signal, alternative: card.alternative,
      kill_criteria: card.kill_criteria, source: 'technique_matrix', origin: 'local', lens_hint: card.lenses[0],
      confidence: card.exploitability / 100, impact: card.impact, cost: card.cost, noise: card.noise,
      mutation_family: card.mutation_family, references: card.references,
      matched_terms: matched.slice(0, 8), knowledge_match: Math.min(1, hits / 14), _stage_match: !stage || card.stages.includes(stage), _raw_hits: hits,
    }
    ideas.push(idea)
  }
  ideas.sort((a, b) => b._raw_hits - a._raw_hits || a.idea_id.localeCompare(b.idea_id))
  const cardIdeas = ideas.slice(0, Math.max(6, limit))
  const cveIdeas = []
  for (const c of ctx.cve_candidates || []) {
    const cveText = c.cve || c.title || 'CVE 候选'
    cveIdeas.push({
      idea_id: 'idea:' + createHash('sha1').update('cve|' + cveText + '|' + c.product + '|' + targetTag).digest('hex').slice(0, 10),
      title: 'CVE 候选核对：' + clean(cveText, 80) + (c.product ? ' · ' + c.product : ''),
      lens: 'framework', lenses: ['framework', 'cve'], technique_id: '', vuln_class: 'cve',
      statement: '目标指纹' + (c.product ? '「' + c.product + '」' : '') + '与公开公告 ' + cveText + ' 的受影响条件可能匹配：先核对精确版本/构建号与公告前置条件，再用最小步骤验证',
      entry: targetTag, precondition: '公告版本范围与目标实际版本均需一手证据核对',
      test_steps: ['读取公告正文核对受影响版本、组件与前置条件', '只读获取精确版本/构建号并与公告逐条比对', '按公告做最小化验证，记录原始回显；候选不等于已确认'],
      payloads: [], expected_evidence: '版本指纹 + 公告条件满足 + 最小复现回显', failure_signal: '版本不在受影响范围、前置条件不满足或补丁已生效',
      alternative: '换同产品其它 CVE 或按 redteam_ideate 的其它手法卡', kill_criteria: '版本明确不受影响或前置不满足即置 refuted',
      source: 'cve_match', origin: 'local', confidence: 0.55, impact: 'high', cost: 'low', noise: 'low',
      references: c.source_url ? [{ title: c.title || cveText, url: c.source_url }] : [],
      matched_terms: [cveText], knowledge_match: 0.75, _stage_match: true, _raw_hits: 999,
    })
  }
  return [...cveIdeas, ...cardIdeas].slice(0, limit + 4)
}

function suppressDuplicate(ideas, hypotheses, suppressed) {
  const active = hypotheses.filter((h) => ['proposed', 'confirmed'].includes(h.status))
  const closed = hypotheses.filter((h) => ['refuted', 'abandoned'].includes(h.status))
  const kept = []
  for (const idea of ideas) {
    const dup = active.find((h) =>
      (h.technique_id && idea.technique_id && h.technique_id === idea.technique_id)
      || (h.statement && norm(h.statement) === norm(idea.statement))
      || (h.title && norm(h.title) === norm(idea.title)))
    if (dup) {
      suppressed.push({ idea_id: idea.idea_id, title: idea.title, technique_id: idea.technique_id || null, reason: 'duplicate_of_hypothesis', hypothesis_id: dup.id })
      continue
    }
    const refuted = closed.find((h) => h.technique_id && idea.technique_id && h.technique_id === idea.technique_id)
    if (refuted) {
      suppressed.push({ idea_id: idea.idea_id, title: idea.title, technique_id: idea.technique_id, reason: 'prior_refuted_hypothesis', hypothesis_id: refuted.id, hint: '换手法/换目标或带新证据后用 redteam_plan 重新立项' })
      continue
    }
    kept.push(idea)
  }
  return kept
}

export function buildChains(ctx, kb, limit = 5) {
  const signals = new Set(ctx.signals)
  const chains = (kb?.chains || []).map((rule) => {
    const missing = (rule.requires || []).filter((s) => !signals.has(s))
    return {
      chain_id: 'chain:' + rule.id, title: rule.title, goal: rule.goal, requires: [...rule.requires],
      ready: missing.length === 0, missing, steps: rule.steps, references: rule.references,
    }
  })
  chains.sort((a, b) => Number(b.ready) - Number(a.ready) || a.missing.length - b.missing.length || a.chain_id.localeCompare(b.chain_id))
  return chains.slice(0, Math.max(1, limit))
}

function publicIdea(idea) {
  const { _stage_match, _raw_hits, knowledge_match, ...rest } = idea
  return rest
}

/**
 * 主入口。返回只读建议集合；args = { topic, mode, failure, technique_id, limit, use_external }。
 */
export async function ideate({ store, plans = null, id, args = {}, kb = null, env = process.env, fetchImpl = null } = {}) {
  const started = Date.now()
  const root = store?.root || plans?.root || null
  const loaded = kb || loadIdeaKb(root)
  const mode = ['auto', 'ideas', 'mutate', 'chain', 'exploit'].includes(args.mode) ? args.mode : 'auto'
  const limit = clamp(1, 12, Math.floor(Number(args.limit) || 6))
  const topic = clean(args.topic, 200)
  const failure = clean(args.failure, 2000)
  const techniqueArg = clean(args.technique_id, 120)
  const ctx = collectIdeaContext({ store, plans, id, topic })
  const wantIdeas = mode === 'auto' || mode === 'ideas'
  const wantMutations = mode === 'mutate' || (mode === 'auto' && !!failure)
  const wantChains = mode === 'auto' || mode === 'chain'
  const wantExploit = mode === 'exploit'
  let ideas = []
  let suppressed = []
  let external = { status: 'skipped', models_used: [], errors: [] }
  let mutations = null
  let localCount = 0
  const stage = clean(args.stage, 24)
  if (mode !== 'chain' && mode !== 'mutate' && mode !== 'exploit') {
    const local = generateLocalIdeas(ctx, loaded, { limit: Math.max(limit * 2, 12), stage })
    localCount = local.length
    ideas = local
    if (args.use_external !== false) {
      const result = await brainstormWithModels({
        root, context: modelContext(ctx), cards: loaded.cards, hypotheses: ctx.hypotheses,
        limit: Math.min(limit, 4), env, fetchImpl,
      })
      external = { status: result.status, models_used: result.models_used, errors: result.errors, note: result.note }
      for (const ext of result.ideas || []) {
        ext.knowledge_match = ext.technique_id ? 0.65 : 0.5
        ideas.push(ext)
      }
    } else external = { status: 'disabled', models_used: [], errors: [] }
    ideas = suppressDuplicate(ideas, ctx.hypotheses, suppressed)
    // 同一 title/statement 只留分高者（本地优先保留 references 完整的那条）。
    const deduped = new Map()
    for (const idea of ideas) {
      const key = norm(idea.title) + '|' + norm(idea.statement).slice(0, 80)
      const prev = deduped.get(key)
      if (!prev || (idea.source === 'technique_matrix' && prev.source !== 'technique_matrix')) deduped.set(key, idea)
    }
    ideas = [...deduped.values()].map((idea) => scoreIdea(idea, ctx))
      .sort((a, b) => b.score - a.score || String(a.source).localeCompare(String(b.source)) || a.title.localeCompare(b.title))
  }
  if (wantMutations) {
    let technique_id = techniqueArg
    if (!technique_id && mode === 'mutate' && !failure) {
      const localForFamily = generateLocalIdeas(ctx, loaded, { limit: 6, stage })
      const withFam = localForFamily.find((x) => x.mutation_family)
      if (withFam) technique_id = withFam.technique_id
    }
    mutations = suggestMutations({
      technique_id, failure: failure || (mode === 'mutate' ? ctx.haystack.slice(0, 1500) : ''),
      context: { target: ctx.asset_summaries[0]?.ip || '', endpoint: ctx.endpoint || '', vars: {} },
      kb: loaded, limit: mode === 'mutate' ? Math.max(6, limit) : Math.min(12, Math.max(6, limit)),
    })
  }
  const chains = wantChains ? buildChains(ctx, loaded, 5) : []
  const shown = ideas.slice(0, limit).map(publicIdea)
  const top = shown[0] || null
  let exploit = null
  let exploitHint = null
  if (wantExploit) {
    exploit = buildExploitPlan({
      kb: loaded, technique_id: techniqueArg, vuln_class: clean(args.vuln_class, 80),
      text: [ctx.haystack, failure].join(' '), target: ctx.asset_summaries[0]?.ip || '',
      entry: ctx.endpoint || (ctx.topic.includes('/') ? ctx.topic : ''), param: clean(args.param, 80),
      payload: clean(args.payload, 600), callback_host: clean(args.callback_host, 200), failure,
      max_phases: Math.max(0, Math.floor(Number(args.max_phases) || 0)),
    })
  } else if (top) {
    const matched = matchExploitRecipes({ kb: loaded, technique_id: top.technique_id || '', vuln_class: top.vuln_class || '', text: '' })
    if (matched[0]) exploitHint = {
      recipe_id: matched[0].recipe.id, title: matched[0].recipe.title,
      call: `redteam_ideate(mode="exploit", topic="${ctx.record}", technique_id="${top.technique_id || ''}")`,
    }
  }
  const priority = wantExploit ? (exploit && exploit.found ? {
    next_test: exploit.recipe_id, second: exploit.alternatives[0]?.recipe_id || null,
    why: '利用阶梯：' + exploit.title + '（' + exploit.confidence + '，score ' + exploit.match_score + '）',
    stop_if: exploit.next_step || '每一阶段留存一手证据；连续 2 轮无预期信号就把回显作为 failure 调 mode="mutate" 换变体或换下一 recipe',
  } : {
    next_test: null, second: null, why: exploit?.message || '未匹配利用配方', stop_if: '补充 technique_id / vuln_class / 回显后重试',
  }) : top ? {
    next_test: top.idea_id, second: shown[1]?.idea_id || null,
    why: `${top.source}${top.technique_id ? ' · ' + top.technique_id : ''}：知识匹配 ${top.score_breakdown.knowledge}、经验调整 ${top.experience_adjustment >= 0 ? '+' : ''}${top.experience_adjustment}、综合 ${top.score}/100`,
    stop_if: top.kill_criteria,
  } : (mode === 'mutate' || mode === 'chain') ? null : {
    next_test: null, second: null,
    why: ctx.keywords.length ? '没有命中阈值内的手法卡：补充更具体的产品/版本/接口/参数关键词，或配置外部模型脑暴' : '上下文缺少可匹配的指纹/接口/参数，先做侦察并更新资产记录',
    stop_if: '不凭空制造假设；先补事实或换目标资产',
  }
  const profit = (() => { try { return lootSummary({ assets: ctx.counts.assets ? [{ x: 1 }] : [], vulns: ctx.counts.confirmed ? [{ x: 1 }] : [], credentials: ctx.counts.credential_records ? new Array(ctx.counts.credential_records).fill({}) : [], access: ctx.counts.access_records ? new Array(ctx.counts.access_records).fill({}) : [], webshells: ctx.counts.webshell_records ? new Array(ctx.counts.webshell_records).fill({}) : [], tunnels: ctx.counts.tunnel_records ? new Array(ctx.counts.tunnel_records).fill({}) : [] }) } catch { return null } })()
  return {
    ok: true, engagement: id, topic: ctx.record, mode, profit,
    context_digest: {
      target_kind: ctx.target_kind, counts: ctx.counts, signals: ctx.signals,
      keywords: ctx.keywords.slice(0, 24), assets: ctx.asset_summaries, vulns: ctx.vuln_summaries.slice(0, 8),
      hypotheses: { proposed: ctx.hypotheses.filter((h) => h.status === 'proposed').length, total: ctx.hypotheses.length },
    },
    knowledge: {
      references: ctx.references, skills: ctx.skills, cve_candidates: ctx.cve_candidates,
      cards_available: loaded.cards.length, cards_matched: localCount,
      recipes_available: Array.isArray(loaded.recipes) ? loaded.recipes.length : 0,
      note: '本地知识库与技能只是参考资料；正文用 redteam_knowledge_get / redteam_skill_read 读取，命中不代表目标已验证。',
    },
    ideas: shown, suppressed, mutations, chains, priority, exploit, exploit_hint: exploitHint,
    meta: {
      elapsed_ms: Date.now() - started, local_cards_matched: localCount,
      external: { status: external.status, models_used: external.models_used, errors: external.errors, ...(external.note ? { note: external.note } : {}) },
      kb_warnings: (loaded.warnings || []).slice(0, 10),
    },
    note: '只读构思结果：不访问目标、不写库、不代表漏洞已确认。选定 idea 后用 redteam_plan(op=hypothesis, technique_id=…, kill_criteria=…) 落库，再派活并用一手证据验证；mode="exploit" 返回分阶段利用阶梯与变异入口。',
  }
}
