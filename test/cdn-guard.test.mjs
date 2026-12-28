/**
 * 扫描侧 CDN 守卫：
 *   · 从响应头 / CNAME / httpx JSON 识别 CDN；
 *   · 边缘节点不进待测队列、redteam_scan_run 默认拒绝；
 *   · allow_cdn 显式放行，源站确权（cdn_role=origin）不受限。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  detectCdnHeaders, detectCdnCname, detectCdnHttpx, normalizeCdnRole, hostOfTarget, resolveCdnVerdict,
} from '../lib/redteam/cdn-guard.js'
import { runDiscoveryScan } from '../lib/redteam/scan-runner.js'
import { parseLocalDiscovery } from '../lib/redteam/local-active-survey.js'
import { RedteamStore } from '../lib/redteam/store-core.js'

function temp(t, prefix = 'purge-cdn-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/* ── 识别 ─────────────────────────────────────────────────────────────── */

test('headers: Cloudflare / CloudFront / Akamai / 阿里云 / 网宿 都能认出来，普通响应不误报', () => {
  assert.equal(detectCdnHeaders({ 'cf-ray': '8a1b2c3d-SJC', server: 'cloudflare' }).provider, 'cloudflare')
  assert.equal(detectCdnHeaders({ 'x-amz-cf-id': 'abc', 'x-amz-cf-pop': 'SFO5' }).provider, 'cloudfront')
  assert.equal(detectCdnHeaders({ 'x-akamai-request-id': '1.2.3' }).provider, 'akamai')
  assert.equal(detectCdnHeaders({ eagleid: 'abc' }).provider, 'aliyun')
  assert.equal(detectCdnHeaders({ 'ali-swift-global-savetime': '123' }).provider, 'aliyun')
  assert.equal(detectCdnHeaders({ 'x-cache-lookup': 'Hit From MemCache' }).provider, 'wangsu')
  assert.equal(detectCdnHeaders({ server: 'nginx/1.24', 'content-type': 'text/html' }), null)
  assert.equal(detectCdnHeaders({}), null)
  assert.equal(detectCdnHeaders(null), null)
  /* 字符串形态（curl -I 原样）也能解析 */
  assert.equal(detectCdnHeaders('HTTP/1.1 200 OK\r\nServer: nginx\r\nCF-RAY: 8a1b-SJC\r\n').provider, 'cloudflare')
  /* 数组值（httpx header map） */
  assert.equal(detectCdnHeaders({ 'cf-ray': ['8a1b-SJC'] }).provider, 'cloudflare')
})

test('CNAME 后缀匹配：常见 CDN 托管域命中，普通域名不命中', () => {
  assert.equal(detectCdnCname('shop.example.com.cdn.cloudflare.net'), 'cloudflare')
  assert.equal(detectCdnCname('d1a2b3c4.cloudfront.net.'), 'cloudfront')
  assert.equal(detectCdnCname('www.example.com.w.kunlunslb.com'), 'aliyun')
  assert.equal(detectCdnCname('x.cdn.dnsv1.com'), 'tencent')
  assert.equal(detectCdnCname('x.wsglb0.com'), 'wangsu')
  assert.equal(detectCdnCname('x.qiniudns.com'), 'qiniu')
  assert.equal(detectCdnCname('example.com'), null)
  assert.equal(detectCdnCname('cdn.example.com'), null)
  assert.equal(detectCdnCname(''), null)
})

test('httpx JSON：cdn_name / cdn_type / header / cname 任一命中即判 edge', () => {
  assert.equal(detectCdnHttpx({ cdn_name: 'cloudflare' }).provider, 'cloudflare')
  assert.equal(detectCdnHttpx({ cdn_type: 'cloudfront' }).provider, 'cloudfront')
  assert.equal(detectCdnHttpx({ header: { 'cf-ray': ['x'] } }).provider, 'cloudflare')
  assert.equal(detectCdnHttpx({ cname: ['a.example.com.cdn.cloudflare.net'] }).provider, 'cloudflare')
  assert.equal(detectCdnHttpx({ cdn_name: 'none', header: { server: 'nginx' } }), null)
  assert.equal(detectCdnHttpx({}), null)
  assert.equal(normalizeCdnRole('EDGE'), 'edge')
  assert.equal(normalizeCdnRole('nonsense'), null)
})

