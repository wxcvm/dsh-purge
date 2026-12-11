/**
 * 链路层指纹（network fingerprint）
 *
 * 目标主机的日志清干净了，流量侧还留着：TLS 指纹（JA3/JA4）、HTTP/2 SETTINGS、
 * Client Hints、DNS 查询、出口 IP 与时间相关性。这一层管的是"从网络侧还能不能
 * 把这次操作和别的操作串起来"。
 *
 * 纯计算：不建连、不发包、不读网卡。指纹用**结构化描述**（cipher 顺序、
 * extensions、ALPN），不编造 JA3 哈希——哈希要按实际实现算，写死一个数只会误导。
 */

export const FINGERPRINT_FAMILIES = Object.freeze([
  {
    id: 'chrome',
    label: 'Chromium 系',
    alpn: ['h2', 'http/1.1'],
    ua: (major) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
    chPlatform: '"Windows"',
    chMobile: '?0',
    note: 'h2 SETTINGS 与 GREASE 值决定 JA4，改 UA 不改 TLS 会自相矛盾',
  },
  {
    id: 'firefox',
    label: 'Firefox',
    alpn: ['h2', 'http/1.1'],
    ua: (major) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${major}.0) Gecko/20100101 Firefox/${major}.0`,
    chPlatform: null,
    chMobile: null,
    note: 'Firefox 不发 Client Hints；补 CH 头反而暴露',
  },
  {
    id: 'safari',
    label: 'Safari',
    alpn: ['h2', 'http/1.1'],
    ua: (major) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${major}.0 Safari/605.1.15`,
    chPlatform: null,
    chMobile: null,
    note: '只在 macOS 上自洽；Linux 上跑 Safari UA 是明显伪装',
  },
  {
    id: 'curl',
    label: 'curl / 脚本',
    alpn: ['http/1.1'],
    ua: (major) => `curl/${major}.0.0`,
    chPlatform: null,
    chMobile: null,
    note: '默认无 h2、无 CH；若要 h2 需显式 --http2',
  },
])

/** 常见指纹不一致组合。 */
export const FINGERPRINT_CONFLICTS = Object.freeze([
  { id: 'ch-without-browser', when: (p) => p.clientHints && !p.family?.startsWith('chrome'), note: '非 Chromium 浏览器发 Client Hints' },
  { id: 'ua-without-tls', when: (p) => p.family === 'chrome' && !p.tlsProfile, note: 'UA 说是 Chrome，TLS 却不是 Chromium 套件' },
  { id: 'alpn-h2-mismatch', when: (p) => p.requestedHttp2 && !(p.profile?.alpn || []).includes('h2'), note: '请求 h2 但 ALPN 不含 h2' },
  { id: 'platform-token-mismatch', when: (p) => p.osHint && p.uaPlatform && p.osHint !== p.uaPlatform, note: 'sec-ch-ua-platform 与 UA 平台标记不一致' },
])

function hash32(text) {
  let hash = 2166136261
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash >>> 0
}

function pick(list, seed) {
  return list[hash32(String(seed)) % list.length]
}

function platformTokenOf(userAgent) {
  const text = String(userAgent)
  if (/Windows NT/i.test(text)) return '"Windows"'
  if (/Macintosh|Mac OS X/i.test(text)) return '"macOS"'
  if (/Android/i.test(text)) return '"Android"'
  if (/Linux/i.test(text)) return '"Linux"'
  return null
}

/**
 * 确定性生成一份链路指纹档案。同 seed 同输出。
 *
 * @param {{seed: string, family?: string, major?: number, osHint?: string, clientHints?: boolean}} input
 */
export function fingerprintProfile(input = {}) {
  const seed = String(input.seed || 'default')
  const family = input.family
    ? FINGERPRINT_FAMILIES.find((item) => item.id === input.family)
    : pick(FINGERPRINT_FAMILIES, seed)
  if (!family) throw new Error('未知指纹族：' + input.family)
  const major = Number.isInteger(input.major) ? input.major : 120 + (hash32(seed) % 18)
  const ua = family.ua(major)
  const uaPlatform = platformTokenOf(ua)
  const clientHints = input.clientHints === undefined
    ? family.id === 'chrome'
    : input.clientHints === true
  return {
    schemaVersion: 1,
    seed,
    family: family.id,
    major,
    userAgent: ua,
    clientHints,
    tlsProfile: {
      alpn: [...family.alpn],
      // 只描述结构，不给哈希：JA3/JA4 必须由实际实现算。
      cipherOrder: family.id === 'chrome' ? 'GREASE→AES128-GCM→AES256-GCM→CHACHA20' : 'AES128-GCM→AES256-GCM→CHACHA20',
      extensions: family.id === 'chrome' ? ['GREASE', 'SNI', 'ALPN', 'supported_versions', 'key_share', 'signature_algorithms'] : ['SNI', 'ALPN', 'supported_versions', 'key_share'],
    },
    http2: {
      enable: family.alpn.includes('h2'),
      settings: family.id === 'chrome'
        ? { HEADER_TABLE_SIZE: 65536, ENABLE_PUSH: 0, MAX_CONCURRENT_STREAMS: 1000, INITIAL_WINDOW_SIZE: 6291456, MAX_HEADER_LIST_SIZE: 262144 }
        : { HEADER_TABLE_SIZE: 65536, ENABLE_PUSH: 0, MAX_CONCURRENT_STREAMS: 100 },
    },
    headers: clientHints && family.chPlatform
      ? {
        'sec-ch-ua': `"Chromium";v="${major}"`,
        'sec-ch-ua-mobile': family.chMobile || '?0',
        'sec-ch-ua-platform': input.osHint || family.chPlatform,
      }
      : {},
    dns: { mode: 'doh', ecs: 'suppress', note: 'DoH + 关闭 ECS，避免解析器把客户端网段带给权威服务器' },
    note: family.note,
  }
}

