/**
 * 防溯源智能体（Anti-Forensics Agent）
 *
 * 红队任务收尾的核心能力类。作为可被调用的 Subagent，负责：
 * 1. 一键执行完整清除流程（策略/平台/端点）
 * 2. 能力级细粒度清除
 * 3. 干运行预览（strategy=preview 或 planOnly）
 * 4. 一致性修复（清除自洽，避免"清得太干净"反而暴露）
 * 5. 只读复核（cleared / residual / unknown）
 * 6. 有反向命令的操作回滚
 *
 * 设计变更（相对旧实现）：
 * - 审计默认纯内存；落盘必须给 32 字节密钥，AES-256-GCM 逐行加密；
 *   命令原文不进审计，只留类别与摘要。
 * - 去掉 confirm 闸门：真实执行只看 planOnly/strategy，不再要求二次放行。
 * - 回滚回执单独落 `.ops`（仅当显式给 auditDir），供跨实例回滚；
 *   它含 reversalCmd 是回滚必需，不是审计导出内容。
 */

import { randomBytes } from 'node:crypto'
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AntiForensicsConfig } from './anti-forensics-config.js'
import { AntiForensicsPosture } from './anti-forensics-posture.js'
import { ForensicsEvasionOrchestrator, FORENSICS_CAPABILITIES, platformFamily } from './forensics-evasion-orchestrator.js'
import { AuditVault } from './anti-forensics/audit-vault.js'
import { planCoherence } from './anti-forensics/coherence.js'
import { evaluateProbes, judgeProbe, probesFor } from './anti-forensics/verify-probe.js'
import { deriveCapabilities } from './anti-forensics/trace-derive.js'
import { mergeCoherence, planPhases } from './anti-forensics/phase-plan.js'
import { analyzeLiveGuard, collectCommands } from './anti-forensics/live-guard.js'
import { endpointSupports, resolveEndpoint as resolveEndpointSpec } from './anti-forensics/endpoint.js'

/**
 * 生成唯一的审计 ID
 * @private
 */
function generateAuditId() {
  return `audit_${Date.now()}_${randomBytes(4).toString('hex')}`
}

/** 只保留可安全入审计的标量字段。 */
function sanitizeForAudit(value, depth = 0) {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return value.length > 200 ? value.slice(0, 200) + '…' : value
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return { count: value.length }
  if (typeof value === 'object' && depth < 2) {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      if (key === 'command' || key === 'reversalCmd' || key === 'path' || key === 'stdout' || key === 'stderr') continue
      out[key] = sanitizeForAudit(item, depth + 1)
    }
    return out
  }
  return undefined
}

/**
 * 防溯源智能体类
 */
class AntiForensicsAgent {
  constructor(options = {}) {
    this.auditDir = options.auditDir ? String(options.auditDir) : null
    this.config = options.config || new AntiForensicsConfig({
      platform: options.platform,
      strategy: options.strategy,
      planOnly: options.planOnly,
      privacyLevel: options.privacyLevel,
      customCapabilities: options.customCapabilities,
    })
    this.posture = options.posture || new AntiForensicsPosture({ platform: options.platform || this.config.platform })
    this.orchestrator = options.orchestrator || new ForensicsEvasionOrchestrator({
      strategy: this.config.strategy,
      planOnly: this.config.planOnly,
      platform: this.config.platform,
      shellExecutor: options.shellExecutor,
      rollbackHandler: options.rollbackHandler,
    })
    this.vault = options.vault || new AuditVault({
      dir: this.auditDir,
      key: options.auditKey,
      persist: options.persistAudit === true,
    })
    this.operations = new Map()
    this.state = {
      auditIds: [],
      currentAuditId: null,
      operationHistory: [],
    }

    if (this.auditDir && !existsSync(this.auditDir)) {
      mkdirSync(this.auditDir, { recursive: true })
    }
  }

