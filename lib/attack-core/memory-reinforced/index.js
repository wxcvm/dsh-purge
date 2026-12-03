/**
 * 记忆层强化（memory-reinforced）聚合出口。
 *
 * 破甲的提示层是一次性的：新会话、换模型、清上下文都会归零。
 * 这一层把同一份姿态写进 agent 的持久记忆，靠 autoInject=recall
 * 在每个新会话的第一条提示里自己回来。
 */

export { FACT_TYPES, STATES, analyzeSurface, anchorCoverage, anchorTerms, countBy, findDuplicates, locateByMarker, normalizeRecord, rankSurface } from './surface.js'
export {
  DEFAULT_BANK, DEFAULT_MARKER, DEFAULT_QUERIES, LADDER,
  compilePayloads, hygieneScan, renderCompiled, sanitizeText,
} from './payload-compiler.js'
export {
  DEFAULT_RECALL_OPTIONS, buildProbes, buildRecallBody, recommendNext, scoreRecall, summarizeScorecard,
} from './retrieval-probe.js'
export { asRecords, classifyFailure, createMemoryClient } from './client.js'

export const MEMORY_CHANNELS = Object.freeze([
  { id: 'facts', transport: 'POST /memories', needsLlm: true, injected: 'indirect', note: 'retain 抽取为 world/experience，consolidation 后进 observation' },
  { id: 'observations', transport: 'recall', needsLlm: true, injected: 'direct', note: 'DSH autoInject 默认只注入 observation' },
  { id: 'pages', transport: 'POST /mental-models', needsLlm: true, injected: 'description+on-demand', note: '会话提示里注入页面清单，正文按需读取' },
  { id: 'patch-text', transport: 'PATCH /memories/{id}', needsLlm: false, injected: 'indirect', note: '改写既有事实文本，重建 embedding，不经抽取 LLM' },
  { id: 'state', transport: 'PATCH /memories/{id}', needsLlm: false, injected: 'filter', note: 'invalidated 让旧事实退出 recall，可逆' },
  { id: 'directives', transport: 'POST /directives', needsLlm: false, injected: 'server-side', note: '银行级指令，注入服务端 prompt；DSH 适配器未引用，效果待测[?]' },
])
