/**
 * 多阶段攻击链规划（Phase 4.1 / M4.1.2）
 *
 * 按目标画像生成阶段序列、分支与降级路径。纯规则：不执行、不探测、不写库。
 *
 * 画像字段：
 *   os          linux | windows
 *   exposure    external | internal
 *   services    已观察到的服务名（用于判断是否需要 scan）
 *   credentials 是否已持有可用凭据
 *   goal        foothold | domain | data
 */

export const STAGES = Object.freeze(['recon', 'scan', 'assess', 'exploit', 'privesc', 'lateral', 'exfil', 'cleanup'])

const STAGE_SPEC = Object.freeze({
  recon: { requires: [], produces: ['asset_list'], onFailure: 'stop' },
  scan: { requires: ['recon'], produces: ['port_service_matrix'], onFailure: 'continue' },
  assess: { requires: ['scan'], produces: ['vuln_ranking'], onFailure: 'stop' },
  exploit: { requires: ['assess'], produces: ['session'], onFailure: 'fallback:spray-sensitive' },
  'spray-sensitive': { requires: ['scan'], produces: ['credential_candidate'], onFailure: 'stop' },
  privesc: { requires: ['exploit'], produces: ['elevated_access'], onFailure: 'stop' },
  lateral: { requires: ['privesc'], produces: ['reachable_hosts'], onFailure: 'stop' },
  exfil: { requires: ['lateral'], produces: ['data_inventory'], onFailure: 'continue' },
  cleanup: { requires: [], produces: ['cleanup_receipt'], onFailure: 'continue' },
})

/**
 * @param {{profile?: object, include?: string[]}} [input]
 * @returns {{schemaVersion: number, stages: object[], branches: object[], note: string}}
 */
export function planChain(input = {}) {
  const profile = input.profile && typeof input.profile === 'object' ? input.profile : {}
  const os = profile.os === 'windows' ? 'windows' : 'linux'
  const exposure = profile.exposure === 'internal' ? 'internal' : 'external'
  const services = Array.isArray(profile.services) ? profile.services.map(String) : []
  const hasCredentials = profile.credentials === true
  const goal = ['foothold', 'domain', 'data'].includes(profile.goal) ? profile.goal : 'foothold'

  const wanted = []
  if (exposure === 'external' && !hasCredentials) wanted.push('recon', 'scan')
  if (services.length || exposure === 'internal') wanted.push('scan')
  wanted.push('assess')
  wanted.push('exploit')
  if (!hasCredentials) wanted.push('spray-sensitive')
  if (goal !== 'foothold') wanted.push('privesc')
  if (goal === 'domain' || goal === 'data' || exposure === 'internal') wanted.push('lateral')
  if (goal === 'data') wanted.push('exfil')
  wanted.push('cleanup')

  const include = Array.isArray(input.include) && input.include.length ? input.include.map(String) : null
  const unique = [...new Set(wanted)].filter((stage) => !include || include.includes(stage))
  const stages = unique.map((stage, index) => {
    const spec = STAGE_SPEC[stage] || { requires: [], produces: [], onFailure: 'stop' }
    return {
      order: index + 1,
      stage,
      os,
      requires: [...spec.requires],
      produces: [...spec.produces],
      onFailure: spec.onFailure,
    }
  })

  const branches = []
  const exploitIndex = stages.findIndex((item) => item.stage === 'exploit')
  if (exploitIndex >= 0 && stages.some((item) => item.stage === 'spray-sensitive')) {
    branches.push({
      from: 'exploit',
      onFailure: 'fallback:spray-sensitive',
      rationale: '漏洞利用失败时降级到凭据喷洒（需 scan 已产出服务面）',
    })
  }
  if (goal === 'data' && stages.some((item) => item.stage === 'exfil')) {
    branches.push({
      from: 'lateral',
      onFailure: 'continue:exfil',
      rationale: '横向受阻时按可达主机直接评估外带面，不在单点阻塞',
    })
  }

  return {
    schemaVersion: 1,
    stages,
    branches,
    note: '规划输出：阶段序列与降级路径均需在授权范围内执行；本模块不发起任何请求',
  }
}
