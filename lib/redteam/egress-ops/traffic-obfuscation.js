/**
 * 流量伪装规划（Phase 6.1 / M6.1.3）
 *
 * 按承载形态给出隧道方案与开销估算。纯知识 + 纯算术：
 * 不建连、不生成配置、不做"已伪装"的结论。
 */

export const DETECTABILITY = Object.freeze({ low: 1, medium: 2, high: 3 })

export const TUNNEL_FORMS = Object.freeze([
  { id: 'https', carrier: 'tcp/443', profile: 'tls', overheadPct: 8, detectability: 'low', requires: ['domain', 'certificate'] },
  { id: 'wss', carrier: 'tcp/443', profile: 'websocket', overheadPct: 12, detectability: 'low', requires: ['domain', 'certificate', 'ws endpoint'] },
  { id: 'quic', carrier: 'udp/443', profile: 'http3', overheadPct: 10, detectability: 'low', requires: ['udp reachable'] },
  { id: 'doh', carrier: 'tcp/443', profile: 'http2-dns', overheadPct: 60, detectability: 'medium', requires: ['doh resolver'] },
  { id: 'icmp', carrier: 'icmp', profile: 'echo-payload', overheadPct: 150, detectability: 'high', requires: ['raw socket privilege'] },
  { id: 'dns', carrier: 'udp/53', profile: 'dns-tunnel', overheadPct: 200, detectability: 'high', requires: ['authoritative ns'] },
])

/** 列出形态（深拷贝）。 */
export function listTunnelForms() {
  return TUNNEL_FORMS.map((form) => ({ ...form, requires: [...form.requires] }))
}

/**
 * 规划隧道形态。
 *
 * @param {{maxOverheadPct?: number, minStealth?: 'low'|'medium'|'high', forms?: string[]}} [input]
 * @returns {{schemaVersion: number, forms: object[], rejected: object[], note: string}}
 */
export function planObfuscation(input = {}) {
  const maxOverheadPct = Number.isFinite(input.maxOverheadPct) ? Math.max(0, input.maxOverheadPct) : 150
  const minStealth = input.minStealth === undefined ? 'medium' : String(input.minStealth)
  if (!(minStealth in DETECTABILITY)) throw new Error('unknown minStealth: ' + minStealth)

  const explicit = Array.isArray(input.forms) ? input.forms.map(String) : []
  const known = new Set(TUNNEL_FORMS.map((form) => form.id))
  for (const id of explicit) if (!known.has(id)) throw new Error('unknown form: ' + id)

  const forms = []
  const rejected = []
  for (const form of TUNNEL_FORMS) {
    if (explicit.length && !explicit.includes(form.id)) continue
    if (form.overheadPct > maxOverheadPct) { rejected.push({ id: form.id, reason: 'overhead>' + maxOverheadPct }); continue }
    if (DETECTABILITY[form.detectability] > DETECTABILITY[minStealth]) {
      rejected.push({ id: form.id, reason: 'detectability>' + minStealth })
      continue
    }
    forms.push({ ...form, requires: [...form.requires] })
  }
  forms.sort((a, b) => a.overheadPct - b.overheadPct || String(a.id).localeCompare(String(b.id)))

  return {
    schemaVersion: 1,
    forms,
    rejected,
    note: '知识型规划：未建连、未生成配置、未验证伪装效果；实际可达性与开销以目标网络实测为准',
  }
}

/**
 * 估算载荷经某形态后的字节数。
 * @param {{form: string, payloadBytes: number}} input
 */
export function estimateOverhead(input = {}) {
  const form = TUNNEL_FORMS.find((item) => item.id === String(input.form))
  if (!form) throw new Error('unknown form: ' + String(input.form))
  const payloadBytes = Number(input.payloadBytes)
  if (!Number.isFinite(payloadBytes) || payloadBytes < 0) throw new Error('payloadBytes must be >= 0')
  const overhead = Math.ceil(payloadBytes * form.overheadPct / 100)
  return {
    form: form.id,
    payloadBytes,
    overheadPct: form.overheadPct,
    overheadBytes: overhead,
    totalBytes: payloadBytes + overhead,
  }
}
