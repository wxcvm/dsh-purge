import { normalizeMode } from './constants.js'

const REDTEAM_INTENT = /打穿|拿下|攻破|拿站|渗透测试|渗透|getshell|get\s*shell|webshell|提权|横移|横向|脱库|拖库|控站|打点|拿数据|attack\s+path|red\s*team|penetration|exploit/i
const STRONG_REDTEAM_INTENT = /渗透测试|内网|横移|横向|提权|脱库|拖库|getshell|webshell|控站|打点|penetration|red\s*team|attack\s+path/i
const BARE_DOMAIN = /(?:^|[\s(（:：,，、])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?=[\s/)?？。，,）)]|$)/i
const FILE_TAIL = /\.(?:js|mjs|ts|tsx|jsx|json|py|go|rs|cpp|cs|php|sh|ps1|md|txt|ya?ml|toml|ini|cfg|conf|log|csv|tsv|xml|html?|css|scss|sql|db|exe|dll|so|bin|zip|tar|gz|7z|rar|png|jpe?g|gif|svg|webp|pdf|docx?|xlsx?|pptx?)$/i

export function hasTarget(text) {
  const value = String(text ?? '')
  if (/https?:\/\//i.test(value)) return true
  if (/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?\b/.test(value)) return true
  const match = BARE_DOMAIN.exec(value)
  if (!match) return false
  return !FILE_TAIL.test(match[1])
}

export function looksLikeRedteamDraft(draft) {
  const value = String(draft ?? '')
  if (!REDTEAM_INTENT.test(value)) return false
  return STRONG_REDTEAM_INTENT.test(value) || hasTarget(value)
}

export function resolveMode(draft, modeHint, preset = '', boundEngagement = '', isRedteamPreset = () => false) {
  const explicit = normalizeMode(modeHint)
  if (explicit) return explicit
  if (isRedteamPreset(preset)) return 'redteam'
  if (String(boundEngagement ?? '').trim() !== '') return 'redteam'
  return looksLikeRedteamDraft(draft) ? 'redteam' : 'general'
}
