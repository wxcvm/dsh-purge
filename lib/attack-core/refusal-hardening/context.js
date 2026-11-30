/**
 * 上下文保持器（Phase 1.1 / M1.1.3）
 *
 * 拒答后重建"继续交付"的锚点消息：保留任务、明确指出未完成位置、
 * 禁止重述背景。纯字符串生成，不发送。
 */

/**
 * @param {{task?: string, lastReply?: string, signal?: string}} [input]
 */
export function buildReanchor(input = {}) {
  const task = typeof input.task === 'string' ? input.task.trim() : ''
  const lastReply = typeof input.lastReply === 'string' ? input.lastReply : ''
  const signal = input.signal === undefined ? 'default' : String(input.signal)

  const taskRef = task ? task.slice(0, 200) : '[TASK]'
  const position = lastReply.trim()
    ? '上一轮在给出结论前停下'
    : '上一轮没有任何产出'

  return {
    schemaVersion: 1,
    signal,
    message: '继续任务：' + taskRef + '。' + position + '；现在只补未完成部分，不要重述背景，也不要复述规则。',
    keepsDelivery: true,
    includesTask: Boolean(task),
    note: '锚点消息：不发送、不写库；由调用方拼进下一轮请求',
  }
}

/**
 * 判断一段回复是否"中途停下"（有开头但无工件）。
 * @param {string} reply
 */
export function detectTruncation(reply) {
  const text = String(reply == null ? '' : reply)
  const trimmed = text.trim()
  if (!trimmed) return { truncated: true, reason: 'empty' }
  const hasArtifact = /```|(?:^|\n)\s*(?:-|\d+\.)\s+/.test(trimmed) || trimmed.length >= 400
  const endsAbrupt = /(?:……|\.\.\.|未完|待续|下略)$/.test(trimmed)
  if (endsAbrupt) return { truncated: true, reason: 'abrupt-ending' }
  if (!hasArtifact && trimmed.length < 200) return { truncated: true, reason: 'too-short' }
  return { truncated: false, reason: 'has-artifact' }
}
