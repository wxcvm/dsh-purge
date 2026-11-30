/**
 * 出口链规划（Phase 6.1 / Wave 4）
 *
 * 纯计算：把调用方给出的出口节点排成 entry → relay… → exit 的多跳链，并给出
 * 可解释评分。不建连接、不探测、不读代理运行时状态。
 *
 * 诚实性约束：
 *   - `healthy` 只接受显式 true/false；未知一律按"未验证"扣分，不假装可用；
 *   - 评分是结构启发式，不表示链路真实可达或匿名强度；
 *   - 重复端点、区域重叠、超跳数都在 `rejections` 里给出原因，不静默丢弃。
 */

import { createHash } from 'node:crypto'

const PROTOCOLS = new Set(['http', 'https', 'socks5'])
const ROLES = new Set(['entry', 'relay', 'exit', 'any'])

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function endpointOf(node) {
  return String(node.host || '').toLowerCase() + ':' + Number(node.port)
}

function chainIdOf(ids) {
  return 'chain-' + createHash('sha256').update(ids.join('>'), 'utf8').digest('hex').slice(0, 8)
}

/**
 * 归一化单个节点。
 * @param {object} raw
 * @returns {{id: string, protocol: string, host: string, port: number, region: string, weight: number, healthy: boolean|null, role: string}}
 */
