import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { measureSkin, SKIN_FAMILIES } from '../scripts/check-skin-coverage.mjs'

const drill = fileURLToPath(new URL('../lib/redteam/client.js', import.meta.url))
const rootClient = fileURLToPath(new URL('../client.js', import.meta.url))

/**
 * 「上游有皮、本仓没页面」的回归门。
 *
 * 只断言 CSS 被嵌入（upstream-file-parity）会让死皮肤永远绿。这里按前缀
 * 统计死类，钉住每轮实际补上的子页；补齐一个就把下面的上限往下调，
 * 不要反过来放宽。
 */
const BUDGET = {
  'rt-proxy-': 2, // 代理设置：只剩 rt-proxy-log-error / rt-proxy-log-warn 两个由拼接生成
  'rt-settings-': 35, // 设置页壳：EnvTab 有自己的版式，上游整壳未移植
  'rt-session-map-': 5, // 会话关系图：剩 5 个纯装饰类
  'rt-skills-': 22,
  'rt-ledger-': 30,
  'rt-ov-': 2,
  'rt-collab-': 2,
  'rt-r2-': 15,
  'rt-file-': 9,
  'rt-nav-': 7,
}

test('死皮肤预算：没有新页面被悄悄掏空', () => {
  const report = measureSkin(drill)
  const over = []
  for (const [prefix, limit] of Object.entries(BUDGET)) {
    const row = report.families.find((item) => item.prefix === prefix)
    assert.ok(row, prefix + ' 必须在 SKIN_FAMILIES 里')
    if (row.dead > limit) over.push(prefix + ' dead ' + row.dead + ' > ' + limit)
  }
  assert.deepEqual(over, [])
})

test('每个子页家族都在脚本里有名字，避免统计口径分裂', () => {
  assert.equal(SKIN_FAMILIES.length, 10)
  for (const [, label] of SKIN_FAMILIES) assert.ok(typeof label === 'string' && label.length > 1)
})

