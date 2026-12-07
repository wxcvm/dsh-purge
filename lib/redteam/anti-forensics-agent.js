/**
 * 防溯源智能体（Anti-Forensics Agent）
 * 
 * 红队任务收尾的核心能力类。作为可被调用的 Subagent，负责：
 * 1. 一键执行完整清除流程
 * 2. 能力级细粒度清除
 * 3. 干运行模式预览
 * 4. 隐私状态评估
 * 5. 完整操作回滚
 * 
 * 设计特点：
 * - 所有操作生成不可篡改的审计日志（JSONL）
 * - 支持完整和部分回滚
 * - 返回脱敏报告（隐藏实际清除目标）
 * - 与 Subagent 框架集成
 */

import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { AntiForensicsConfig } from './anti-forensics-config.js'
import { AntiForensicsPosture } from './anti-forensics-posture.js'
import { ForensicsEvasionOrchestrator, FORENSICS_CAPABILITIES, platformFamily } from './forensics-evasion-orchestrator.js'

/**
 * 生成唯一的审计 ID
 * @private
 */
function generateAuditId() {
  return `audit_${Date.now()}_${randomBytes(4).toString('hex')}`
}

/**
 * 防溯源智能体类
 */
class AntiForensicsAgent {
  constructor(options = {}) {
    this.auditDir = options.auditDir || join(tmpdir(), 'anti-forensics-audits')
    this.config = options.config || new AntiForensicsConfig({
      platform: options.platform,
      strategy: options.strategy,
      dryRun: options.dryRun,
      privacyLevel: options.privacyLevel,
      customCapabilities: options.customCapabilities,
    })
    this.posture = options.posture || new AntiForensicsPosture({ platform: options.platform || this.config.platform })
    this.orchestrator = options.orchestrator || new ForensicsEvasionOrchestrator({
      strategy: this.config.strategy,
      dryRun: this.config.dryRun,
      platform: this.config.platform,
      shellExecutor: options.shellExecutor,
      rollbackHandler: options.rollbackHandler,
    })
    this.operations = new Map()
    this.state = {
      auditIds: [],
      currentAuditId: null,
      operationHistory: [],
    }

    // 确保审计目录存在
    if (!existsSync(this.auditDir)) {
      mkdirSync(this.auditDir, { recursive: true })
    }
  }

