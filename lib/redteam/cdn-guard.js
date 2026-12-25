/**
 * CDN 边缘识别与源站守卫（扫描侧）。
 *
 * 背景：增强出来的任务书已经会先判 CDN，但真正发流量的扫描器还不知道。
 * 目标在 Cloudflare / CloudFront / Akamai 后面时，nmap / httpx / nuclei 打到的
 * 全是边缘节点：端口、指纹、漏洞都记在别人的机器上，噪声还全落在防护层。
 *
 * 这里做三件事（全部纯函数 + 一个可注入的 DNS 解析）：
 *   1. 从响应头、CNAME、httpx JSON 识别 CDN 服务商；
 *   2. 把判定写进资产（cdn_role = edge | origin）；
 *   3. 扫描前给出裁决：边缘节点默认不扫，除非调用方显式 allow_cdn。
 *
 * 不联网的默认行为：IP 字面量、保留 TLD（.test/.example/.invalid/.localhost）
 * 直接跳过 DNS；只有真实域名的 CNAME 查询走系统解析器，带 1.5 秒超时。
 */
import { promises as dns } from 'node:dns'
import { isIP } from 'node:net'

export const CDN_ROLES = Object.freeze(['edge', 'origin'])

/** CNAME 后缀 → 服务商。命中即认为域名被该 CDN 托管。 */
export const CDN_CNAME_SUFFIXES = Object.freeze([
  // Cloudflare
  ['.cdn.cloudflare.net', 'cloudflare'], ['.cloudflare.net', 'cloudflare'], ['.cloudflare.com', 'cloudflare'],
  // AWS CloudFront
  ['.cloudfront.net', 'cloudfront'],
  // Akamai
  ['.akamaiedge.net', 'akamai'], ['.akamai.net', 'akamai'], ['.akamaitechnologies.com', 'akamai'],
  ['.edgekey.net', 'akamai'], ['.edgesuite.net', 'akamai'], ['.akamaized.net', 'akamai'],
  // Fastly
  ['.fastly.net', 'fastly'], ['.fastlylb.net', 'fastly'],
  // 阿里云 CDN
  ['.kunlunslb.com', 'aliyun'], ['.kunlunslb.net', 'aliyun'], ['.alikunlun.com', 'aliyun'],
  ['.alicdn.com', 'aliyun'], ['.cdn.aliyuncs.com', 'aliyun'],
  // 腾讯云 CDN
  ['.cdn.dnsv1.com', 'tencent'], ['.dnsv1.com', 'tencent'], ['.tcdn.qq.com', 'tencent'],
  ['.cdntip.com', 'tencent'], ['.cdntipnet.com', 'tencent'],
  // 网宿
  ['.wsglb0.com', 'wangsu'], ['.wsglb1.com', 'wangsu'], ['.wscdns.com', 'wangsu'], ['.wsdns1.com', 'wangsu'],
  // 七牛 / 又拍
  ['.qiniudns.com', 'qiniu'], ['.clouddn.com', 'qiniu'], ['.qiniucdn.com', 'qiniu'],
  ['.aicdn.com', 'upyun'], ['.upaiyun.com', 'upyun'],
  // Azure / Google / 其他
  ['.azurefd.net', 'azure'], ['.azureedge.net', 'azure'],
  ['.cdn77.org', 'cdn77'], ['.cdn77.com', 'cdn77'],
  ['.stackpathdns.com', 'stackpath'], ['.hwcdn.net', 'stackpath'],
])

/** 响应头签名：头名小写匹配，值按正则（字符串则按包含）。 */
const HEADER_SIGNATURES = Object.freeze([
  { provider: 'cloudflare', headers: ['cf-ray', 'cf-cache-status'], server: /cloudflare/i },
  { provider: 'cloudfront', headers: ['x-amz-cf-id', 'x-amz-cf-pop'], via: /cloudfront/i },
  { provider: 'akamai', headers: ['x-akamai-request-id', 'x-akamai-session-info', 'x-akamai-transformed', 'akamai-grn'], server: /akamai/i },
  { provider: 'fastly', headers: ['x-fastly-request-id', 'fastly-debug-digest', 'x-served-by'] },
  { provider: 'aliyun', headers: ['ali-swift-global-savetime', 'ali-swift-cachetime', 'eagleid'], via: /kunlun|aliyun/i },
  { provider: 'tencent', headers: ['x-daa-tunnel', 'x-nws-log-uuid'] },
  { provider: 'wangsu', headers: ['x-cache-lookup', 'x-ws-request-id'], via: /wangsu|wsglb/i },
  { provider: 'qiniu', headers: ['x-qiniu-request-id', 'x-qnm-cache'] },
  { provider: 'azure', headers: ['x-azure-ref', 'x-fd-healthprobe'] },
  { provider: 'google', server: /^gws$/i, via: /1\.1 google/i },
])

/** 把各种形状的 headers 统一成「小写名 → 字符串」的 Map。 */
function normalizeHeaders(headers) {
  const map = new Map()
  if (!headers) return map
  if (typeof headers === 'string') {
    for (const line of headers.split(/\r?\n/)) {
      const idx = line.indexOf(':')
      if (idx <= 0) continue
      const name = line.slice(0, idx).trim().toLowerCase()
      const value = line.slice(idx + 1).trim()
      if (name) map.set(name, map.has(name) ? map.get(name) + '; ' + value : value)
    }
    return map
  }
  if (typeof headers === 'object') {
    for (const [name, value] of Object.entries(headers)) {
      if (value === null || value === undefined) continue
      const text = Array.isArray(value) ? value.join('; ') : String(value)
      map.set(String(name).toLowerCase(), text)
    }
  }
  return map
}

