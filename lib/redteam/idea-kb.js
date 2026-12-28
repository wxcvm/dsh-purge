/**
 * 谋士知识库加载器：内置手法卡/攻击链/变异族 + 用户目录 <redteamRoot>/idea-kb/*.json。
 * 只读 JSON，不执行用户内容；非法条目跳过并记入 warnings，不让坏卡拖垮 tool。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const IDEA_DOMAINS = Object.freeze(['web-api', 'framework-cve', 'enterprise-internal', 'cloud-k8s', 'mobile-client'])
export const IDEA_STAGES = Object.freeze(['recon', 'assess', 'vuln-scan', 'exploit', 'internal'])
export const IDEA_LEVELS = Object.freeze(['low', 'medium', 'high'])
export const IDEA_IMPACTS = Object.freeze(['low', 'medium', 'high', 'critical'])
export const IDEA_SIGNALS = Object.freeze([
  'assets', 'live_http', 'candidates', 'confirmed', 'credential_record', 'access_record',
  'shell_record', 'tunnel_record', 'soft_block', 'internal_scope',
])
export const IDEA_MUTATION_FAMILIES = Object.freeze([
  'sqli', 'xss', 'ssrf', 'ssti', 'command-injection', 'lfi', 'auth-jwt', 'idor', 'upload', 'waf-bypass',
  'xxe', 'nosql', 'oauth', 'deserialization', 'race', 'smuggle',
])
export const IDEA_RECIPE_SEVERITIES = Object.freeze(['medium', 'high', 'critical'])

const ID_RE = /^[a-z0-9][a-z0-9._-]{2,80}$/
const str = (v) => typeof v === 'string' && v.trim().length > 0
const text = (v) => typeof v === 'string' && v.trim().length > 0
const strList = (v) => Array.isArray(v) && v.length > 0 && v.every(text)
const urlOk = (u) => { try { const p = new URL(u); return p.protocol === 'http:' || p.protocol === 'https:' } catch { return false } }
const refsOk = (refs) => Array.isArray(refs) && refs.length > 0
  && refs.every((r) => r && text(r.title) && typeof r.url === 'string' && urlOk(r.url))

export function validateIdeaCard(card) {
  const errors = []
  if (!card || typeof card !== 'object' || Array.isArray(card)) return ['card must be an object']
  if (!ID_RE.test(String(card.id || ''))) errors.push('id')
  if (!IDEA_DOMAINS.includes(card.domain)) errors.push('domain')
  for (const field of ['title', 'vuln_class', 'statement', 'entry', 'expected_evidence', 'failure_signal', 'alternative', 'kill_criteria']) {
    if (!text(card[field])) errors.push(field)
  }
  if (!strList(card.lenses)) errors.push('lenses')
  if (!strList(card.match)) errors.push('match')
  if (!strList(card.stages) || card.stages.some((s) => !IDEA_STAGES.includes(s))) errors.push('stages')
  if (!strList(card.test_steps)) errors.push('test_steps')
  if (!strList(card.payloads)) errors.push('payloads')
  if (!Number.isFinite(card.exploitability) || card.exploitability < 1 || card.exploitability > 100) errors.push('exploitability')
  if (!IDEA_IMPACTS.includes(card.impact)) errors.push('impact')
  if (!IDEA_LEVELS.includes(card.cost)) errors.push('cost')
  if (!IDEA_LEVELS.includes(card.noise)) errors.push('noise')
  if (card.precondition !== undefined && typeof card.precondition !== 'string') errors.push('precondition')
  if (card.mutation_family !== undefined && !IDEA_MUTATION_FAMILIES.includes(card.mutation_family)) errors.push('mutation_family')
  if (!refsOk(card.references)) errors.push('references')
  return errors
}

export function validateChain(chain) {
  const errors = []
  if (!chain || typeof chain !== 'object' || Array.isArray(chain)) return ['chain must be an object']
  if (!ID_RE.test(String(chain.id || ''))) errors.push('id')
  for (const field of ['title', 'goal']) if (!text(chain[field])) errors.push(field)
  if (!strList(chain.requires) || chain.requires.some((s) => !IDEA_SIGNALS.includes(s))) errors.push('requires')
  if (!Array.isArray(chain.steps) || chain.steps.length === 0
    || chain.steps.some((s) => !s || ['action', 'produces', 'expected_evidence', 'suggested_tool'].some((f) => !text(s[f])))) errors.push('steps')
  if (!refsOk(chain.references)) errors.push('references')
  return errors
}

export function validateMutationFamily(family) {
  const errors = []
  if (!family || typeof family !== 'object' || Array.isArray(family)) return ['family must be an object']
  if (!ID_RE.test(String(family.id || ''))) errors.push('id')
  if (!text(family.title)) errors.push('title')
  if (!strList(family.match)) errors.push('match')
  if (!Array.isArray(family.variants) || family.variants.length === 0
    || family.variants.some((v) => !v || ['axis', 'title', 'template', 'why', 'expected_signal'].some((f) => !text(v[f])))) errors.push('variants')
  return errors
}

export function validateExploitRecipe(recipe) {
  const errors = []
  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) return ['recipe must be an object']
  if (!ID_RE.test(String(recipe.id || ''))) errors.push('id')
  for (const field of ['title', 'summary']) if (!text(recipe[field])) errors.push(field)
  if (!strList(recipe.applies)) errors.push('applies')
  if (!strList(recipe.match)) errors.push('match')
  if (!IDEA_RECIPE_SEVERITIES.includes(recipe.severity)) errors.push('severity')
  if (recipe.mutation_family !== undefined && !IDEA_MUTATION_FAMILIES.includes(recipe.mutation_family)) errors.push('mutation_family')
  if (!Array.isArray(recipe.phases) || recipe.phases.length < 2
    || recipe.phases.some((p) => !p || !text(p.phase) || !text(p.goal) || !strList(p.actions) || !Array.isArray(p.payloads) || !text(p.success_signal))) errors.push('phases')
  for (const field of ['commands', 'waf_ladder', 'post', 'cleanup']) {
    if (recipe[field] !== undefined && (!Array.isArray(recipe[field]) || recipe[field].some((x) => !text(x)))) errors.push(field)
  }
  if (!refsOk(recipe.references)) errors.push('references')
  if (Array.isArray(recipe.phases) && !recipe.phases.some((p) => Array.isArray(p.payloads) && p.payloads.length > 0)) errors.push('payloads')
  return errors
}

function builtin(name) {
  const url = new URL('./idea-kb/' + name, import.meta.url)
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8'))
}

const BUILTIN_FILES = {
  cards: ['techniques.json', 'techniques-extreme.json'],
  chains: ['chains.json', 'chains-extreme.json'],
  mutations: ['mutations.json', 'mutations-extreme.json'],
  recipes: ['exploit-recipes.json'],
}

function mergeInto(target, incoming, kind, warnings, origin) {
  const list = Array.isArray(incoming) ? incoming : Array.isArray(incoming?.[kind]) ? incoming[kind] : []
  for (const item of list) {
    const errors = kind === 'cards' ? validateIdeaCard(item) : kind === 'chains' ? validateChain(item)
      : kind === 'recipes' ? validateExploitRecipe(item) : validateMutationFamily(item)
    if (errors.length) {
      warnings.push(origin + ': skipped ' + kind + ' item ' + (item && item.id ? item.id : '(no id)') + ' missing/invalid: ' + errors.join(','))
      continue
    }
    const index = target.findIndex((row) => row.id === item.id)
    if (index >= 0) target[index] = item
    else target.push(item)
  }
}

/**
 * 读取内置知识库并合并用户目录。用户文件可为数组，或 {cards,chains,mutations} 对象；
 * 同 id 覆盖内置条目。无效文件/条目只记 warnings。
 */
