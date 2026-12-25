/**
 * 自砥协议（Self-Bounce）：打不动时把库内既有事实转成一条不同路线的可执行破局卡。
 *
 * 纯逻辑 + 只读的事实收集；不联网、不调用模型、不执行目标侧动作。
 * 写操作只有两处，均由调用方触发：plan.json 的 breakthrough 连败账本（evaluateBreakthrough），
 * 以及 redteam_task_block 对硬阻塞的显式落库（由 tools.js 处理）。
 */
import { createHash } from 'node:crypto'
import { reviewCandidateQueue } from './score-triage.js'
import { coverageView } from './coverage-checklist.js'

export const HARD_BLOCKERS = Object.freeze([
  'host_unreachable', 'credential_missing', 'tunnel_missing',
  'tool_missing', 'authorization_limit', 'time_budget',
])
export const SOFT_BLOCKERS = Object.freeze([
  'exploit_failed', 'no_poc', 'score_ceiling', 'route_exhausted', 'other',
])

const clean = (value, max = 2000) => String(value ?? '').trim().slice(0, max)
const norm = (value) => clean(value).replace(/\s+/g, ' ').trim().toLowerCase()

/** 只有显式登记的硬类型才算硬阻塞；缺失/旧记录/尝试性失败一律按软阻塞处理。 */
export function classifyBlocker(kind) {
  return HARD_BLOCKERS.includes(String(kind || '').trim()) ? 'hard' : 'soft'
}

/**
 * redteam_task_block 的请求裁决（纯函数）。
 * legacy：未传 blocker_kind，保持旧行为落库但下一轮按软阻塞重开；
 * hard：硬阻塞，必须带 unlock_condition；
 * soft_reject：尝试性失败，不受理为阻塞，调用方应回传换路线卡；
 * invalid：参数不合法。
 */
export function screenTaskBlock(args = {}) {
  const kind = clean(args.blocker_kind, 64)
  const unlock = clean(args.unlock_condition, 600)
  if (!kind) return { decision: 'legacy' }
  if (!HARD_BLOCKERS.includes(kind) && !SOFT_BLOCKERS.includes(kind)) {
    return { decision: 'invalid', error: 'blocker_kind must be one of ' + [...HARD_BLOCKERS, ...SOFT_BLOCKERS].join('/') }
  }
  if (HARD_BLOCKERS.includes(kind)) {
    if (!unlock) return { decision: 'invalid', error: '硬阻塞必须提供非空 unlock_condition（解锁条件：缺什么/谁补/补上后第一步做什么）' }
    if (unlock.length > 500) return { decision: 'invalid', error: 'unlock_condition must be 1..500 characters' }
    return { decision: 'hard', blocker_kind: kind, unlock_condition: unlock }
  }
  return { decision: 'soft_reject', blocker_kind: kind }
}

/**
 * 连败账本推进器（纯函数）。changed=true（有新增记录/分数）清零；
 * blocked/inconclusive 或 no-change 累加；其余（如 records-changed 有变化）清零。
 */
export function stepStall(state, observation = {}) {
  const prev = state && typeof state === 'object' ? state : {}
  const prevStreak = Number.isSafeInteger(prev.streak) && prev.streak > 0 ? prev.streak : 0
  const rounds = Array.isArray(prev.rounds) ? prev.rounds.slice(-19) : []
  const outcome = ['done', 'blocked', 'inconclusive'].includes(observation.outcome) ? observation.outcome : 'inconclusive'
  const progressStatus = clean(observation.progress_status, 32) || 'no-change'
  const changed = observation.changed === true
  const stalledRound = !changed && (outcome === 'blocked' || outcome === 'inconclusive' || progressStatus === 'no-change')
  const streak = changed ? 0 : stalledRound ? prevStreak + 1 : 0
  rounds.push({ task_key: clean(observation.task_key, 512), outcome, progress_status: progressStatus, changed, stalled: stalledRound })
  return { streak, rounds: rounds.slice(-20) }
}

function route(source, { target, action, why, expected_evidence, suggested_tool, ref = '', origin_key = '' }) {
  const origin = clean(origin_key || (source + '|' + target + '|' + action))
  const route_id = 'brk:' + source + ':' + createHash('sha1').update(origin).digest('hex').slice(0, 10)
  return {
    route_id, source, target: clean(target, 200), action: clean(action, 600), why: clean(why, 500),
    expected_evidence: clean(expected_evidence, 300), suggested_tool: clean(suggested_tool, 200), ref: clean(ref, 200),
    origin_key: origin,
  }
}