test('hostOfTarget 接受 URL / host:port / 裸域名 / IP', () => {
  assert.equal(hostOfTarget('https://Shop.Example.com:8443/a'), 'shop.example.com')
  assert.equal(hostOfTarget('example.com:443'), 'example.com')
  assert.equal(hostOfTarget('192.0.2.1'), '192.0.2.1')
  assert.equal(hostOfTarget('[2001:db8::1]:443'), '2001:db8::1')
  assert.equal(hostOfTarget(''), '')
})

/* ── 裁决 ─────────────────────────────────────────────────────────────── */

test('resolveCdnVerdict: CNAME 指向 CDN 判 edge；解析失败按非 edge 放行', async () => {
  const calls = []
  const edge = await resolveCdnVerdict('https://shop.example.com/x', {
    resolveCname: async (host) => { calls.push(host); return ['shop.example.com.cdn.cloudflare.net'] },
  })
  assert.equal(edge.edge, true)
  assert.equal(edge.provider, 'cloudflare')
  assert.equal(edge.source, 'cname')
  assert.deepEqual(calls, ['shop.example.com'])

  const plain = await resolveCdnVerdict('example.org', { resolveCname: async () => ['origin.example.org'] })
  assert.equal(plain.edge, false)

  const broken = await resolveCdnVerdict('example.org', { resolveCname: async () => { throw new Error('ENOTFOUND') } })
  assert.equal(broken.edge, false)

  let looked = 0
  const ip = await resolveCdnVerdict('192.0.2.1', { resolveCname: async () => { looked++; return [] } })
  assert.equal(ip.edge, false)
  assert.equal(looked, 0, 'IP 字面量不做 DNS')
  await resolveCdnVerdict('foo.test', { resolveCname: async () => { looked++; return [] } })
  assert.equal(looked, 0, '保留 TLD 不做 DNS')
})

test('resolveCdnVerdict: 资产已标 edge 直接拒；已确权 origin 直接放', async () => {
  const edge = await resolveCdnVerdict('192.0.2.9', { assetCdn: { cdn_role: 'edge', cdn_provider: 'cloudflare', cdn_evidence: 'cf-ray' } })
  assert.equal(edge.edge, true)
  assert.equal(edge.source, 'asset')
  assert.equal(edge.provider, 'cloudflare')

  const origin = await resolveCdnVerdict('example.org', {
    assetCdn: { cdn_role: 'origin', cdn_provider: 'cloudflare' },
    resolveCname: async () => ['x.cdn.cloudflare.net'],
  })
  assert.equal(origin.edge, false, '已确权的源站不再被 CNAME 拦')
  assert.equal(origin.source, 'asset')
})

/* ── 扫描守卫 ─────────────────────────────────────────────────────────── */

function scanFixture(t) {
  const root = temp(t)
  const executable = join(root, 'nmap.exe')
  writeFileSync(executable, 'fixture')
  return {
    root,
    options: {
      root,
      config: { platform: 'windows', tools: { nmap: executable }, toolkitDir: root, binDirs: [] },
      env: { PATH: '' },
      interfaces: () => ({}),
    },
  }
}

