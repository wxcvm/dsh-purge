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
import { listArtifacts } from './anti-forensics/artifact-graph.js'
import { planCoherence } from './anti-forensics/coherence.js'
import { analyzeLiveGuard } from './anti-forensics/live-guard.js'
import {
  auditDnsLeak,
  auditFingerprintCoherence,
  fingerprintProfile,
  planExitBinding,
} from './anti-forensics/network-fingerprint.js'
import { mergeCoherence, planPhases } from './anti-forensics/phase-plan.js'
import { enumerateSelfTargets, planSelfHygiene } from './anti-forensics/self-hygiene.js'
import { deriveCapabilities } from './anti-forensics/trace-derive.js'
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
import { planEgress } from './egress-plan.js'
import {
  backoffSeconds,
  estimateOverhead,
  listTunnelForms,
  planNodeRollout,
  planObfuscation,
  planRotation,
  planTeardown,
} from './egress-ops/index.js'
import {
  analyzeExposure,
  emitLoader,
  forgeSyslogEntry,
  forgeWindowsEventXml,
  generateIdentity,
  listControls,
  listForensicTools,
  planCounter,
  planEvasion,
  planObfuscation as planPayloadObfuscation,
  verifyIdentity,
  xorDecode,
  xorEncode,
} from './anti-forensics-ext/index.js'
import { asArray, asObject, requireArg } from './plan-args.js'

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
  'cleanup-derive',
  'cleanup-phases',
  'cleanup-guard',
  'cleanup-self-plan',
  'cleanup-fingerprint',
  'cleanup-egress-binding',
  'cleanup-dns',
  'dry-run-coverage',
  'interop-chain',
  'interop-components',
  'stage-stats',
  'provider-ranking',
  'route-rules',
  'egress-plan',
  'tunnel-forms',
  'overhead-estimate',
  'obfuscation-plan',
  'rotation-plan',
  'backoff',
  'vps-rollout',
  'vps-teardown',
  'log-forge-syslog',
  'log-forge-winevent',
  'forensic-counter',
  'forensic-tools',
  'monitoring-controls',
  'monitoring-plan',
  'exposure-analyze',
  'identity-gen',
  'identity-verify',
  'xor-encode',
  'xor-decode',
  'payload-obfuscation',
  'loader-emit',
])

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

    /* ── 反取证 P1/P2：痕量推导、阶段、采集检测、本机痕迹 ── */

    case 'cleanup-derive':
      return deriveCapabilities({
        platform: input.platform || 'auto',
        executed: asArray(requireArg(input, 'executed'), 'executed'),
        includeDiscovery: input.include_discovery === true,
      })

    case 'cleanup-phases': {
      const platform = input.platform || 'auto'
      const capabilities = asArray(requireArg(input, 'capabilities'), 'capabilities')
      const artifacts = input.artifacts ? asArray(input.artifacts, 'artifacts') : listArtifacts(platform)
      const plan = planPhases({
        capabilities,
        artifacts,
        platform,
        maxParallel: input.max_parallel,
        skipPhases: input.skip_phases,
      })
      // 没显式给 coherence 就按能力集自己算，避免 phase 3 丢掉 auditpol 前置。
      let coherence = input.coherence
      if (!coherence) {
        try { coherence = planCoherence({ capabilities, platform }) }
        catch { coherence = { phases: { pre: [], post: [] }, repairs: [], residuals: [], unresolved: [] } }
      }
      return { ...plan, phases: mergeCoherence({ phases: plan.phases, coherence }), coherence }
    }

    case 'cleanup-guard':
      return analyzeLiveGuard({
        platform: input.platform || 'auto',
        processes: input.processes ? asArray(input.processes, 'processes') : [],
        services: input.services ? asArray(input.services, 'services') : [],
        configs: input.configs ? asArray(input.configs, 'configs') : [],
      })

    case 'cleanup-self-plan': {
      const report = enumerateSelfTargets({ home: input.home, project: input.project })
      return planSelfHygiene({
        report,
        groups: input.groups ? asArray(input.groups, 'groups') : undefined,
        ageDays: input.age_days,
      })
    }

    case 'cleanup-fingerprint': {
      const profile = fingerprintProfile({
        seed: requireArg(input, 'seed'),
        family: input.family,
        major: input.major,
        osHint: input.os_hint,
        clientHints: input.client_hints,
      })
      const audit = auditFingerprintCoherence({
        profile,
        requestedHttp2: input.requested_http2 === true,
        osHint: input.os_hint,
        observed: input.observed,
      })
      return { schemaVersion: 1, profile, audit }
    }

    case 'cleanup-egress-binding':
      return planExitBinding({
        assets: asArray(requireArg(input, 'assets'), 'assets'),
        exits: asArray(requireArg(input, 'exits'), 'exits'),
        assignments: input.assignments ? asArray(input.assignments, 'assignments') : [],
        rotateOn: input.rotate_on,
      })

    case 'cleanup-dns':
      return auditDnsLeak({
        servers: input.servers ? asArray(input.servers, 'servers') : [],
        mode: input.mode,
        ecs: input.ecs === true,
        proxyDns: input.proxy_dns,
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

    /* ── 出口规划（Phase 6.1） ─────────────────────────── */

    case 'egress-plan':
      return planEgress(asArray(requireArg(input, 'nodes'), 'nodes'), {
        maxHops: input.max_hops,
        maxChains: input.max_chains,
      })

    case 'tunnel-forms':
      return { schemaVersion: 1, forms: listTunnelForms() }

    case 'overhead-estimate':
      return estimateOverhead({ form: requireArg(input, 'form'), payloadBytes: Number(requireArg(input, 'payload_bytes')) })

    case 'obfuscation-plan':
      return planObfuscation({
        forms: input.forms ? asArray(input.forms, 'forms') : undefined,
        minStealth: input.min_stealth,
        maxOverheadPct: input.max_overhead_pct,
      })

    case 'rotation-plan':
      return planRotation({
        identities: asArray(requireArg(input, 'identities'), 'identities'),
        totalRequests: Number(requireArg(input, 'total_requests')),
        requestsPerIdentity: input.requests_per_identity,
      })

    case 'backoff':
      return backoffSeconds({
        failures: Number(requireArg(input, 'failures')),
        baseSeconds: input.base_seconds,
        maxSeconds: input.max_seconds,
        jitterPct: input.jitter_pct,
        seed: input.seed,
      })

    case 'vps-rollout':
      return planNodeRollout({
        provider: input.provider,
        region: input.region,
        count: input.count,
        roles: input.roles ? asArray(input.roles, 'roles') : undefined,
      })

    case 'vps-teardown':
      return planTeardown({ nodes: asArray(requireArg(input, 'nodes'), 'nodes') })

    /* ── 反取证扩展（Phase 5.2） ───────────────────────── */

    case 'log-forge-syslog':
      return forgeSyslogEntry({
        timestamp: requireArg(input, 'timestamp'),
        host: requireArg(input, 'host'),
        app: requireArg(input, 'app'),
        message: requireArg(input, 'message'),
        facility: input.facility,
        severity: input.severity,
        pid: input.pid,
      })

    case 'log-forge-winevent':
      return forgeWindowsEventXml({
        eventId: Number(requireArg(input, 'event_id')),
        provider: requireArg(input, 'provider'),
        computer: requireArg(input, 'computer'),
        timestamp: requireArg(input, 'timestamp'),
        message: requireArg(input, 'message'),
        channel: input.channel,
        level: input.level,
        data: input.data ? asObject(input.data, 'data') : undefined,
      })

    case 'forensic-counter':
      return planCounter({ processes: asArray(requireArg(input, 'processes'), 'processes') })

    case 'forensic-tools':
      return { schemaVersion: 1, tools: listForensicTools() }

    case 'monitoring-controls':
      return { schemaVersion: 1, controls: listControls() }

    case 'monitoring-plan':
      return planEvasion({
        controls: input.controls ? asArray(input.controls, 'controls') : undefined,
        platform: input.platform,
      })

    case 'exposure-analyze':
      return analyzeExposure({
        artifacts: asArray(requireArg(input, 'artifacts'), 'artifacts'),
        platform: input.platform,
      })

    case 'identity-gen':
      return generateIdentity(input.seed === undefined ? {} : { seed: input.seed })

    case 'identity-verify':
      return verifyIdentity(asObject(requireArg(input, 'identity'), 'identity'))

    case 'xor-encode': {
      /* 返回 hex：Buffer 直接 JSON 化会变成 {type:'Buffer',data:[]}，工具面不好用。 */
      const encoded = xorEncode(requireArg(input, 'text'), requireArg(input, 'key'))
      return { schemaVersion: 1, hex: Buffer.from(encoded).toString('hex') }
    }

    case 'xor-decode': {
      const raw = String(requireArg(input, 'text'))
      /* 工具面用 hex 传密文；非 hex 输入按原始字符串处理，避免悄悄改写调用方数据。 */
      const payload = /^(?:[0-9a-fA-F]{2})+$/.test(raw) ? Buffer.from(raw, 'hex') : raw
      const decoded = xorDecode(payload, requireArg(input, 'key'))
      return { schemaVersion: 1, text: Buffer.from(decoded).toString('utf8') }
    }

    case 'payload-obfuscation':
      return planPayloadObfuscation({
        techniques: input.techniques ? asArray(input.techniques, 'techniques') : undefined,
        arch: input.arch,
        format: input.format,
      })

    case 'loader-emit':
      return emitLoader({
        technique: requireArg(input, 'technique'),
        keyHex: requireArg(input, 'key_hex'),
        payloadHex: requireArg(input, 'payload_hex'),
        arch: input.arch,
        format: input.format,
      })

    default:
      throw new Error('未知 op: ' + name)
  }
}

/** 供 UI/文档使用的操作目录。 */
export function listPlanOps() {
  return [...PLAN_OPS].map((op) => ({ op }))
}
