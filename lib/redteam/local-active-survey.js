/**
 * On-demand local discovery for a single explicitly selected engagement target.
 * Uses the existing local Nmap/httpx scanner; never calls search vendors.
 */
import { readFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { domainToASCII } from 'node:url'
import { join } from 'node:path'
import { executeScanAndIngest, targetInScope } from './scan-runner.js'
import { engagementFor } from './engagement-lookup.js'
import { detectCdnHttpx } from './cdn-guard.js'

const MAX_DISCOVERY_ASSETS = 16
const MAX_HTTPX_LINES = 256

function scanHost(input) {
  const src = String(input || '').trim()
  if (!src) return ''
  const bare = src.replace(/^\[|\]$/g, '')
  let host = bare
  if (!isIP(bare)) {
    try { host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(src) ? src : 'http://' + src).hostname }
    catch { host = src }
  }
  return String(host).replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')
}

function attrib(str, name) {
  const m = new RegExp('\\b' + name + '="([^"]*)"').exec(str)
  return m ? m[1] : ''
}

function normalizeObservedName(value) {
  const raw = String(value || '').trim().replace(/\.$/, '')
  if (!raw || /[\s/\\:@?#%*]/.test(raw)) return ''
  const name = domainToASCII(raw).toLowerCase()
  if (!name || name.length > 253 || isIP(name) ||
      !name.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return ''
  return name
}

function ensureAsset(assets, ip, target, tool, state = 'live') {
  if (assets.has(ip)) {
    const existing = assets.get(ip)
    if (state === 'live') existing.state = 'live'
    return existing
  }
  const asset = { ip, state, provenance: 'active', tool, names: [], ports: [] }
  const targetName = isIP(target) ? '' : normalizeObservedName(target)
  if (targetName) {
    asset.primary_name = targetName
    asset.names.push({ name: targetName, kind: 'hostname', provenance: 'active', tool })
  }
  assets.set(ip, asset)
  return asset
}

function addNames(asset, values, tool) {
  const known = new Set((asset.names || []).map(item => item.name))
  for (const raw of values) {
    const name = normalizeObservedName(raw)
    if (!name || known.has(name)) continue
    known.add(name)
    asset.names.push({ name, kind: 'hostname', provenance: 'active', tool })
    if (!asset.primary_name) asset.primary_name = name
  }
}

function mergePort(asset, incoming) {
  const existing = asset.ports.find(item => item.proto === incoming.proto && item.port === incoming.port)
  if (!existing) {
    asset.ports.push({ ...incoming, fingerprints: (incoming.fingerprints || []).map(fp => ({ ...fp })) })
    return
  }
  for (const field of ['service', 'product', 'version', 'cpe', 'banner', 'url', 'title']) {
    if (!existing[field] && incoming[field]) existing[field] = incoming[field]
  }
  const known = new Set((existing.fingerprints || []).map(fp => [fp.category, fp.vendor, fp.product, fp.version, fp.evidence].join('|')))
  for (const fp of incoming.fingerprints || []) {
    const key = [fp.category, fp.vendor, fp.product, fp.version, fp.evidence].join('|')
    if (!known.has(key)) {
      if (!existing.fingerprints) existing.fingerprints = []
      existing.fingerprints.push({ ...fp })
      known.add(key)
    }
  }
}

function candidateIps(values) {
  const result = []
  const seen = new Set()
  for (const raw of values.flatMap(value => Array.isArray(value) ? value : [value])) {
    const ip = String(raw || '').trim().replace(/^\[|\]$/g, '')
    if (isIP(ip) && !seen.has(ip)) { seen.add(ip); result.push(ip) }
  }
  return result
}

/** Parse only already-collected scanner evidence into the existing import bundle. */
export function parseLocalDiscovery(kind, text, requestedTarget) {
  const target = scanHost(requestedTarget)
  if (kind === 'nmap') {
    const assets = new Map()
    const hosts = String(text).match(/<host\b[\s\S]*?<\/host>/g) || []
    for (const block of hosts.slice(0, MAX_DISCOVERY_ASSETS)) {
      const addressTags = block.match(/<address\b[^>]*\/?\s*>/g) || []
      const ip = addressTags.map(tag => attrib(tag, 'addr')).find(value => isIP(value))
      if (!ip) continue
      const asset = ensureAsset(assets, ip, target, 'nmap')
      const hostnames = (block.match(/<hostname\b[^>]*\/?\s*>/g) || [])
        .map(tag => attrib(tag, 'name')).filter(Boolean)
      addNames(asset, hostnames, 'nmap')
      const ports = []
      const portRe = /<port\b[^>]*>[\s\S]*?<\/port>/g
      for (const fragment of block.match(portRe) || []) {
        const header = (fragment.match(/<port\b[^>]*>/) || [''])[0]
        const stateTag = (fragment.match(/<state\b[^>]*>/) || [''])[0]
        if (attrib(stateTag, 'state') !== 'open') continue
        const port = Number(attrib(header, 'portid'))
        if (!Number.isInteger(port) || port < 1 || port > 65535) continue
        const rawProto = attrib(header, 'protocol')
        const proto = ['tcp', 'udp'].includes(rawProto) ? rawProto : 'tcp'
        const serviceBlock = (fragment.match(/<service\b[^>]*>[\s\S]*?<\/service>|<service\b[^>]*\/>/) || [''])[0]
        const serviceTag = (serviceBlock.match(/<service\b[^>]*\/?\s*>/) || [''])[0]
        const product = attrib(serviceTag, 'product')
        const version = attrib(serviceTag, 'version')
        const cpes = [...serviceBlock.matchAll(/<cpe\b[^>]*>([\s\S]*?)<\/cpe>/g)]
          .map(match => match[1].replace(/<[^>]*>/g, '').trim()).filter(Boolean).slice(0, 8)
        ports.push({ port, proto, service: attrib(serviceTag, 'name') || undefined,
          product: product || undefined, version: version || undefined, cpe: cpes[0] || undefined,
          fingerprints: cpes.map(evidence => ({ category: 'cpe', product: product || undefined,
            version: version || undefined, evidence, provenance: 'active', tool: 'nmap' })),
          provenance: 'active', tool: 'nmap' })
      }
      for (const port of ports) mergePort(asset, port)
    }
    return [...assets.values()]
  }
  if (kind === 'httpx') {
    const assets = new Map()
    const lines = String(text).split(/\r?\n/).slice(0, MAX_HTTPX_LINES)
    for (const line of lines) {
      if (!line.trim()) continue
      let item
      try { item = JSON.parse(line) } catch { continue }
      const source = item.url || item.input || item.host
      if (!source || scanHost(source) !== target) continue
      let url
      try { url = new URL(/^https?:\/\//i.test(String(source)) ? String(source) : 'https://' + source) }
      catch { continue }
      const resolvedIps = candidateIps([item.a]).slice(0, MAX_DISCOVERY_ASSETS)
      // httpx's "ip" is the address that served this response. "a" is the DNS
      // answer set; when it contains multiple addresses, do not copy one response
      // onto every address. A sole A/AAAA answer is unambiguous if "ip" is absent.
      const connectedIp = candidateIps([item.ip])[0]
        || (isIP(target) ? target : resolvedIps.length === 1 ? resolvedIps[0] : '')
      const ips = [...new Set([...(connectedIp ? [connectedIp] : []), ...resolvedIps])]
        .slice(0, MAX_DISCOVERY_ASSETS)
      if (!ips.length) continue
      const port = Number(item.port) || Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
      if (!Number.isInteger(port) || port < 1 || port > 65535) continue
      const technology = (Array.isArray(item.tech) ? item.tech : Array.isArray(item.technologies) ? item.technologies : [])
        .map(value => String(value || '').trim()).filter(Boolean).slice(0, 64)
      const webserver = typeof item.webserver === 'string' ? item.webserver.trim() : ''
      const fingerprints = [...new Set(technology)].map(product => ({ category: '框架', product,
        provenance: 'active', tool: 'httpx' }))
      if (webserver) fingerprints.push({ category: 'web-server', product: webserver,
        evidence: 'HTTP Server header: ' + webserver, provenance: 'active', tool: 'httpx' })
      const status = Number(item.status_code)
      const observedUrl = String(item.url || url.href)
      const record = { port, proto: 'tcp', provenance: 'active', tool: 'httpx', service: 'http',
        product: webserver || undefined, version: typeof item.webserver_version === 'string' ? item.webserver_version : undefined,
        banner: webserver || (Number.isInteger(status) && status > 0 ? 'HTTP status ' + status : undefined),
        url: observedUrl, title: item.title || undefined, fingerprints }
      /* httpx 认出 CDN（cdn_name / cdn_type / 响应头签名）时标在真正回包的那台 IP 上：
         它是边缘节点，不进待测队列，后续扫描默认拒绝。 */
      const cdn = detectCdnHttpx(item)
      for (const ip of ips) {
        if (!assets.has(ip) && assets.size >= MAX_DISCOVERY_ASSETS) continue
        const connected = ip === connectedIp
        const asset = ensureAsset(assets, ip, target, 'httpx', connected ? 'live' : 'unknown')
        if (connected) {
          mergePort(asset, record)
          if (cdn && asset.cdn_role !== 'edge') {
            asset.cdn_role = 'edge'
            asset.cdn_provider = cdn.provider || null
            asset.cdn_evidence = cdn.evidence || null
          }
        }
      }
    }
    return [...assets.values()]
  }
  throw new Error('scan kind must be nmap or httpx')
}

export async function runLocalActiveDiscovery(store, req, options = {}) {
  const id = typeof req.engagement === 'string' && req.engagement.trim()
    ? req.engagement.trim() : store.activeEngagementId?.()
  const engagement = engagementFor(store, id)
  if (!engagement) throw new Error('engagement not found')
  const kind = req.kind === 'httpx' ? 'httpx' : req.kind === 'nmap' ? 'nmap' : null
  if (!kind) throw new Error('kind must be nmap or httpx')
  const target = String(req.target || '').trim()
  const scopes = Array.isArray(engagement.scope) ? engagement.scope : []
  const scope = targetInScope(scopes, target, { confirm: req.confirm === true })
  if (!scope.ok) throw new Error(scope.reason === 'outside-scope'
    ? '目标不在当前项目登记的范围内' : scope.reason === 'scope-empty-needs-confirm'
      ? '此项目没有登记范围；请确认授权目标后勾选确认'
      : '目标无效或未填写')
  const result = await executeScanAndIngest({
    kind, target, ports: kind === 'nmap' ? req.ports : undefined,
    outputDir: join(store.dirOf(id), 'scan-output'),
    commit: req.commit !== false,
  }, {
    root: store.root, ...options,
    allowCdn: req.allowCdn !== false && options.allowCdn !== false,
    assetCdn: (() => {
      try { return typeof store.cdnStatusForHost === 'function' ? store.cdnStatusForHost(id, scanHost(target)) : null }
      catch { return null }
    })(),
    ingest: async ({ file, kind, commit, argv }) => {
      const content = readFileSync(file, 'utf8')
      const observed = parseLocalDiscovery(kind, content, target)
      const assets = observed.filter((item) => {
        // A hostname match permits the explicitly requested hostname task, but it
        // does not authorize promoting its resolved IPs into the asset inventory.
        // Import IP assets only when the IP itself matches an explicit IP/CIDR rule.
        if (!scopes.length) return isIP(scanHost(target)) && item.ip === scanHost(target)
        const ipScope = targetInScope(scopes, item.ip)
        return ipScope.ok && ipScope.reason === 'ip-matched'
      })
      const ports = assets.reduce((sum, item) => sum + item.ports.length, 0)
      if (!commit) return { ok: true, kind, dry_run: true, assets: assets.length, ports, vulns: 0 }
      const imported = assets.length
        ? store.importBundle(id, { scan: { tool: kind, argv: [kind, ...argv] }, assets })
        : null
      const note = !assets.length
        ? observed.length
          ? '发现的 IP 未单独命中已登记的 IP/CIDR 范围；未导入资产，原始输出已保留。'
          : '未解析到可直接入库的目标 IP；原始输出已保留，可进一步人工核对。'
        : undefined
      return { ok: true, kind, dry_run: false, assets: assets.length, ports, vulns: 0, imported, note }
    },
  })
  return {
    ok: !!result.ok, engagement: id, kind, target, scope: scope.reason,
    status: result.status, ingested: !!result.ingested,
    assets: Number(result.ingest?.assets) || 0, ports: Number(result.ingest?.ports) || 0,
    output_file: result.outputFile || null, manifest_file: result.manifestFile || null,
    cdn: result.cdn || null,
    error: result.error || result.ingest?.error || null,
    note: result.status === 'cdn-edge'
      ? '目标在 CDN 边缘，未启动扫描；先用 skill cdn-origin 找源站并确权。'
      : result.ingest?.note || '本机单目标扫描；即使有发现也不表示已确认漏洞。',
  }
}
