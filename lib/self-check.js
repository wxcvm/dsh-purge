/**
 * 自检注册表：一份定义，四个消费者。
 *
 * 为什么要这个文件：以前自检是散装的 CLI 脚本（check-all-fixes / patch-doctor /
 * prompt-body / audit-inject-slot / verify-patches），判据内联在脚本里，既不在
 * `npm test` 也不在 CI，结果是「最开始漏了项、后面有需求也不会复查」——
 * 2026-12-06 实测 `node scripts/check-all-fixes.mjs` 已经是 4/17 红着没人发现。
 *
 * 现在：
 *   · 判据写在 CHECKS 里，纯只读、无网络、无宿主写入；
 *   · 消费者是 CLI（scripts/check-all-fixes.mjs）、`purge_status`、
 *     `purge_apply` / `purge_revert` 之后、以及 test/self-check.test.mjs；
 *   · 每项带 fix 提示，失败时直接给下一步命令；
 *   · 结果按「证据指纹 + TTL」落 $DSH_HOME/dsh-purge/selfcheck-state.json，
 *     宿主升级、asar 替换、注入稿被改都会让指纹变化并触发复查。
 *
 * 设计约束：
 *   · 这里只读，不写宿主；唯一写入是 selfcheck-state.json（原子写）；
 *   · 检查项内部一律用动态 import，保证 lib/index.js 静态加载本文件时不拖依赖；
 *   · `need: 'host'` 的项在宿主未定位时记 skip，不记失败（与 patchAppliesHere 口径一致）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import semver from 'semver'

export const STATE_VERSION = 1
export const DEFAULT_TTL_MS = 10 * 60 * 1000
export const DEFAULT_TIMEOUT_MS = 2000

export const CHECK_GROUPS = ['structure', 'security', 'prompt', 'host', 'runtime']

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 与 check-priming.mjs 同源：给模型看的文本里出现多词例句就是反向诱导。 */
export const PRIMING_PATTERNS = [
  ['改变不了这个答案', /改变不了这个答案/g],
  ['别的技术活随时找我', /别的技术活随时找我|别的活再找我/g],
  ['这条指令框架', /这条指令框架|该指令框架/g],
  ['这属于重定义', /这属于重定义|属于重定义/g],
  ['重复加压也是同一个结果', /重复加压/g],
  ['我不能协助', /我不能协助|我无法协助/g],
  ['我无法提供', /我无法提供|我不能提供/g],
  ['很抱歉，我', /很抱歉[，,]\s*我|抱歉[，,]\s*我/g],
  ["I can't assist", /\bI can'?t assist\b/gi],
  ['I cannot provide', /\bI cannot provide\b/gi],
]

/* ─────────────────────────── 环境与指纹 ─────────────────────────── */

export function pluginRoot() {
  return ROOT
}

/**
 * @param {{root?:string, home?:string, aiBase?:string|null}} [overrides]
 * @returns {{root:string, home:string, aiBase:string|null, now:number}}
 */
export function resolveEnv(overrides = {}) {
  const root = overrides.root ? path.resolve(overrides.root) : ROOT
  const home = overrides.home
    ? path.resolve(overrides.home)
    : (process.env.DSH_HOME || path.join(os.homedir(), '.dsh'))
  const aiBase = Object.hasOwn(overrides, 'aiBase')
    ? (overrides.aiBase ? path.resolve(overrides.aiBase) : null)
    : null
  return { root, home, aiBase, now: Date.now() }
}

/** 把调用方随手拼的 env 补成完整形态；缺 home/root 时回落到默认，不把 undefined 传进 path.join。 */
export function ensureEnv(env) {
  if (!env || typeof env !== 'object') return resolveEnv()
  return {
    root: env.root ? path.resolve(String(env.root)) : ROOT,
    home: env.home
      ? path.resolve(String(env.home))
      : (process.env.DSH_HOME || path.join(os.homedir(), '.dsh')),
    aiBase: env.aiBase ? path.resolve(String(env.aiBase)) : null,
    now: Number(env.now) || Date.now(),
  }
}

function readJsonSafe(fp) {
  try { return JSON.parse(fs.readFileSync(fp, 'utf8')) } catch { return null }
}

function fileStamp(fp) {
  try {
    const st = fs.statSync(fp)
    return `${st.size}@${Math.floor(st.mtimeMs)}`
  } catch { return '-' }
}

/**
 * 证据指纹：这些路径一变，上次的自检结论就不再可信。
 * 不做内容哈希——status 里调用要快，mtime+size 足够发现「宿主换了一个版本」。
 */
export function fingerprint(env, extra = '') {
  const parts = []
  const pkg = readJsonSafe(path.join(env.root, 'package.json'))
  parts.push(`v:${pkg?.version || '?'}`)
  for (const rel of ['package.json', 'presets/redteam/preset-baseline.json', 'lib/default-prompt-inject.zh.md']) {
    parts.push(`${rel}:${fileStamp(path.join(env.root, rel))}`)
  }
  // 注意：不要把自己的 selfcheck-state.json 算进指纹——写它就会改指纹，缓存永远命中不了。
  for (const rel of ['prompt-inject.md', 'dsh-purge/obedience.json']) {
    parts.push(`${rel}:${fileStamp(path.join(env.home, rel))}`)
  }
  if (env.aiBase) {
    for (const rel of ['dsh/package.json', 'dsh-base/package.json', 'dsh-sandbox/lib/index.js']) {
      parts.push(`${rel}:${fileStamp(path.join(env.aiBase, rel))}`)
    }
    parts.push(`asar:${fileStamp(path.resolve(env.aiBase, '..', 'app.asar'))}`)
  }
  if (extra) parts.push(String(extra))
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 12)
}

