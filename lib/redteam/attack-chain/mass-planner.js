/**
 * 大规模目标规划（Phase 4.1 / M4.1.5）
 *
 * 把 CIDR 展开成目标清单、按并发分批、应用排除项。纯计算：
 * 不扫描、不探测、不建立任何连接。
 *
 * 口径：
 *   - 仅 IPv4；prefix 0–32；
 *   - /31 与 /32 不剔除网络/广播地址，其余剔除首尾；
 *   - 展开数量受 maxHosts 限制（1–4096），超出即截断并在 summary 标注；
 *   - 端口 1–65535，去重，最多 100 个。
 */

function parseIpv4(text) {
  const parts = String(text).split('.')
  if (parts.length !== 4) return null
  const bytes = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const value = Number(part)
    if (value < 0 || value > 255) return null
    bytes.push(value)
  }
  return bytes
}

function ipFromNumber(value) {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join('.')
}

function parseCidr(cidr) {
  const text = String(cidr || '').trim()
  const [ipPart, prefixPart] = text.split('/')
  const bytes = parseIpv4(ipPart)
  if (!bytes) throw new Error('invalid cidr ip: ' + ipPart)
  const prefix = Number(prefixPart)
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) throw new Error('invalid cidr prefix')
  const base = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return { base: (base & mask) >>> 0, prefix, network: ipFromNumber(base & mask) }
}

/**
 * 展开 CIDR。
 * @param {string} cidr
 * @param {{maxHosts?: number}} [options]
 */
export function expandCidr(cidr, options = {}) {
  const maxHosts = Number.isFinite(options.maxHosts) ? Math.max(1, Math.min(4096, Math.trunc(options.maxHosts))) : 256
  const { base, prefix } = parseCidr(cidr)
  const size = prefix === 32 ? 1 : Math.pow(2, 32 - prefix)
  const skipEdges = prefix <= 30
  const first = skipEdges ? base + 1 : base
  const last = skipEdges ? base + size - 2 : base + size - 1

  const hosts = []
  let truncated = false
  for (let value = first; value <= last; value += 1) {
    if (hosts.length >= maxHosts) { truncated = true; break }
    hosts.push(ipFromNumber(value))
  }
  return { hosts, truncated, prefix, size }
}

/**
 * 规划批量目标。
 *
 * @param {{cidr: string, ports?: number[], concurrency?: number, maxHosts?: number, exclude?: string[]}} input
 * @returns {{schemaVersion: number, targets: string[], ports: number[], batches: {index: number, targets: string[]}[], summary: object, note: string}}
 */
export function planMassTargets(input = {}) {
  if (typeof input.cidr !== 'string' || !input.cidr.includes('/')) throw new Error('cidr required')
  const concurrency = Number.isFinite(input.concurrency) ? Math.max(1, Math.min(64, Math.trunc(input.concurrency))) : 10
  const expanded = expandCidr(input.cidr, { maxHosts: input.maxHosts })

  const ports = []
  if (input.ports !== undefined) {
    if (!Array.isArray(input.ports)) throw new Error('ports must be an array')
    for (const raw of input.ports) {
      const port = Number(raw)
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid port: ' + String(raw))
      if (!ports.includes(port)) ports.push(port)
    }
    if (ports.length > 100) throw new Error('too many ports (max 100)')
  }

  const exclude = Array.isArray(input.exclude) ? input.exclude.map(String) : []
  const excludeHosts = new Set()
  for (const item of exclude) {
    if (item.includes('/')) {
      const range = expandCidr(item, { maxHosts: 4096 })
      for (const host of range.hosts) excludeHosts.add(host)
    } else {
      if (!parseIpv4(item)) throw new Error('invalid exclude: ' + item)
      excludeHosts.add(item)
    }
  }

  const targets = expanded.hosts.filter((host) => !excludeHosts.has(host))
  const batches = []
  for (let index = 0; index < targets.length; index += concurrency) {
    batches.push({ index: batches.length + 1, targets: targets.slice(index, index + concurrency) })
  }

  return {
    schemaVersion: 1,
    targets,
    ports,
    batches,
    summary: {
      cidr: input.cidr,
      expanded: expanded.hosts.length,
      excluded: excludeHosts.size,
      targets: targets.length,
      batches: batches.length,
      concurrency,
      truncated: expanded.truncated,
    },
    note: '只读规划：未发起扫描或连接；目标是否可达与端口是否开放以实际执行结果为准',
  }
}
