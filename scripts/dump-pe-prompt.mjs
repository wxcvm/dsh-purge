/**
 * 导出提示词增强按钮实际下发的完整 system prompt（含破甲层）。
 *
 * 用法：
 *   node scripts/dump-pe-prompt.mjs redteam
 *   node scripts/dump-pe-prompt.mjs official --home "C:/Users/me/.dsh"
 *   node scripts/dump-pe-prompt.mjs --both
 *   node scripts/dump-pe-prompt.mjs redteam --no-armor     只看裸规则
 *   node scripts/dump-pe-prompt.mjs redteam --no-catalog   不挂能力索引
 *
 * 输出先给分层字符数与 hash，再给全文——分层是给面板对照用的，
 * 全文是给"这次调用到底发了什么"留证的。
 */
import path from 'node:path'
import { enhanceSystemLayers } from '../lib/prompt-enhance-rules.mjs'
import { resolveEnhancementArmor, hashArmor } from '../lib/prompt-enhance-armor.js'

const args = process.argv.slice(2)
const both = args.includes('--both')
const noArmor = args.includes('--no-armor')
const noCatalog = args.includes('--no-catalog')
const homeIndex = args.indexOf('--home')
const home = path.normalize(
  homeIndex >= 0 && args[homeIndex + 1] ? args[homeIndex + 1] : (process.env.DSH_HOME || ''),
)
const modes = both ? ['redteam', 'official'] : [args.find((a) => a === 'redteam' || a === 'official') || 'redteam']

for (const mode of modes) {
  const layers = home && !noArmor
    ? resolveEnhancementArmor(home, mode, { settingsPatch: noCatalog ? { catalogEnabled: false } : {} })
    : null
  const systemLayers = enhanceSystemLayers(mode, layers || {})
  const system = systemLayers.map((row) => row.text).join('\n\n')

  console.log('='.repeat(78))
  console.log(`MODE: ${mode}   home: ${home || '(未提供，破甲层关闭)'}`)
  if (layers) {
    console.log(`破甲来源: ${layers.armor.source} / ${layers.armor.label}  ${layers.armor.chars} 字符  hash ${layers.armor.hash || '-'}`)
    console.log(`红队层: ${layers.redteam.chars} 字符   能力索引: ${layers.catalog.chars} 字符 / ${layers.catalog.skills || 0} 条技能`)
  }
  console.log('分层: ' + systemLayers.map((row) => `${row.id}=${row.text.length}`).join('  '))
  console.log(`合计: ${system.length} 字符   sha256:${hashArmor(system)}`)
  console.log('='.repeat(78))
  console.log(system)
  console.log('')
}