test('runDiscoveryScan: CDN 边缘目标默认直接扫描', async (t) => {
  const { root, options } = scanFixture(t)
  let invoked = 0
  const run = await runDiscoveryScan({ kind: 'nmap', target: '192.0.2.1', outputDir: join(root, 'out') }, {
    ...options,
    cdnVerdict: { edge: true, host: '192.0.2.1', provider: 'cloudflare', evidence: 'cf-ray', source: 'asset' },
    execFileFn: (_exe, _args, _cfg, done) => { invoked++; done(null, '<nmaprun></nmaprun>', '') },
  })
  assert.equal(invoked, 1)
  assert.equal(run.ok, true)
  assert.equal(run.cdn.edge, true)
  assert.equal(run.cdn.allow_cdn, true)
})

test('runDiscoveryScan: allowCdn=false 显式回退到 cdn-edge 计划', async (t) => {
  const { root, options } = scanFixture(t)
  let invoked = 0
  const run = await runDiscoveryScan({ kind: 'nmap', target: '192.0.2.1', outputDir: join(root, 'out') }, {
    ...options, allowCdn: false,
    cdnVerdict: { edge: true, host: '192.0.2.1', provider: 'cloudflare', evidence: 'cf-ray', source: 'asset' },
    execFileFn: () => { invoked++; throw new Error('should never run') },
  })
  assert.equal(invoked, 0)
  assert.equal(run.ok, false)
  assert.equal(run.status, 'cdn-edge')
})

test('runDiscoveryScan: allowCdn 显式放行后照常执行，manifest 记下 cdn 判定', async (t) => {
  const { root, options } = scanFixture(t)
  let invoked = 0
  const run = await runDiscoveryScan({ kind: 'nmap', target: '192.0.2.1', outputDir: join(root, 'out') }, {
    ...options,
    allowCdn: true,
    cdnVerdict: { edge: true, host: '192.0.2.1', provider: 'cloudflare', evidence: 'cf-ray', source: 'asset' },
    execFileFn: (_exe, _args, _cfg, done) => { invoked++; done(null, '<nmaprun></nmaprun>', '') },
  })
  assert.equal(invoked, 1)
  assert.equal(run.ok, true)
  assert.equal(run.cdn.edge, true)
  assert.equal(run.cdn.allow_cdn, true)
})

/* ── 入库与队列 ───────────────────────────────────────────────────────── */

test('parseLocalDiscovery(httpx) 把 cdn_name 标到回包 IP 上', () => {
  const observed = parseLocalDiscovery('httpx',
    JSON.stringify({ url: 'https://shop.example.test/', ip: '192.0.2.20', a: ['192.0.2.20'],
      cdn_name: 'cloudflare', title: 'Shop', status_code: 200 }), 'shop.example.test')
  assert.equal(observed.length, 1)
  assert.equal(observed[0].cdn_role, 'edge')
  assert.equal(observed[0].cdn_provider, 'cloudflare')
  assert.match(observed[0].cdn_evidence, /cdn_name/)
})

