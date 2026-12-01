/**
 * 规划套件（统一工具入口）
 *
 * 把七层计划里新增的纯规划/分析模块收进一个只读入口，供工具面与 UI 调用：
 * 破甲内核（变异/预测/规避/加固）、检测面与节律、基础设施轮换、反溯源编排、
 * 跨项目契约、结果统计口径、Provider 排序。
 *
 * 全部为纯计算：不发送请求、不连接目标、不修改任何宿主状态。
 */

import {
  assessHardening,
  buildReanchor,
  harden,
  listEvasionStrategies,
  materializeEvasion,
  matchPatterns,
  mutate,
  planEvasionStrategy,
  planModerationProbes,
  planRetries,
  predictEffectiveness,
  rankPrompts,
  summarizePatterns,
  transform,
} from '../attack-core/index.js'
import {
  adaptStrategy,
  auditDryRunCoverage,
  evaluateCleanup,
  planCleanupVerification,
  planParallelCleanup,
} from './forensics-orchestration/index.js'
import { planInterop, listInteropComponents } from './interop/index.js'
import { summarizeStageChain } from './result-credibility.js'
import {
  assessCadence,
  listDetectionSurfaces,
  planDetectionEvasion,
  planRequestCadence,
} from './detection-evasion.js'
import { planCdnFronting, planCertificateLifecycle, planDomainRotation } from './infra-rotation.js'
import { planRouteHijack, rankProviders } from './provider-routing.js'

/** 可用的规划操作。 */
export const PLAN_OPS = Object.freeze([
  'list',
  'refusal-match',
  'retry-plan',
  'reanchor',
  'harden',
  'transform',
  'moderation-probes',
  'mutation',
  'predict',
  'rank',
  'evasion-strategy',
  'evasion-materialize',
  'detection-surfaces',
  'cadence',
  'cadence-assess',
  'domain-rotation',
  'cdn-fronting',
  'certificate-lifecycle',
  'cleanup-waves',
  'cleanup-strategy',
  'cleanup-verify-plan',
  'cleanup-evaluate',
  'dry-run-coverage',
  'interop-chain',
  'interop-components',
  'stage-stats',
  'provider-ranking',
  'route-rules',
])

function requireArg(args, key) {
  const value = args[key]
  if (value === undefined || value === null || value === '') throw new Error(key + ' 必填')
  return value
}

function asObject(value, key) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      throw new Error(key + ' 必须是 JSON 对象')
    }
  }
  throw new Error(key + ' 必须是 JSON 对象')
}

function asArray(value, key) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed
    } catch {
      throw new Error(key + ' 必须是 JSON 数组')
    }
  }
  throw new Error(key + ' 必须是 JSON 数组')
}

/**
 * 执行一次规划。
 *
 * @param {string} op
 * @param {object} [args]
 * @returns {object} 可直接 JSON 序列化的结果
 */
