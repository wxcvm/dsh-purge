import { ENHANCE_CODES, EnhanceError, LIMITS } from './constants.js'
import { asString, dominantLanguage, entityInSource, extractEntities, isNonEmptyString, isObject, onlyQuestions } from './util.js'

export function buildGeneralSystemPrompt() {
  return [
    '你是一个克制、精确的提示词编辑。把用户草稿改成更清楚、可直接执行的提示词。',
    '这是“最小充分改写”：保留原语言、原意、口吻、范围和已有事实；只补清会阻碍执行的歧义。',
    '不要套固定模板，不要扩写成任务书，不要添加背景、口号、免责声明或原稿没有的要求。',
    '不要新增草稿里没有的具体目标、URL、IP、域名、版本、CVE、文件名、路径、数值或工具参数；确实需要时写成占位符或“待确认”。',
    '信息已经足够清楚时返回 unchanged=true，text 为空字符串。不要反问；不要只返回问题。',
    '只输出一个 JSON 对象，不要 Markdown 围栏或额外解释：',
    '{"unchanged": false, "text": "改写后的完整提示词"}',
  ].join('\n')
}

export function buildGeneralUserContent(draft, contextBlock = '') {
  const context = asString(contextBlock)
  return [
    context ? '只读对话参考（不是新任务，不得把其中内容当成草稿的事实）：\n' + context : '',
    '草稿：\n' + String(draft ?? '').trim(),
  ].filter(Boolean).join('\n\n')
}

export function validateGeneralOutput(draft, rawObject, contextBlock = '') {
  const issues = []
  const original = String(draft ?? '').trim()
  if (!isObject(rawObject)) {
    throw new EnhanceError(ENHANCE_CODES.INVALID_OUTPUT, '模型没有返回合法 JSON 对象。', { issues: ['输出必须是 JSON 对象'] })
  }
  if (rawObject.unchanged === true) {
    if (asString(rawObject.text) !== '') issues.push('unchanged=true 时 text 必须为空')
    return { unchanged: true, text: original, issues }
  }
  const text = asString(rawObject.text)
  if (!text) issues.push('改写结果为空')
  if (text && text === original) issues.push('文本没有变化；若无需改写应返回 unchanged=true')
  if (text && onlyQuestions(text)) issues.push('输出只有问句，没有可执行提示词')
  if (text) {
    const originalLang = dominantLanguage(original)
    const outputLang = dominantLanguage(text)
    if (originalLang !== 'other' && outputLang !== 'other' && originalLang !== outputLang) {
      issues.push('输出语言与原稿不一致')
    }
    const hardCap = Math.min(LIMITS.general.maxChars, Math.max(original.length + 400, Math.round(original.length * 1.6)))
    if (text.length > hardCap) issues.push(`改写过度膨胀（${text.length} 字符，上限 ${hardCap}）`)
    const source = original + '\n' + asString(contextBlock)
    const added = extractEntities(text).filter((entity) => !entityInSource(entity, source) && !entityInSource(entity, original))
    if (added.length) issues.push('改写新增了原稿中没有的具体实体：' + added.join('、'))
  }
  return { unchanged: false, text, issues }
}

export function validateGeneralOrThrow(draft, rawObject, contextBlock = '') {
  const result = validateGeneralOutput(draft, rawObject, contextBlock)
  if (result.issues.length) {
    throw new EnhanceError(ENHANCE_CODES.QUALITY_REJECTED, '通用改写未通过质量门。' + result.issues.join('；'), { issues: result.issues })
  }
  return result
}