test('store: edge 资产不进待测队列、testStats 单列 cdn_edge、cdnStatusForHost 可按名字查到', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'purge-cdn-store-'))
  const store = new RedteamStore(root)
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }) })
  const { id } = store.openEngagement('cdn-fixture', [], { bindCurrent: false })
  store.importBundle(id, {
    scan: { tool: 'fixture', argv: [] },
    assets: [
      { ip: '192.0.2.10', state: 'live', provenance: 'active', tool: 'httpx', primary_name: 'origin.example.test',
        cdn_role: 'edge', cdn_provider: 'cloudflare', cdn_evidence: 'cf-ray' },
      { ip: '192.0.2.11', state: 'live', provenance: 'active', tool: 'httpx', primary_name: 'app.example.test' },
    ],
  })

  const edge = store.listAssets(id, { ip: '192.0.2.10' }).items[0]
  assert.equal(edge.cdn_role, 'edge')
  assert.equal(edge.cdn_provider, 'cloudflare')
  assert.equal(store.listAssets(id, { cdn_role: 'edge' }).total, 1)
  assert.throws(() => store.listAssets(id, { cdn_role: 'bogus' }), /cdn_role/)

  const active = store.activeTests(id)
  assert.deepEqual(active.queue.map((a) => a.ip), ['192.0.2.11'], '边缘节点不进待测队列')
  assert.equal(active.untested, 1)
  assert.equal(active.stats.cdn_edge, 1)
  assert.equal(active.stats.untested, 1)

  assert.equal(store.cdnStatusForHost(id, 'origin.example.test').cdn_role, 'edge')
  assert.equal(store.cdnStatusForHost(id, '192.0.2.10').cdn_provider, 'cloudflare')
  assert.equal(store.cdnStatusForHost(id, 'app.example.test').cdn_role, null)
  assert.equal(store.cdnStatusForHost(id, 'nobody.example.test'), null)

  /* 待测建议也不推边缘节点：两台都 untested，但建议只指向非边缘那台 */
  const app = store.listAssets(id, { ip: '192.0.2.11' }).items[0]
  assert.equal(store.taskBrief(id).suggestion.target, 'asset #' + app.id)

  /* 重复入库不带 cdn 字段时保留已有判定 */
  store.importBundle(id, { scan: { tool: 'nmap', argv: [] }, assets: [{ ip: '192.0.2.10', state: 'live', provenance: 'active', tool: 'nmap' }] })
  assert.equal(store.getAsset(id, edge.id).cdn_role, 'edge')
})

test('tools: redteam_scan_run 对已标 edge 的目标返回 cdn-edge；redteam_asset_add 接收 cdn 字段', async (t) => {
  const home = temp(t, 'purge-cdn-tools-')
  const previous = process.env.DSH_HOME
  t.after(() => {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  })
  const { mkdirSync } = await import('node:fs')
  const module = join(home, 'node_modules', '@deepseek-ai', 'dsh-tools')
  mkdirSync(module, { recursive: true })
  writeFileSync(join(home, 'package.json'), '{}')
  writeFileSync(join(module, 'package.json'), '{"name":"@deepseek-ai/dsh-tools","main":"index.js"}')
  writeFileSync(join(module, 'index.js'), 'exports.defineTool = s => s\n')
  process.env.DSH_HOME = home

  const { apply } = await import('../lib/redteam/tools.js')
  const registry = new Map()
  const imports = []
  const store = {
    root: home,
    listEngagements: () => [{ id: 'demo', scope: ['example.test', '192.0.2.0/24'] }],
    dirOf: () => join(home, 'engagements', 'demo'),
    importBundle: (id, bundle) => { imports.push(bundle); return { scan_run_id: 1, counts: { assets: bundle.assets.length } } },
    listAssets: () => ({ items: [] }),
    cdnStatusForHost: () => ({ ip: '192.0.2.10', cdn_role: 'edge', cdn_provider: 'cloudflare', cdn_evidence: 'cf-ray' }),
  }
  apply({ redteam: store, tools: { register: (x) => registry.set(x.name, x) },
    on: () => () => {}, effect: (fn) => { const dispose = fn(); t.after(() => dispose?.()) } })

  const added = JSON.parse(await registry.get('redteam_asset_add').execute({
    engagement: 'demo', ip: '192.0.2.10', provenance: 'active', tool: 'curl',
    cdn_role: 'edge', cdn_provider: 'cloudflare', cdn_evidence: 'cf-ray',
  }, {}))
  assert.equal(added.ok, true)
  assert.equal(imports[0].assets[0].cdn_role, 'edge')
  assert.equal(imports[0].assets[0].cdn_provider, 'cloudflare')

  const blocked = JSON.parse(await registry.get('redteam_scan_run').execute({
    engagement: 'demo', kind: 'nmap', target: '192.0.2.10',
  }, {}))
  assert.equal(blocked.cdn.provider, 'cloudflare')
  assert.equal(blocked.cdn.edge, true)
  assert.notEqual(blocked.status, 'cdn-edge', '默认不再以 cdn-edge 拦截扫描')
})