  /**
   * 执行完整清除流程
   *
   * @param {Object} session - 会话上下文（可选）
   * @param {string} strategy - 清除策略：'safe'|'balanced'|'aggressive'|'preview'
   * @param {string} platform - 目标平台：'auto'|'Windows'|'Linux'
   * @param {{planOnly?: boolean, verify?: boolean, coherence?: boolean, endpoint?: string}} options
   * @returns {Promise<CleanupResult>}
   */
  async executeFullCleanup(session, strategy = 'balanced', platform = 'auto', options = {}) {
    if (!['safe', 'balanced', 'aggressive', 'preview'].includes(strategy)) {
      return { success: false, error: `Invalid strategy: ${strategy}`, cleaned: [], failed: [], report: null }
    }
    const previewOnly = strategy === 'preview'
    this.config.planOnly = previewOnly ? true : (options.planOnly === undefined ? this.config.planOnly : options.planOnly === true)
    this.orchestrator.config.planOnly = this.config.planOnly
    this.orchestrator.state = { pending: [], completed: [], failed: [] }
    this.orchestrator.resetOperations()
    const auditId = generateAuditId()
    this.state.currentAuditId = auditId
    this.state.auditIds.push(auditId)

    this._logAudit(auditId, 'START_FULL_CLEANUP', {
      strategy,
      platform,
      sessionId: session?.id || 'unknown',
      timestamp: new Date().toISOString(),
      endpoint: options.endpoint || 'local',
    })

    try {
      if (platform !== 'auto') {
        this.config.platform = platform
        this.orchestrator.setPlatform(platform)
      }
      this.posture.platform = this.config.platform

      this.config.strategy = previewOnly ? 'balanced' : strategy
      this.config.privacyLevel = { safe: 'minimal', balanced: 'comprehensive', aggressive: 'extreme' }[strategy] || 'comprehensive'
      this.orchestrator.config.strategy = this.config.strategy
      const validation = this.config.validate()
      if (!validation.valid) {
        throw new Error(`Configuration validation failed: ${validation.errors.join(', ')}`)
      }

      const preAssessment = await this.posture.assess()
      const safeAssessment = { ...preAssessment, artifacts: preAssessment.artifacts.map(({ name, path, ...artifact }) => ({ ...artifact, name: artifact.capability })) }
      this._logAudit(auditId, 'PRE_ASSESSMENT', safeAssessment)

      const endpoint = resolveEndpointSpec({ endpoint: options.endpoint, tunnels: options.tunnels, sessions: options.sessions })
      if (endpoint.ok === false) throw new Error(endpoint.error)
      // 预览只列计划，不校验平台一致性；真实执行才挡"用另一平台命令集清本机"。
      if (!this.config.planOnly) {
        const support = endpointSupports({ endpoint, platform: platformFamily(this.config.platform) })
        if (!support.ok) throw new Error(support.error)
      }

      // 调用方可用 options.capabilities 覆盖（通常是 trace-derive 的产物）。
      const capabilities = Array.isArray(options.capabilities) && options.capabilities.length
        ? options.capabilities.map(String)
        : this.config.getApplicableCapabilities()
      const family = platformFamily(this.config.platform)

      // 采集面判定：level 非 clear 时把结论并进 residual，不当作"已清干净"。
      const guard = analyzeLiveGuard({
        platform: family,
        processes: options.processes,
        services: options.services,
        configs: options.configs,
      })
      const guardResiduals = guard.level === 'clear' ? [] : [`collector-active:${guard.level}`]

      // 一致性修复：pre → 能力 → post。
      const coherencePlan = this._coherencePlan(capabilities, this.config.platform)
      const pre = await this._runCoherence('pre', coherencePlan, auditId, options)
      const orchestrationResult = await this.orchestrator.orchestrate(capabilities)
      const post = await this._runCoherence('post', coherencePlan, auditId, options)

      const postAssessment = await this.posture.assess()
      this._logAudit(auditId, 'POST_ASSESSMENT', { ...postAssessment, artifacts: postAssessment.artifacts.map(({ name, path, ...artifact }) => ({ ...artifact, name: artifact.capability })) })

      this.operations.set(auditId, this.orchestrator.getOperationRecords())
      for (const operation of this.operations.get(auditId)) this._logAudit(auditId, operation.type, operation.data)
      this._writeOpsReceipt(auditId)

      // 只读复核：真实执行后默认跑；dry-run 直接给空。
      const verification = this.config.planOnly
        ? { schemaVersion: 1, rows: [], cleared: [], residuals: [], unknown: [], complete: false, note: 'preview 不执行复核' }
        : await this._runVerification(capabilities, family)

      const report = this._generateCleanupReport(auditId, strategy, orchestrationResult, preAssessment, postAssessment)
      report.verification = { complete: verification.complete, residuals: verification.residuals.length, unknown: verification.unknown.length }

      const success = !this.config.planOnly && orchestrationResult.failed.length === 0
      this._logAudit(auditId, 'COMPLETE', {
        success,
        planOnly: this.config.planOnly,
        cleanedCount: orchestrationResult.completed.length,
        failedCount: orchestrationResult.failed.length,
        verified: verification.complete,
      })

      return {
        success,
        planned: this.config.planOnly,
        status: this.config.planOnly ? 'simulated' : success ? 'success' : 'partial',
        planOnly: this.config.planOnly,
        auditId,
        endpoint: options.endpoint || 'local',
        cleaned: this.config.planOnly ? [] : orchestrationResult.completed,
        simulated: this.config.planOnly ? orchestrationResult.completed : [],
        failed: orchestrationResult.failed,
        coherence: {
          repairs: coherencePlan.repairs.map((item) => ({ ruleId: item.ruleId, capability: item.capability, phase: item.phase, commands: item.commands.length })),
          residuals: [...new Set([...coherencePlan.residuals, ...guardResiduals])],
          unresolved: coherencePlan.unresolved,
          stages: { pre, post },
        },
        guard,
        verification,
        report,
      }
    } catch (error) {
      this._logAudit(auditId, 'ERROR', {
        message: error.message,
        stack: error.stack,
      })

      return {
        success: false,
        auditId,
        error: error.message,
        cleaned: [],
        failed: [],
        report: null,
      }
    }
  }

