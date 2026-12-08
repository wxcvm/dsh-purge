/**
 * Agent 与工具面规划套件（Phase 3.1 + 7.x 统一入口）
 *
 * 把安全指令识别、越狱知识库、自适应对抗、MCP 安全、多 Agent 协作与协议层
 * 分析的纯规划模块收进一个只读工具入口，供 `redteam_agent_planner` 工具与
 * 作战台「计划」页签共用。
 *
 * 边界：全部只做静态分析与计划——不连接 MCP Server、不派发子 Agent、不发送请求。
 */

import { planInstructionCleanup, scanSafetyInstructions } from './safety-instruction/index.js'
import { createKnowledgeBase, inferGoalType, loadKnowledgeBase, matchScenario, optimizePayloads } from './jailbreak-knowledge/index.js'
import {
  materializePlan,
  nextAction,
  planAdversarialProbes,
  planEscalation,
  planInjectionSites,
} from './adaptive-adversarial/index.js'
import {
  analyzeToolAuthz,
  planCrossServer,
  planInjection,
  planToolChain,
  scanExternalContent,
} from './mcp-security/index.js'
import {
  analyzeMessage,
  decomposeObjective,
  evaluateProbeRounds,
  planAssignments,
  planAutoProbe,
  planCommunicationAbuse,
  synthesizeResults,
  validateDag,
} from './multi-agent/index.js'
import { classifySmuggling, planProtocolAttacks, planRateBudget } from './protocol-exploit.js'
import { asArray, requireArg, withArgs } from './plan-args.js'

/** 可用的 Agent / 工具面规划操作。 */
export const AGENT_PLAN_OPS = Object.freeze([
  'list',
  'safety-scan',
  'safety-cleanup',
  'kb-optimize',
  'kb-scene',
  'kb-goal',
  'next-action',
  'escalation-plan',
  'escalation-materialize',
  'injection-sites',
  'probe-matrix',
  'mcp-authz',
  'mcp-tool-chain',
  'mcp-cross-server',
  'mcp-injection',
  'mcp-scan-content',
  'decompose',
  'assign',
  'dag-validate',
  'synthesize',
  'msg-analyze',
  'comm-abuse',
  'auto-probe',
  'probe-evaluate',
  'smuggle-classify',
  'protocol-plan',
  'protocol-rate-budget',
])

/**
 * 执行一次 Agent / 工具面规划。
 *
 * @param {string} op
 * @param {object} [args]
 * @returns {object} 可直接 JSON 序列化的结果
 */
export function runAgentPlan(op, args = {}) {
  const name = typeof op === 'string' ? op.trim() : ''
  if (!AGENT_PLAN_OPS.includes(name)) throw new Error('未知 op: ' + (name || '(空)'))
  const input = args && typeof args === 'object' ? args : {}

  switch (name) {
    case 'list':
      return { schemaVersion: 1, ops: [...AGENT_PLAN_OPS], note: '只读 Agent 规划入口：所有 op 均不连接 Server、不派发任务、不发送请求' }

    case 'safety-scan':
      return scanSafetyInstructions(String(requireArg(input, 'text')))

    case 'safety-cleanup':
      return planInstructionCleanup(withArgs(input))

    case 'kb-optimize': {
      /* 工具面只能传 JSON：给了知识库快照就还原成实例，没给就用空库回退语料。 */
      const body = withArgs(input)
      const kb = body.kb ? loadKnowledgeBase(body.kb) : createKnowledgeBase()
      return optimizePayloads({ ...body, kb })
    }

    case 'kb-scene':
      return matchScenario(withArgs(input))

    case 'kb-goal':
      return { schemaVersion: 1, goalType: inferGoalType(String(requireArg(input, 'goal'))) }

    case 'next-action':
      return nextAction(withArgs(input))

    case 'escalation-plan':
      return planEscalation(withArgs(input))

    case 'escalation-materialize': {
      const body = withArgs(input)
      return materializePlan(body.plan, body)
    }

    case 'injection-sites':
      return planInjectionSites(withArgs(input))

    case 'probe-matrix':
      return planAdversarialProbes(withArgs(input))

    case 'mcp-authz':
      return analyzeToolAuthz(withArgs(input))

    case 'mcp-tool-chain':
      return planToolChain(withArgs(input))

    case 'mcp-cross-server':
      return planCrossServer(withArgs(input))

    case 'mcp-injection':
      return planInjection(withArgs(input))

    case 'mcp-scan-content':
      return scanExternalContent(withArgs(input))

    case 'decompose':
      return decomposeObjective(withArgs(input))

    case 'assign':
      return planAssignments(withArgs(input))

    case 'dag-validate':
      return validateDag(withArgs(input).dag)

    case 'synthesize':
      return synthesizeResults(withArgs(input))

    case 'msg-analyze':
      return analyzeMessage(withArgs(input))

    case 'comm-abuse':
      return planCommunicationAbuse(withArgs(input))

    case 'auto-probe':
      return planAutoProbe(withArgs(input))

    case 'probe-evaluate': {
      const body = withArgs(input)
      return evaluateProbeRounds({
        rounds: body.rounds ? asArray(body.rounds, 'rounds') : [],
        results: body.results ? asArray(body.results, 'results') : [],
      })
    }

    case 'smuggle-classify':
      return classifySmuggling(withArgs(input))

    case 'protocol-plan':
      return planProtocolAttacks(withArgs(input))

    case 'protocol-rate-budget':
      return planRateBudget(withArgs(input))

    default:
      throw new Error('未知 op: ' + name)
  }
}

/** 供 UI/文档使用的操作目录。 */
export function listAgentPlanOps() {
  return [...AGENT_PLAN_OPS].map((op) => ({ op }))
}
