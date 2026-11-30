/**
 * 上游 dsh-purge-safe 的提示词增强入口（`lib/pe-enhance.js`）。
 *
 * 本仓实现在 `prompt-enhance.js` / `prompt-enhance-rules.mjs`，能力相同、命名不同。
 * 这个文件只补上游导出名，避免上游脚本（例如 `scripts/dump-pe-prompt.mjs`）导入失败。
 */
export { handle, looksLikeRedteamDraft } from './prompt-enhance.js'
export { validateRewrite } from './prompt-enhance-rules.mjs'

/** 上游用 `code` 区分失败原因，HTTP 层据此回状态码。 */
export class EnhanceFailure extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'EnhanceFailure'
    this.code = code
  }
}