test('代理设置子页真的挂在环境中心，而不是孤组件', () => {
  const source = readFileSync(drill, 'utf8')
  assert.match(source, /function ProxySettings\(props\)/)
  assert.match(source, /\['proxy', '代理设置'\]/, '环境中心必须给出口')
  /* 代理页要包在可滚动的 .rt-pane 里（环境页的滚动规则只认 .rt-env-main>.rt-pane）。 */
  assert.match(source, /section === 'proxy' \? h\('div', \{ className: 'rt-pane rt-settings-scroll'[\s\S]{0,120}?h\(ProxySettings, \{ refreshKey, active: section === 'proxy' \}\)\)/)
  assert.match(source, /section !== 'proxy' && \(dirty \|\| requiresSetup\)/, '代理页不能复用外层保存按钮')
})

test('代理设置调用的 op 在 host 侧真实存在', () => {
  const host = readFileSync(fileURLToPath(new URL('../lib/redteam/proxy-api.js', import.meta.url)), 'utf8')
  for (const op of [
    'proxyPoolGet', 'proxyPoolSave', 'proxyPoolConnect', 'proxyPoolTest', 'proxyPoolImport', 'proxyPoolDisconnect',
    'proxyProfileSave', 'proxyProfileTest', 'proxyProfileConnect', 'proxyProfileDelete', 'proxyProfilesDelete',
    'proxyConfigImport',
  ]) {
    assert.ok(host.includes("'" + op + "'"), 'host 缺少 op ' + op)
  }
})

test('产品壳与演练台都带着代理设置的皮肤（重建后不能丢）', () => {
  for (const file of [drill, rootClient]) {
    const source = readFileSync(file, 'utf8')
    if (!source.includes('__DSH_PRODUCT_SKIN_BEGIN__')) continue
    assert.match(source, /\.rt-proxy-table/, file + ' 缺少代理节点表样式')
  }
})

test('会话关系图真的挂在协同进度页，不是孤组件', () => {
  const source = readFileSync(drill, 'utf8')
  assert.match(source, /function SessionMap\(props\)/)
  assert.match(source, /h\(SessionMap, \{ engagement: eng, refreshKey: refreshKey \}\)/, '必须在 AgentsTab 里挂载')
  assert.match(source, /id: 'rt-collab-scope-title'/, '必须带可读的区块标题')
})

test('会话关系图的 host op 存在且过滤掉已删除靶标', () => {
  const host = readFileSync(fileURLToPath(new URL('../lib/redteam/ui.js', import.meta.url)), 'utf8')
  assert.match(host, /request\.op === 'sessionBindings'/, 'host 必须处理 sessionBindings')
  const bindings = readFileSync(fileURLToPath(new URL('../lib/redteam/session-bindings.js', import.meta.url)), 'utf8')
  assert.match(bindings, /export function sessionBindingsView\(store\)/)
  assert.match(bindings, /if \(existing\.has\(engagement\)\)/, '已删除的靶标不能留在绑定表里')
})

test('协作空间真的用了上游版式，不是一坨卡片', () => {
  const source = readFileSync(drill, 'utf8')
  assert.match(source, /className: 'rt-main rt-collab-page'/, '页面根必须有 rt-collab-page，否则上游 219 条样式全落空')
  assert.match(source, /className: 'rt-collab-hero'/, '英雄区')
  assert.match(source, /className: 'rt-collab-config'/, '协同配置折叠')
  assert.match(source, /className: 'rt-collab-role-grid'/, '角色卡网格')
  assert.match(source, /className: 'rt-collab-rule-copy'/, '并发规则强调版式')
})

test('概览页是上游仪表盘，且保留本仓的回顾区', () => {
  const source = readFileSync(drill, 'utf8')
  assert.match(source, /className: 'rt-main rt-ov'/, '概览根必须是 rt-ov')
  assert.match(source, /className: 'rt-ov-metric'/, '指标条')
  assert.match(source, /rt-ov-score-tab/, '得分明细视图切换')
  assert.match(source, /rt-ov-gap/, '高分缺口行')
  assert.match(source, /h\(OverviewWorkReview, props\)/, '本仓回顾区不能丢')
})

test('得分页能切「已得分 / 高分缺口 / 全部」', () => {
  const source = readFileSync(drill, 'utf8')
  assert.match(source, /const \[scoreView, setScoreView\] = React\.useState\('achieved'\)/)
  assert.match(source, /const gapGroups = \[\]/, '缺口集合')
  assert.match(source, /scoreView === 'gap' \? gapGroups : orderedGroups/)
  assert.match(source, /'已得分 ' \+ achievedGroups/, '按钮带数量')
})

test('技能库分两栏：目录浏览与外挂包管理', () => {
  const source = readFileSync(drill, 'utf8')
  assert.match(source, /function SkillCatalogTab\(props\)/)
  assert.match(source, /rt-skills-overview/, '目录概况条')
  assert.match(source, /rt-skills-detail/, '详情区')
  assert.match(source, /op: 'skillRead'/, '正文来自宿主 op')
  assert.match(source, /: h\(SkillsTab, \{ refreshKey \}\)/, '外挂页与目录页互斥挂载')
})

test('资产页带上游台账壳：页头 + 统计条 + 筛选面板', () => {
  const source = readFileSync(drill, 'utf8')
  assert.match(source, /rt-ledger-segments rt-side/)
  assert.match(source, /rt-ledger-header/)
  assert.match(source, /rt-ledger-stats/)
  assert.match(source, /rt-main rt-ledger rt-ledger-main/)
})

test('情报保鲜：模板库给年龄，刷新只做能做的', () => {
  const source = readFileSync(drill, 'utf8')
  assert.match(source, /function IntelFreshnessCard\(/)
  assert.match(source, /情报保鲜（nuclei 模板 \/ KEV 公告）/)
  assert.match(source, /op: 'intelStatus'/)
  assert.match(source, /op: 'intelRefresh', force: force === true/)
  assert.match(source, /按保鲜窗口刷新/,'窗口刷新')
  assert.match(source, /强制重下/,'强制重下')
})

test('intelStatus / intelRefresh 在 host 侧存在，且如实说明模板不代下', () => {
  const host = readFileSync(fileURLToPath(new URL('../lib/redteam/ui.js', import.meta.url)), 'utf8')
  assert.match(host, /request\.op === 'intelStatus' \|\| request\.op === 'intelRefresh'/)
  assert.match(host, /function intelTemplatesStatus\(/)
  assert.match(host, /INTEL_TEMPLATE_TTL_HOURS/)
  assert.match(host, /本插件不代下 nuclei 模板/, '做不到的要写清楚，不能假装刷新成功')
})
