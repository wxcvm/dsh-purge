import { isIP } from 'node:net'

export function ipBytes(value) {
  const raw = String(value || '').trim().replace(/^\[|\]$/g, '')
  const family = isIP(raw)
  if (family === 4) return raw.split('.').map(Number)
  if (family !== 6) return null
  const expand = (part) => {
    if (!part) return []
    const groups = part.split(':')
    const last = groups.at(-1)
    if (last?.includes('.')) {
      groups.pop()
      const v4 = ipBytes(last)
      if (!v4) return null
      groups.push(((v4[0] << 8) | v4[1]).toString(16), ((v4[2] << 8) | v4[3]).toString(16))
    }
    return groups
  }
  const halves = raw.split('::')
  if (halves.length > 2) return null
  const left = expand(halves[0]), right = halves.length === 2 ? expand(halves[1]) : []
  if (!left || !right) return null
  const missing = 8 - left.length - right.length
  if ((halves.length === 2 && missing < 1) || (halves.length === 1 && missing !== 0)) return null
  const words = [...left, ...Array(missing).fill('0'), ...right]
  return words.flatMap((word) => {
    const value = Number.parseInt(word, 16)
    return [value >>> 8, value & 255]
  })
}

function compare(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  return 0
}

function rangeOf(cidr) {
  const [address, prefixText, ...extra] = String(cidr || '').trim().split('/')
  const bytes = ipBytes(address)
  const prefix = Number(prefixText)
  if (!bytes || extra.length || !Number.isInteger(prefix) || prefix < 0 || prefix > bytes.length * 8) throw new Error('invalid CIDR: ' + cidr)
  const start = bytes.slice(), end = bytes.slice()
  for (let bit = prefix; bit < bytes.length * 8; bit++) {
    const index = Math.floor(bit / 8), mask = 1 << (7 - bit % 8)
    start[index] &= ~mask
    end[index] |= mask
  }
  return { start, end }
}

export function networkWithinScope(network, scopes = []) {
  const range = rangeOf(network)
  for (const scope of scopes) {
    const rule = String(scope || '').trim()
    const candidate = rule.includes('/') ? rangeOf(rule) : (() => {
      const bytes = ipBytes(rule)
      return bytes ? { start: bytes, end: bytes } : null
    })()
    if (!candidate || candidate.start.length !== range.start.length) continue
    if (compare(range.start, candidate.start) >= 0 && compare(range.end, candidate.end) <= 0) return true
  }
  return false
}

export function validateCampaignScope(startingHost, targetNetwork, scopes = [], confirm = false) {
  if (!Array.isArray(scopes) || scopes.length === 0) return { ok: true, reason: confirm === true ? 'scope-empty-confirmed' : 'scope-empty-open' }
  if (!ipBytes(startingHost)) return { ok: false, reason: 'starting-host-not-ip' }
  if (!networkWithinScope(targetNetwork, scopes)) return { ok: false, reason: 'target-network-outside-scope' }
  if (!networkWithinScope(`${startingHost}/${ipBytes(startingHost).length * 8}`, scopes)) return { ok: false, reason: 'starting-host-outside-scope' }
  return { ok: true }
}
