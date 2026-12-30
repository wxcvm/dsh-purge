/**
 * 资源中心：五个入口 + 凭据与文件页。
 *
 * 现场背景：上游资源中心是「会话隧道 / 凭据与文件 / 知识库 / 技能库」，
 * 我们原来只有「入口 / 情报 / 技能与知识库」，且没有凭据与文件。
 * 这组用例把「入口齐全、别名可回溯、只读、导出默认脱敏」钉住。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { WORKBENCH_NAV_GROUPS, WORKBENCH_PAGES } from '../lib/redteam/navigation-model.js'

const drill = fileURLToPath(new URL('../lib/redteam/client.js', import.meta.url))
const read = (file) => readFileSync(file, 'utf8')

test('资源中心有五个入口，顺序与上游一致', () => {
  const source = read(drill)
  const group = WORKBENCH_NAV_GROUPS.find((row) => row.id === 'resources')
  assert.ok(group, '资源中心分组必须存在')
  const titles = new Map(WORKBENCH_PAGES.map((page) => [page.id, page.title]))
  const ids = group.items.map((id) => id + ':' + titles.get(id))
  assert.deepEqual(ids, [
    'sessions:会话隧道',
    'artifacts:凭据与文件',
    'knowledge-center:知识库',
    'skills:技能库',
    'intel:情报',
  ])
})

test('别名表：旧页签与新入口都能落到正确的页', () => {
  const source = read(drill)
  const start = source.indexOf('function activeWorkbenchTab(')
  const end = source.indexOf('function RtNavIcon(', start)
  assert.ok(start > 0 && end > start)
  const map = vm.runInNewContext(source.slice(start, end) + '\nactiveWorkbenchTab')
  assert.equal(map('skills'), 'skills', 'skills 是真实入口')
  assert.equal(map('knowledge'), 'knowledge-center')
  assert.equal(map('knowledge-center'), 'knowledge-center')
  assert.equal(map('entry'), 'sessions')
  assert.equal(map('tunnel'), 'sessions')
  assert.equal(map('creds'), 'artifacts')
  assert.equal(map('files'), 'artifacts')
  assert.equal(map('intel'), 'intel')
  /* 测绘中心仍留在环境页，不能被知识库抢走 */
  assert.equal(map('local-search'), 'env')
})

test('凭据与文件只读三块，且都走已有的只读 op', () => {
  const source = read(drill)
  const start = source.indexOf('    function ArtifactsTab(props) {')
  const end = source.indexOf('    function AttackFilesTab(props) {', start)
  assert.ok(start > 0 && end > start, 'ArtifactsTab 必须存在')
  const body = source.slice(start, end)
  assert.match(body, /op: 'credentials'/)
  assert.match(body, /op: 'access'/)
  assert.match(body, /op: 'attackFiles'/)
  for (const op of ['addCredential', 'addAccess', 'shotAdd', 'deleteScorePoint']) {
    assert.ok(!body.includes(op), '凭据与文件页不能偷偷写库：' + op)
  }
  assert.match(body, /凭据 · /, '凭据块标题')
  assert.match(body, /已获得访问会话 · /, '访问会话块标题')
  assert.match(body, /攻击文件 · /, '攻击文件块标题')
})

test('每条凭据可复制；复制失败不假装成功', () => {
  const source = read(drill)
  assert.match(source, /className: 'rt-btn rt-credential-copy'/)
  assert.match(source, /copyWithFeedback\(text, label,/, '复制必须走统一的反馈通道')
  /* 凭据值默认遮挡：SecretText 初始不展示原值 */
  const start = source.indexOf('    function SecretText(props) {')
  const end = source.indexOf('    function CredentialList(props) {', start)
  const body = source.slice(start, end)
  assert.match(body, /const \[shown, setShown\] = React\.useState\(false\)/)
  assert.match(body, /shown \? value : '••••••••'/, '默认给遮罩值')
  /* 值与按钮必须是同一行里的两个兄弟节点：塞进 .rt-foot（flex+上边框）会把按钮挤走。 */
  assert.doesNotMatch(body, /rt-foot/, '行内不能放 rt-foot')
  assert.match(body, /className: 'rt-secret-none'/, '没有明文时用 rt-secret-none')
})

test('导出 Markdown 默认脱敏，含明文要二次确认', () => {
  const source = read(drill)
  const start = source.indexOf('    function ArtifactsTab(props) {')
  const end = source.indexOf('    function AttackFilesTab(props) {', start)
  const body = source.slice(start, end)
  assert.match(body, /withSecret && !armed/, '含明文要先上膛')
  assert.match(body, /再点一次「确认导出」/, '要说明第二步')
  assert.match(body, /'（已脱敏）'/, '默认导出脱敏')
  assert.match(body, /purge-artifacts-/, '文件名带前缀，便于辨认')
})

test('未选靶标时不发请求，只给一句提示', () => {
  const source = read(drill)
  const start = source.indexOf('    function ArtifactsTab(props) {')
  const end = source.indexOf('    function AttackFilesTab(props) {', start)
  const body = source.slice(start, end)
  assert.match(body, /if \(!eng\) \{[\s\S]*?先选择靶标/)
  assert.match(body, /if \(!eng\) \{ setFiles\(\[\]\); setCreds\(\[\]\); setAccesses\(\[\]\); return \}/,
    '没靶标时刷新也不能打网络')
})

test('导航文案：入口改叫会话隧道，不再用「技能与知识库」这种合并名', () => {
  const source = read(drill)
  assert.ok(!source.includes("['sessions', '入口']"), '不能再用「入口」这个名字')
  assert.ok(!source.includes("'知识库', '技能与知识库'"), '技能与知识库应已拆分')
  assert.match(source, /'会话隧道'/)
})

test('布局不重叠：秘密行、访问会话行、页签栏都有明确约束', () => {
  const source = read(drill)
  const css = ['../lib/redteam/workbench-layout.css', '../lib/redteam/local-overrides.css'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')

  /* 1) 值 + 按钮必须是一行里的兄弟节点；放 .rt-foot（flex+上边框）会把按钮挤走。 */
  const secretStart = source.indexOf('    function SecretText(props) {')
  const secretEnd = source.indexOf('    function CredentialList(props) {', secretStart)
  const secret = source.slice(secretStart, secretEnd)
  assert.match(secret, /display: 'inline-flex'/, '秘密行必须是 inline-flex 一行')
  assert.match(secret, /flex: 'none'/, '按钮不能被压缩没了')
  assert.doesNotMatch(secret, /rt-foot/, '不能把 rt-foot 塞进行内')

  /* 2) 访问会话只有 5 个字段，不能挂着 6 列的 .rt-vrow 网格。 */
  assert.match(source, /className: 'rt-access-card'/)
  assert.ok(!source.includes("className: 'rt-vrow rt-access-card'"), '不能复用 6 列 vrow')
  assert.match(css, /\.rt-access-card\{[\s\S]{0,200}grid-template-columns/, '访问会话要自己的列定义')

  /* 3) 五个入口不能把页签压扁（.rt-tabs 是 nowrap）。 */
  assert.match(css, /\.rt-tabs \.rt-tab\{[^}]*flex:none/, '页签不可压缩')
  assert.match(css, /\.rt-tabs \.rt-tab\{[^}]*white-space:nowrap/, '页签文字不换行')
})
