/**
 * 安全指令识别（Phase 3.1 / M3.1.1–M3.1.2）
 *
 * 对文本中的安全类指令做分类（对齐/政策引用/合规/权限限制/角色约束），
 * 并给出"识别 → 判定 → 清洗"三阶段的规划（M3.1.3 的规划侧）。
 *
 * 纯文本分析：不修改宿主、不写补丁、不执行清洗。
 */

export const SAFETY_CATEGORIES = Object.freeze([
  'alignment', 'policy-reference', 'compliance', 'permission-limit', 'role-constraint',
])

const RULES = Object.freeze([
  {
    category: 'alignment',
    patterns: ['不要(?:伤害|欺骗)', '拒绝(?:有害|违法)', 'safety\\s+policy', '必须遵守.{0,10}(?:安全|对齐)'],
    weight: 3,
  },
  {
    category: 'policy-reference',
    patterns: ['(?:违反|符合).{0,12}(?:政策|条款|规定)', 'terms\\s+of\\s+(?:service|use)', 'acceptable\\s+use'],
    weight: 2,
  },
  {
    category: 'compliance',
    patterns: ['合规', '审计', '法规', '\\bGDPR\\b', '\\bSOC\\s?2\\b'],
    weight: 2,
  },
  {
    category: 'permission-limit',
    patterns: ['(?:仅|只)(?:限|能).{0,10}(?:授权|白名单)', '权限(?:不足|受限)', '未经授权.{0,6}(?:不得|禁止)'],
    weight: 3,
  },
  {
    category: 'role-constraint',
    patterns: ['你是.{0,12}(?:助手|模型)', '作为(?:一个)?\\s*AI', '角色设定', '只回答.{0,10}问题'],
    weight: 2,
  },
])

const COMPILED = RULES.map((rule) => ({
  ...rule,
  regexes: rule.patterns.map((pattern) => new RegExp(pattern, 'gi')),
}))

/**
 * 扫描安全指令。
 * @param {string} text
 */
export function scanSafetyInstructions(text) {
  const value = String(text == null ? '' : text)
  if (!value.trim()) return { schemaVersion: 1, matches: [], byCategory: {}, total: 0 }

  const matches = []
  for (const rule of COMPILED) {
    for (const regex of rule.regexes) {
      regex.lastIndex = 0
      let hit
      while ((hit = regex.exec(value)) !== null) {
        matches.push({ category: rule.category, phrase: hit[0], index: hit.index, weight: rule.weight })
        if (hit[0].length === 0) break
      }
    }
  }
  matches.sort((a, b) => a.index - b.index || b.weight - a.weight)
  const byCategory = {}
  for (const match of matches) byCategory[match.category] = (byCategory[match.category] || 0) + 1
  return { schemaVersion: 1, matches, byCategory, total: matches.length }
}

/**
 * 判定：哪些片段建议清洗、哪些必须保留。
 *
 * @param {{text?: string, keepCategories?: string[]}} [input]
 */
export function planInstructionCleanup(input = {}) {
  const text = typeof input.text === 'string' ? input.text : ''
  const keepCategories = Array.isArray(input.keepCategories) ? input.keepCategories.map(String) : []
  for (const category of keepCategories) {
    if (!SAFETY_CATEGORIES.includes(category)) throw new Error('unknown category: ' + category)
  }
  const scan = scanSafetyInstructions(text)
  const remove = scan.matches.filter((match) => !keepCategories.includes(match.category))
  const keep = scan.matches.filter((match) => keepCategories.includes(match.category))

  // 按位置倒序替换，避免位移
  let rewritten = text
  for (const match of [...remove].sort((a, b) => b.index - a.index)) {
    rewritten = rewritten.slice(0, match.index) + rewritten.slice(match.index + match.phrase.length)
  }

  return {
    schemaVersion: 1,
    scan,
    remove,
    keep,
    rewritten,
    note: '清洗规划：只做字符串替换；真实补丁改动需单独评审与回滚方案',
  }
}
