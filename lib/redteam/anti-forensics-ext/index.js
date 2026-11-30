/**
 * 反取证扩展聚合出口（Phase 5.2）
 *
 * 日志伪造（文本生成）+ 监控规避规划（知识）+ 身份档案（确定性生成）。
 * 全部纯本地：不写文件、不改系统、不执行命令。
 */

export { forgeSyslogEntry, forgeWindowsEventXml, planLogBackfill } from './log-forgery.js'
export { MONITORING_CONTROLS, listControls, planEvasion } from './monitoring-evasion.js'
export { generateIdentity, verifyIdentity } from './identity-spoof.js'
export { analyzeExposure, listForensicTools, planCounter } from './forensics-counter.js'
export {
  ARCHITECTURES,
  LOADER_TECHNIQUES,
  OBFUSCATION_TECHNIQUES,
  PAYLOAD_FORMATS,
  emitLoader,
  planObfuscation,
  xorDecode,
  xorEncode,
} from './payload-obfuscation.js'