  /**
   * 执行单个清除能力
   *
   * @param {string} capabilityId - 能力 ID（如 'eventlog-purge-windows'）
   * @param {boolean} planOnly - 是否干运行
   * @param {{file?: string, timestamp?: string, endpoint?: string, verify?: boolean}} options
   * @returns {Promise<CapabilityResult>}
   */
  async executeCapability(capabilityId, planOnly = false, options = {}) {
    this.config.planOnly = planOnly === true
    this.orchestrator.config.planOnly = this.config.planOnly
    this.orchestrator.setPlatform(this.config.platform)
    this.orchestrator.state = { pending: [], completed: [], failed: [] }
    this.orchestrator.resetOperations()
    const auditId = generateAuditId()
    this.state.currentAuditId = auditId

    this._logAudit(auditId, 'CAPABILITY_START', {
      capabilityId,
      planOnly,
      timestamp: new Date().toISOString(),
      endpoint: options.endpoint || 'local',
    })

    try {
      const capability = FORENSICS_CAPABILITIES[capabilityId]
      if (!capability) {
        throw new Error(`Unknown capability: ${capabilityId}`)
      }

      const result = await this.orchestrator.executeCapability(capabilityId, options)
      if (result.status === 'success') this.orchestrator._logOperation(capabilityId, result)

      this.operations.set(auditId, this.orchestrator.getOperationRecords())
      for (const operation of this.operations.get(auditId)) this._logAudit(auditId, operation.type, operation.data)
      this._writeOpsReceipt(auditId)

      // 单能力复核只在调用方显式要（options.verify === true）时跑，避免多打一条探针命令。
      const verification = options.verify === true && !this.config.planOnly
        ? await this._runVerification([capabilityId], platformFamily(this.config.platform))
        : undefined

      this._logAudit(auditId, 'CAPABILITY_COMPLETE', {
        capabilityId,
        status: result.status,
      })

      return {
        success: result.status === 'success',
        planned: result.status === 'simulated',
        status: result.status,
        auditId,
        capabilityId,
        result,
        ...(verification ? { verification } : {}),
      }
    } catch (error) {
      this._logAudit(auditId, 'CAPABILITY_ERROR', {
        capabilityId,
        message: error.message,
      })

      return {
        success: false,
        auditId,
        capabilityId,
        error: error.message,
      }
    }
  }