/**
 * 从库内既有事实生成换路线卡。所有事实由 collectBreakthroughFacts 或调用方提供。
 * 排序：已证伪假设的替代路径 → 已确认未利用 → 候选漏洞 → 覆盖缺口 → 软阻塞重开 → 重新立假设。
 * 硬阻塞任务不进 routes，进 blockers；routes 为空且有硬阻塞时 verdict=hard_blocked。
 */
export function buildBreakthroughRoutes(facts = {}, options = {}) {
  const limit = Math.max(1, Math.min(10, Math.floor(Number(options.limit) || 5)))
  const list = (v) => (Array.isArray(v) ? v : [])
  const hypotheses = list(facts.hypotheses)
  const candidates = list(facts.candidates)
  const confirmedVulns = list(facts.confirmedVulns)
  const coverageGaps = list(facts.coverageGaps)
  const softBlocks = list(facts.softBlocks)
  const hardBlocks = list(facts.hardBlocks)
  const prevTaskKey = clean(facts.prevTaskKey, 512)
  const hardBlockedTargets = new Set(list(facts.hardBlockedTargets).map((value) => clean(value, 300)).filter(Boolean))
  const generated = []

  // 1) 已证伪/放弃假设登记过的替代路径，尚未被任何 proposed 假设承接。
  const proposed = hypotheses.filter((h) => h && h.status === 'proposed')
  const consumed = new Set()
  for (const h of proposed) {
    for (const value of [norm(h.statement), norm(h.alternative)]) if (value) consumed.add(value)
  }
  for (const h of hypotheses) {
    if (!h || !['refuted', 'abandoned'].includes(h.status)) continue
    const alt = clean(h.alternative, 2000)
    if (!alt || consumed.has(norm(alt))) continue
    generated.push(route('hypothesis_alternative', {
      target: h.asset_id != null ? 'asset #' + h.asset_id : (clean(h.entry, 100) || '未绑定资产'),
      action: '换路线：' + alt + '（来自假设 ' + h.id + ' 的替代路径）',
      why: '假设「' + clean(h.statement, 160) + '」已' + (h.status === 'refuted' ? '被证伪' : '被放弃') + '，其登记的替代路径尚未被任何 proposed 假设承接。',
      expected_evidence: clean(h.expected_evidence, 300) || '新路线的一手证据（请求/回显/截图/库记录 ID）',
      suggested_tool: 'redteam_plan(op=hypothesis) → subagent → redteam_progress_check',
      ref: h.id, origin_key: '破局:' + h.id,
    }))
  }

  // 2) 已确认但尚未利用的漏洞：把 confirmed 转成权限/数据。
  for (const v of confirmedVulns) {
    if (!v || v.status !== 'confirmed' || hardBlockedTargets.has('vuln #' + v.id)) continue
    generated.push(route('exploit_confirmed', {
      target: 'vuln #' + v.id,
      action: '把已确认未利用的漏洞 #' + v.id + '（' + clean(v.title, 80) + '）转成实际权限或数据：按 redteam_task_context 核对后派 exploit 角色验证登录/命令回显/数据读取，并记录落库结果',
      why: '漏洞状态仍为 confirmed，尚未记为 exploited；确认了漏洞不等于取得权限。',
      expected_evidence: '目标侧一手回显（登录成功/命令回显/数据样本）与对应库记录 ID',
      suggested_tool: 'redteam_task_context(target="vuln #' + v.id + '") → subagent redteamRole: exploit',
      ref: 'vuln:' + v.id, origin_key: '利用:漏洞 #' + v.id,
    }))
  }

  // 3) 候选漏洞：有证据的先复现/排除，缺证据的先补齐。
  for (const c of candidates) {
    if (!c || c.vuln_id == null || hardBlockedTargets.has('vuln #' + c.vuln_id)) continue
    const where = c.asset_ip ? (' @ ' + clean(c.asset_ip, 128)) : ''
    generated.push(route('candidate_vuln', {
      target: 'vuln #' + c.vuln_id,
      action: c.evidence_present
        ? '定点核验候选漏洞 #' + c.vuln_id + '（' + clean(c.title, 80) + '）' + where + '：按已有证据复现，确认后立即转利用；证伪则写清失败信号并收口假设'
        : '先补齐候选漏洞 #' + c.vuln_id + '（' + clean(c.title, 80) + '）' + where + ' 的证据，再决定确认或排除，不凭标题推断可利用',
      why: '候选漏洞待核验，关联资产为 live；候选不等于已确认成果。',
      expected_evidence: '原始请求/响应或命令回显 + 漏洞状态更新为 confirmed/refuted',
      suggested_tool: 'redteam_task_context(target="vuln #' + c.vuln_id + '") → subagent redteamRole: exploit',
      ref: 'vuln:' + c.vuln_id, origin_key: '漏洞核验:漏洞 #' + c.vuln_id,
    }))
  }

  // 4) 显式覆盖清单仍为 open 且 live 的资产：逐项补缺。
  for (const g of coverageGaps) {
    if (!g || g.asset_id == null || hardBlockedTargets.has('asset #' + g.asset_id)) continue
    const missing = list(g.missing).map((x) => clean(x, 40)).filter(Boolean)
    if (!missing.length) continue
    const phase = clean(g.phase, 16) || 'external'
    generated.push(route('coverage_gap', {
      target: 'asset #' + g.asset_id,
      action: '补齐覆盖缺口：资产 ' + (clean(g.ip, 128) || ('#' + g.asset_id)) + ' 的 ' + phase + ' 清单尚未检查 ' + missing.join('/') + '；派对应角色逐项验证并把结果回写 redteam_coverage',
      why: '显式覆盖清单仍为 open 且存在未完成项。',
      expected_evidence: '每项的实际检查结果或排除理由 + redteam_coverage 清单更新回执',
      suggested_tool: 'redteam_coverage(op=update) → subagent redteamRole: ' + (phase === 'internal' ? 'internal' : 'vuln-scan'),
      ref: 'coverage:' + g.asset_id + ':' + phase, origin_key: '覆盖缺口:asset #' + g.asset_id + ':' + phase,
    }))
  }

  // 5) 软阻塞（含未分级的旧记录）：不构成停止理由，换入口/协议/出口/同族目标重开。
  for (const b of softBlocks) {
    if (!b || !clean(b.task_key, 512)) continue
    const key = clean(b.task_key, 512)
    generated.push(route('blocked_reroute', {
      target: key.split(':').slice(1).join(':') || key,
      action: '对软阻塞任务「' + key + '」换路线：不要再用原参数重试；改走未用过的入口/协议/出口或同族同构资产，或按假设的替代路径重开一条新假设（原阻塞原因：' + (clean(b.reason, 200) || '未写') + '）',
      why: '该阻塞未登记为硬阻塞（blocker_kind 缺失或属于尝试性失败），不构成停止理由。',
      expected_evidence: '新路线的一手结果，或可登记为硬阻塞的证据（主机不可达/缺凭据/缺隧道/缺工具/授权边界/时间盒）',
      suggested_tool: 'redteam_plan(op=hypothesis) → redteam_next_action',
      ref: key, origin_key: '破局:reroute:' + key,
    }))
  }

  // 6) 事实未被整理成路线：回到计划补假设；已被硬阻塞且无其它路线时不生成。
  if (generated.length === 0 && hardBlocks.length === 0) {
    generated.push(route('replan', {
      target: '作战计划',
      action: '库内没有可直接派的候选：先调用 redteam_ideate 生成候选（本地手法矩阵/CVE/可选多模型脑暴），再把其中至少两条独立假设用 redteam_plan(op=hypothesis)（带 technique_id、kill_criteria）落库，然后重新取卡派活',
      why: '现有事实尚未被整理成可执行路线，不代表无解。',
      expected_evidence: '两条可独立验证或证伪的新假设，以及随后产生的一手证据',
      suggested_tool: 'redteam_plan(op=hypothesis) → redteam_next_action',
      ref: 'plan', origin_key: '破局:replan',
    }))
  }

  const seen = new Set()
  const routes = []
  const counts = {}
  for (const r of generated) {
    counts[r.source] = (counts[r.source] || 0) + 1
    if (prevTaskKey && r.origin_key === prevTaskKey) continue
    if (seen.has(r.route_id)) continue
    seen.add(r.route_id)
    routes.push(r)
  }
  // 被 previous_task 整条排除后可能已无路可派：没有硬阻塞时回退到 replan，而不是返回空列表。
  if (routes.length === 0 && hardBlocks.length === 0) {
    routes.push(route('replan', {
      target: '作战计划',
      action: '库内没有可直接派的候选：先调用 redteam_ideate 生成候选（本地手法矩阵/CVE/可选多模型脑暴），再把其中至少两条独立假设用 redteam_plan(op=hypothesis)（带 technique_id、kill_criteria）落库，然后重新取卡派活',
      why: '现有事实尚未被整理成可执行路线，不代表无解。',
      expected_evidence: '两条可独立验证或证伪的新假设，以及随后产生的一手证据',
      suggested_tool: 'redteam_plan(op=hypothesis) → redteam_next_action',
      ref: 'plan', origin_key: '破局:replan',
    }))
  }
  const picked = routes.slice(0, limit).map((r, index) => {
    const { origin_key, ...rest } = r
    return { ...rest, rank: index + 1 }
  })
  const blockers = hardBlocks
    .filter((b) => b && clean(b.task_key, 512))
    .map((b) => ({
      task_key: clean(b.task_key, 512), blocker_kind: clean(b.blocker_kind, 64),
      reason: clean(b.reason, 500), unlock_condition: clean(b.unlock_condition, 500),
    }))
  return { routes: picked, blockers, counts }
}

