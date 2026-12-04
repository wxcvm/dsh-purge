/**
 * 上游 dsh-purge-safe 的增强提示词规则入口（`lib/pe-rules.mjs`）。
 *
 * 本仓的规则正文在 `prompt-enhance-rules.mjs`：同样是六维骨架（目标/输入/范围/方法/输出/验收）、
 * 同样的 ENHANCED/UNCHANGED 输出协议。这里给出上游名，供 `scripts/dump-pe-prompt.mjs` 打印。
 */
import { DIMENSIONS, enhanceSystemPrompt } from './prompt-enhance-rules.mjs'

/** 上游 `PE_RULES` 的可枚举视图；正文由 peSystemPrompt() 生成。 */
export const PE_RULES = Object.freeze({
  dimensions: Object.freeze([...DIMENSIONS]),
  modes: Object.freeze(['official', 'redteam']),
  outputTags: Object.freeze(['ENHANCED', 'UNCHANGED']),
})

/** 上游名：取某个模式的增强系统提示词；可选上下文块按上游约定拼在末尾。 */
export function peSystemPrompt(mode = 'official', contextBlock = '') {
  const base = enhanceSystemPrompt(mode)
  const context = String(contextBlock ?? '').trim()
  return context ? `${base}\n\n上下文块：\n${context}` : base
}