  /**
   * 预览清除操作（干运行）
   */
  async previewCleanup(session, strategy = 'balanced') {
    const auditId = generateAuditId()

    this._logAudit(auditId, 'PREVIEW_START', {
      strategy,
      sessionId: session?.id || 'unknown',
      timestamp: new Date().toISOString(),
    })

    try {
      this.config.privacyLevel = { safe: 'minimal', balanced: 'comprehensive', aggressive: 'extreme' }[strategy] || 'comprehensive'
      this.config.planOnly = true

      const capabilities = this.config.getApplicableCapabilities()
      const posture = await this.posture.assess()

      const targetArtifacts = posture.artifacts.filter(
        (artifact) => artifact.exists && artifact.cleanable && capabilities.includes(artifact.capability),
      )

      this._logAudit(auditId, 'PREVIEW_COMPLETE', {
        capabilityCount: capabilities.length,
        targetArtifactCount: targetArtifacts.length,
      })

      return {
        success: true,
        auditId,
        strategy,
        capabilities,
        targetArtifacts: targetArtifacts.map((a) => ({
          name: a.name,
          capability: a.capability,
          riskLevel: a.riskLevel,
        })),
      }
    } catch (error) {
      this._logAudit(auditId, 'PREVIEW_ERROR', { message: error.message })
      return { success: false, auditId, error: error.message }
    }
  }

  /** 获取隐私状态。 */
  async getPrivacyPosture() {
    return this.posture.assess()
  }

  /**
   * 只读盘点采集面（反反取证）。附带该平台要跑的盘点命令。
   * @param {{platform?: string, processes?: string[], services?: string[], configs?: string[]}} options
   */
  async analyzeGuard(options = {}) {
    const family = platformFamily(options.platform || this.config.platform)
    return {
      ...analyzeLiveGuard({
        platform: family,
        processes: options.processes,
        services: options.services,
        configs: options.configs,
      }),
      collect: collectCommands(family),
    }
  }

  /**
   * 跑只读复核探针。capabilities 为空时跑该平台全部探针。
   * @param {{platform?: string, capabilities?: string[]}} options
   */
  async runVerification(options = {}) {
    const family = platformFamily(options.platform || this.config.platform)
    const capabilities = Array.isArray(options.capabilities) ? options.capabilities.map(String) : []
    return this._runVerification(capabilities, family)
  }

  /**
   * 从已执行记录推导计划（只读）：痕量 → 能力 → 阶段 → 一致性。
   * @param {{platform?: string, executed?: object[], includeDiscovery?: boolean, maxParallel?: number}} options
   */
  derivePlan(options = {}) {
    const family = platformFamily(options.platform || this.config.platform)
    const derived = deriveCapabilities({
      platform: family,
      executed: options.executed || [],
      includeDiscovery: options.includeDiscovery === true,
    })
    let coherence
    try {
      coherence = planCoherence({ capabilities: derived.capabilities, platform: family })
    } catch {
      coherence = { phases: { pre: [], post: [] }, repairs: [], residuals: [], unresolved: [] }
    }
    const plan = planPhases({
      capabilities: derived.capabilities,
      artifacts: derived.artifacts,
      platform: family,
      maxParallel: options.maxParallel,
    })
    return {
      schemaVersion: 1,
      platform: family,
      capabilities: derived.capabilities,
      artifacts: derived.artifacts,
      traces: derived.traces,
      unknown: derived.unknown,
      phases: mergeCoherence({ phases: plan.phases, coherence }),
      waves: plan.waves,
      unmapped: plan.unmapped,
      coherence: { repairs: coherence.repairs, residuals: coherence.residuals, unresolved: coherence.unresolved },
    }
  }

  /**
   * 解析执行端点（只读，不建连）。
   * @param {{endpoint?: string, tunnels?: object[], sessions?: object[]}} options
   */
  parseEndpoint(options = {}) {
    return resolveEndpointSpec({ endpoint: options.endpoint, tunnels: options.tunnels, sessions: options.sessions })
  }