/**
 * 自洽性检查。observed 是实际抓到的值（可选）。
 *
 * @param {{profile: object, requestedHttp2?: boolean, osHint?: string, observed?: object}} input
 */
export function auditFingerprintCoherence(input = {}) {
  const profile = input.profile
  if (!profile) throw new Error('profile required')
  const family = FINGERPRINT_FAMILIES.find((item) => item.id === profile.family)
  const uaPlatform = platformTokenOf(profile.userAgent)
  const context = {
    family: profile.family,
    profile,
    clientHints: Boolean(profile.clientHints),
    tlsProfile: profile.tlsProfile,
    requestedHttp2: input.requestedHttp2 === true,
    osHint: input.osHint || profile.headers?.['sec-ch-ua-platform'] || null,
    uaPlatform,
  }
  const conflicts = FINGERPRINT_CONFLICTS
    .filter((rule) => rule.when(context))
    .map((rule) => ({ id: rule.id, note: rule.note }))

  const observed = input.observed || {}
  if (observed.userAgent && observed.userAgent !== profile.userAgent) {
    conflicts.push({ id: 'observed-ua-drift', note: '抓到的 UA 与档案不一致' })
  }
  if (observed.alpn && profile.tlsProfile?.alpn && !observed.alpn.some((item) => profile.tlsProfile.alpn.includes(item))) {
    conflicts.push({ id: 'observed-alpn-drift', note: '抓到的 ALPN 与档案无交集' })
  }

  return {
    schemaVersion: 1,
    family: profile.family,
    coherent: conflicts.length === 0,
    conflicts,
    missingChromeHints: profile.family === 'chrome' && !profile.clientHints,
    familyNote: family?.note || null,
    note: 'coherent 只表示档案内部自洽，不表示目标侧认不出。',
  }
}

/**
 * 出口绑定：一个出口只服务一个目标，避免把两次行动串到同一个 IP 上。
 *
 * @param {{assets?: object[], exits?: object[], rotateOn?: 'never'|'per-hour'|'per-phase'}} input
 */
export function planExitBinding(input = {}) {
  const assets = Array.isArray(input.assets) ? input.assets.map((item) => String(item?.id ?? item)) : []
  const exits = Array.isArray(input.exits) ? input.exits.map((item) => String(item?.id ?? item)) : []
  const rotateOn = ['never', 'per-hour', 'per-phase'].includes(input.rotateOn) ? input.rotateOn : 'per-phase'

  const pairs = []
  const conflicts = []
  const used = new Set()
  const unassigned = []

  for (const asset of assets) {
    const exit = exits.find((candidate) => !used.has(candidate))
    if (!exit) { unassigned.push(asset); continue }
    used.add(exit)
    pairs.push({ asset, exit, rotateOn })
  }

  // 显式检测"同一出口被多个目标复用"：调用方可能已经分配过。
  const explicit = Array.isArray(input.assignments) ? input.assignments : []
  const exitOwners = new Map()
  for (const row of explicit) {
    const exit = String(row?.exit ?? '')
    const asset = String(row?.asset ?? '')
    if (!exit || !asset) continue
    if (!exitOwners.has(exit)) exitOwners.set(exit, new Set())
    exitOwners.get(exit).add(asset)
  }
  for (const [exit, owners] of exitOwners) {
    if (owners.size > 1) conflicts.push({ id: 'exit-reuse', exit, assets: [...owners], note: '同一出口服务多个目标：时间相关性可把两次行动串起来' })
  }

  return {
    schemaVersion: 1,
    pairs,
    conflicts,
    unassigned,
    shortfall: unassigned.length,
    rotateOn,
    note: unassigned.length > 0
      ? '出口不足：宁可分批做，也不要让两个目标共用一个出口。'
      : '每个目标独占一个出口；rotateOn 只决定同一行动内的轮换节奏。',
  }
}

/**
 * DNS 泄漏面判断。
 * @param {{servers?: string[], mode?: 'plain'|'doh'|'dot'|'unknown', ecs?: boolean, proxyDns?: boolean}} input
 */
export function auditDnsLeak(input = {}) {
  const servers = Array.isArray(input.servers) ? input.servers.map(String) : []
  const mode = ['plain', 'doh', 'dot', 'unknown'].includes(input.mode) ? input.mode : 'unknown'
  const findings = []
  if (mode === 'plain') findings.push({ id: 'plaintext-dns', note: '明文 DNS：解析器能看到全部查询；ECS 还会带上客户端网段' })
  if (input.ecs === true) findings.push({ id: 'ecs-enabled', note: 'ECS 开启会把网段暴露给权威服务器' })
  if (input.proxyDns === false) findings.push({ id: 'dns-bypasses-proxy', note: 'DNS 不走代理：域名解析绕过出口，等于自己报位置' })
  const local = servers.filter((server) => /^(?:127\.|::1|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(server))
  if (local.length) findings.push({ id: 'local-resolver', value: local, note: '本机/内网解析器：查询日志会落在本地或内网 DNS' })
  return {
    schemaVersion: 1,
    mode,
    servers,
    findings,
    safe: findings.length === 0,
    note: '只看调用方给的值；未实测解析链路。',
  }
}
