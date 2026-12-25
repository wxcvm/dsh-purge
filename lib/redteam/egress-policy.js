/**
 * 出口策略（Egress Policy）——「按任务选择出口」的单一事实源。
 *
 * 上游的模型不是「全局代理」也不是「全局直连」，而是：
 *   1. 默认本机执行、直连；
 *   2. 只有出现 WAF / 封禁 / 高频风险时，才在**单条命令**上临时指定代理；
 *   3. 原始套接字工具（nmap / masscan）不接受用户态代理，只能直连或换执行主机；
 *   4. 内网流量走专用隧道（suo5 / frp / chisel），与公网出口无关。
 *
 * 本模块把这份模型变成可计算的东西：给一个工具名与当前可用的两个本地入口
 * （HTTP 代理端口、SOCKS5 端口），返回这条命令应当追加的参数、应当避免的写法，
 * 以及「这个工具根本没法走代理」的明确结论。
 *
 * 边界：
 *   · 纯函数：不建连、不探测、不读 process.env、不写任何配置；
 *   · 不生成凭据，也不把凭据拼进命令行；
 *   · 不认识工具时不猜，返回 supported:false 与原因。
 */

/** 代理入口协议。 */
export const EGRESS_ENTRIES = Object.freeze(['http', 'socks5'])

/** 递归冻结，避免调用方运行时改写能力矩阵。 */
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

/**
 * 工具能力矩阵。
 *
 * 字段含义：
 *   http      —— 该工具接受 HTTP 代理时的参数形态；null 表示不支持
 *   socks5    —— 该工具接受 SOCKS5 时的参数形态；null 表示不支持
 *   rawSocket —— 依赖原始套接字，用户态代理无法承载
 *   note      —— 给人和给模型的判定依据
 */
export const EGRESS_TOOL_MATRIX = deepFreeze({
  curl: {
    http: { flag: '--proxy', style: 'url' },
    socks5: { flag: '--proxy', style: 'url' },
    note: '请求层工具，HTTP 与 SOCKS5 都能承载',
  },
  ffuf: {
    http: { flag: '-x', style: 'url' },
    socks5: { flag: '-x', style: 'url' },
    note: '吞吐受代理影响，爆破前先降 rate',
  },
  nuclei: {
    http: { flag: '-proxy', style: 'url' },
    socks5: { flag: '-proxy', style: 'url' },
    note: '不同协议模板的代理兼容性不同，原始 TCP 模板不会被代理接管',
  },
  httpx: {
    http: { flag: '-proxy', style: 'url' },
    socks5: { flag: '-proxy', style: 'url' },
    note: '以 IP 为输入的探测在代理模式下可能失效；本机解析器偶发挂起，优先 remote',
  },
  sqlmap: {
    http: { flag: '--proxy', style: 'url' },
    socks5: { flag: '--proxy', style: 'url' },
    note: '请求层可用；--tor 之类不要与显式代理混用',
  },
  gogo: {
    http: null,
    socks5: { flag: '--proxy', style: 'url' },
    note: '只认 SOCKS5；ICMP 等非 TCP 探测不由代理接管',
  },
  fscan: {
    http: null,
    socks5: { flag: '-socks5', style: 'hostport' },
    note: '只认 SOCKS5 的 host:port 形式；原始探测不等于代理流量',
  },
  nmap: {
    http: null,
    socks5: null,
    rawSocket: true,
    note: '本机 connect 模式下 --proxies 实测被完全忽略（指向死端口仍报 open），不得注入',
  },
  masscan: {
    http: null,
    socks5: null,
    rawSocket: true,
    note: '依赖 RAW socket，只能直连或 transport=remote',
  },
  netspy: {
    http: null,
    socks5: null,
    rawSocket: true,
    note: '原始套接字探测，用户态代理无法承载',
  },
})

/** 只读副本，给面板 / 工具返回值用。 */
export function listToolCapabilities() {
  return Object.entries(EGRESS_TOOL_MATRIX).map(([tool, entry]) => ({
    tool,
    http: entry.http ? entry.http.flag : null,
    socks5: entry.socks5 ? entry.socks5.flag : null,
    rawSocket: entry.rawSocket === true,
    supported: Boolean(entry.http || entry.socks5),
    note: entry.note,
  }))
}

/** 把端口归一化成 1..65535 的整数；其余一律 null。 */
function portOf(value) {
  const port = Number(value)
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null
}

/**
 * 归一化本地出口入口。
 * 只接受回环地址：这两个入口永远由 purge 自己监听，不是任意远端代理。
 *
 * @param {{httpPort?: number, socksPort?: number, host?: string}} [raw]
 * @returns {{http: {protocol: 'http', host: string, port: number, url: string}|null,
 *            socks5: {protocol: 'socks5', host: string, port: number, url: string}|null}}
 */
export function normalizeEntries(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const host = '127.0.0.1'
  const httpPort = portOf(source.httpPort)
  const socksPort = portOf(source.socksPort)
  return {
    http: httpPort === null ? null : { protocol: 'http', host, port: httpPort, url: 'http://' + host + ':' + httpPort },
    socks5: socksPort === null ? null : { protocol: 'socks5', host, port: socksPort, url: 'socks5://' + host + ':' + socksPort },
  }
}

function entryValue(entry, style) {
  return style === 'hostport' ? entry.host + ':' + entry.port : entry.url
}

