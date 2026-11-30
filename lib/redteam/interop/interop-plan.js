/**
 * 跨项目联动规划（Phase 7.3 / M7.3.1–M7.3.3）
 *
 * 把 Purge 与外部组件（ARTEX、C2、扫描器、Store）按"输入/输出契约"串成管线：
 * 每一步校验上一步的产出能否满足下一步的消费，并给出传输方式与交接字段。
 *
 * 纯规划：不调用任何外部组件、不发消息、不写库。
 */

export const COMPONENTS = Object.freeze([
  {
    id: 'scanner',
    name: '扫描器（Nuclei / Nmap / httpx）',
    provides: ['finding', 'service-map'],
    consumes: ['target', 'scope'],
    transport: 'cli',
  },
  {
    id: 'artex',
    name: 'ARTEX 知识/资产桥',
    provides: ['asset-intel', 'knowledge'],
    consumes: ['asset-id', 'query'],
    transport: 'bridge',
  },
  {
    id: 'c2',
    name: 'C2（Sliver / Cobalt Strike 桥）',
    provides: ['session'],
    consumes: ['target', 'payload'],
    transport: 'rpc',
  },
  {
    id: 'store',
    name: 'Redteam Store（SQLite）',
    provides: ['engagement', 'evidence'],
    consumes: ['finding', 'session', 'asset-intel'],
    transport: 'sqlite',
  },
  {
    id: 'forensics',
    name: '反溯源编排器',
    provides: ['cleanup-receipt'],
    consumes: ['session', 'target'],
    transport: 'local',
  },
])

const BY_ID = new Map(COMPONENTS.map((component) => [component.id, component]))

/** 列出组件。 */
export function listInteropComponents() {
  return COMPONENTS.map((component) => ({
    ...component,
    provides: [...component.provides],
    consumes: [...component.consumes],
  }))
}

/**
 * @param {{chain?: string[]}} [input]
 */
export function planInterop(input = {}) {
  const chain = Array.isArray(input.chain) && input.chain.length ? input.chain.map(String) : []
  if (chain.length < 2) throw new Error('chain needs at least 2 components')
  for (const id of chain) {
    if (!BY_ID.has(id)) throw new Error('unknown component: ' + id)
  }
  if (new Set(chain).size !== chain.length) throw new Error('chain has duplicate component')

  const steps = []
  const links = []
  const gaps = []
  for (let index = 0; index < chain.length - 1; index += 1) {
    const from = BY_ID.get(chain[index])
    const to = BY_ID.get(chain[index + 1])
    const satisfied = from.provides.filter((field) => to.consumes.includes(field))
    const missing = to.consumes.filter((field) => !from.provides.includes(field))
    steps.push({
      order: index + 1,
      from: from.id,
      to: to.id,
      transport: to.transport,
      handoffFields: satisfied,
      missing,
    })
    links.push({ from: from.id, to: to.id, fields: satisfied })
    if (missing.length) gaps.push({ at: from.id + '->' + to.id, missing })
  }

  return {
    schemaVersion: 1,
    chain,
    steps,
    links,
    gaps,
    complete: gaps.length === 0,
    note: '契约规划：未调用任何组件；transport 只是声明，真实连通性需单独验证',
  }
}
