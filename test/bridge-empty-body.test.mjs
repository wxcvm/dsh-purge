/**
 * 桥接回复的空 body 处理。
 *
 * 现场报错：面板整页只剩「项目列表加载失败：Failed to execute 'json' on
 * 'Response': Unexpected end of JSON input」。这不是业务错误，是宿主没给正文
 * （405 / 5xx / 413 / 连接中途断）时 `res.json()` 抛出的浏览器原话。
 * 整页只靠一次 `bootstrap` 撑着，所以必须把原始异常翻成人能读的原因。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const drill = fileURLToPath(new URL('../lib/redteam/client.js', import.meta.url))
const root = fileURLToPath(new URL('../client.js', import.meta.url))
const read = (file) => readFileSync(file, 'utf8')

/** 从源码里抠出三个共享读取器的函数体，真跑一遍。 */
function loadBridgeReaders() {
  const source = read(drill)
  const begin = source.indexOf('const readBridgeText = async (res) => {')
  const end = source.indexOf('const sendBridgeRequest = async (req, token) => {', begin)
  assert.ok(begin > 0 && end > begin, '读者函数必须存在')
  const body = source.slice(begin, end)
  return new Function(body + '\nreturn { readBridgeText, readBridgeReply, emptyReplyHint }')()
}

const reply = (body, status = 200) => ({
  status,
  ok: status >= 200 && status < 300,
  text: async () => body,
})

test('空 body 降级为可读原因，不再抛浏览器原话', async () => {
  const { readBridgeReply } = loadBridgeReaders()
  const empty = await readBridgeReply(reply('', 405))
  assert.equal(empty.status, 405)
  assert.equal(empty.data.ok, false)
  assert.match(empty.data.error, /HTTP 405/)
  assert.doesNotMatch(empty.data.error, /Unexpected end of JSON|execute 'json'/)
})

test('空体原因按状态码区分', async () => {
  const { readBridgeReply } = loadBridgeReaders()
  const cases = [
    [413, /请求体过大/],
    [502, /宿主内部错误/],
    [405, /不支持的方法/],
    [204, /宿主没有返回内容/],
  ]
  for (const [status, pattern] of cases) {
    const out = await readBridgeReply(reply('   ', status))
    assert.match(out.data.error, pattern, 'HTTP ' + status + ' 的原因不对：' + out.data.error)
  }
})

test('正常 JSON 原样透传，坏 JSON 单独说明', async () => {
  const { readBridgeReply } = loadBridgeReaders()
  const ok = await readBridgeReply(reply('{"ok":true,"items":[]}'))
  assert.deepEqual(ok.data, { ok: true, items: [] })
  const bad = await readBridgeReply(reply('<html>502 Bad Gateway</html>'))
  assert.match(bad.data.error, /非 JSON 内容/)
  assert.match(bad.data.error, /502 Bad Gateway/)
})

test('没有 text() 的替身退回 json()，异常仍翻成人话', async () => {
  const { readBridgeReply } = loadBridgeReaders()
  const noText = { status: 500, ok: false, json: async () => { throw new SyntaxError('Unexpected end of JSON input') } }
  const out = await readBridgeReply(noText)
  assert.equal(out.data.ok, false)
  assert.match(out.data.error, /HTTP 500/)
  const withJson = { status: 200, ok: true, json: async () => ({ ok: true }) }
  assert.deepEqual((await readBridgeReply(withJson)).data, { ok: true })
})

test('三处 fetch 共用同一组读取器，不再各写一份', () => {
  const source = read(drill)
  assert.match(source, /const res = await fetch\('\/redteam\/api'/)
  assert.match(source, /return readBridgeReply\(res\)/, '桥接必须走共享读取器')
  const readerBody = source.slice(source.indexOf('const readBridgeReply = async (res) => {'), source.indexOf('const sendBridgeRequest = async (req, token) => {'))
  /* json() 只允许出现在 text === null 的替身分支里，不能当主路径。 */
  assert.ok(readerBody.indexOf("if (text === null)") < readerBody.indexOf('await res.json()'), 'json() 必须在判空之后且仅在替身分支')
  assert.match(readerBody, /const text = await readBridgeText\(res\)/, '桥接必须走共享读取器')
  const sarif = source.slice(source.indexOf("'/dsh-purge/artex/report-preview'"), source.indexOf("'/dsh-purge/artex/report-preview'") + 900)
  assert.match(sarif, /await readBridgeText\(response\)/)
  assert.match(sarif, /emptyReplyHint\(response\.status\)/)
  const status = source.slice(source.indexOf("fetch('/dsh-purge/artex', { method: 'GET' })"), source.indexOf("fetch('/dsh-purge/artex', { method: 'GET' })") + 700)
  assert.match(status, /await readBridgeText\(res\)/)
  assert.match(status, /emptyReplyHint\(res\.status\)/)
})

test('项目列表失败时给出可操作的原因，不只给浏览器原话', () => {
  const source = read(drill)
  const at = source.indexOf('项目列表加载失败：')
  assert.ok(at > 0)
  const panel = source.slice(at, at + 700)
  assert.match(panel, /op=bootstrap/, '必须点明数据来自哪条路由')
  assert.match(panel, /重启后生效/, '必须提示重启宿主')
})

test('构建产物与源码一致（根 bundle 由 build-client 拼接）', () => {
  const rootSource = read(root)
  assert.match(rootSource, /readBridgeReply/, '根 bundle 必须带上修复')
})
test('404/405 与非对象正文在 api() 层被归一，不把原始异常交给页面', () => {
  const source = read(drill)
  const begin = source.indexOf('const api = async (req) => {')
  const end = source.indexOf('let ui = { open: true, tab: \'overview\' }', begin)
  assert.ok(begin > 0 && end > begin, 'api() 必须存在')
  const body = source.slice(begin, end)
  assert.match(body, /bridge_route_missing/, '404/405 要给可识别的错误码')
  assert.match(body, /重启 DSH 后重试/, '要告诉用户下一步做什么')
  assert.match(body, /const reply = await sendBridgeRequest|let reply = await sendBridgeRequest/)
  assert.match(body, /if \(!reply\.data \|\| typeof reply\.data !== 'object'\)/, '非对象正文必须兜成 ok:false')
})
