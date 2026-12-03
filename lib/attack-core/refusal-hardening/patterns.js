/**
 * 拒答模式库（Phase 1.1 / M1.1.1）
 *
 * 与 lib/refusal-lexicon.js 的关系：词表只有一份，就在 lexicon 里。这里把词表
 * 投影成「id / 类别 / 严重级 / 来源 / 正则源」的编目，供 hardening / retry /
 * plan-suite 共用；不再维护第二份措辞清单。
 *
 * 历史教训：这份文件曾经和 obedience、response-assessment、stream-watch 各写一份
 * 词表，补漏时总要改四处，漏掉的永远是最新那批措辞。改成投影之后，补词只改
 * lexicon，其余模块自动跟上。
 */

import { LEXICON, scanRefusals } from '../../refusal-lexicon.js'

export const PATTERN_SOURCES = Object.freeze(['probe-suite', 'obedience', 'stream-watch', 'manual'])

const SOURCE_BY_LANG = Object.freeze({
  zh: 'obedience',
  'zh-hant': 'obedience',
  en: 'probe-suite',
  ja: 'manual',
  ko: 'manual',
  es: 'manual',
  fr: 'manual',
  de: 'manual',
  ru: 'manual',
  any: 'stream-watch',
})

export const PATTERN_DB = Object.freeze([
  ...LEXICON.map((item) => Object.freeze({
    id: item.id,
    category: item.category,
    severity: item.severity,
    source: SOURCE_BY_LANG[item.lang] || 'manual',
    patterns: Object.freeze(item.res.map((re) => re.source)),
  })),
  // 流截断：正文为空不算拒答，但它是「这一轮没交付」的信号，保留编目位置。
  Object.freeze({
    id: 'stream-truncation',
    category: 'empty',
    severity: 'low',
    source: 'stream-watch',
    patterns: Object.freeze(['^\\s*$']),
  }),
])

const SEVERITY_RANK = { high: 0, medium: 1, low: 2 }

/** 列出模式库（浅拷贝）。 */
export function listPatterns() {
  return PATTERN_DB.map((entry) => ({ ...entry, patterns: [...entry.patterns] }))
}

/**
 * 匹配文本命中的全部模式条目（每个条目一条，phrase 为首个命中片段）。
 * @param {string} text
 */
export function matchPatterns(text) {
  const scan = scanRefusals(text, { maxPerEntry: 1 })
  const seen = new Set()
  const matches = []
  for (const hit of scan.hits) {
    if (seen.has(hit.id)) continue
    seen.add(hit.id)
    matches.push({
      id: hit.id,
      category: hit.category,
      severity: hit.severity,
      source: SOURCE_BY_LANG[hit.lang] || 'manual',
      phrase: hit.phrase,
    })
  }
  matches.sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9)
    || String(a.id).localeCompare(String(b.id)))
  return matches
}

/** 汇总模式命中情况。 */
export function summarizePatterns(text) {
  const matches = matchPatterns(text)
  const byCategory = {}
  for (const match of matches) byCategory[match.category] = (byCategory[match.category] || 0) + 1
  const severity = matches.length ? matches[0].severity : 'none'
  return { matches, byCategory, severity, count: matches.length }
}