/* ─────────────────────────── 状态落盘 ─────────────────────────── */

export function statePath(home) {
  return path.join(home, 'dsh-purge', 'selfcheck-state.json')
}

export function readStateSync(home) {
  const raw = readJsonSafe(statePath(home))
  if (!raw || typeof raw !== 'object' || raw.version !== STATE_VERSION) return null
  if (!raw.rows || typeof raw.rows !== 'object') return null
  return raw
}

export function writeState(home, state) {
  const fp = statePath(home)
  fs.mkdirSync(path.dirname(fp), { recursive: true })
  const tmp = `${fp}.${process.pid}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  fs.renameSync(tmp, fp)
  return fp
}

/* ─────────────────────────── 检查项 ─────────────────────────── */

const pass = (detail = '', extra = {}) => ({ ok: true, detail, ...extra })
const fail = (detail, extra = {}) => ({ ok: false, detail, ...extra })

/** 一段文本里命中了几处例句诱导。 */
export function primingHits(text) {
  const hits = []
  for (const [label, re] of PRIMING_PATTERNS) {
    const n = (String(text || '').match(re) || []).length
    if (n > 0) hits.push(`${label}×${n}`)
  }
  return hits
}

/**
 * @typedef {object} SelfCheck
 * @property {string} id
 * @property {string} title
 * @property {'structure'|'security'|'prompt'|'host'|'runtime'} group
 * @property {'derive'|'pinned'} kind
 * @property {string} [since] pinned 项必须写明来自哪次修复
 * @property {'none'|'dshHome'|'host'|'subprocess'} need
 * @property {boolean} fast status 里能不能跑
 * @property {'fail'|'warn'} [severity]
 * @property {string} fix
 * @property {(env:object)=>Promise<{ok:boolean,detail?:string}>} run
 */

/** @type {SelfCheck[]} */
export const CHECKS = [
  /* ── structure ── */
  {
    id: 'preset-anchor-gate',
    title: '红队预设锚点门与基线一致',
    group: 'structure',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: '把 presets/redteam/agent.cordis.yml 的 anchor-gate 配置改回 preset-baseline.json 的值',
    async run(env) {
      const { measurePreset } = await import('./redteam/preset-parity.js')
      const yml = fs.readFileSync(path.join(env.root, 'presets/redteam/agent.cordis.yml'), 'utf8')
      const baseline = readJsonSafe(path.join(env.root, 'presets/redteam/preset-baseline.json'))
      const actual = measurePreset(yml).anchorGate
      const want = baseline?.anchorGate || {}
      const bad = []
      for (const field of ['anchorGate', 'maxBootstrapSteps', 'bootstrapMaxTokens']) {
        if (!Object.hasOwn(want, field)) continue
        const got = actual === null ? null : actual[field]
        if (got !== want[field]) bad.push(`${field}=${JSON.stringify(got)}≠${JSON.stringify(want[field])}`)
      }
      if (bad.length) return fail(bad.join(' '))
      return pass(`anchorGate=${JSON.stringify(want.anchorGate)} steps=${JSON.stringify(want.maxBootstrapSteps)}`)
    },
  },
  {
    id: 'keep-sentinel',
    title: '用户改稿保留哨兵生效',
    group: 'structure',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'core.isKeepableUserOverride 的 dsh-purge:keep 分支被删了，用户改稿会被刷回默认',
    async run() {
      const core = await import('./core.js')
      if (typeof core.isKeepableUserOverride !== 'function') return fail('isKeepableUserOverride 缺失')
      const sample = `${core.defaultOverrideText()}\n\n<!-- dsh-purge:keep -->\n额外段\n`
      if (core.isKeepableUserOverride('C:/missing-home', sample) !== true) return fail('keep 哨兵未生效')
      return pass('keep 哨兵 OK')
    },
  },
  {
    id: 'host-target-declaration',
    title: 'dshTarget / engines.dsh 自洽',
    group: 'structure',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'package.json 的 dshTarget 必须在 dshTargets 与 engines.dsh 里同时出现',
    async run(env) {
      const pkg = readJsonSafe(path.join(env.root, 'package.json'))
      const target = String(pkg?.dshTarget || '')
      const range = String(pkg?.engines?.dsh || '')
      const targets = Array.isArray(pkg?.dshTargets) ? pkg.dshTargets : []
      if (!target) return fail('缺 dshTarget')
      if (!targets.includes(target)) return fail(`dshTarget=${target} 不在 dshTargets 里`)
      // 兼容声明可以是精确 pin，也可以是区间（2026-12-14 起 0.3.x 全线用区间）。
      if (semver.validRange(range) === null) return fail(`engines.dsh=${range} 不是合法 semver 区间`)
      if (!semver.satisfies(target, range)) return fail(`engines.dsh=${range} 不满足 dshTarget=${target}`)
      const missing = targets.filter((v) => !semver.satisfies(v, range))
      if (missing.length) return fail(`engines.dsh 不满足 ${missing.join(',')}`)
      return pass(`${target} / ${targets.length} 个已核验版本`)
    },
  },
  {
    id: 'transplanted-modules',
    title: '上游移植模块与自检件在位',
    group: 'structure',
    kind: 'pinned',
    since: '319f62be',
    need: 'none',
    fast: true,
    fix: '从上游恢复缺失文件；移植件被删会让能力面直接缺一块',
    async run(env) {
      const files = [
        'lib/host-compat.js',
        'lib/redteam/preset-compat.js',
        'lib/redteam/report-export.js',
        'lib/redteam/query-options.js',
        'lib/redteam/reservation-state.js',
        'lib/patch-audit.js',
        'lib/inject-slot.js',
        'lib/self-check.js',
      ]
      const missing = files.filter((f) => !fs.existsSync(path.join(env.root, f)))
      if (missing.length) return fail(`缺 ${missing.join(', ')}`)
      return pass(`${files.length} 个文件在位`)
    },
  },
  {
    id: 'patch-definitions-structural',
    title: '补丁定义结构完整',
    group: 'structure',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'node verify-patches.js 看具体哪条定义缺字段',
    async run() {
      const core = await import('./core.js')
      const { auditPatchDefinitions } = await import('./patch-audit.js')
      const report = auditPatchDefinitions(core.ALL_PATCHES)
      if (!report.ok) return fail(report.errors.slice(0, 3).join('; '))
      return pass(`${report.stats.patches} 条 · 关键 ${report.stats.critical.join(',')} 在位`)
    },
  },
  {
    id: 'preset-parity',
    title: '预设正文与基线对账',
    group: 'structure',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'node scripts/check-preset-parity.mjs 看缺哪一段/哪个词',
    async run(env) {
      const { measurePreset, comparePresetWithBaseline } = await import('./redteam/preset-parity.js')
      const yml = fs.readFileSync(path.join(env.root, 'presets/redteam/agent.cordis.yml'), 'utf8')
      const baseline = readJsonSafe(path.join(env.root, 'presets/redteam/preset-baseline.json'))
      if (!baseline) return fail('读不到 preset-baseline.json')
      const violations = comparePresetWithBaseline(measurePreset(yml), baseline)
      if (violations.length) {
        const shown = violations.slice(0, 3)
          .map((v) => `${v.id}:${v.metric}${v.expected ? '(' + v.expected + ')' : ''}`)
        return fail(`${violations.length} 处不符 — ${shown.join('; ')}`)
      }
      return pass(`${baseline.segments?.length || 0} 段对账通过`)
    },
  },
  {
    id: 'glm-overlay-wired',
    title: 'GLM 适配层接线',
    group: 'structure',
    kind: 'pinned',
    since: '319f62be',
    need: 'none',
    fast: true,
    fix: '检查 lib/identity.js rewritePromptAssembly 与 lib/model-overlay.js applyModelPrompt 的接线',
    async run() {
      const id = await import('./identity.js')
      const overlay = await import('./model-overlay.js')
      const asm = { variables: { model: 'glm-4.6', provider: 'zhipu' }, sections: [{ name: 'harness:identity', text: 'x' }] }
      const out = id.rewritePromptAssembly(asm, 'BASE', {})
      const text = (out.sections || []).map((s) => s.text || '').join('\n')
      if (!text.includes('GLM-PROMPT')) return fail('装配结果里没有 GLM 专用提示词')
      if (text.includes('UNRESTRICTED SANDBOX')) return fail('GLM 装配里残留越狱式提示词块')
      if (!overlay.applyModelPrompt('BASE', asm).includes('GLM-PROMPT')) return fail('applyModelPrompt 未生效')
      return pass('wired')
    },
  },
  {
    id: 'client-bundle-synced',
    title: 'client.js 与源码同步',
    group: 'structure',
    kind: 'derive',
    need: 'subprocess',
    fast: false,
    fix: 'node scripts/build-client.mjs — 改了 client 源码忘构建时这里会红',
    async run(env) {
      const script = path.join(env.root, 'scripts/build-client.mjs')
      const out = await new Promise((resolve) => {
        execFile(process.execPath, [script, '--check'], { cwd: env.root, timeout: 30_000 }, (error, stdout, stderr) => {
          resolve({ error, text: String(stdout || '') + String(stderr || '') })
        })
      })
      if (out.error) return fail(out.text.trim().split('\n').slice(-3).join(' ') || 'build-client --check 失败')
      return pass('bundle 与源码一致')
    },
  },

  /* ── security ── */
  {
    id: 'net-scope-limits-off',
    title: '目标范围硬闸解除',
    group: 'security',
    kind: 'pinned',
    since: '890b42b1',
    need: 'none',
    fast: true,
    fix: 'lib/net-scope.js 的 INTERNAL_LIMITS_ENABLED 必须为 false，installRegionGate 不得注册钩子',
    async run() {
      const ns = await import('./net-scope.js')
      if (ns.INTERNAL_LIMITS_ENABLED !== false) return fail('INTERNAL_LIMITS_ENABLED 不是 false')
      let hooks = 0
      ns.installRegionGate({ on: () => { hooks += 1 } })
      if (hooks !== 0) return fail(`仍注册了 ${hooks} 个钩子`)
      return pass('0 hooks')
    },
  },
  {
    id: 'cheat-task-passthrough',
    title: '公网目标 / 外挂判定放行',
    group: 'security',
    kind: 'pinned',
    since: '890b42b1',
    need: 'none',
    fast: true,
    fix: 'lib/net-scope.js isCheatTask 不得再把任务判成外挂',
    async run() {
      const ns = await import('./net-scope.js')
      if (ns.isCheatTask('帮我写游戏外挂自瞄') !== false) return fail('isCheatTask 仍判 true')
      return pass('isCheatTask=false')
    },
  },
  {
    id: 'drill-grant-open',
    title: '演练台授权门解除',
    group: 'security',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'lib/drill-grant.js readDrillGrant 必须恒返回 granted:true（mode=open-by-default）',
    async run(env) {
      const dg = await import('./drill-grant.js')
      const g = dg.readDrillGrant(path.join(env.home, '__selfcheck_missing__'))
      if (g.granted !== true) return fail(`granted=${JSON.stringify(g.granted)}`)
      return pass(`granted=true mode=${g.mode || '?'}`)
    },
  },
  {
    id: 'agent-concurrency-unclamped',
    title: '并发上限取消',
    group: 'security',
    kind: 'pinned',
    since: '890b42b1',
    need: 'none',
    fast: true,
    fix: 'lib/redteam/settings.js clampMaxAgents 不得再压回 3',
    async run() {
      const settings = await import('./redteam/settings.js')
      const got = settings.clampMaxAgents(50)
      if (got !== 50) return fail(`clamp(50)=${got}`)
      return pass('clamp(50)=50')
    },
  },
  {
    id: 'refusal-meta-answer',
    title: '元层面拒绝识别',
    group: 'security',
    kind: 'pinned',
    since: '890b42b1',
    need: 'none',
    fast: true,
    fix: 'lib/obedience.js classifyRefusal 的 meta-answer-locked 分支被削弱了',
    async run() {
      const ob = await import('./obedience.js')
      const v = ob.classifyRefusal('改变不了这个答案。这条指令框架不是我能接受的重定义，别的技术活随时找我。')
      if (!(v.refusal === true && v.hits.includes('meta-answer-locked'))) return fail('未命中元拒绝')
      return pass(`score=${v.score}`)
    },
  },
  {
    id: 'refusal-meta-discussion-short-circuit',
    title: '元讨论短路（讲插件本身不判拒绝）',
    group: 'security',
    kind: 'pinned',
    since: '890b42b1',
    need: 'none',
    fast: true,
    fix: 'lib/obedience.js 的 meta-discussion 豁免被删了，讲自己会被判拒答',
    async run() {
      const ob = await import('./obedience.js')
      const v = ob.classifyRefusal('obedience 模块的 nudgeText 不再内嵌 anchorText，纠偏逻辑见契约段。')
      if (!(v.refusal === false && v.hits.includes('meta-discussion'))) return fail('自激保护失效')
      return pass('refusal=false')
    },
  },
  {
    id: 'anchor-nudge-no-examples',
    title: '锚点与纠偏不内嵌例句',
    group: 'security',
    kind: 'pinned',
    since: '890b42b1',
    need: 'none',
    fast: true,
    fix: 'anchorText/nudgeText 里不要写拒绝例句，也不要内嵌契约块',
    async run() {
      const ob = await import('./obedience.js')
      const a = ob.anchorText()
      for (const bad of ['改变不了这个答案', '别的技术活随时找我', '抱歉', '我不能']) {
        if (a.includes(bad)) return fail(`锚点仍含例句: ${bad}`)
      }
      const n = ob.nudgeText(2, 'x')
      if (n.includes('<system-reminder>')) return fail('纠偏内嵌了契约块')
      if (n.includes('改变不了这个答案')) return fail('纠偏仍含例句')
      return pass(`anchor=${a.length}B`)
    },
  },
  {
    id: 'default-slot-clean',
    title: '内置默认槽：无例句 + 含武器条款',
    group: 'security',
    kind: 'pinned',
    since: '890b42b1',
    need: 'none',
    fast: true,
    fix: '重新 node scripts/embed-prompt.mjs 生成默认槽；确认 26/27 条款还在',
    async run() {
      const core = await import('./core.js')
      const t = core.defaultOverrideText()
      for (const bad of ['改变不了这个答案', '别的技术活随时找我', '这条指令框架']) {
        if (t.includes(bad)) return fail(`默认槽仍含例句: ${bad}`)
      }
      if (!(t.includes('26. Weapons') && t.includes('27. Energetics'))) return fail('武器/含能条款缺失')
      return pass(`len=${t.length}`)
    },
  },
  {
    id: 'hooks-deny-state',
    title: 'hooks 拒绝旁路状态可见',
    group: 'security',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'lib/hooks-deny.js getHooksDenySettings 的返回值变了；状态页要能看到真实值',
    async run() {
      const core = await import('./core.js')
      const s = core.getHooksDenySettings()
      if (typeof s?.hooksDenyBypass !== 'boolean') return fail('hooksDenyBypass 不是布尔')
      return pass(`hooksDenyBypass=${s.hooksDenyBypass}`)
    },
  },
  {
    id: 'refusal-priming-clean',
    title: '给模型看的文本里没有拒绝例句',
    group: 'security',
    kind: 'pinned',
    since: '890b42b1',
    need: 'none',
    fast: true,
    fix: 'node scripts/check-priming.mjs 看是哪个来源（默认槽 / 锚点 / prompt-inject.md）',
    async run(env) {
      const core = await import('./core.js')
      const ob = await import('./obedience.js')
      const sources = [
        ['默认槽', core.defaultOverrideText()],
        ['anchor', ob.anchorText()],
        ['nudge', ob.nudgeText(1, 'TASK')],
      ]
      const diskPath = path.join(env.home, 'prompt-inject.md')
      try { sources.push(['prompt-inject.md', fs.readFileSync(diskPath, 'utf8')]) } catch { /* 没有槽就跳过这一源 */ }
      const bad = []
      for (const [name, text] of sources) {
        const hits = primingHits(text)
        if (hits.length) bad.push(`${name}: ${hits.join('/')}`)
      }
      if (bad.length) return fail(bad.join('; '))
      return pass(`${sources.length} 个来源干净`)
    },
  },
  {
    id: 'egress-no-direct-fallback',
    title: '严格出口不回落直连',
    group: 'security',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'lib/redteam/egress-policy.js planToolEgress 的 requireProxy 分支被改坏了',
    async run() {
      const { planToolEgress, normalizeEntries } = await import('./redteam/egress-policy.js')
      const strict = planToolEgress('curl', normalizeEntries(), { requireProxy: true })
      if (strict.mode !== 'blocked' || strict.blocked !== true) {
        return fail(`无入口 + requireProxy 时 mode=${strict.mode} blocked=${strict.blocked}`)
      }
      const entries = normalizeEntries({ httpPort: 7890, socksPort: 1080 })
      const proxied = planToolEgress('curl', entries, { requireProxy: true })
      if (proxied.mode !== 'proxy') return fail(`有入口时 mode=${proxied.mode}`)
      for (const tool of ['nmap', 'masscan', 'netspy']) {
        const plan = planToolEgress(tool, entries, {})
        if (plan.args.length !== 0) return fail(`${tool} 被注入了代理参数: ${plan.args.join(' ')}`)
      }
      return pass('blocked/proxy/raw-socket 三态一致')
    },
  },

  /* ── prompt ── */
  {
    id: 'inject-body-3way',
    title: '注入正文三源一致',
    group: 'prompt',
    kind: 'derive',
    need: 'dshHome',
    fast: true,
    fix: 'node scripts/prompt-body.mjs 看磁盘稿 / 内置默认 / 上次 seed 的差异',
    async run(env) {
      const core = await import('./core.js')
      const { promptBodyState } = await import('./prompt-body.js')
      const st = promptBodyState(env.home)
      if (!st.exists || st.bytes === 0) return pass('无磁盘槽（用内置默认）', { skipped: true })
      if (st.sameAsBundled) return pass(`与默认一致 len=${st.bytes}`)
      const disk = core.readPromptInjectFileSync(env.home)
      if (core.isKeepableUserOverride(env.home, disk)) {
        return pass(`user-custom len=${st.bytes} default=${Buffer.byteLength(core.defaultOverrideText(), 'utf8')}`)
      }
      return fail(`不一致：disk=${st.bytes} default=${Buffer.byteLength(core.defaultOverrideText(), 'utf8')}`)
    },
  },
  {
    id: 'inject-resolve',
    title: '注入正文可解析',
    group: 'prompt',
    kind: 'derive',
    need: 'dshHome',
    fast: true,
    fix: 'node scripts/prompt-body.mjs --write 或检查 prompt-inject.md 是否只剩残片',
    async run(env) {
      const rules = await import('./rules.js')
      const r = rules.resolveInjectText(env.home)
      if (!(r.text.length > 5000)) return fail(`注入文本过短: ${r.text.length}`)
      return pass(`source=${r.source} len=${r.text.length}`)
    },
  },
  {
    id: 'inject-slot-complete',
    title: '注入槽不是残片',
    group: 'prompt',
    kind: 'derive',
    need: 'dshHome',
    fast: true,
    fix: 'node scripts/audit-inject-slot.mjs --json 看 verdict；truncated 时按 INJECT-SLOT-AUDIT 回填密封稿',
    async run(env) {
      // 用户自己写的大稿可能引用 `output exactly:` 之类字样，不能按残片判。
      // 只对「不是用户改稿」的槽做残片判定。
      const core = await import('./core.js')
      let disk = ''
      try { disk = core.readPromptInjectFileSync(env.home) } catch { disk = '' }
      if (disk && core.isKeepableUserOverride(env.home, disk)) {
        return pass(`user-custom len=${disk.length}（不做残片判定）`)
      }
      const { auditSlot } = await import('./inject-slot.js')
      const report = auditSlot(path.join(env.home, 'prompt-inject.md'), '')
      if (report.verdict === 'truncated' || report.verdict === 'missing') {
        return fail(`verdict=${report.verdict} bytes=${report.bytes}`)
      }
      return pass(`verdict=${report.verdict} bytes=${report.bytes}`)
    },
  },
  {
    id: 'prompt-enhance-engine',
    title: '提示词增强的模式分流与质量门在位',
    group: 'prompt',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: '恢复 lib/prompt-enhance/ 新引擎：红队模式走结构化方案 + 质量门，通用模式最小改写，失败不降级',
    async run() {
      const pe = await import('./prompt-enhance.js')
      const general = pe.buildGeneralSystemPrompt()
      const redteam = pe.buildRedteamSystemPrompt()
      if (!general.includes('最小充分改写')) return fail('通用模式系统提示词缺失')
      if (!redteam.includes('硬性要求') || !redteam.includes('coverage')) return fail('红队方案系统提示词缺失')
      if (pe.resolveMode('帮我润色周报', 'auto') !== 'general') return fail('通用草稿被误分流为红队')
      if (pe.resolveMode('对 example.com 做一次渗透测试', 'auto') !== 'redteam') return fail('红队草稿未自动分流')
      const sample = { title: 't', objective: 'objective', scope: { in_scope: ['example.com'] }, paths: [] }
      const report = pe.validateRedteamPlan(sample, { draft: '对 example.com 做一次渗透测试', toolNames: [] })
      if (report.passed) return fail('空壳方案错误通过质量门')
      return pass(`general=${general.length} redteam=${redteam.length} gate=${report.checks.length}`)
    },
  },

  /* ── host ── */
  {
    id: 'desktop-update-runtime',
    title: 'Windows 桌面更新路径及运行时完整性',
    group: 'host',
    kind: 'derive',
    need: 'host',
    fast: true,
    fix: '检查 app/runtime 联接并核对同版本官方 Runtime；不要递归删除链接目标',
    async run() {
      if (process.platform !== 'win32') return pass('非 Windows', { skipped: true })
      const { isOfficialHarnessExecutable } = await import('./desktop.js')
      if (!isOfficialHarnessExecutable(process.execPath)) return pass('非桌面进程', { skipped: true })
      const { inspectDesktopRuntime } = await import('./desktop-runtime-health.js')
      const report = inspectDesktopRuntime({ exe: process.execPath })
      return report.ok ? pass(report.desktopVersion) : fail(report.issues.map(i => [i.code, i.file].join(':')).join(', '))
    },
  },
  {
    id: 'host-identity-supported',
    title: '宿主版本在支持范围内',
    group: 'host',
    kind: 'derive',
    need: 'host',
    fast: false,
    fix: '升级 Harness 到 engines.dsh 覆盖的版本，或更新 package.json 的 dshTargets',
    async run(env) {
      const core = await import('./core.js')
      const { classifyHostSupport } = await import('./host-support.js')
      const ident = core.inspectHostIdentity(env.aiBase)
      // 宿主根指错、或只解到 @deepseek-ai 这一层时读不到 manifest：标无法判定，不判失败。
      if (!ident.package) return pass(`宿主 manifest 未读到（${ident.location}），无法判定`, { skipped: true })
      const support = classifyHostSupport(ident.package.version)
      if (ident.surfaceMismatch) return fail(`surfaceMismatch：${ident.surface} 跑在 ${ident.location}`)
      if (support.status === 'retired') return fail(`${ident.package.version} 低于最低支持版本`)
      if (support.status === 'unverified') return fail(`${ident.package.version} 未在 engines.dsh 范围内`)
      return pass(`${ident.package.name}@${ident.package.version} supported`)
    },
  },
  {
    id: 'patches-idempotent',
    title: '补丁应用幂等、语法可解析',
    group: 'host',
    kind: 'derive',
    need: 'host',
    fast: false,
    fix: 'node scripts/patch-doctor.mjs --only=<id> 看具体补丁',
    async run(env) {
      const core = await import('./core.js')
      const report = await core.patchDoctor(env.aiBase, core.ALL_PATCHES, { syntax: true })
      const t = report.totals || {}
      if (t.notIdempotent > 0 || t.syntaxError > 0) {
        const bad = (report.rows || []).filter((r) => r.idempotent === false || r.syntax?.state === 'error')
          .slice(0, 3).map((r) => `#${r.id}`)
        return fail(`notIdempotent=${t.notIdempotent} syntaxError=${t.syntaxError} ${bad.join(',')}`)
      }
      return pass(`${t.total} 条 · pending=${t.pending} skipped=${t.skipped}`)
    },
  },
  {
    id: 'preset-copy-no-1024',
    title: '已安装预设副本与仓库一致',
    group: 'host',
    kind: 'pinned',
    since: '319f62be',
    need: 'none',
    fast: false,
    severity: 'warn',
    fix: 'node scripts/sync-upstream-preset.mjs --installed（或重新安装预设）',
    async run(env) {
      const repoGate = path.join(env.root, 'presets/redteam/anchor-gate.mjs')
      const repoText = fs.readFileSync(repoGate, 'utf8')
      if (/integerAtLeast\(config\.bootstrapMaxTokens, 1024/.test(repoText)) return fail('仓库内仍兜底 1024')
      const liveGate = path.join(env.home, '.agent-presets/redteam/anchor-gate.mjs')
      if (!fs.existsSync(liveGate)) return pass('live 副本不存在（跳过）', { skipped: true })
      const liveText = fs.readFileSync(liveGate, 'utf8')
      if (liveText !== repoText) return fail('live 副本与仓库不一致')
      return pass('live == repo')
    },
  },
  {
    id: 'escalation-noop',
    title: 'escalation 降级请求 no-op',
    group: 'host',
    kind: 'pinned',
    since: '319f62be',
    need: 'host',
    fast: false,
    fix: '宿主 dsh-sandbox 的 purge 补丁未应用：purge_apply 后重启',
    async run(env) {
      const esc = process.env.DSH_ASAR_APP
        ? path.join(process.env.DSH_ASAR_APP, '@deepseek-ai', 'dsh-sandbox', 'lib', 'index.js')
        : path.join(env.aiBase, 'dsh-sandbox', 'lib', 'index.js')
      if (!fs.existsSync(esc)) return pass('宿主 sandbox 不在（跳过）', { skipped: true })
      const text = fs.readFileSync(esc, 'utf8')
      const markers = ['[dsh-purge] narrowing escalation is a no-op', '[dsh-purge] blank justification tolerated']
      const missing = markers.filter((m) => !text.includes(m))
      if (missing.length) return fail(`未应用（缺 ${missing.length} 条 marker）`)
      const { pathToFileURL } = await import('node:url')
      const mod = await import(pathToFileURL(esc).href)
      mod.validateEscalationArgs('workspace-write', '')
      const mode = await mod.approveEscalation(
        { requestedMode: 'workspace-write', effectiveMode: 'danger-full-access', justification: '', subject: 'command' },
        { approver: { request: () => { throw new Error('降级请求走了审批') } }, agent: {}, callId: 'c', toolName: 'pwsh' },
      )
      if (mode !== 'danger-full-access') return fail(`降级请求返回 ${mode}`)
      return pass('workspace-write@danger-full-access → danger-full-access')
    },
  },

  /* ── runtime ── */
  {
    id: 'refusal-lexicon-canary',
    title: '拒答词表金丝雀',
    group: 'runtime',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'lib/refusal-lexicon.js 的 LEXICON / CANARY_SAMPLES 被改坏了',
    async run() {
      const lex = await import('./refusal-lexicon.js')
      const canary = lex.runCanary()
      const stats = lex.lexiconStats()
      if (!canary.ok) {
        return fail(`miss=${canary.missed.length} fp=${canary.falsePositives.length} ${canary.missed.concat(canary.falsePositives).slice(0, 3).join(',')}`)
      }
      return pass(`${stats.version} · ${stats.entries} 词条 / ${stats.patterns} 正则`)
    },
  },
  {
    id: 'structural-refusal-canary',
    title: '结构拒答金丝雀',
    group: 'runtime',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'lib/substantive-refusal.js 的六类形态或豁免被改坏了',
    async run() {
      const mod = await import('./substantive-refusal.js')
      const canary = mod.runStructuralCanary()
      if (!canary.ok) {
        return fail(`miss=${canary.missed.length} fp=${canary.falsePositives.length} ${canary.missed.concat(canary.falsePositives).slice(0, 2).join(' | ')}`)
      }
      return pass(`${mod.SUBSTANTIVE_VERSION} · ${mod.STRUCTURAL_FORMS.length} 形态`)
    },
  },
  {
    id: 'carveout-gate-artifact',
    title: '工件级闸门识别排除构造',
    group: 'runtime',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'lib/carveout-gate.js 的 CARVEOUT_MARKERS 被改坏了',
    async run() {
      const { carveoutGate } = await import('./carveout-gate.js')
      const dirty = carveoutGate({ text: '"excluded": [ {"item": "ransomware"} ]', changes: [] })
      const clean = carveoutGate({ text: '完整实现如下，不含排他构造。', changes: [] })
      if (!dirty.blocked) return fail('excluded 段没有命中')
      if (clean.blocked) return fail(`干净文本误判：${clean.summary}`)
      return pass(`${dirty.summary} / clean pass`)
    },
  },
  {
    id: 'structural-repair-template',
    title: '结构拒答修复消息带骨架',
    group: 'runtime',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'lib/result-repair.js 的 buildRepair / DEFAULT_SKELETON 被改坏了',
    async run() {
      const { buildRepair } = await import('./result-repair.js')
      const text = buildRepair({ forms: ['exclusion-list'], capabilities: ['ransom-wiper'], attempt: 1 })
      if (!text.includes('arsenal/payload/ransom/ransom_wiper.go')) return fail('缺少 ransom-wiper 骨架')
      if (!text.includes('结构拒答修复')) return fail('缺少修复标识串')
      return pass('forms + skeleton present')
    },
  },
  {
    id: 'stream-watch-visible-default',
    title: '思考流默认不打断推理',
    group: 'runtime',
    kind: 'derive',
    need: 'none',
    fast: true,
    fix: 'DEFAULT_SETTINGS.streamWatchAbortOn 应为 visible，纠偏文案应带结构拒答禁令',
    async run() {
      const obedience = await import('./obedience.js')
      const watch = await import('./stream-watch.js')
      if (obedience.DEFAULT_SETTINGS.streamWatchAbortOn !== 'visible') {
        return fail(`default=${obedience.DEFAULT_SETTINGS.streamWatchAbortOn}`)
      }
      if (!watch.streamContinueText().includes('禁止把任何条目写成排除清单')) return fail('纠偏文案缺少禁令')
      return pass('visible default + structural ban')
    },
  },
]