  /**
   * 执行完整清除流程
   * 
   * @param {Object} session - 会话上下文（可选）
   * @param {string} strategy - 清除策略：'safe'|'balanced'|'aggressive'
   * @param {string} platform - 目标平台：'auto'|'Windows'|'Linux'
   * @returns {Promise<CleanupResult>}
   * 
   * 返回格式：
   * {
   *   success: boolean,
   *   auditId: string,
   *   cleaned: 56 个能力执行结果数组,
   *   failed: 失败的能力数组,
   *   report: 脱敏报告,
   * }
   */
  async executeFullCleanup(session, strategy = 'balanced', platform = 'auto', options = {}) {
    if (!['safe', 'balanced', 'aggressive'].includes(strategy)) {
      return { success: false, error: `Invalid strategy: ${strategy}`, cleaned: [], failed: [], report: null }
    }
    if (options.dryRun === false && options.confirm !== true) {
      return { success: false, error: '真实反取证操作需要显式 confirm=true', cleaned: [], failed: [], report: null }
    }
    this.config.dryRun = options.dryRun === undefined ? this.config.dryRun : options.dryRun === true
    this.orchestrator.config.dryRun = this.config.dryRun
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
    })

    try {
      // 1. 验证平台
      if (platform !== 'auto') {
        this.config.platform = platform
        this.orchestrator.setPlatform(platform)
      }
      this.posture.platform = this.config.platform

      // 2. 更新配置
      this.config.strategy = strategy
      this.config.privacyLevel = { safe: 'minimal', balanced: 'comprehensive', aggressive: 'extreme' }[strategy]
      this.orchestrator.config.strategy = strategy
      const validation = this.config.validate()
      if (!validation.valid) {
        throw new Error(`Configuration validation failed: ${validation.errors.join(', ')}`)
      }

      // 3. 获取隐私状态（执行前评估）
      const preAssessment = await this.posture.assess()
      // 日志仅保存操作类别与统计；具体证物路径只用于本次内存评估。
      const safeAssessment = { ...preAssessment, artifacts: preAssessment.artifacts.map(({ name, path, ...artifact }) => ({ ...artifact, name: artifact.capability })) }
      this._logAudit(auditId, 'PRE_ASSESSMENT', safeAssessment)

      // 4. 编排清除
      const orchestrationResult = await this.orchestrator.orchestrate(
        this.config.getApplicableCapabilities(),
      )

      // 5. 获取清除后的隐私状态（验证）
      const postAssessment = await this.posture.assess()
      this._logAudit(auditId, 'POST_ASSESSMENT', { ...postAssessment, artifacts: postAssessment.artifacts.map(({ name, path, ...artifact }) => ({ ...artifact, name: artifact.capability })) })

      // 6. 生成清除报告
      const report = this._generateCleanupReport(
        auditId,
        strategy,
        orchestrationResult,
        preAssessment,
        postAssessment,
      )

      const success = !this.config.dryRun && orchestrationResult.failed.length === 0
      this.operations.set(auditId, this.orchestrator.getOperationRecords())
      for (const operation of this.operations.get(auditId)) this._logAudit(auditId, operation.type, operation.data)
      this._logAudit(auditId, 'COMPLETE', {
        success,
        dryRun: this.config.dryRun,
        cleanedCount: orchestrationResult.completed.length,
        failedCount: orchestrationResult.failed.length,
      })

      return {
        success,
        planned: this.config.dryRun,
        status: this.config.dryRun ? 'simulated' : success ? 'success' : 'partial',
        dryRun: this.config.dryRun,
        auditId,
        cleaned: this.config.dryRun ? [] : orchestrationResult.completed,
        simulated: this.config.dryRun ? orchestrationResult.completed : [],
        failed: orchestrationResult.failed,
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
   * @param {string} capabilityId - 能力 ID（如 'eventlog-purge'）
   * @param {boolean} dryRun - 是否干运行
   * @returns {Promise<CapabilityResult>}
   */
  async executeCapability(capabilityId, dryRun = false, options = {}) {
    if (dryRun === false && options.confirm !== true) {
      return { success: false, capabilityId, error: '真实反取证操作需要显式 confirm=true' }
    }
    this.config.dryRun = dryRun === true
    this.orchestrator.config.dryRun = this.config.dryRun
    this.orchestrator.setPlatform(this.config.platform)
    this.orchestrator.state = { pending: [], completed: [], failed: [] }
    this.orchestrator.resetOperations()
    const auditId = generateAuditId()
    this.state.currentAuditId = auditId

    this._logAudit(auditId, 'CAPABILITY_START', {
      capabilityId,
      dryRun,
      timestamp: new Date().toISOString(),
    })

    try {
      const capability = FORENSICS_CAPABILITIES[capabilityId]
      if (!capability) {
        throw new Error(`Unknown capability: ${capabilityId}`)
      }

      // 执行能力
      const result = await this.orchestrator.executeCapability(capabilityId)
      if (result.status === 'success') this.orchestrator._logOperation(capabilityId, result)

      this.operations.set(auditId, this.orchestrator.getOperationRecords())
      for (const operation of this.operations.get(auditId)) this._logAudit(auditId, operation.type, operation.data)
      this._logAudit(auditId, 'CAPABILITY_COMPLETE', {
        capabilityId,
        result,
      })

      return {
        success: result.status === 'success',
        planned: result.status === 'simulated',
        status: result.status,
        auditId,
        capabilityId,
        result,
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
   * 
   * @param {Object} session - 会话上下文
   * @param {string} strategy - 清除策略
   * @returns {Promise<PreviewResult>}
   * 
   * 返回会被清除的文件/日志列表，不实际执行
   */
  async previewCleanup(session, strategy = 'balanced') {
    const auditId = generateAuditId()

    this._logAudit(auditId, 'PREVIEW_START', {
      strategy,
      sessionId: session?.id || 'unknown',
      timestamp: new Date().toISOString(),
    })

    try {
      this.config.privacyLevel = { safe: 'minimal', balanced: 'comprehensive', aggressive: 'extreme' }[strategy]
      this.config.dryRun = true

      // 获取应该清除的能力
      const capabilities = this.config.getApplicableCapabilities()

      // 获取隐私状态以了解会被清除的证物
      const posture = await this.posture.assess()

      // 筛选出会被清除的证物
      const targetArtifacts = posture.artifacts.filter(
        (artifact) =>
          artifact.exists &&
          artifact.cleanable &&
          capabilities.includes(artifact.capability),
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
      this._logAudit(auditId, 'PREVIEW_ERROR', {
        message: error.message,
      })

      return {
        success: false,
        auditId,
        error: error.message,
      }
    }
  }

  /**
   * 获取隐私状态
   * 
   * @returns {Promise<PostureReport>}
   */
  async getPrivacyPosture() {
    return this.posture.assess()
  }

  /**
   * 回滚指定的清除操作
   * 
   * @param {string} auditId - 审计 ID
   * @param {boolean} partial - 是否部分回滚
   * @returns {Promise<RollbackResult>}
   */
  async rollback(auditId, partial = false, options = {}) {
    if (options.dryRun === false && options.confirm !== true) return { success: false, error: '真实回滚需要显式 confirm=true' }
    const operations = this.operations.get(auditId) || (this._readAuditLog(auditId) || []).filter((entry) => entry.type === 'OPERATION_EXECUTED')
    const reversible = operations.filter((op) => op.data?.reversible === true && op.data?.reversalCmd)
    if (reversible.length === 0) return { success: false, error: 'no_reversible_operations', operationsRolledBack: 0, results: [] }
    const selected = partial ? reversible.slice(0, Math.ceil(reversible.length / 2)) : reversible
    const executor = this.orchestrator.agent.executor
    executor.config.dryRun = options.dryRun === true
    const results = []
    for (const operation of selected) {
      const result = await executor.executeCommand(operation.data.reversalCmd, {
        capabilityId: operation.data.capabilityId, label: 'Rollback', reversible: false,
      })
      results.push({ capabilityId: operation.data.capabilityId, status: result.status, dryRun: result.status === 'simulated', error: result.error || result.stderr || null })
    }
    const failed = results.filter((result) => result.status === 'failed' || result.status === 'error' || result.status === 'permission-denied')
    const recovered = results.filter((result) => result.status === 'success').length
    return {
      success: !options.dryRun && failed.length === 0 && recovered > 0,
      planned: options.dryRun === true,
      rollbackId: generateAuditId(), targetAuditId: auditId,
      operationsRolledBack: recovered,
      results,
      summary: { requested: selected.length, recovered, simulated: results.filter((result) => result.status === 'simulated').length, failed: failed.length },
    }
  }

  /**
   * 写入审计日志条目
   * @private
   */
  _logAudit(auditId, type, data) {
    const logPath = join(this.auditDir, `${auditId}.jsonl`)
    const entry = {
      timestamp: new Date().toISOString(),
      type,
      data,
    }

    try {
      appendFileSync(logPath, JSON.stringify(entry) + '\n')
    } catch (error) {
      console.error(`Failed to write audit log: ${error.message}`)
    }
  }

  /**
   * 读取审计日志
   * @private
   */
  _readAuditLog(auditId) {
    const logPath = join(this.auditDir, `${auditId}.jsonl`)

    if (!existsSync(logPath)) {
      return null
    }

    try {
      const content = readFileSync(logPath, 'utf-8')
      return content
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line))
    } catch (error) {
      console.error(`Failed to read audit log: ${error.message}`)
      return null
    }
  }

  /**
   * 生成清除报告（脱敏）
   * @private
   */
  _generateCleanupReport(auditId, strategy, orchestrationResult, preAssessment, postAssessment) {
    const cleanedCount = preAssessment.summary.detectable - postAssessment.summary.detectable

    return {
      auditId,
      timestamp: new Date().toISOString(),
      strategy,
      status: this.config.dryRun ? 'simulated' : orchestrationResult.failed.length === 0 ? 'executed' : 'partial',
      summary: {
        totalCapabilities: orchestrationResult.completed.length,
        successfulCapabilities: this.config.dryRun ? 0 : orchestrationResult.completed.length,
        simulatedCapabilities: this.config.dryRun ? orchestrationResult.completed.length : 0,
        failedCapabilities: orchestrationResult.failed.length,
      },
      forensicImpact: {
        preCleanup: {
          detectableArtifacts: preAssessment.summary.detectable,
          riskLevel: preAssessment.overallRisk,
        },
        postCleanup: {
          detectableArtifacts: postAssessment.summary.detectable,
          riskLevel: postAssessment.overallRisk,
        },
        artifactsRemoved: cleanedCount,
        riskReduction: this._calculateRiskReduction(preAssessment, postAssessment),
      },
      capabilities: {
        executed: orchestrationResult.completed.map((id) => ({
          id,
          name: FORENSICS_CAPABILITIES[id]?.name || 'Unknown',
        })),
        failed: orchestrationResult.failed.map((f) => ({
          id: f.capabilityId,
          error: f.error,
        })),
      },
      notes: 'Report contains only statistical information. Specific artifact names and paths are redacted.',
    }
  }

  /**
   * 计算风险降低百分比
   * @private
   */
  _calculateRiskReduction(pre, post) {
    if (pre.summary.detectable === 0) return 0
    return Math.round(((pre.summary.detectable - post.summary.detectable) / pre.summary.detectable) * 100)
  }

  /**
   * 获取所有审计 ID
   */
  getAuditIds() {
    return this.state.auditIds
  }

  /**
   * 获取特定审计的日志
   */
  getAuditLog(auditId) {
    return this._readAuditLog(auditId)
  }
}

export { AntiForensicsAgent }