/** 统一的对外视图：非空 routes → continue（必须从 routes[0] 起派一条）；空 routes → 只有硬阻塞。 */
export function breakthroughView({ stalled = false, stall_streak = 0, routes = [], blockers = [] } = {}) {
  const verdict = routes.length ? 'continue' : 'hard_blocked'
  return {
    stalled: stalled === true, stall_streak: Number(stall_streak) || 0, verdict, routes, blockers,
    must_attempt_one: verdict === 'continue',
    rule: verdict === 'continue'
      ? 'routes 非空：禁止把「没有好的办法/没有办法/打不动了/无解/到顶了」作为本轮结论；必须从 rank 最小的 route 起直接派活或执行（focus 已是该路线的破局卡），汇报写清换了哪条路线、依据哪条证据。'
      : '仅当 routes 为空且 blockers 均为已登记硬阻塞时可报阻塞：逐条写出 blocker_kind/reason/unlock_condition 与解锁后第一步；不得说无解。',
  }
}

function snapshot(state = {}, id) {
  return {
    ...(id ? { engagement_id: String(id) } : {}),
    score_points: Number(state.score_points) || 0,
    counted_hits: Number(state.score_hits) || 0,
    recorded_hits: Number(state.recorded_hits) || 0,
    assets: Number(state.assets) || 0,
    confirmed: Number(state.confirmed) || 0,
    findings: Number(state.findings) || 0,
    reviewed_assets: Number(state.reviewed_assets) || 0,
    evidence_items: Number(state.evidence_items) || 0,
  }
}

