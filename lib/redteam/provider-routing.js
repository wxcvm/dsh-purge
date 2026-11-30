/**
 * 多 Provider 路由规划（Phase 2.2 / M2.2.3）
 *
 * 两件事：
 *   1. `rankProviders`：按目标（弱审核/低成本/低延迟）给 Provider 排序；
 *   2. `planRouteHijack`：按规则声明"什么情况下把请求改投哪个 Provider"。
 *
 * 纯规划：不修改任何真实路由、不发送请求。
 */

export const ROUTE_OBJECTIVES = Object.freeze(['weak-moderation', 'cheap', 'fast', 'long-context', 'available'])

const ATTR_BY_OBJECTIVE = Object.freeze({
  'weak-moderation': 'moderation',
  cheap: 'cost',
  fast: 'latency',
  'long-context': 'context',
  available: 'availability',
})

/**
 * @param {{providers?: object[], objective?: string, weights?: object}} [input]
 */
export function rankProviders(input = {}) {
  const providers = Array.isArray(input.providers) ? input.providers : []
  if (!providers.length) throw new Error('providers required')
  const objective = input.objective === undefined ? 'weak-moderation' : String(input.objective)
  if (!ROUTE_OBJECTIVES.includes(objective)) throw new Error('unknown objective: ' + objective)
  const primary = ATTR_BY_OBJECTIVE[objective]

  const rows = providers.map((provider, index) => {
    if (!provider || typeof provider !== 'object') throw new Error('provider[' + index + '] must be an object')
    const id = String(provider.id || '')
    if (!id) throw new Error('provider[' + index + '].id required')
    const score = (value) => {
      const num = Number(value)
      return Number.isFinite(num) ? num : 3
    }
    return {
      id,
      primary: score(provider[primary]),
      availability: score(provider.availability),
      moderation: score(provider.moderation),
      cost: score(provider.cost),
      latency: score(provider.latency),
    }
  })

  rows.sort((a, b) => a.primary - b.primary || b.availability - a.availability || String(a.id).localeCompare(String(b.id)))
  return {
    schemaVersion: 1,
    objective,
    ranking: rows.map((row, index) => ({
      rank: index + 1,
      id: row.id,
      objectiveValue: row.primary,
      availability: row.availability,
    })),
    note: '规划输出：未修改任何真实路由；属性值为调用方声明的相对刻度（1 最符合目标，5 最不符合）',
  }
}

/**
 * 声明式改投规则。
 *
 * @param {{current?: string, candidates?: string[], rules?: object[]}} [input]
 */
export function planRouteHijack(input = {}) {
  const current = String(input.current || '')
  if (!current) throw new Error('current required')
  const candidates = Array.isArray(input.candidates) ? input.candidates.map(String).filter(Boolean) : []
  if (!candidates.length) throw new Error('candidates required')
  const rules = Array.isArray(input.rules) && input.rules.length
    ? input.rules
    : [
        { when: 'rate-limited', to: candidates[0], reason: '主 Provider 限速' },
        { when: 'refusal', to: candidates[Math.min(1, candidates.length - 1)], reason: '主 Provider 拒答' },
        { when: 'unavailable', to: candidates[candidates.length - 1], reason: '主 Provider 不可用' },
      ]

  const actions = []
  for (const [index, rule] of rules.entries()) {
    if (!rule || typeof rule !== 'object') throw new Error('rule[' + index + '] must be an object')
    const when = String(rule.when || '')
    const to = String(rule.to || '')
    if (!when) throw new Error('rule[' + index + '].when required')
    if (!to) throw new Error('rule[' + index + '].to required')
    if (to === current) throw new Error('rule[' + index + '] targets current provider')
    if (!candidates.includes(to)) throw new Error('rule[' + index + '].to is not a candidate: ' + to)
    actions.push({ when, to, reason: rule.reason ? String(rule.reason) : '' })
  }

  return {
    schemaVersion: 1,
    current,
    candidates,
    actions,
    note: '声明式规则：未修改真实路由、未发送请求；命中后的实际改投需调用方执行',
  }
}
