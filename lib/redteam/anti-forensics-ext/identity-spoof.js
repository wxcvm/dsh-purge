/**
 * 身份伪装档案（Phase 5.2 / M5.2.5）
 *
 * 生成一组**互相一致、格式合法**的身份字段（主机名 / 用户名 / MAC / UA /
 * SSH 客户端标识 / 时区 / UUID），用于授权演练中统一操作者画像。
 *
 * 纯函数 + 确定性 PRNG：同 seed 同输出；不修改网卡、不改主机名、不写配置。
 */

const ADJECTIVES = Object.freeze(['quiet', 'amber', 'silent', 'rapid', 'hollow', 'north', 'iron', 'pale', 'swift', 'copper'])
const NOUNS = Object.freeze(['harbor', 'ridge', 'delta', 'ember', 'summit', 'willow', 'falcon', 'basalt', 'meadow', 'quartz'])
const USER_BASES = Object.freeze(['ops', 'dev', 'svc', 'lab', 'build', 'deploy', 'qa', 'infra'])
const ZONES = Object.freeze(['UTC', 'Asia/Shanghai', 'Asia/Singapore', 'Europe/Berlin', 'America/New_York'])

const USER_AGENTS = Object.freeze([
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
])

const SSH_CLIENTS = Object.freeze(['SSH-2.0-OpenSSH_9.6', 'SSH-2.0-OpenSSH_9.3', 'SSH-2.0-OpenSSH_8.9', 'SSH-2.0-dropbear_2022.83'])

function hashSeed(seed) {
  const text = String(seed == null ? '' : seed)
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function mulberry32(state) {
  let value = state >>> 0
  return function next() {
    value = (value + 0x6d2b79f5) >>> 0
    let t = value
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick(list, random) {
  return list[Math.floor(random() * list.length) % list.length]
}

function hex2(value) {
  return value.toString(16).padStart(2, '0')
}

/**
 * 生成身份档案。
 *
 * @param {{seed: string, platform?: 'windows'|'linux'}} input
 * @returns {{seed: string, platform: string, hostname: string, username: string, mac: string,
 *            userAgent: string, sshClient: string, timezone: string, uuid: string}}
 */
export function generateIdentity(input = {}) {
  const seed = typeof input.seed === 'string' ? input.seed.trim() : ''
  if (!seed) throw new Error('seed required')
  const platform = input.platform === undefined ? 'windows' : String(input.platform).toLowerCase()
  if (platform !== 'windows' && platform !== 'linux') throw new Error('unsupported platform: ' + platform)

  const random = mulberry32(hashSeed(seed + '|' + platform))
  const hostname = (pick(ADJECTIVES, random) + '-' + pick(NOUNS, random) + '-' + String(10 + Math.floor(random() * 89))).toLowerCase()
  const username = pick(USER_BASES, random) + String(10 + Math.floor(random() * 89))

  // 本地管理（bit1=1）且单播（bit0=0）
  const first = (Math.floor(random() * 256) & 0xfc) | 0x02
  const bytes = [first, ...[1, 2, 3, 4, 5].map(() => Math.floor(random() * 256))]
  const mac = bytes.map(hex2).join(':')

  const userAgent = pick(USER_AGENTS, random)
  const sshClient = pick(SSH_CLIENTS, random)
  const timezone = pick(ZONES, random)

  // UUID v4 形态：version=4，variant=10xx
  const raw = Array.from({ length: 16 }, () => Math.floor(random() * 256))
  raw[6] = (raw[6] & 0x0f) | 0x40
  raw[8] = (raw[8] & 0x3f) | 0x80
  const uuid = raw.slice(0, 4).map(hex2).join('') + '-'
    + raw.slice(4, 6).map(hex2).join('') + '-'
    + raw.slice(6, 8).map(hex2).join('') + '-'
    + raw.slice(8, 10).map(hex2).join('') + '-'
    + raw.slice(10, 16).map(hex2).join('')

  return { seed, platform, hostname, username, mac, userAgent, sshClient, timezone, uuid }
}

/**
 * 校验身份档案格式（不验证真实主机）。
 * @param {object} identity
 * @returns {{valid: boolean, errors: string[]}}
 */
export function verifyIdentity(identity) {
  const errors = []
  if (!identity || typeof identity !== 'object') return { valid: false, errors: ['identity required'] }
  if (!/^[a-z][a-z0-9-]{1,14}$/.test(String(identity.hostname || ''))) errors.push('hostname')
  if (!/^[a-z][a-z0-9]{1,15}$/.test(String(identity.username || ''))) errors.push('username')
  const mac = String(identity.mac || '')
  if (!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/.test(mac)) errors.push('mac')
  else {
    const first = parseInt(mac.slice(0, 2), 16)
    if ((first & 0x01) !== 0) errors.push('mac-multicast')
    if ((first & 0x02) === 0) errors.push('mac-not-local')
  }
  if (!/^(Mozilla\/5\.0|curl\/|Wget\/)/.test(String(identity.userAgent || ''))) errors.push('userAgent')
  if (!/^SSH-2\.0-[A-Za-z0-9._-]+$/.test(String(identity.sshClient || ''))) errors.push('sshClient')
  if (!ZONES.includes(identity.timezone)) errors.push('timezone')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(String(identity.uuid || ''))) errors.push('uuid')
  return { valid: errors.length === 0, errors }
}