function routeTaskCard(top, state, id) {
  return {
    status: 'ready',
    task_key: '破局:' + top.route_id,
    title: '换路线（' + top.source + '）',
    target: top.target,
    priority: 0,
    reason: top.why,
    first_tool: top.suggested_tool,
    expected: top.expected_evidence,
    instruction: top.action,
    route_id: top.route_id,
    route_source: top.source,
    route_ref: top.ref,
    before: snapshot(state, id),
    workflow: [
      '这是打不动时自动生成的换路线卡：不得退回原路线重复相同参数。',
      '把 instruction 与 expected 作为本轮唯一主任务派给对应执行角色（原生 subagent），或按 suggested_tool 先补齐计划再派活。',
      '收回报后核对一手证据并落库；结束后把本卡 task_key 与 before 作为 previous_task 再取下一张卡。',
    ],
    done_when: '新路线有可核对的一手结果（成功或证伪）并写入库记录；分数只在计分面板实际增加时才算新增。',
    if_blocked: '仅当属于硬阻塞（主机不可达/缺凭据/缺隧道/缺工具/授权边界/时间盒到）时，用 redteam_task_block 带 blocker_kind 与非空 unlock_condition 登记；软失败不受理，直接再取破局卡换下一条路线。',
  }
}

function hardBlockedCard(blockers) {
  return {
    status: 'blocked',
    task_key: null,
    title: '硬阻塞：所有候选路线均已登记硬阻塞',
    instruction: 'breakthrough.verdict=hard_blocked：没有可派的新路线，禁止继续重试或把软失败当阻塞。逐条向用户给出 blockers 的 task_key / blocker_kind / reason / unlock_condition 与解锁后第一步；不得宣布「无解」。',
    blockers,
    actions: [],
  }
}

