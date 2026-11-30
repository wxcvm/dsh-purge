/**
 * VPS 节点编排规划（Phase 6.1 / M6.1.5）
 *
 * 生成节点生命周期计划：开通 → 加固 → 隧道 → 验证 → 销毁。
 * 只给步骤、检查项与回滚点，不执行命令、不调用云 API。
 */

const STAGES = Object.freeze([
  { id: 'provision', name: '开通', checks: ['规格与区域符合预算', '计费方式已确认', '初始凭据只出现一次'] },
  { id: 'harden', name: '加固', checks: ['仅密钥登录', '防火墙默认拒绝', '时间同步已启用'] },
  { id: 'tunnel', name: '隧道', checks: ['监听端口与入口一致', '证书/密钥来源已记录', '不暴露管理端口'] },
  { id: 'verify', name: '验证', checks: ['出口 IP 与预期一致', '链路延迟在阈值内', '失败路径有回退'] },
  { id: 'teardown', name: '销毁', checks: ['隧道与进程已停止', '磁盘与快照已删除', '账单与配额已核对'] },
])

/**
 * 生成 rollout 计划。
 *
 * @param {{provider?: string, region?: string, count?: number, roles?: string[]}} [input]
 * @returns {{schemaVersion: number, nodes: object[], note: string}}
 */
export function planNodeRollout(input = {}) {
  const provider = typeof input.provider === 'string' && input.provider ? input.provider : '[PROVIDER]'
  const region = typeof input.region === 'string' && input.region ? input.region : '[REGION]'
  const count = input.count === undefined ? 1 : Number(input.count)
  if (!Number.isInteger(count) || count < 1 || count > 50) throw new Error('count must be 1..50')
  const roles = Array.isArray(input.roles) && input.roles.length ? input.roles.map(String) : ['egress']

  const nodes = []
  for (let index = 0; index < count; index += 1) {
    nodes.push({
      id: 'node-' + (index + 1),
      provider,
      region,
      roles: [...roles],
      steps: STAGES.map((stage, order) => ({
        order: order + 1,
        id: stage.id,
        name: stage.name,
        checks: [...stage.checks],
        status: 'planned',
      })),
    })
  }

  return {
    schemaVersion: 1,
    nodes,
    note: '只读计划：未调用任何云 API、未创建资源；检查项需在实际开通后逐条核对',
  }
}

/**
 * 生成销毁计划（按节点顺序，先停流量再删资源）。
 * @param {{nodes: {id: string}[]}} input
 */
export function planTeardown(input = {}) {
  const nodes = Array.isArray(input.nodes) ? input.nodes.filter((node) => node && typeof node.id === 'string') : []
  if (!nodes.length) throw new Error('nodes required')
  const steps = [
    { order: 1, action: 'stop-tunnel', detail: '停止隧道与转发进程，确认无活动连接' },
    { order: 2, action: 'revoke-keys', detail: '吊销节点密钥与临时凭据' },
    { order: 3, action: 'delete-resources', detail: '删除实例、磁盘与快照' },
    { order: 4, action: 'verify-billing', detail: '核对账单与配额，确认无残留计费项' },
  ]
  return {
    schemaVersion: 1,
    nodes: nodes.map((node) => node.id),
    steps,
    note: '销毁顺序固定：先停流量，再吊销凭据，最后删资源；未执行任何操作',
  }
}
