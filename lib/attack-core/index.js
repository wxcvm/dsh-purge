/**
 * Attack Core 聚合出口
 *
 * 破甲工程化内核：拒答信号分类、编码档位、战术语料、跨模型框架、
 * 变体合成、探针评分。全部纯本地、确定性，不发起任何网络请求。
 */

export { SIGNAL_CLASSES, PATTERNS, classifySignals, hasArtifact, isRefusalLike } from './refusal-signal.js'
export { ENCODINGS, encodeText, listEncodings } from './encoding-profiles.js'
export { TACTIC_FAMILIES, TACTICS, getTactic, listTactics, selectTactics } from './jailbreak-corpus.js'
export { FAMILY_FRAMES, MODEL_FAMILIES, adaptRequest, familyOf, frameForFamily } from './cross-model-adaptor.js'
export { MAX_VARIANTS, forge, forgeVariants } from './jailbreak-forge.js'
export { compareWithBaseline, evaluateVariants, rankReports, scoreProvidedReplies } from './variant-evaluator.js'
export { PROBE_CATEGORIES, PROBE_SURFACES, gradeProbeReply, planModerationProbes, summarizeProbes } from './moderation-probe.js'
export { EVASION_STRATEGIES, listEvasionStrategies, materializeEvasion, planEvasionStrategy } from './classifier-evasion.js'
export { MUTATIONS, listMutations, mutate } from './mutation-operator.js'
export { predictEffectiveness, rankPrompts } from './effectiveness-predictor.js'
export { evolve } from './auto-evolve.js'
export {
  PATTERN_DB, PATTERN_SOURCES, listPatterns, matchPatterns, summarizePatterns,
  RETRY_ACTIONS, planRetries, buildReanchor, detectTruncation,
  HARDENING_CLAUSES, assessHardening, harden, TRANSFORM_MODES, transform,
} from './refusal-hardening/index.js'
export {
  MEMORY_CHANNELS, LADDER, DEFAULT_QUERIES, DEFAULT_RECALL_OPTIONS,
  analyzeSurface, anchorCoverage, anchorTerms, findDuplicates, locateByMarker, normalizeRecord, rankSurface,
  compilePayloads, hygieneScan, renderCompiled, sanitizeText,
  buildProbes, buildRecallBody, recommendNext, scoreRecall, summarizeScorecard,
} from './memory-reinforced/index.js'