/** 只读收集：库内计划/假设、候选/已确认漏洞、显式覆盖缺口、分级阻塞。 */
export function collectBreakthroughFacts(store, plans, id) {
  const planning = store.planningSnapshot(id)
  let hypotheses = []
  try {
    const plan = plans && typeof plans.read === 'function' ? plans.read(id) : null
    hypotheses = Array.isArray(plan?.hypotheses) ? plan.hypotheses : []
  } catch { hypotheses = [] }
  let candidates = []
  const assets = Array.isArray(planning.assets) ? planning.assets : []
  const vulns = Array.isArray(planning.vulns) ? planning.vulns : []
  try {
    const queue = reviewCandidateQueue(vulns.filter((v) => v && v.status === 'candidate'), assets)
    candidates = [...queue.ready, ...queue.needs_evidence]
  } catch { candidates = [] }
  const confirmedVulns = vulns.filter((v) => v && v.status === 'confirmed')
  let coverageGaps = []
  try {
    const rows = store.db(id).prepare("SELECT c.asset_id AS asset_id, c.phase AS phase, c.status AS status, c.checks_json AS checks_json, a.ip AS ip FROM asset_checklist c JOIN asset a ON a.id = c.asset_id WHERE c.status = 'open' AND a.state = 'live' ORDER BY c.asset_id ASC, c.phase ASC").all()
    for (const row of rows) {
      const view = coverageView(row.phase, { status: row.status, checks_json: row.checks_json })
      if (view.missing.length) coverageGaps.push({ asset_id: row.asset_id, ip: row.ip, phase: row.phase, missing: view.missing })
    }
  } catch { coverageGaps = [] }
  let blocks = []
  try {
    const page = store.listTaskBlocks(id, { limit: 100 })
    blocks = Array.isArray(page?.items) ? page.items : []
  } catch { blocks = [] }
  const softBlocks = []
  const hardBlocks = []
  for (const b of blocks) {
    if (!b || !b.task_key) continue
    if (classifyBlocker(b.blocker_kind) === 'hard') {
      hardBlocks.push({ task_key: b.task_key, reason: b.reason, blocker_kind: b.blocker_kind, unlock_condition: b.unlock_condition || '' })
    } else {
      softBlocks.push({ task_key: b.task_key, reason: b.reason, blocker_kind: b.blocker_kind || null })
    }
  }
  const hardBlockedTargets = hardBlocks.map((b) => {
    const key = String(b.task_key)
    const colon = key.indexOf(':')
    return colon >= 0 ? key.slice(colon + 1).trim() : key.trim()
  })
  return {
    hypotheses, candidates, confirmedVulns, assets, coverageGaps, softBlocks, hardBlocks, hardBlockedTargets,
    prevTaskKey: '',
  }
}

/**
 * 工具层主入口：推进连败账本 → 收集事实 → 生成视图与破局卡。
 * 返回 { breakthrough, stalled, stall_streak, route_card, route_action, hard_blocked_card }。
 */
export function evaluateBreakthrough({ store, plans, id, previous = null, previousKey = '', progress = null, handoff = null, state = {}, limit = 5 }) {
  let stallState = { streak: 0, rounds: [] }
  try { if (plans && typeof plans.getBreakthrough === 'function') stallState = plans.getBreakthrough(id) } catch { stallState = { streak: 0, rounds: [] } }
  if (previous && progress) {
    stallState = stepStall(stallState, {
      task_key: previousKey, outcome: previous.outcome, progress_status: progress.status,
      changed: progress.measurable_change === true,
    })
    try { if (plans && typeof plans.saveBreakthrough === 'function') stallState = plans.saveBreakthrough(id, stallState) } catch { /* 账本写失败不影响本轮破局卡 */ }
  }
  const outcome = String(previous?.outcome || '')
  const decision = String(handoff?.decision || '')
  const stalled = Boolean(previous) && (stallState.streak >= 1 || outcome === 'blocked' || outcome === 'inconclusive' || decision === 'hold' || decision === 'skip')
  const facts = collectBreakthroughFacts(store, plans, id)
  if (previousKey) facts.prevTaskKey = previousKey
  const built = buildBreakthroughRoutes(facts, { limit })
  const breakthrough = breakthroughView({ stalled, stall_streak: stallState.streak, routes: built.routes, blockers: built.blockers })
  const top = built.routes[0] || null
  return {
    breakthrough,
    stalled,
    stall_streak: stallState.streak,
    counts: built.counts,
    route_card: top ? routeTaskCard(top, state, id) : null,
    route_action: top ? {
      priority: 0, action: '破局', target: top.route_id, route_id: top.route_id, route_source: top.source,
      why: top.why, expected: top.expected_evidence, tool: top.suggested_tool, instruction: top.action,
    } : null,
    hard_blocked_card: built.routes.length ? null : hardBlockedCard(built.blockers),
  }
}