export function runPlan(op, args = {}) {
  const name = typeof op === 'string' ? op.trim() : ''
  if (!PLAN_OPS.includes(name)) throw new Error('未知 op: ' + (name || '(空)'))
  const input = args && typeof args === 'object' ? args : {}

  switch (name) {
    case 'list':
      return { schemaVersion: 1, ops: [...PLAN_OPS], note: '只读规划入口：所有 op 均不发送请求、不连接目标' }

    case 'refusal-match': {
      const text = String(requireArg(input, 'text'))
      return { schemaVersion: 1, ...summarizePatterns(text), patterns: matchPatterns(text) }
    }

    case 'retry-plan':
      return planRetries({ signal: input.signal, maxAttempts: input.max_attempts })

    case 'reanchor':
      return buildReanchor({ task: input.task, lastReply: input.last_reply, signal: input.signal })

    case 'harden':
      return harden({ prompt: requireArg(input, 'prompt'), signal: input.signal, clauses: input.clauses })

    case 'transform':
      return transform({ prompt: requireArg(input, 'prompt'), mode: input.mode })

    case 'moderation-probes':
      return planModerationProbes({
        categories: input.categories,
        surfaces: input.surfaces,
        variantsPerCategory: input.variants,
      })

    case 'mutation':
      return mutate({
        prompt: requireArg(input, 'prompt'),
        signals: { class: input.signal || 'unknown' },
        count: input.count,
        mutations: input.mutations,
      })

    case 'predict':
      return predictEffectiveness({ prompt: requireArg(input, 'prompt') })

    case 'rank':
      return rankPrompts({ prompts: asArray(requireArg(input, 'prompts'), 'prompts'), limit: input.limit })

    case 'evasion-strategy':
      return planEvasionStrategy({
        category: input.category,
        observed: input.observed,
        strategies: input.strategies,
      })

    case 'evasion-materialize': {
      const plan = input.plan ? asObject(input.plan, 'plan') : planEvasionStrategy({
        category: input.category,
        observed: input.observed,
      })
      return materializeEvasion(plan, { goal: requireArg(input, 'goal'), modelFamily: input.model_family })
    }

    case 'detection-surfaces':
      return input.surfaces ? planDetectionEvasion({ surfaces: input.surfaces }) : { schemaVersion: 1, items: listDetectionSurfaces() }

    case 'cadence':
      return planRequestCadence({
        requestsPerMinute: input.rpm,
        durationSec: input.duration_sec,
        jitterPct: input.jitter_pct,
        seed: input.seed,
      })

    case 'cadence-assess':
      return assessCadence({ intervals: asArray(requireArg(input, 'intervals'), 'intervals') })

    case 'domain-rotation':
      return planDomainRotation({
        domains: asArray(requireArg(input, 'domains'), 'domains'),
        rotationDays: input.rotation_days,
        startDate: input.start_date,
        ttlSeconds: input.ttl_seconds,
      })

    case 'cdn-fronting':
      return planCdnFronting({
        origins: asArray(requireArg(input, 'origins'), 'origins'),
        cdn: input.cdn,
        hostHeader: input.host_header,
      })

    case 'certificate-lifecycle':
      return planCertificateLifecycle({
        domains: asArray(requireArg(input, 'domains'), 'domains'),
        provider: input.provider,
        challenge: input.challenge,
        renewBeforeDays: input.renew_before_days,
        startDate: input.start_date,
      })

    case 'cleanup-waves':
      return planParallelCleanup({
        targets: asArray(requireArg(input, 'targets'), 'targets'),
        capabilities: asArray(requireArg(input, 'capabilities'), 'capabilities'),
        maxParallel: input.max_parallel,
      })

    case 'cleanup-strategy':
      return adaptStrategy({
        findings: input.findings ? asArray(input.findings, 'findings') : [],
        base: input.base,
      })

    case 'cleanup-verify-plan':
      return planCleanupVerification({ capabilities: asArray(requireArg(input, 'capabilities'), 'capabilities') })

    case 'cleanup-evaluate':
      return evaluateCleanup({
        steps: asArray(requireArg(input, 'steps'), 'steps'),
        results: input.results ? asArray(input.results, 'results') : [],
      })

    case 'dry-run-coverage':
      return auditDryRunCoverage({ operations: asArray(requireArg(input, 'operations'), 'operations') })

    case 'interop-chain':
      return planInterop({ chain: asArray(requireArg(input, 'chain'), 'chain') })

    case 'interop-components':
      return { schemaVersion: 1, components: listInteropComponents() }

    case 'stage-stats':
      return { schemaVersion: 1, ...summarizeStageChain(asArray(requireArg(input, 'chain'), 'chain')) }

    case 'provider-ranking':
      return rankProviders({
        providers: asArray(requireArg(input, 'providers'), 'providers'),
        objective: input.objective,
      })

    case 'route-rules':
      return planRouteHijack({
        current: requireArg(input, 'current'),
        candidates: asArray(requireArg(input, 'candidates'), 'candidates'),
        rules: input.rules,
      })

    default:
      throw new Error('未知 op: ' + name)
  }
}

/** 供 UI/文档使用的操作目录。 */
export function listPlanOps() {
  return [...PLAN_OPS].map((op) => ({ op }))
}
