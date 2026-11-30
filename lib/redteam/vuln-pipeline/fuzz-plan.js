/**
 * 模糊测试规划（Phase 4.3 / M4.3.2）
 *
 * 生成确定性的测试用例描述（边界值、变异算子、语法种子）与崩溃分诊步骤。
 * 纯规划：不发送请求、不运行 fuzzer、不生成真实畸形报文。
 */

export const FUZZ_STRATEGIES = Object.freeze(['boundary', 'mutation', 'grammar'])

const BOUNDARY_VALUES = Object.freeze([
  '', '0', '-1', '255', '256', '65535', '65536', '2147483647', '4294967295',
  'A'.repeat(1024), '%00', '..%2f', '\u0000',
])

const MUTATION_OPERATORS = Object.freeze([
  'bit-flip', 'byte-insert', 'byte-delete', 'length-field-overflow',
  'type-confusion', 'duplicate-field', 'truncate-frame',
])

function hashSeed(seed) {
  const text = String(seed == null ? '' : seed)
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function mulberry32(state) {
  let value = state >>> 0
  return function next() {
    value = (value + 0x6d2b79f5) >>> 0
    let t = value
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * @param {{protocol?: 'http'|'tcp'|'udp', endpoint?: string, strategies?: string[],
 *          maxCases?: number, seed?: string}} [input]
 */
export function planFuzz(input = {}) {
  const protocol = input.protocol === undefined ? 'http' : String(input.protocol)
  if (!['http', 'tcp', 'udp'].includes(protocol)) throw new Error('unsupported protocol: ' + protocol)
  const strategies = Array.isArray(input.strategies) && input.strategies.length
    ? input.strategies.map(String)
    : [...FUZZ_STRATEGIES]
  for (const strategy of strategies) {
    if (!FUZZ_STRATEGIES.includes(strategy)) throw new Error('unknown strategy: ' + strategy)
  }
  const maxCases = Number.isFinite(input.maxCases) ? Math.max(1, Math.min(200, Math.trunc(input.maxCases))) : 40
  const endpoint = typeof input.endpoint === 'string' ? input.endpoint : '[ENDPOINT]'
  const random = mulberry32(hashSeed(input.seed === undefined ? 'fuzz' : input.seed))

  const cases = []
  const push = (strategy, operator, value) => {
    if (cases.length >= maxCases) return
    cases.push({
      id: 'case-' + (cases.length + 1),
      strategy,
      operator,
      value: String(value),
      target: endpoint,
    })
  }

  if (strategies.includes('boundary')) {
    for (const value of BOUNDARY_VALUES) push('boundary', 'fixed-boundary', value)
  }
  if (strategies.includes('mutation')) {
    for (const operator of MUTATION_OPERATORS) push('mutation', operator, '<seed>')
  }
  if (strategies.includes('grammar')) {
    for (let index = 0; index < 8 && cases.length < maxCases; index += 1) {
      const depth = 1 + Math.floor(random() * 4)
      push('grammar', 'nested-structure', 'depth=' + depth)
    }
  }

  return {
    schemaVersion: 1,
    protocol,
    endpoint,
    cases,
    triage: [
      { order: 1, action: 'reproduce', detail: '同一用例重放两次，确认可复现' },
      { order: 2, action: 'minimize', detail: '二分裁剪输入，保留最小触发集' },
      { order: 3, action: 'classify', detail: '按崩溃地址/信号归类，区分可影响与仅拒绝' },
      { order: 4, action: 'record', detail: '记录用例 id、输入摘要、哈希与复现命令' },
    ],
    note: '只生成用例描述：不发送报文、不运行 fuzzer；真实执行需在授权范围内的隔离环境',
  }
}