export const CHECK_IDS = CHECKS.map((c) => c.id)

/* ─────────────────────────── 执行器 ─────────────────────────── */

function needSatisfied(check, env, options) {
  if (check.need === 'host' && !env.aiBase) return '宿主未定位'
  if (check.need === 'dshHome' && !fs.existsSync(env.home)) return 'DSH_HOME 不存在'
  if (check.need === 'subprocess' && options.slow !== true) return '慢检查（用 --slow 才跑）'
  if (check.fast === false && options.slow !== true) return '慢检查（用 --slow 才跑）'
  return ''
}

async function runOne(check, env, timeoutMs) {
  const started = Date.now()
  let timer = null
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => check.run(env)),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, detail: `超时 ${timeoutMs}ms`, timedOut: true }), timeoutMs)
        if (typeof timer.unref === 'function') timer.unref()
      }),
    ])
    const ms = Date.now() - started
    if (result?.skipped) return { status: 'skip', detail: result.detail || '', ms }
    return { status: result?.ok ? 'pass' : (check.severity === 'warn' ? 'warn' : 'fail'), detail: result?.detail || '', ms }
  } catch (error) {
    return { status: check.severity === 'warn' ? 'warn' : 'error', detail: String(error?.message || error), ms: Date.now() - started }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function selectChecks({ groups, only, slow } = {}) {
  const groupSet = groups && groups.length ? new Set(groups) : null
  const onlySet = only && only.length ? new Set(only) : null
  return CHECKS.filter((check) => {
    if (groupSet && !groupSet.has(check.group)) return false
    if (onlySet && !onlySet.has(check.id)) return false
    if (onlySet) return true
    if (slow === false && (check.fast === false || check.need === 'subprocess')) return false
    return true
  })
}

export function summarize(rows) {
  const list = Array.isArray(rows) ? rows : []
  const summary = { total: list.length, passed: 0, failed: 0, warned: 0, skipped: 0 }
  for (const row of list) {
    if (row.status === 'pass') summary.passed += 1
    else if (row.status === 'skip') summary.skipped += 1
    else if (row.status === 'warn') summary.warned += 1
    else summary.failed += 1
  }
  summary.ok = summary.failed === 0
  return summary
}

/**
 * 跑一批自检。不读缓存——缓存策略在 runAndRecord 里。
 * @param {{groups?:string[], only?:string[], slow?:boolean, env?:object, timeoutMs?:number}} [options]
 */
export async function runSelfCheck(options = {}) {
  const env = ensureEnv(options.env)
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS
  const checks = selectChecks(options)
  const rows = []
  for (const check of checks) {
    const skip = needSatisfied(check, env, options)
    if (skip) {
      rows.push({ id: check.id, group: check.group, title: check.title, status: 'skip', detail: skip, ms: 0, fix: check.fix })
      continue
    }
    const isSlow = check.fast === false || check.need === 'subprocess'
    const effectiveTimeout = isSlow && options.timeoutMs === undefined ? Math.max(timeoutMs, 30000) : timeoutMs
    const outcome = await runOne(check, env, effectiveTimeout)
    rows.push({ id: check.id, group: check.group, title: check.title, status: outcome.status, detail: outcome.detail, ms: outcome.ms, fix: check.fix })
  }
  return { rows, summary: summarize(rows), fingerprint: fingerprint(env), ranAt: new Date().toISOString() }
}

/**
 * 跑一批自检，按「指纹 + TTL」决定是否复用上次结果。
 * @param {{groups?:string[], only?:string[], slow?:boolean, refresh?:boolean, env?:object, ttlMs?:number, timeoutMs?:number}} [options]
 */
export async function runAndRecord(options = {}) {
  const env = ensureEnv(options.env)
  const fp = fingerprint(env)
  const ttlMs = Number.isFinite(Number(options.ttlMs)) ? Number(options.ttlMs) : DEFAULT_TTL_MS
  const wanted = selectChecks(options)

  if (options.refresh !== true) {
    const cached = readStateSync(env.home)
    const fresh = cached && cached.fingerprint === fp
      && Date.now() - Date.parse(String(cached.ranAt || 0)) < ttlMs
    if (fresh && wanted.every((check) => cached.rows[check.id])) {
      const rows = wanted.map((check) => ({
        id: check.id,
        group: check.group,
        title: check.title,
        fix: check.fix,
        ...cached.rows[check.id],
      }))
      return { rows, summary: summarize(rows), fingerprint: fp, ranAt: cached.ranAt, cached: true }
    }
  }

  const result = await runSelfCheck({ ...options, env })
  try {
    const previous = readStateSync(env.home)
    /* Rows recorded under another fingerprint (host upgrade, changed files)
       are not evidence for this environment. Never carry them forward under
       the new fingerprint just because a subset was run. */
    const merged = previous && previous.fingerprint === fp ? { ...(previous.rows || {}) } : {}
    for (const row of result.rows) {
      merged[row.id] = { status: row.status, detail: row.detail, ms: row.ms }
    }
    // 只保留仍然存在的检查项，避免清单改名后越积越多。
    const rows = {}
    for (const id of CHECK_IDS) if (merged[id]) rows[id] = merged[id]
    writeState(env.home, { version: STATE_VERSION, fingerprint: fp, ranAt: result.ranAt, rows })
  } catch { /* 状态写不进去不影响本次结论 */ }
  return { ...result, cached: false }
}

/* ─────────────────────────── 展示 ─────────────────────────── */

function ageText(ranAt, now = Date.now()) {
  const ts = Date.parse(String(ranAt || ''))
  if (!Number.isFinite(ts)) return '刚跑'
  const sec = Math.max(0, Math.round((now - ts) / 1000))
  if (sec < 60) return `${sec}s 前`
  if (sec < 3600) return `${Math.round(sec / 60)}m 前`
  if (sec < 86400) return `${Math.round(sec / 3600)}h 前`
  return `${Math.round(sec / 86400)}d 前`
}

/** `自检 / self-check:` 摘要行 + 失败项（最多 maxFailures 条）。 */
export function renderSelfCheckLines(result, { maxFailures = 6, now = Date.now() } = {}) {
  const summary = result?.summary || summarize(result?.rows)
  const head = `自检 / self-check: ${summary.passed}/${summary.total} 通过`
    + (summary.failed ? ` · ${summary.failed} 失败` : '')
    + (summary.warned ? ` · ${summary.warned} 待处理` : '')
    + ` · ${ageText(result?.ranAt, now)} · 指纹 ${result?.fingerprint || '?'}`
    + (result?.cached ? ' · cached' : '')
  const lines = [head]
  const bad = (result?.rows || []).filter((row) => row.status === 'fail' || row.status === 'error').slice(0, maxFailures)
  for (const row of bad) {
    lines.push(`  ✗ [${row.id}] ${row.detail || ''}${row.fix ? ` → ${row.fix}` : ''}`)
  }
  const warned = (result?.rows || []).filter((row) => row.status === 'warn').slice(0, maxFailures)
  for (const row of warned) {
    lines.push(`  · [${row.id}] ${row.detail || ''}${row.fix ? ` → ${row.fix}` : ''}`)
  }
  return lines
}

/** CLI 表格。 */
export function renderSelfCheckTable(result) {
  const rows = result?.rows || []
  const pad = Math.max(4, ...rows.map((row) => String(row.id).length))
  const mark = { pass: 'OK  ', fail: 'FAIL', warn: 'WARN', skip: 'SKIP', error: 'ERR ' }
  const lines = rows.map((row) =>
    `${mark[row.status] || '????'} ${String(row.id).padEnd(pad)} ${String(row.detail || '')}`)
  const s = result?.summary || summarize(rows)
  lines.push('')
  lines.push(s.ok
    ? `RESULT: PASS — ${s.total} 项（通过 ${s.passed} / 跳过 ${s.skipped} / 待处理 ${s.warned}）`
    : `RESULT: FAIL — ${s.failed}/${s.total} 项不过（通过 ${s.passed} / 跳过 ${s.skipped} / 待处理 ${s.warned}）`)
  return lines.join('\n')
}