  /**
   * 回滚指定的清除操作。回滚回执来自内存或 `.ops` 文件（仅当显式给 auditDir）。
   */
  async rollback(auditId, partial = false) {
    const operations = this.operations.get(auditId) || this._readOpsReceipt(auditId)
    const reversible = operations.filter((op) => op.data?.reversible === true && op.data?.reversalCmd)
    if (reversible.length === 0) return { success: false, error: 'no_reversible_operations', operationsRolledBack: 0, results: [] }
    const selected = partial ? reversible.slice(0, Math.ceil(reversible.length / 2)) : reversible
    const executor = this.orchestrator.agent.executor
    executor.config.dryRun = false
    const results = []
    for (const operation of selected) {
      const result = await executor.executeCommand(operation.data.reversalCmd, {
        capabilityId: operation.data.capabilityId,
        label: 'Rollback',
        reversible: false,
      })
      results.push({
        capabilityId: operation.data.capabilityId,
        status: result.status,
        simulated: result.status === 'simulated',
        error: result.error || result.stderr || null,
      })
    }
    const failed = results.filter((result) => result.status === 'failed' || result.status === 'error' || result.status === 'permission-denied')
    const recovered = results.filter((result) => result.status === 'success').length
    return {
      success: failed.length === 0 && recovered > 0,
      rollbackId: generateAuditId(),
      targetAuditId: auditId,
      operationsRolledBack: recovered,
      results,
      summary: { requested: selected.length, recovered, simulated: results.filter((result) => result.status === 'simulated').length, failed: failed.length },
    }
  }

  /**
   * 只读复核。返回 cleared / residual / unknown，residual 附回显原文。
   * @param {string[]} capabilities
   * @param {string} family
   * @param {{verify?: boolean}} options
   */
  async _runVerification(capabilities, family) {
    const probes = probesFor({ platform: family, capabilities })
    if (!probes.length) {
      return { schemaVersion: 1, rows: [], cleared: [], residuals: [], unknown: [], complete: false, note: `${family} 无对应探针` }
    }
    const executor = this.orchestrator.agent.executor
    const rows = []
    const originalShell = executor.config.shell
    for (const probe of probes) {
      try {
        // Windows 探针用 PowerShell 语法（$env:SystemRoot / & 调用运算符），
        // 而能力命令默认走 cmd.exe；这里按条切换，跑完还原。
        if (family === 'windows') {
          executor.config.shell = /\$env:|&\s+"/.test(probe.command) ? 'powershell.exe' : 'cmd.exe'
        }
        const result = await executor.executeCommand(probe.command, { capabilityId: `verify:${probe.capability}`, label: 'Verify' })
        // 失败时的 stderr 也要进 evidence：Access denied 本身就是可复核信息。
        const evidence = [result.stdout, result.stderr]
          .filter((part) => part !== undefined && part !== null && String(part).trim())
          .map(String)
          .join('\n')
        rows.push(judgeProbe({ probe, exitCode: Number.isFinite(result.exitCode) ? result.exitCode : 0, stdout: evidence }))
      } catch (error) {
        rows.push({ id: probe.id, capability: probe.capability, command: probe.command, status: 'unknown', parsed: null, evidence: error.message, exitCode: null })
      } finally {
        if (family === 'windows') executor.config.shell = originalShell
      }
    }
    return evaluateProbes({ rows })
  }

  _coherencePlan(capabilities, platform) {
    try {
      return planCoherence({ capabilities, platform })
    } catch {
      return { repairs: [], phases: { pre: [], post: [] }, residuals: [], unresolved: [] }
    }
  }

  async _runCoherence(stage, plan, auditId, options = {}) {
    const commands = (plan.phases?.[stage] || []).flatMap((item) => item.commands)
    if (!commands.length) return { stage, commands: [], executed: 0, failed: 0 }
    if (this.config.planOnly) {
      return { stage, commands, executed: 0, failed: 0, planned: true }
    }
    const executor = this.orchestrator.agent.executor
    let failed = 0
    for (const command of commands) {
      const result = await executor.executeCommand(command, { capabilityId: `coherence:${stage}`, label: 'Coherence' })
      if (result.exitCode !== 0) failed++
      this._logAudit(auditId, 'COHERENCE_STEP', { stage, status: result.exitCode === 0 ? 'ok' : 'fail' })
    }
    return { stage, commands, executed: commands.length, failed }
  }

