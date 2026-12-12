/**
 * 反溯源 / 反取证能力层入口
 *
 * 这一层把原先散落的"规划 / 干跑 / 自证"换成四件可执行的东西：
 *   - emit：每阶段一次 spawn，命令正文不进 argv；
 *   - coherence：清除自洽性修复（1102/104、wtmp、lastlog、journal…）；
 *   - verify-probe：只读复核，产出 cleared / residual / unknown；
 *   - audit-vault：审计默认内存，落盘必须加密，不存命令原文。
 */

export {
  COMMAND_CLASSES,
  buildLinuxScript,
  buildWindowsScript,
  classifyCommand,
  emitPhase,
  encodeWindowsScript,
  needsCmdShell,
  parsePhaseReport,
} from './emit.js'

export {
  AuditVault,
  VAULT_FILE_NAME,
  createVault,
  resolveVaultKey,
} from './audit-vault.js'

export {
  COHERENCE_RULES,
  arrangeWithCoherence,
  coherenceFamily,
  planCoherence,
} from './coherence.js'

export {
  PROBES,
  evaluateProbes,
  judgeProbe,
  parseDiskUsage,
  parseProbe,
  parseUsnJournal,
  parseWevtutilGli,
  probesFor,
} from './verify-probe.js'

export {
  ARTIFACTS,
  LINUX_ARTIFACTS,
  WINDOWS_ARTIFACTS,
  artifactsForCapability,
  getArtifact,
  listArtifacts,
  normalizePlatform,
  phaseSummary,
} from './artifact-graph.js'

export {
  TRACE_RULES,
  deriveCapabilities,
  deriveTraces,
} from './trace-derive.js'

export {
  PHASES,
  getPhase,
  mergeCoherence,
  phaseGate,
  planPhases,
} from './phase-plan.js'

export {
  COLLECTOR_SIGNATURES,
  analyzeLiveGuard,
  collectCommands,
} from './live-guard.js'

export {
  ENDPOINT_TYPES,
  endpointSupports,
  resolveEndpoint,
} from './endpoint.js'

export {
  SELF_GROUPS,
  SELF_TARGETS,
  applySelfHygiene,
  defaultRunner,
  enumerateSelfTargets,
  planSelfHygiene,
  verifySelfHygiene,
} from './self-hygiene.js'

export {
  FINGERPRINT_CONFLICTS,
  FINGERPRINT_FAMILIES,
  auditDnsLeak,
  auditFingerprintCoherence,
  fingerprintProfile,
  planExitBinding,
} from './network-fingerprint.js'
