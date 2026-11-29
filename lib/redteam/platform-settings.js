/** Common, credential-free configuration responses for Web/Desktop and local dispatch. */
import { statSync } from 'node:fs'
import { ensureRedteamRuntime } from './bootstrap-runtime.js'
import {
  assertPlatformRevision, assignToolkitFolder, loadPlatformConfig, PlatformConfigError, platformSummary,
  platformUiProjection, savePlatformConfig,
} from './platform-config.js'

export function platformConfigFailure(error, fallback = '无法读取环境检查结果，请重试。') {
  if (!(error instanceof PlatformConfigError)) return { ok: false, code: 'config_operation_failed', error: fallback }
  return { ok: false, code: error.code, error: error.message,
    ...(error.configRevision === undefined ? {} : { configRevision: error.configRevision }) }
}

function isDirectory(path) {
  try { return statSync(path).isDirectory() } catch { return false }
}

/**
 * 运行时目录：预览或铺装。
 *
 * `create` 默认 false —— 只算"哪些目录还没建"，不落盘。
 * 写盘只能由用户在面板上显式点按钮触发（op=platformRuntimeDirsPrepare + create:true），
 * 插件启动与读取配置都不会顺手建目录。
 */
export function runtimeDirsSummary(root, { create = false } = {}) {
  const result = ensureRedteamRuntime({ root, dryRun: create !== true })
  if (!result.ok) {
    return { ok: false, root: String(root ?? ''), dryRun: create !== true, error: result.error, plan: [], created: [], kept: [] }
  }
  /* 刚建完的那一次，plan 是"建之前"的快照；重新只读扫一遍，
     否则面板会显示"已创建 5 个，仍有 5 个待创建"。 */
  const plan = result.dryRun ? result.plan : (ensureRedteamRuntime({ root, dryRun: true }).plan || result.plan)
  const pending = plan.filter((row) => !row.exists).map((row) => row.dir)
  return {
    ok: true,
    root: result.root,
    dryRun: result.dryRun,
    pendingCount: pending.length,
    plan,
    created: result.created,
    kept: result.kept,
  }
}

function localConfigCheck(summary, root) {
  const { config } = summary
  return {
    ok: true, configRevision: config.configRevision, checkedAt: new Date().toISOString(), environmentId: 'local',
    configExists: config.exists,
    toolkitDirectoryOk: isDirectory(summary.toolkitDir),
    toolkitDirectoryConfigured: !!config.toolkitDir,
    missingBinDirs: config.binDirs.filter(dir => !isDirectory(dir)),
    located: summary.tools.found, total: summary.tools.total,
    runtimeDirs: runtimeDirsSummary(root, { create: false }),
  }
}

// Build the check from the same readback as the form, without a second inventory.
function settingsReceipt(summary, root) {
  if (!summary.ok) return summary
  return { ...platformUiProjection(summary), configCheck: localConfigCheck(summary, root) }
}

export function handlePlatformSettingsOp(root, request = {}) {
  const { op, expectedRevision } = request
  try {
    switch (op) {
      case 'platformConfigGet':
        return settingsReceipt(platformSummary(root), root)
      case 'platformConfigSave': {
        const persisted = savePlatformConfig(request.config ?? {}, root, { expectedRevision })
        return settingsReceipt(platformSummary(root, persisted), root)
      }
      case 'platformAssignToolkit':
        return settingsReceipt(assignToolkitFolder(request.dir, root, { expectedRevision }), root)
      case 'platformConfigCheck': {
        const config = loadPlatformConfig(root)
        assertPlatformRevision(config, expectedRevision)
        return localConfigCheck(platformSummary(root, config), root)
      }
      case 'platformRuntimeDirsPrepare': {
        const config = loadPlatformConfig(root)
        assertPlatformRevision(config, expectedRevision)
        const runtimeDirs = runtimeDirsSummary(root, { create: request.create === true })
        return { ...localConfigCheck(platformSummary(root, config), root), runtimeDirs }
      }
      default:
        return undefined
    }
  } catch (error) {
    return platformConfigFailure(error, '环境配置操作未能完成，请刷新读回后再试。')
  }
}
