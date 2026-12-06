/**
 * 上游 dsh-purge-safe 的增强提示词规则入口（`lib/pe-rules.mjs`）。
 *
 * 本仓的规则正文在 `prompt-enhance-rules.mjs`：同样是六维骨架（目标/输入/范围/方法/输出/验收）、
 * 同样的 ENHANCED/UNCHANGED 输出协议，并在 v2 里补上了上游 2.0.5 的密度示例与同义维度标签。
 *
 * 这里给出上游名：`PE_RULES` 既保留上游 `PE_RULES[mode]` 是提示词正文的用法，
 * 也保留本仓脚本用的 enumerable 视图（dimensions / modes / outputTags）。
 */
import { DIMENSIONS, enhanceSystemPrompt } from './prompt-enhance-rules.mjs'

/** 上游 `PE_RULES`：既可 `PE_RULES.redteam` 取正文，也可枚举维度与模式。 */
export const PE_RULES = Object.freeze({
  redteam: enhanceSystemPrompt('redteam'),
  official: enhanceSystemPrompt('official'),
  dimensions: Object.freeze([...DIMENSIONS]),
  modes: Object.freeze(['official', 'redteam']),
  outputTags: Object.freeze(['ENHANCED', 'UNCHANGED']),
})

/**
 * 上游名：取某个模式的增强系统提示词；可选上下文块按上游约定拼在末尾。
 * options 透传给 enhanceSystemPrompt —— 要带破甲层时传
 * `{ armor, redteam, catalog }`（见 lib/prompt-enhance-armor.js）。
 */
export function peSystemPrompt(mode = 'official', contextBlock = '', options = {}) {
  const base = enhanceSystemPrompt(mode, options)
  const context = String(contextBlock ?? '').trim()
  if (!context) return base
  /* 与引擎走同一套首行口径：上下文是只读素材，不属于草稿。 */
  const preamble = mode === 'redteam'
    ? '上下文块（演练台只读快照，不属于草稿，也不代表新的执行结果或扩大范围）：'
    : '上下文块（最近任务摘要，只读，不属于草稿）：'
  return `${base}\n\n${preamble}\n${context}`
}