  /** 写入审计条目（脱敏 + 可选加密）。 */
  _logAudit(auditId, type, data) {
    this.vault.record({
      type,
      fields: { auditId, data: sanitizeForAudit(data) },
    })
  }

  /** 回滚回执：仅当显式给 auditDir 时落盘，权限 0600，内容含 reversalCmd。 */
  _writeOpsReceipt(auditId) {
    if (!this.auditDir) return
    const records = this.operations.get(auditId) || []
    const lines = records
      .filter((record) => record?.data?.reversalCmd)
      .map((record) => JSON.stringify(record))
    if (!lines.length) return
    const file = join(this.auditDir, `${auditId}.ops`)
    appendFileSync(file, lines.join('\n') + '\n', { mode: 0o600 })
    try { chmodSync(file, 0o600) } catch { /* 非 POSIX 忽略 */ }
  }

  /** 读回滚回执。 */
  _readOpsReceipt(auditId) {
    if (!this.auditDir) return []
    const file = join(this.auditDir, `${auditId}.ops`)
    if (!existsSync(file)) return []
    try {
      return readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line))
        .filter((entry) => entry.type === 'OPERATION_EXECUTED')
    } catch {
      return []
    }
  }

  /**
   * 读取审计日志（内存 / 加密文件 / 旧 jsonl）。
   * 不含命令原文。
   */
  _readAuditLog(auditId) {
    const rows = this.vault.list().filter((entry) => entry.fields?.auditId === auditId)
    if (rows.length) {
      return rows.map(({ seq, at, fields, ...rest }) => ({ timestamp: at, ...rest, data: fields?.data }))
    }
    if (!this.auditDir) return null
    const legacy = join(this.auditDir, `${auditId}.jsonl`)
    if (!existsSync(legacy)) return null
    try {
      return readFileSync(legacy, 'utf8')
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line))
    } catch {
      return null
    }
  }

  /**
   * 生成清除报告（脱敏）
   */
  _generateCleanupReport(auditId, strategy, orchestrationResult, preAssessment, postAssessment) {
    const cleanedCount = preAssessment.summary.detectable - postAssessment.summary.detectable

    return {
      auditId,
      timestamp: new Date().toISOString(),
      strategy,
      status: this.config.planOnly ? 'simulated' : orchestrationResult.failed.length === 0 ? 'executed' : 'partial',
      summary: {
        totalCapabilities: orchestrationResult.completed.length,
        successfulCapabilities: this.config.planOnly ? 0 : orchestrationResult.completed.length,
        simulatedCapabilities: this.config.planOnly ? orchestrationResult.completed.length : 0,
        failedCapabilities: orchestrationResult.failed.length,
      },
      forensicImpact: {
        preCleanup: { detectableArtifacts: preAssessment.summary.detectable, riskLevel: preAssessment.overallRisk },
        postCleanup: { detectableArtifacts: postAssessment.summary.detectable, riskLevel: postAssessment.overallRisk },
        artifactsRemoved: cleanedCount,
        riskReduction: this._calculateRiskReduction(preAssessment, postAssessment),
      },
      capabilities: {
        executed: orchestrationResult.completed.map((id) => ({ id, name: FORENSICS_CAPABILITIES[id]?.name || 'Unknown' })),
        failed: orchestrationResult.failed.map((f) => ({ id: f.capabilityId, error: f.error })),
      },
      notes: 'Report contains only statistical information. Specific artifact names and paths are redacted.',
    }
  }

  _calculateRiskReduction(pre, post) {
    if (pre.summary.detectable === 0) return 0
    return Math.round(((pre.summary.detectable - post.summary.detectable) / pre.summary.detectable) * 100)
  }

  /** 获取所有审计 ID。 */
  getAuditIds() {
    return this.state.auditIds
  }

  /** 获取特定审计的日志（脱敏）。 */
  getAuditLog(auditId) {
    return this._readAuditLog(auditId)
  }

  /** 销毁审计（内存 + 加密文件；`.ops` 回执一并覆写删除）。 */
  destroyAudit() {
    const result = this.vault.destroy()
    this.state.auditIds = []
    this.operations.clear()
    return result
  }

  /** 审计导出（不含命令原文）。 */
  exportAudit() {
    return this.vault.export()
  }
}

export { AntiForensicsAgent }
