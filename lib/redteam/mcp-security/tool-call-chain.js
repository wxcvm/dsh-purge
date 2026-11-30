/**
 * 工具调用链规划（Phase 7.1 / M7.1.2）
 *
 * 给定能力需求与可用工具，规划满足需求的调用序列；缺能力时明确列出缺口。
 * 纯规划：不调用任何工具。
 */

function normalizeTools(tools) {
  return tools.map((tool, index) => {
    if (!tool || typeof tool !== 'object') throw new Error('tool[' + index + '] must be an object')
    const name = String(tool.name || '')
    if (!name) throw new Error('tool[' + index + '].name required')
    return {
      name,
      capabilities: Array.isArray(tool.capabilities) ? tool.capabilities.map(String) : [],
      requires: Array.isArray(tool.requires) ? tool.requires.map(String) : [],
      produces: Array.isArray(tool.produces) ? tool.produces.map(String) : [],
    }
  })
}

/**
 * @param {{tools?: object[], needs?: string[], available?: string[]}} [input]
 */
export function planToolChain(input = {}) {
  const tools = Array.isArray(input.tools) ? normalizeTools(input.tools) : []
  if (!tools.length) throw new Error('tools required')
  const needs = Array.isArray(input.needs) ? input.needs.map(String) : []
  if (!needs.length) throw new Error('needs required')
  const available = new Set(Array.isArray(input.available) ? input.available.map(String) : [])

  const steps = []
  const missing = []
  const provided = new Set()
  for (const need of needs) {
    const candidates = tools.filter((tool) => tool.capabilities.includes(need))
    if (!candidates.length) {
      missing.push({ need, reason: 'no-tool' })
      continue
    }
    // 前置条件：requires 中的能力必须已由前面步骤提供，或调用方声明可用
    const usable = candidates.find((tool) => tool.requires.every((requirement) => provided.has(requirement) || available.has(requirement)))
    if (!usable) {
      missing.push({ need, reason: 'requires-unsatisfied', requires: candidates[0].requires })
      continue
    }
    steps.push({
      order: steps.length + 1,
      need,
      tool: usable.name,
      requires: [...usable.requires],
      produces: [...usable.produces],
    })
    for (const output of usable.produces) provided.add(output)
  }

  return {
    schemaVersion: 1,
    steps,
    missing,
    complete: missing.length === 0,
    note: '规划输出：未调用任何工具；requires 的满足情况以调用方声明的 available 为准',
  }
}