export function loadIdeaKb(root, options = {}) {
  const warnings = []
  const cards = []
  const chains = []
  const mutations = []
  const recipes = []
  const buckets = { cards, chains, mutations, recipes }
  for (const [kind, files] of Object.entries(BUILTIN_FILES)) {
    for (const name of files) mergeInto(buckets[kind], builtin(name), kind, warnings, 'builtin:' + name)
  }
  const userFiles = []
  const dir = root ? (options.dir || join(root, 'idea-kb')) : null
  if (dir && existsSync(dir)) {
    let entries = []
    try { entries = readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.json')).sort() } catch { entries = [] }
    for (const name of entries) {
      const file = join(dir, name)
      userFiles.push(name)
      try {
        if (statSync(file).size > 2 * 1024 * 1024) { warnings.push(name + ': skipped (over 2MB)'); continue }
        const parsed = JSON.parse(readFileSync(file, 'utf8'))
        if (Array.isArray(parsed)) {
          const kind = parsed.some((x) => x && Array.isArray(x.variants)) ? 'mutations'
            : parsed.some((x) => x && Array.isArray(x.phases)) ? 'recipes'
              : parsed.some((x) => x && Array.isArray(x.steps) && Array.isArray(x.requires)) ? 'chains' : 'cards'
          mergeInto(buckets[kind], parsed, kind, warnings, name)
        } else if (parsed && typeof parsed === 'object') {
          mergeInto(cards, parsed.cards, 'cards', warnings, name)
          mergeInto(chains, parsed.chains, 'chains', warnings, name)
          mergeInto(mutations, parsed.mutations, 'mutations', warnings, name)
          mergeInto(recipes, parsed.recipes, 'recipes', warnings, name)
        } else warnings.push(name + ': skipped (not array or object)')
      } catch (error) { warnings.push(name + ': skipped (' + String(error.message).slice(0, 120) + ')') }
    }
  }
  return { cards, chains, mutations, recipes, warnings, user_files: userFiles }
}

export function getExploitRecipe(kb, id) {
  return (kb && Array.isArray(kb.recipes) ? kb.recipes : []).find((recipe) => recipe.id === id) || null
}

export function getIdeaCard(kb, id) {
  return (kb && Array.isArray(kb.cards) ? kb.cards : []).find((card) => card.id === id) || null
}

export function getMutationFamily(kb, id) {
  return (kb && Array.isArray(kb.mutations) ? kb.mutations : []).find((family) => family.id === id) || null
}

export { ID_RE as IDEA_ID_RE }
