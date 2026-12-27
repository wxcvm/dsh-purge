/**
 * UI 回归：这几条都是实际在面板上看见过的问题，用静态断言钉住。
 *
 * 1. 同一句注册说明只准渲染一次（曾经横幅 + 列表各渲染一遍，出现两条一模一样的提示）；
 * 2. 信息性区块用中性样式 .rt-note，不要套 .rt-hint（红色虚线 = 纪律警示）；
 * 3. 技能目录标题不再自称「DSH 原生」——面板展示的是本地文件清单；
 * 4. AboutSecurity 必须能卸载，且二次确认；
 * 5. 指南页签与「删除靶标」入口不能再次消失。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const client = readFileSync(fileURLToPath(new URL('../lib/redteam/client.js', import.meta.url)), 'utf8')
const shell = readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')

test('注册状态说明只渲染一次', () => {
  /* 技能库分成两个 pane（目录浏览 / 外挂包管理），同一时刻只挂一个；
     判据是「每个 pane 各自最多一次」+「两 pane 互斥」，不是全文件只能出现一次。 */
  const sliceFn = (name) => {
    const start = client.indexOf('function ' + name + '(props) {')
    const next = client.indexOf('\n    function ', start + 10)
    return start < 0 ? '' : client.slice(start, next < 0 ? client.length : next)
  }
  for (const name of ['SkillsTab', 'SkillCatalogTab']) {
    const body = sliceFn(name)
    assert.ok(body, name + ' 必须存在')
    const hits = body.match(/meta\.note/g) || []
    assert.ok(hits.length <= 1, name + ' 里 meta.note 出现了 ' + hits.length + ' 次')
  }
  assert.match(client, /skillPane === 'catalog'\s*\? h\(SkillCatalogTab/, '两个 pane 必须互斥挂载')
})

test('信息性区块使用中性样式 rt-note，且样式已定义', () => {
  assert.match(client, /\.rt-note\{/, '.rt-note 样式缺失')
  assert.ok(client.includes("className: 'rt-note'"), 'AboutSecurity 卡片应使用 rt-note')
  assert.ok(client.includes("=== 'panel-no-agent') ? 'rt-note' : 'rt-hint'"), 'panel-no-agent 提示应为中性样式')
})

test('技能目录标题不再自称 DSH 原生', () => {
  assert.ok(client.includes("'技能目录'"), '标题应为「技能目录」')
  assert.ok(!client.includes('技能目录（DSH 原生）'), '标题不应再写「DSH 原生」——面板展示的是本地文件')
})

test('AboutSecurity 可卸载且需要二次确认', () => {
  assert.ok(client.includes("op: 'aboutSecurityRemove'"), '缺少卸载调用')
  assert.ok(client.includes('确认卸载'), '缺少二次确认文案')
  assert.match(client, /const \[removeArmed, setRemoveArmed\]/, '缺少卸载上膛状态')
})

test('指南页签与删除靶标入口仍在', () => {
  assert.match(client, /id: ['"]guide['"][^\n]*['"]指南['"]/, '指南页签不见了')
  assert.ok(client.includes('归档靶标'), '归档靶标按钮不见了')
  assert.ok(client.includes('已归档靶标'), '归档恢复区不见了')
})

test('阅读页只留一个滚动容器，正文不再写死 flex-basis', () => {
  /* 报告页「滑不动」的根因：正文区写死 flex:1 0 140px，面板一矮就用 140px 的
     固定基准抢空间，把页头挤出去、正文只剩窄缝。正文必须是可收缩的滚动容器。 */
  assert.match(client, /\.rt-main\.rt-reading-page\{[^}]*flex-direction:column/,
    '阅读页主容器应自建纵向 flex 上下文')
  assert.match(client, /\.rt-main\.rt-reading-page\{[^}]*overflow-y:auto/,
    '阅读页主容器应可纵向滚动')
  assert.match(client, /\.rt-reading-page>\.rt-reading-content\{[^}]*flex:1 1 auto/,
    '正文区应可增长也可收缩')
  assert.match(client, /\.rt-reading-page>\.rt-reading-content\{[^}]*min-height:0/,
    '正文区 min-height 必须归零，否则收缩不了')
  assert.ok(!/\.rt-report-page>\.rt-reading-content\{[^}]*flex:1 0 140px/.test(client),
    '正文区不能再用 flex:1 0 140px 固定基准')
  assert.match(client, /\.rt-report-page>\.rt-reading-content>\.rt-rep-list\{flex:0 0 auto\}/,
    '报告列表不应参与收缩，否则内容会被压进固定高度')
})

test('报告正文不能挂 rt-body：外壳规则会把滚动改成 overflow:hidden', () => {
  /* 真正让报告页滚不动的原因：正文容器同时挂了 rt-body，而外壳里有
     `.dshp-dock-body .rt-body{overflow:hidden!important}` 与
     `[data-maximized] ... .rt-body{overflow:hidden!important}` 两条后代规则。
     CDP 实测：overflowY=hidden 时滚轮 scrollTop 恒为 0。 */
  assert.ok(!client.includes("className: 'rt-body rt-reading-content'"),
    '报告正文不能再同时挂 rt-body 类')
  assert.ok(client.includes("className: 'rt-reading-content', role: 'region'"),
    '报告正文应只挂 rt-reading-content')
})

test('外壳的 rt-body 规则必须锁定直接子级，不能误伤页面内部容器', () => {
  /* 后代选择器 `.dshp-dock-body .rt-body` 会命中页面内部的 .rt-body，
     把报告/漏洞等页面的滚动容器一起改成 overflow:hidden。
     CDP 实测：overflowY=hidden 时滚轮 scrollTop 恒为 0。 */
  assert.ok(!/\.dshp-dock-body \.rt-body\{/.test(shell),
    '外壳 body 规则不能写成后代选择器')
  assert.ok(shell.includes('.dshp-dock-body>.rt-dock>.rt-body{'),
    '外壳 body 规则应锁定 .dshp-dock-body>.rt-dock>.rt-body')
  assert.ok(!/\[data-maximized="1"\] \.dshp-dock-body \.rt-body\{/.test(shell),
    '最大化外壳的 body 规则也不能写成后代选择器')
  assert.ok(shell.includes('.dshp-dock[data-workspace="redteam"][data-maximized="1"] .dshp-dock-body>.rt-dock>.rt-body{'),
    '最大化外壳 body 规则应锁定直接子级')
})
