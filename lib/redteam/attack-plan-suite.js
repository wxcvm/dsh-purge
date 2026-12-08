/**
 * 底层攻击规划套件（Phase 4.x 统一入口）
 *
 * 把 attack-chain / credential-ops / vuln-pipeline 三个纯规划模块收进一个
 * 只读工具入口，供 `redteam_attack_planner` 工具与作战台「计划」页签共用。
 *
 * 边界：全部只做计划与目录查询——不发起请求、不连接目标、不执行任何载荷。
 * 真实执行仍走 redteam_exploit_chain / redteam_forensics 等既有工具。
 */

import {
  expandCidr,
  formatShellcode,
  listDestructiveActions,
  listPayloads,
  listPrivescPaths,
  planChain,
  planDestructive,
  planMassTargets,
  planPayload,
  planPrivesc,
} from './attack-chain/index.js'
import {
  listCredentialTechniques,
  listLateralMethods,
  listRemoteChannels,
  planCredentialAttack,
  planLateral,
  planRemoteControl,
} from './credential-ops/index.js'
import {
  evaluateVerification,
  planFuzz,
  planNday,
  planVerification,
  summarizeNday,
} from './vuln-pipeline/index.js'
import { asArray, requireArg, withArgs } from './plan-args.js'

/** 可用的攻击规划操作。 */
export const ATTACK_PLAN_OPS = Object.freeze([
  'list',
  'chain-plan',
  'mass-plan',
  'cidr-expand',
  'payload-list',
  'payload-plan',
  'shellcode-format',
  'destructive-actions',
  'destructive-plan',
  'privesc-paths',
  'privesc-plan',
  'credential-techniques',
  'credential-plan',
  'lateral-methods',
  'lateral-plan',
  'remote-channels',
  'remote-control-plan',
  'nday-plan',
  'nday-summary',
  'fuzz-plan',
  'verification-plan',
  'verification-evaluate',
])

/**
 * 执行一次攻击规划。
 *
 * @param {string} op
 * @param {object} [args]
 * @returns {object} 可直接 JSON 序列化的结果
 */
export function runAttackPlan(op, args = {}) {
  const name = typeof op === 'string' ? op.trim() : ''
  if (!ATTACK_PLAN_OPS.includes(name)) throw new Error('未知 op: ' + (name || '(空)'))
  const input = args && typeof args === 'object' ? args : {}

  switch (name) {
    case 'list':
      return { schemaVersion: 1, ops: [...ATTACK_PLAN_OPS], note: '只读攻击规划入口：所有 op 均不发送请求、不连接目标' }

    case 'chain-plan':
      return planChain(withArgs(input))

    case 'mass-plan':
      return planMassTargets(withArgs(input))

    case 'cidr-expand':
      return expandCidr(String(requireArg(input, 'cidr')), withArgs(input).options || {})

    case 'payload-list':
      return { schemaVersion: 1, payloads: listPayloads() }

    case 'payload-plan':
      return planPayload(withArgs(input))

    case 'shellcode-format':
      return formatShellcode(requireArg(input, 'bytes'), withArgs(input).options || {})

    case 'destructive-actions':
      return { schemaVersion: 1, actions: listDestructiveActions() }

    case 'destructive-plan':
      return planDestructive(withArgs(input))

    case 'privesc-paths':
      return { schemaVersion: 1, paths: listPrivescPaths() }

    case 'privesc-plan':
      return planPrivesc(withArgs(input))

    case 'credential-techniques':
      return { schemaVersion: 1, techniques: listCredentialTechniques() }

    case 'credential-plan':
      return planCredentialAttack(withArgs(input))

    case 'lateral-methods':
      return { schemaVersion: 1, methods: listLateralMethods() }

    case 'lateral-plan':
      return planLateral(withArgs(input))

    case 'remote-channels':
      return { schemaVersion: 1, channels: listRemoteChannels() }

    case 'remote-control-plan':
      return planRemoteControl(withArgs(input))

    case 'nday-plan':
      return planNday(withArgs(input))

    case 'nday-summary':
      return summarizeNday(withArgs(input))

    case 'fuzz-plan':
      return planFuzz(withArgs(input))

    case 'verification-plan':
      return planVerification(withArgs(input))

    case 'verification-evaluate': {
      const body = withArgs(input)
      return evaluateVerification({
        steps: body.steps ? asArray(body.steps, 'steps') : [],
        results: body.results ? asArray(body.results, 'results') : [],
      })
    }

    default:
      throw new Error('未知 op: ' + name)
  }
}

/** 供 UI/文档使用的操作目录。 */
export function listAttackPlanOps() {
  return [...ATTACK_PLAN_OPS].map((op) => ({ op }))
}