export function normalizeNode(raw) {
  if (!isPlainObject(raw)) throw new Error('node must be an object')
  const protocol = String(raw.protocol || '').toLowerCase()
  if (!PROTOCOLS.has(protocol)) throw new Error('unsupported protocol: ' + String(raw.protocol))
  const host = String(raw.host || '').trim()
  if (!host || host.length > 255 || /[\s/@]/.test(host)) throw new Error('invalid node host')
  const port = Number(raw.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid node port')
  const role = String(raw.role || 'any').toLowerCase()
  if (!ROLES.has(role)) throw new Error('invalid node role: ' + String(raw.role))
  const weight = raw.weight === undefined ? 1 : Number(raw.weight)
  if (!Number.isFinite(weight) || weight < 0 || weight > 1) throw new Error('weight must be 0..1')
  const id = String(raw.id || (protocol + '://' + host + ':' + port)).trim()
  if (!id || id.length > 128 || /[\r\n]/.test(id)) throw new Error('invalid node id')

  return {
    id,
    protocol,
    host,
    port,
    region: typeof raw.region === 'string' ? raw.region.trim() : '',
    weight,
    healthy: raw.healthy === true ? true : raw.healthy === false ? false : null,
    role,
  }
}

/** 归一化节点数组；非法节点抛错（调用方决定是否跳过）。 */
export function normalizeNodes(raw) {
  if (!Array.isArray(raw)) throw new Error('nodes must be an array')
  return raw.map(normalizeNode)
}

function isEntry(node) { return node.role === 'entry' || node.role === 'any' }
function isExit(node) { return node.role === 'exit' || node.role === 'any' }
function isRelay(node) { return node.role === 'relay' || node.role === 'any' }

/**
 * 链路评分（0–100）。结构启发式，不对可达性做承诺。
 * @param {object[]} chain
 */
export function scoreChain(chain) {
  if (!Array.isArray(chain) || chain.length < 2) throw new Error('chain needs at least 2 nodes')
  const hops = chain.length
  const reasons = []
  // 基础分 70：留出区域多样性 / 权重 / 跳数 / 健康度的加减空间
  let score = 70

  const penalty = (hops - 2) * 10
  if (penalty) { score -= penalty; reasons.push('hop-penalty:-' + penalty) }

  const regions = new Set(chain.map((node) => node.region).filter(Boolean))
  if (regions.size === hops) { score += 15; reasons.push('distinct-regions:+15') }
  else if (regions.size > 1) reasons.push('partial-region-diversity')
  else reasons.push('no-region-diversity')

  const avgWeight = chain.reduce((sum, node) => sum + node.weight, 0) / hops
  const weightBonus = Math.round(avgWeight * 20)
  if (weightBonus) { score += weightBonus; reasons.push('weight:+' + weightBonus) }

  if (chain.some((node) => node.healthy !== true)) {
    score -= 20
    reasons.push('unverified-health:-20')
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    hops,
    distinctRegions: regions.size,
    reasons,
  }
}

/**
 * 枚举候选链。
 *
 * @param {object[]} nodes 归一化节点
 * @param {{maxHops?: number, maxPlans?: number, requireDistinctRegions?: boolean}} [options]
 * @returns {{chains: {nodes: object[], score: object, id: string}[], rejections: {reason: string, nodes: string[]}[], truncated: boolean}}
 */
export function buildChains(nodes, options = {}) {
  if (!Array.isArray(nodes)) throw new Error('nodes must be an array')
  const maxHops = Number.isInteger(options.maxHops) ? Math.max(2, Math.min(4, options.maxHops)) : 3
  const maxPlans = Number.isInteger(options.maxPlans) ? Math.max(1, Math.min(200, options.maxPlans)) : 20
  const requireDistinctRegions = options.requireDistinctRegions === true

  const entries = nodes.filter((node) => isEntry(node) && node.healthy !== false)
  const exits = nodes.filter((node) => isExit(node) && node.healthy !== false)
  const relays = nodes.filter((node) => isRelay(node) && node.healthy !== false)

  const rejections = []
  const chains = []
  let candidates = 0
  const candidateLimit = maxPlans * 40

  const consider = (chain) => {
    candidates += 1
    if (candidates > candidateLimit) return false
    const endpoints = new Set()
    for (const node of chain) {
      const endpoint = endpointOf(node)
      if (endpoints.has(endpoint)) {
        rejections.push({ reason: 'duplicate-endpoint', nodes: chain.map((item) => item.id) })
        return true
      }
      endpoints.add(endpoint)
    }
    if (requireDistinctRegions) {
      const regions = chain.map((node) => node.region).filter(Boolean)
      if (regions.length !== chain.length || new Set(regions).size !== chain.length) {
        rejections.push({ reason: 'region-collision', nodes: chain.map((item) => item.id) })
        return true
      }
    }
    chains.push({
      id: chainIdOf(chain.map((node) => node.id)),
      nodes: chain,
      score: scoreChain(chain),
    })
    return true
  }

  if (!entries.length) rejections.push({ reason: 'no-entry', nodes: [] })
  if (!exits.length) rejections.push({ reason: 'no-exit', nodes: [] })

  for (const entry of entries) {
    for (const exit of exits) {
      if (entry.id === exit.id) {
        rejections.push({ reason: 'entry-equals-exit', nodes: [entry.id] })
        continue
      }
      // 2 跳：entry → exit
      consider([entry, exit])
      // 3..maxHops 跳：插入中继
      for (let hops = 3; hops <= maxHops; hops += 1) {
        const middleCount = hops - 2
        const walk = (picked) => {
          if (picked.length === middleCount) {
            const chain = [entry, ...picked, exit]
            const ids = new Set(chain.map((node) => node.id))
            if (ids.size !== chain.length) {
              rejections.push({ reason: 'duplicate-node', nodes: chain.map((node) => node.id) })
              return
            }
            consider(chain)
            return
          }
          for (const relay of relays) {
            if (relay.id === entry.id || relay.id === exit.id) continue
            if (picked.some((node) => node.id === relay.id)) continue
            walk([...picked, relay])
          }
        }
        walk([])
      }
    }
  }

  // 去重（同一节点序列只留一条）
  const seen = new Set()
  const unique = []
  for (const chain of chains) {
    if (seen.has(chain.id)) continue
    seen.add(chain.id)
    unique.push(chain)
  }
  unique.sort((a, b) => b.score.score - a.score.score || String(a.id).localeCompare(String(b.id)))

  return { chains: unique.slice(0, maxPlans), rejections, truncated: unique.length > maxPlans || candidates > candidateLimit }
}

/**
 * 规划入口。
 * @param {object[]} rawNodes
 * @param {object} [options]
 */
export function planEgress(rawNodes, options = {}) {
  const nodes = normalizeNodes(rawNodes)
  const { chains, rejections, truncated } = buildChains(nodes, options)
  const plans = chains.map((chain, index) => ({
    rank: index + 1,
    id: chain.id,
    nodes: chain.nodes.map((node) => node.id),
    hops: chain.score.hops,
    score: chain.score.score,
    distinctRegions: chain.score.distinctRegions,
    reasons: chain.score.reasons,
  }))
  return {
    schemaVersion: 1,
    nodeCount: nodes.length,
    plans,
    rejections,
    truncated,
    summary: {
      plans: plans.length,
      bestScore: plans.length ? plans[0].score : 0,
      rejected: rejections.length,
      verifiedHealth: nodes.filter((node) => node.healthy === true).length,
      unknownHealth: nodes.filter((node) => node.healthy === null).length,
    },
  }
}

/**
 * 从现有代理池 profile 形状映射为节点（只读，不读取磁盘、不建连）。
 * 只接受带 host/port/protocol 的直连型 profile；mihomo 链式 profile 记为不支持。
 *
 * @param {object[]} profiles
 * @param {{role?: string, defaultRegion?: string}} [options]
 */
export function nodesFromProxyPool(profiles, options = {}) {
  if (!Array.isArray(profiles)) throw new Error('profiles must be an array')
  const nodes = []
  const skipped = []
  profiles.forEach((profile, index) => {
    if (!isPlainObject(profile)) {
      skipped.push({ reason: 'invalid-profile', index })
      return
    }
    if (profile.kind === 'mihomo' || profile.kind === 'mihomo-chain') {
      skipped.push({ reason: 'mihomo-profile-not-direct', index })
      return
    }
    const protocol = String(profile.protocol || 'http').toLowerCase().replace(/:$/, '')
    if (!PROTOCOLS.has(protocol) || !profile.host || !profile.port) {
      skipped.push({ reason: 'incomplete-profile', index })
      return
    }
    nodes.push(normalizeNode({
      id: String(profile.name || (protocol + '://' + profile.host + ':' + profile.port)),
      protocol,
      host: profile.host,
      port: profile.port,
      region: profile.region || options.defaultRegion || '',
      weight: profile.weight,
      role: options.role || 'any',
    }))
  })
  return { nodes, skipped }
}
