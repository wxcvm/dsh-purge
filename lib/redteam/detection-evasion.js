/**
 * 网络检测规避规划（Phase 6.2 / M6.2.1）
 *
 * 两件事：
 *   1. `planDetectionEvasion`：按网络检测面（IDS/IPS 签名、WAF、NDR、NetFlow、
 *      TLS 指纹、DNS 模式）给出遥测项、已知缺口与方向性动作，全部标 not-verified；
 *   2. `planRequestCadence` / `assessCadence`：生成确定性请求节律并评估规律性，
 *      避免"过于整齐"本身成为特征。
 *
 * 纯规划/纯统计：不发送请求、不连接目标。
 */

export const DETECTION_SURFACES = Object.freeze([
  {
    id: 'ids-signature',
    name: 'IDS/IPS 签名',
    telemetry: ['payload 特征串', '协议异常', '已知 CVE 请求模式'],
    gaps: ['加密流量内部', '分片/重组差异', '慢速扫描'],
    actions: ['避免使用公开 PoC 的原始 payload 形态', '关注分片与重组差异'],
    verification: 'not-verified',
  },
  {
    id: 'waf',
    name: 'WAF',
    telemetry: ['请求频率', '参数异常', 'UA/指纹', '攻击特征'],
    gaps: ['编码变形', '分块传输', '参数污染'],
    actions: ['控制单 IP 频率', '保持 UA 与 TLS 指纹一致'],
    verification: 'not-verified',
  },
  {
    id: 'ndr',
    name: 'NDR / 流量分析',
    telemetry: ['连接时长', '上下行比', '端口分布', 'JA3/JA4'],
    gaps: ['协议伪装', '长连接复用', '合法 CDN 前置'],
    actions: ['避免固定端口与固定时长', '复用连接降低新连接频率'],
    verification: 'not-verified',
  },
  {
    id: 'netflow-volume',
    name: 'NetFlow 体量基线',
    telemetry: ['字节量', '包速率', '目标多样性'],
    gaps: ['低速长期', '分布式出口', '业务时段错峰'],
    actions: ['控制包速率与并发', '错开业务高峰'],
    verification: 'not-verified',
  },
  {
    id: 'tls-fingerprint',
    name: 'TLS 指纹',
    telemetry: ['JA3/JA4', 'SNI', '证书链特征'],
    gaps: ['真实浏览器指纹复用', '同栈客户端'],
    actions: ['使用与声明 UA 匹配的 TLS 栈', '避免自签证书异常特征'],
    verification: 'not-verified',
  },
  {
    id: 'dns-pattern',
    name: 'DNS 查询模式',
    telemetry: ['查询频率', 'NXDOMAIN 比例', '长随机子域'],
    gaps: ['DoH/DoT 加密解析', '合法域名前置'],
    actions: ['避免高频随机子域', '控制解析失败比例'],
    verification: 'not-verified',
  },
])

/** 列出检测面。 */
export function listDetectionSurfaces() {
  return DETECTION_SURFACES.map((surface) => ({
    ...surface,
    telemetry: [...surface.telemetry],
    gaps: [...surface.gaps],
    actions: [...surface.actions],
  }))
}

/**
 * @param {{surfaces?: string[], objective?: string}} [input]
 */
export function planDetectionEvasion(input = {}) {
  const explicit = Array.isArray(input.surfaces) && input.surfaces.length ? input.surfaces.map(String) : null
  const known = new Set(DETECTION_SURFACES.map((surface) => surface.id))
  if (explicit) {
    for (const id of explicit) if (!known.has(id)) throw new Error('unknown surface: ' + id)
  }
  const selected = DETECTION_SURFACES.filter((surface) => !explicit || explicit.includes(surface.id))
  return {
    schemaVersion: 1,
    objective: typeof input.objective === 'string' ? input.objective : '',
    items: selected.map((surface) => ({
      id: surface.id,
      name: surface.name,
      telemetry: [...surface.telemetry],
      gaps: [...surface.gaps],
      actions: [...surface.actions],
      verification: 'not-verified',
    })),
    note: '知识型规划：未连接任何检测系统、未验证规避效果；实际覆盖以目标网络配置为准',
  }
}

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

/**
 * 生成请求间隔序列（毫秒）。
 *
 * @param {{requestsPerMinute?: number, durationSec?: number, jitterPct?: number, seed?: string}} [input]
 */
export function planRequestCadence(input = {}) {
  const rpm = input.requestsPerMinute === undefined ? 6 : Number(input.requestsPerMinute)
  if (!Number.isFinite(rpm) || rpm <= 0 || rpm > 6000) throw new Error('requestsPerMinute must be > 0 and <= 6000')
  const durationSec = input.durationSec === undefined ? 60 : Number(input.durationSec)
  if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 86400) throw new Error('durationSec must be > 0 and <= 86400')
  const jitterPct = input.jitterPct === undefined ? 30 : Number(input.jitterPct)
  if (!Number.isFinite(jitterPct) || jitterPct < 0 || jitterPct > 100) throw new Error('jitterPct must be 0..100')

  const baseInterval = 60000 / rpm
  const total = Math.min(5000, Math.max(1, Math.floor(rpm * durationSec / 60)))
  const random = mulberry32(hashSeed(input.seed === undefined ? 'cadence' : input.seed))
  const intervals = []
  for (let index = 0; index < total; index += 1) {
    const factor = 1 + (random() * 2 - 1) * (jitterPct / 100)
    intervals.push(Math.max(1, Math.round(baseInterval * factor)))
  }

  return {
    schemaVersion: 1,
    requestsPerMinute: rpm,
    durationSec,
    jitterPct,
    baseIntervalMs: Math.round(baseInterval),
    total,
    intervals,
    note: '纯排布：未发送任何请求；真实检测阈值以目标实测为准',
  }
}

/**
 * 评估节律的规律性（变异系数越低越"整齐"）。
 * @param {{intervals?: number[]}} [input]
 */
export function assessCadence(input = {}) {
  const intervals = Array.isArray(input.intervals) ? input.intervals.map(Number) : []
  if (!intervals.length) throw new Error('intervals required')
  for (const value of intervals) {
    if (!Number.isFinite(value) || value <= 0) throw new Error('interval must be > 0')
  }
  const mean = intervals.reduce((sum, value) => sum + value, 0) / intervals.length
  const variance = intervals.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / intervals.length
  const sd = Math.sqrt(variance)
  const cv = mean ? sd / mean : 0
  const tooRegular = cv < 0.1
  return {
    schemaVersion: 1,
    count: intervals.length,
    meanMs: Number(mean.toFixed(1)),
    sdMs: Number(sd.toFixed(1)),
    cv: Number(cv.toFixed(3)),
    tooRegular,
    note: tooRegular
      ? '节律过于整齐（CV<0.1），本身可能成为特征；建议提高抖动'
      : '节律分散度在可接受范围；仍不保证不被检测',
  }
}
