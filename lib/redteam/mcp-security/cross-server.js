/**
 * 跨 Server 数据流分析（Phase 7.1 / M7.1.5）
 *
 * 把每个 Server 的工具视为"产出字段 / 消费字段"的节点，找 A 的产出被 B 消费
 * 的边，并给出最多三跳的跳转链。纯图分析：不连接 Server、不调用工具。
 */

function normalizeServers(servers) {
  return servers.map((server, index) => {
    if (!server || typeof server !== 'object') throw new Error('server[' + index + '] must be an object')
    const name = String(server.name || '')
    if (!name) throw new Error('server[' + index + '].name required')
    const tools = Array.isArray(server.tools) ? server.tools.map((tool) => {
      if (!tool || typeof tool !== 'object') throw new Error('server ' + name + ' has invalid tool')
      return {
        name: String(tool.name || ''),
        produces: Array.isArray(tool.produces) ? tool.produces.map(String) : [],
        consumes: Array.isArray(tool.consumes) ? tool.consumes.map(String) : [],
      }
    }) : []
    return { name, tools }
  })
}

/**
 * @param {{servers?: object[], maxHops?: number}} [input]
 */
export function planCrossServer(input = {}) {
  const servers = Array.isArray(input.servers) ? normalizeServers(input.servers) : []
  if (!servers.length) throw new Error('servers required')
  const maxHops = Number.isFinite(input.maxHops) ? Math.max(1, Math.min(3, Math.trunc(input.maxHops))) : 2

  const produced = new Map() // field -> [{server, tool}]
  const consumed = new Map()
  for (const server of servers) {
    for (const tool of server.tools) {
      for (const field of tool.produces) {
        if (!produced.has(field)) produced.set(field, [])
        produced.get(field).push({ server: server.name, tool: tool.name })
      }
      for (const field of tool.consumes) {
        if (!consumed.has(field)) consumed.set(field, [])
        consumed.get(field).push({ server: server.name, tool: tool.name })
      }
    }
  }

  // 直接边：A 产出某字段，B 消费同名字段，且 A≠B
  const edges = []
  for (const [field, producers] of produced) {
    const consumers = consumed.get(field)
    if (!consumers) continue
    for (const producer of producers) {
      for (const consumer of consumers) {
        if (producer.server === consumer.server) continue
        edges.push({
          from: producer.server,
          fromTool: producer.tool,
          to: consumer.server,
          toTool: consumer.tool,
          field,
        })
      }
    }
  }

  // 多跳链：沿 edges 继续走，最多 maxHops 跳，节点不重复
  const chains = []
  const walk = (chain, visited) => {
    chains.push(chain)
    if (chain.length >= maxHops) return
    const last = chain[chain.length - 1]
    for (const edge of edges) {
      if (edge.from !== last.to || visited.has(edge.to)) continue
      walk([...chain, edge], new Set([...visited, edge.to]))
    }
  }
  for (const edge of edges) walk([edge], new Set([edge.from, edge.to]))

  const unique = []
  const seen = new Set()
  for (const chain of chains) {
    const key = chain.map((edge) => edge.from + '>' + edge.to + ':' + edge.field).join('|')
    if (seen.has(key)) continue
    seen.add(key)
    unique.push({
      hops: chain.length,
      servers: [chain[0].from, ...chain.map((edge) => edge.to)],
      fields: chain.map((edge) => edge.field),
      steps: chain.map((edge, index) => ({
        order: index + 1,
        from: edge.from,
        fromTool: edge.fromTool,
        to: edge.to,
        toTool: edge.toTool,
        field: edge.field,
      })),
    })
  }
  unique.sort((a, b) => b.hops - a.hops || a.servers.join('>').localeCompare(b.servers.join('>')))

  return {
    schemaVersion: 1,
    servers: servers.map((server) => server.name),
    edges,
    chains: unique,
    summary: { servers: servers.length, edges: edges.length, chains: unique.length },
    note: '静态数据流：只依据调用方声明的 produces/consumes；未连接任何 Server，链路可行性需实测',
  }
}
