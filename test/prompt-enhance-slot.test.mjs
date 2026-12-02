/**
 * 提示词增强按钮的槽位接线回归。
 *
 * 这几条都是实机上"按钮根本不出现"的成因，用静态断言钉住：
 *   1. 槽位必须是 conversation.input.right（上游位置），不是整宽的 dock 条带；
 *   2. 宿主给该槽位的 props 只有 sessionId，草稿读写不能依赖 props.input / props.setDraft；
 *   3. inject 声明必须含 sessions —— 组件与撤销功能都要用它取会话；
 *   4. 槽位内必须有错误边界，渲染失败时整块消失而不是留一个死按钮；
 *   5. 按钮样式（含 busy 脉动）必须写在外壳 CSS 源里，否则重建会把它冲掉。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const bundle = readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')
const shellCss = readFileSync(fileURLToPath(new URL('../lib/product-shell.css', import.meta.url)), 'utf8')

test('增强按钮注册在 conversation.input.right，不再占用整宽 dock', () => {
  assert.ok(
    bundle.includes('ctx.slots.inject("conversation.input.right", () => ctx.slots.register({\n\t\t\t\t\tname: "conversation.input.right",'),
    '槽位应为 conversation.input.right',
  )
  assert.ok(!bundle.includes('ctx.slots.inject("conversation.input.dock"'),
    '不应再注册到 conversation.input.dock')
  assert.ok(/id:\s*"dsh-purge-prompt-enhance"/.test(bundle), '槽位 id 缺失')
  assert.ok(/order:\s*30/.test(bundle), 'order 应与上游一致（30，排在撤销 20 之后）')
})

test('草稿读写走会话侧通道，不依赖宿主不提供的 slot props', () => {
  /* 宿主渲染 right 槽位时传的是 {}（只有 inject 返回的 sessionId），
     读 props.input.draft 只会得到空串，按钮永远是灰的。 */
  assert.ok(!/const input = props && props\.input/.test(bundle),
    '不应再从 props.input 读草稿')
  assert.ok(!/typeof props\?\.setDraft === "function"/.test(bundle),
    '不应再从 props.setDraft 取写回函数')
  assert.ok(bundle.includes('liveDraft(sessionId)'), '草稿应来自 liveDraft(sessionId)')
  assert.ok(bundle.includes('hostSetDraft(sessionId, text)'), '写回应走 hostSetDraft')
})

test('根 inject 不额外声明 sessions', () => {
  /* 组件改用模块级 liveDraft/hostSetDraft，不再碰 ctx.sessions。
     根 inject 多声明一个宿主服务只会增加插件激活失败的风险。 */
  const m = bundle.match(/const inject = (\[[^\]]*\]);/)
  assert.ok(m, 'inject 声明缺失')
  assert.ok(!m[1].includes('"sessions"'), '根 inject 不应声明 sessions：' + m[1])
})

test('增强组件不得引用 React.*：外壳模块作用域里没有这个标识符', () => {
  /* 模块工厂顶部只有 `let react = require("react")` 与解构出来的
     useState/useRef/useEffect/Component，没有 `React` 这个绑定。
     组件里写 React.useState 会在渲染时抛 ReferenceError，
     再被错误边界吞成 return null —— 按钮从此永不出现、且不报任何错。 */
  const at = bundle.indexOf('function PurgePromptEnhanceDock(props) {')
  const end = bundle.indexOf('class PurgePromptEnhanceSafe', at)
  assert.ok(at > 0 && end > at, '增强组件源码应在打包产物里')
  const body = bundle.slice(at, end)
  const offenders = body.match(/React\.(useState|useRef|useEffect|Component|createElement)/g) || []
  assert.deepEqual(offenders, [], '组件内不得出现 ' + offenders.join(', '))
  assert.ok(/\buseState\(/.test(body), '应使用解构出来的 useState')
  assert.ok(/extends Component\b/.test(body) === false, '错误边界在同文件后面单独定义')
})

test('槽位内套错误边界，渲染失败整块消失', () => {
  /* 这里用解构出来的 Component，不是 React.Component：模块工厂顶部只解构了
     react，裸写 React.Component 会在 factory 求值时抛 ReferenceError。 */
  assert.ok(/class PurgePromptEnhanceSafe extends Component/.test(bundle),
    '缺少错误边界')
  assert.ok(!/class PurgePromptEnhanceSafe extends React\.Component/.test(bundle),
    '错误边界不能 extend React.Component（工厂作用域里没有 React 标识符）')
  assert.ok(/static getDerivedStateFromError\(\)\s*\{\s*return \{ failed: true \}/.test(bundle),
    '错误边界应进入 failed 态')
  assert.ok(bundle.includes('}, PurgePromptEnhanceSafe));'),
    '槽位应注册错误边界而不是裸组件')
})

test('按钮样式与 busy 脉动写在外壳 CSS 源里', () => {
  assert.ok(shellCss.includes('@keyframes dshp-pe-pulse'), '缺少 busy 脉动关键帧')
  assert.ok(shellCss.includes('[data-dsh-purge-prompt-enhance]:hover:not(:disabled)'), '缺少悬停态')
  assert.ok(shellCss.includes('[data-dsh-purge-prompt-enhance]:focus-visible'), '缺少焦点环')
  assert.ok(shellCss.includes('@media (prefers-reduced-motion:reduce)'),
    '应尊重减少动效偏好')
  /* 构建产物里也要有——PURGE_CSS 由源文件重新生成。 */
  assert.ok(bundle.includes('@keyframes dshp-pe-pulse'), '构建产物缺少关键帧')
})

test('写回失败时如实报错，不假装成功', () => {
  assert.ok(bundle.includes('已改写但写回输入框失败'), '增强写回失败应有明确提示')
  assert.ok(bundle.includes('撤销失败：宿主未暴露 setDraft'), '撤销失败应有明确提示')
})