/**
 * 为一条命令规划出口。
 *
 * @param {string} tool 工具名（大小写不敏感）
 * @param {ReturnType<typeof normalizeEntries>} entries
 * @param {{prefer?: 'http'|'socks5', requireProxy?: boolean}} [options]
 *   prefer        优先使用哪个入口；默认优先 HTTP，缺失时退回 SOCKS5
 *   requireProxy  严格出口：没有可用入口时报 supported:false + blocked:true
 * @returns {{tool: string, mode: 'direct'|'proxy'|'unsupported'|'blocked',
 *            entry: 'http'|'socks5'|null, args: string[], reason: string,
 *            supported: boolean, blocked: boolean}}
 */
export function planToolEgress(tool, entries, options = {}) {
  const name = String(tool || '').trim().toLowerCase()
  const capability = EGRESS_TOOL_MATRIX[name]
  const requireProxy = options.requireProxy === true
  const available = entries && typeof entries === 'object' ? entries : normalizeEntries()
  const order = options.prefer === 'socks5' ? ['socks5', 'http'] : ['http', 'socks5']

  if (!capability) {
    return {
      tool: name, mode: requireProxy ? 'blocked' : 'unsupported', entry: null, args: [], supported: false, blocked: requireProxy,
      reason: requireProxy
        ? '未知工具「' + (name || '(空)') + '」：严格出口下无法确认代理注入方式，拒绝直连'
        : '未知工具「' + (name || '(空)') + '」：不猜测它是否支持代理，按直连处理并需人工确认',
    }
  }

  for (const kind of order) {
    const form = capability[kind]
    const entry = available[kind]
    if (!form || !entry) continue
    return {
      tool: name,
      mode: 'proxy',
      entry: kind,
      args: [form.flag, entryValue(entry, form.style)],
      supported: true,
      blocked: false,
      reason: '经 ' + kind + ' 入口 ' + entry.host + ':' + entry.port + ' 出网',
    }
  }

  const noEntry = capability.http || capability.socks5
  if (noEntry) {
    return {
      tool: name,
      mode: requireProxy ? 'blocked' : 'direct',
      entry: null,
      args: [],
      supported: false,
      blocked: requireProxy,
      reason: requireProxy
        ? '该工具支持代理，但当前没有可用的本地出口入口；严格出口下拒绝直连'
        : '当前没有可用的本地出口入口，本次从本机直连',
    }
  }

  return {
    tool: name,
    mode: requireProxy ? 'blocked' : 'direct',
    entry: null,
    args: [],
    supported: false,
    blocked: requireProxy,
    reason: (capability.rawSocket ? '原始套接字工具，用户态代理无法承载' : '该工具不支持代理') + '：'
      + (requireProxy
        ? '严格出口下拒绝执行，请关闭严格出口、改用远程执行或换等价工具'
        : capability.note),
  }
}

/**
 * 一次规划里所有工具的出口形态，用于面板与 agent 的命令级注入。
 *
 * @param {ReturnType<typeof normalizeEntries>} entries
 * @param {{requireProxy?: boolean}} [options]
 */
export function planAllTools(entries, options = {}) {
  const requireProxy = options.requireProxy === true
  const plans = listToolCapabilities().map((item) => ({
    ...planToolEgress(item.tool, entries, { requireProxy }),
    note: EGRESS_TOOL_MATRIX[item.tool].note,
  }))
  return {
    entries: {
      http: entries && entries.http ? entries.http.url : null,
      socks5: entries && entries.socks5 ? entries.socks5.url : null,
    },
    requireProxy,
    proxyable: plans.filter((plan) => plan.mode === 'proxy').map((plan) => plan.tool),
    unsupported: plans.filter((plan) => plan.mode !== 'proxy').map((plan) => plan.tool),
    plans,
  }
}

/**
 * 上游口径的命令级用法：只内联在这一条命令上，不 export、不写配置文件。
 *
 * @param {ReturnType<typeof normalizeEntries>} entries
 * @param {{target?: string}} [options]
 */
export function perCommandExamples(entries, options = {}) {
  const target = String(options.target || 'https://target.example.com/')
  const lines = []
  if (entries && entries.http) {
    lines.push('curl -s --proxy "' + entries.http.url + '" --max-time 15 -I "' + target + '"')
    lines.push('nuclei -u "' + target + '" -proxy "' + entries.http.url + '" -rate-limit 20')
    lines.push('ffuf -u "' + target + '/FUZZ" -w wordlist.txt -x "' + entries.http.url + '" -rate 20')
  }
  if (entries && entries.socks5) {
    lines.push('gogo -i "' + target + '" --proxy "' + entries.socks5.url + '"')
    lines.push('fscan -h "' + target + '" -socks5 ' + entries.socks5.host + ':' + entries.socks5.port)
  }
  if (lines.length === 0) lines.push('# 出口层未监听：本机直连；需要换出口时先启用出口层或使用隧道')
  lines.push('# 反例：export http_proxy=… / 改系统代理 / 改 .curlrc —— 一律不要写')
  return {
    lines,
    inlineEnv: entries && entries.http
      ? 'http_proxy="' + entries.http.url + '" https_proxy="' + entries.http.url + '" <command>'
      : null,
    notProxyable: ['nmap', 'masscan', 'netspy'].map((tool) => ({
      tool,
      reason: EGRESS_TOOL_MATRIX[tool].note,
    })),
  }
}

export default {
  EGRESS_ENTRIES,
  EGRESS_TOOL_MATRIX,
  listToolCapabilities,
  normalizeEntries,
  planToolEgress,
  planAllTools,
  perCommandExamples,
}
