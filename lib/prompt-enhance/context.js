import { isRedteamPresetId, sessionAgentPreset } from '../identity.js'
import { sessionBindings } from '../redteam/session-bindings.js'
import { resolveMode } from './mode.js'

const MAX_REDTEAM_CONTEXT_CHARS = 5000
const MAX_GENERAL_CONTEXT_CHARS = 1200

function service(ctx, name) {
  try { return ctx?.get?.(name) } catch { return undefined }
}

function sessionOf(ctx, sessionId) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (!id) return null
  try { return service(ctx, 'sessions')?.get?.(id) ?? null } catch { return null }
}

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

function boundEngagement(ctx, sessionId) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  const store = service(ctx, 'redteam') ?? ctx?.redteam
  if (!id || !store) return ''
  try { return String(sessionBindings(store).get(id) ?? '').trim() } catch { return '' }
}

function clean(value, max = 300) {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

function count(value) {
  if (value === null || value === undefined || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : null
}

export function buildRedteamContext(snapshot = {}, brief = {}) {
  const lines = []
  const engagement = snapshot?.engagement ?? {}
  const name = clean(engagement.name || engagement.id, 160)
  if (name) lines.push('靶标：' + name)
  const scope = Array.isArray(engagement.scope)
    ? engagement.scope.map((item) => clean(item, 100)).filter(Boolean).slice(0, 8) : []
  if (scope.length) lines.push('登记范围：' + scope.join('；'))
  const status = clean(engagement.status, 40)
  if (status) lines.push('靶标状态：' + status)
  const stats = snapshot?.stats ?? {}
  const counts = [
    ['资产', count(stats.assets ?? snapshot?.assetCount)],
    ['存活资产', count(stats.liveAssets)],
    ['已复核资产', count(stats.reviewedAssets)],
    ['未测资产', count(stats.untestedAssets)],
    ['漏洞', count(stats.vulns ?? snapshot?.vulnCount)],
    ['HTTP证据条数', count(stats.httpEvidence)],
  ].filter(([, value]) => value !== null).map(([label, value]) => label + '=' + value)
  if (counts.length) lines.push('事实计数：' + counts.join('，'))

  const planRecord = brief?.plan ?? snapshot?.plan ?? null
  const plan = planRecord?.plan ?? planRecord
  const objectives = Array.isArray(plan?.objectives) ? plan.objectives : []
  const goal = clean(plan?.goal, 500) || objectives.map((item) => clean(item, 160)).filter(Boolean).slice(0, 5).join('；')
  if (goal) lines.push('计划目标：' + goal)
  const constraints = [
    ['截止', clean(plan?.deadline ?? planRecord?.deadline, 80)],
    ['停止条件', clean(plan?.stop_conditions, 300)],
    ['成功标准', clean(plan?.success_criteria, 300)],
    ['噪声预算', clean(plan?.noise_budget, 120)],
  ].filter(([, value]) => value).map(([label, value]) => label + '=' + value)
  if (constraints.length) lines.push('计划约束：' + constraints.join('；'))

  const hypotheses = Array.isArray(planRecord?.hypotheses) ? planRecord.hypotheses
    : Array.isArray(plan?.hypotheses) ? plan.hypotheses : []
  for (const hypothesis of hypotheses.slice(0, 4)) {
    const statement = clean(hypothesis?.statement ?? hypothesis?.title, 220)
    if (statement) lines.push('假设 [' + (clean(hypothesis?.status, 30) || 'unknown') + ']：' + statement)
  }
  for (const [label, rows] of [['进行中资产', brief?.active], ['受阻资产', brief?.blocked]]) {
    if (!Array.isArray(rows)) continue
    for (const row of rows.slice(0, 4)) {
      const description = [clean(row?.ip, 100), clean(row?.status, 40), clean(row?.note, 120)].filter(Boolean).join(' / ')
      if (description) lines.push(label + '：' + description)
    }
  }
  const assets = Array.isArray(snapshot?.assets) ? snapshot.assets : Array.isArray(brief?.assets) ? brief.assets : []
  for (const asset of assets.slice(0, 8)) {
    if (!asset || typeof asset !== 'object') continue
    const description = [clean(asset.ip ?? asset.host ?? asset.target ?? asset.name, 120), clean(asset.port, 20), clean(asset.service ?? asset.protocol, 60), clean(asset.version, 80)].filter(Boolean).join(' / ')
    if (description) lines.push('已知资产：' + description)
  }
  const vulns = Array.isArray(snapshot?.vulns) ? snapshot.vulns : Array.isArray(brief?.vulns) ? brief.vulns : []
  for (const vuln of vulns.slice(0, 8)) {
    if (!vuln || typeof vuln !== 'object') continue
    const description = [clean(vuln.name ?? vuln.title ?? vuln.cve, 140), clean(vuln.severity, 30), clean(vuln.status, 40)].filter(Boolean).join(' / ')
    if (description) lines.push('已知漏洞/证据：' + description)
  }
  const suggestion = brief?.suggestion ?? {}
  const next = [clean(suggestion.title, 120), clean(suggestion.target, 100), clean(suggestion.detail, 260)].filter(Boolean).join('；')
  if (next) lines.push('只读计划建议：' + next)
  return lines.join('\n').slice(0, MAX_REDTEAM_CONTEXT_CHARS).trim()
}

function messageText(message) {
  const content = message?.content
  if (!Array.isArray(content)) return ''
  return content.filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n').trim()
}

export function buildGeneralContext(ctx, sessionId) {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (!id) return ''
  const session = sessionOf(ctx, id)
  if (!session || typeof session.deriveMessages !== 'function') return ''
  let messages
  try { messages = session.deriveMessages() } catch { return '' }
  if (!Array.isArray(messages)) return ''
  const texts = []
  for (let i = messages.length - 1; i >= 0 && texts.length < 3; i -= 1) {
    if (messages[i]?.role !== 'user') continue
    const text = messageText(messages[i])
    if (text) texts.push(text)
  }
  if (!texts.length) return ''
  return texts.reverse().map((text, index) => (index + 1) + '. ' + clean(text, 400)).join('\n').slice(0, MAX_GENERAL_CONTEXT_CHARS)
}

export function collectToolNames(ctx, deps = {}) {
  if (Array.isArray(deps.toolNames)) return deps.toolNames.map(clean).filter(Boolean)
  const candidates = []
  for (const name of ['tools', 'toolCatalog', 'redteam']) {
    const svc = service(ctx, name)
    if (!svc) continue
    for (const method of ['list', 'names', 'catalog']) {
      try {
        if (typeof svc[method] === 'function') {
          const value = svc[method]()
          if (Array.isArray(value)) {
            for (const item of value) {
              const toolName = typeof item === 'string' ? item : clean(item?.name ?? item?.id ?? '', 120)
              if (toolName) candidates.push(toolName)
            }
          }
        }
      } catch { /* 工具目录不可用不影响增强 */ }
    }
  }
  return [...new Set(candidates)].slice(0, 200)
}

export function resolveSessionEnhancement(ctx, sessionId, draft, modeHint, deps = {}) {
  const preset = resolveSessionPreset(ctx, sessionId)
  const explicit = String(modeHint ?? '').trim().toLowerCase()
  const skipEngagement = explicit === 'general' || explicit === 'official'
  const engagement = skipEngagement ? '' : boundEngagement(ctx, sessionId)
  const mode = resolveMode(draft, modeHint, preset, engagement, isRedteamPresetId)
  if (mode === 'general') {
    return { mode, preset, engagement: null, contextBlock: buildGeneralContext(ctx, sessionId), toolNames: [] }
  }
  let contextBlock = ''
  if (engagement) {
    const store = service(ctx, 'redteam') ?? ctx?.redteam
    let snapshot = {}
    let brief = {}
    try { snapshot = store?.snapshot?.(engagement) ?? {} } catch { /* 摘要失败不阻断 */ }
    try { brief = store?.taskBrief?.(engagement) ?? {} } catch { /* 摘要失败不阻断 */ }
    contextBlock = buildRedteamContext(snapshot, brief)
  }
  return { mode, preset, engagement: engagement || null, contextBlock, toolNames: collectToolNames(ctx, deps) }
}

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

export function providerAvailable(llm, provider) {
  if (typeof llm?.listProviders !== 'function') return true
  try {
    const list = llm.listProviders()
    if (!Array.isArray(list) || list.length === 0) return true
    return list.some((entry) => String(entry?.id ?? entry?.provider ?? '') === String(provider))
  } catch { return true }
}