/** 从响应头识别 CDN；返回 { provider, evidence } 或 null。 */
export function detectCdnHeaders(headers) {
  const map = normalizeHeaders(headers)
  if (map.size === 0) return null
  for (const sig of HEADER_SIGNATURES) {
    for (const name of sig.headers || []) {
      if (map.has(name)) return { provider: sig.provider, evidence: name + ': ' + String(map.get(name)).slice(0, 80) }
    }
    if (sig.server) {
      const server = map.get('server') || ''
      if (sig.server.test(server)) return { provider: sig.provider, evidence: 'server: ' + server.slice(0, 80) }
    }
    if (sig.via) {
      const via = map.get('via') || ''
      if (sig.via.test(via)) return { provider: sig.provider, evidence: 'via: ' + via.slice(0, 80) }
    }
  }
  return null
}

/** 从 CNAME 目标识别 CDN；返回服务商名或 null。 */
export function detectCdnCname(cname) {
  const value = String(cname ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (!value) return null
  for (const [suffix, provider] of CDN_CNAME_SUFFIXES) {
    if (value === suffix.slice(1) || value.endsWith(suffix)) return provider
  }
  return null
}

/**
 * 从一行 httpx JSON 识别 CDN。httpx 自己会给出 cdn_name / cdn_type，
 * 没开 -cdn 时也能从 header 字段里看签名。
 */
export function detectCdnHttpx(item) {
  if (!item || typeof item !== 'object') return null
  const cdnName = typeof item.cdn_name === 'string' ? item.cdn_name.trim() : ''
  const cdnType = typeof item.cdn_type === 'string' ? item.cdn_type.trim() : ''
  if (cdnName && !/^none$/i.test(cdnName)) {
    return { provider: cdnName.toLowerCase(), evidence: 'httpx cdn_name=' + cdnName }
  }
  if (cdnType && !/^(cdn|none)$/i.test(cdnType)) {
    return { provider: cdnType.toLowerCase(), evidence: 'httpx cdn_type=' + cdnType }
  }
  const fromHeader = detectCdnHeaders(item.header || item.headers)
  if (fromHeader) return fromHeader
  const cnames = Array.isArray(item.cname) ? item.cname : (typeof item.cname === 'string' ? [item.cname] : [])
  for (const cname of cnames) {
    const provider = detectCdnCname(cname)
    if (provider) return { provider, evidence: 'cname ' + cname }
  }
  return null
}

export function normalizeCdnRole(value) {
  const text = String(value ?? '').trim().toLowerCase()
  return CDN_ROLES.includes(text) ? text : null
}

/** 从扫描目标里取出主机名（URL / host:port / 裸域名 / IP 字面量都接受）。 */
export function hostOfTarget(target) {
  const raw = String(target ?? '').trim()
  if (!raw) return ''
  if (isIP(raw.replace(/^\[|\]$/g, ''))) return raw.replace(/^\[|\]$/g, '').toLowerCase()
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'http://' + raw)
    return String(url.hostname || '').replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')
  } catch {
    return ''
  }
}

const RESERVED_TLD = /\.(?:test|example|invalid|localhost)$/i

async function withTimeout(promise, ms) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms) }),
    ])
  } finally { clearTimeout(timer) }
}

async function defaultResolveCname(host) {
  return dns.resolveCname(host)
}

/**
 * 扫描前的 CDN 裁决。
 * @param {string} target 扫描目标
 * @param {{ assetCdn?: {cdn_role?:string, cdn_provider?:string, cdn_evidence?:string}|null,
 *           resolveCname?: (host:string)=>Promise<string[]|string>,
 *           timeoutMs?: number }} [options]
 * @returns {Promise<{ edge:boolean, host:string, provider:string|null, evidence:string, source:string|null }>}
 */
export async function resolveCdnVerdict(target, options = {}) {
  const host = hostOfTarget(target)
  const asset = options.assetCdn || null
  const role = normalizeCdnRole(asset?.cdn_role)
  if (role === 'origin') {
    return { edge: false, host, provider: asset.cdn_provider || null, evidence: '资产已确权为源站', source: 'asset' }
  }
  if (role === 'edge') {
    return { edge: true, host, provider: asset.cdn_provider || null, evidence: asset.cdn_evidence || '资产已标记为 CDN 边缘', source: 'asset' }
  }
  if (!host || isIP(host) || RESERVED_TLD.test(host)) {
    return { edge: false, host, provider: null, evidence: '', source: null }
  }
  const resolve = typeof options.resolveCname === 'function' ? options.resolveCname : defaultResolveCname
  let names = []
  try {
    const result = await withTimeout(Promise.resolve().then(() => resolve(host)), Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 1500)
    names = (Array.isArray(result) ? result : (typeof result === 'string' ? [result] : [])).filter(Boolean)
  } catch { names = [] }
  for (const cname of names) {
    const provider = detectCdnCname(cname)
    if (provider) return { edge: true, host, provider, evidence: 'CNAME ' + cname, source: 'cname' }
  }
  return { edge: false, host, provider: null, evidence: names.join(' -> '), source: names.length ? 'cname' : null }
}
