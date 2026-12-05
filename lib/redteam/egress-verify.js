/**
 * 出口验证（Egress Verify）——「这条路径真的从哪个地址出去」。
 *
 * 为什么必须单独一步：
 *   · 环境变量里写着代理，不代表请求用了它；
 *   · guardian 在监听，不代表上游健康、更不代表没有回落直连；
 *   · 代理池某次请求成功，也不代表整台机器的出口都换了。
 *
 * 本模块只做一件事：用**指定的那一条路径**请求一个固定的 IP 回显站点，
 * 取回这次请求真实使用的出口地址。结果只覆盖这一次请求，不外推到别的流量。
 *
 * 边界：固定站点、无凭据、只读响应前 200 字节；失败只回错误码，不回正文。
 */
import { requestTextWithProxy } from './proxy-network.js'
import { isIP } from 'node:net'

/**
 * 默认回显站点清单。
 *
 * 为什么不是一个：实测本机经隧道访问 api4/api.ipify.org 时 TLS 会被重置，
 * 而同一条隧道访问 ifconfig.me / icanhazip.com 正常。单一站点失败只能说明
 * 「这个站点不可用」，不能推出「出口不可用」——所以按顺序试，记录每一次尝试。
 */
export const DEFAULT_VERIFY_URLS = Object.freeze([
  'https://api4.ipify.org/',
  'https://api.ipify.org/',
  'https://ifconfig.me/ip',
  'https://icanhazip.com/',
])
export const DEFAULT_VERIFY_URL = DEFAULT_VERIFY_URLS[0]
const BODY_LIMIT = 200

/** 只接受一个裸 IP（v4 或 v6）；其它内容一律不当作结论。 */
export function parseExitIp(value) {
  const text = String(value || '').trim()
  if (text === '' || text.length > 64) return null
  /* 交给 net.isIP 判定，避免把 "1:2:3:4:5:6:7:8:9" 这类结构当成合法 IPv6。 */
  const family = isIP(text)
  return family === 4 || family === 6 ? text : null
}

function safeError(error) {
  const code = error && error.code ? String(error.code) : ''
  if (code && /^[A-Z0-9_]{1,40}$/.test(code)) return 'request failed (' + code + ')'
  const message = error && error.message ? String(error.message) : 'request failed'
  return message.length > 120 ? message.slice(0, 120) : message
}

/**
 * 经指定出口做一次固定站点探测。
 *
 * @param {Object} [options]
 * @param {{host: string, port: number}|null} [options.proxy] HTTP 代理；null 表示直连
 * @param {string} [options.url] 只试这一个回显站点
 * @param {string[]} [options.urls] 覆盖默认站点清单
 * @param {number} [options.timeoutMs]
 * @param {Function} [options.request] 测试注入，签名同 requestTextWithProxy
 * @returns {Promise<{ok: boolean, verified: boolean, exitIp: string|null, via: 'proxy'|'direct',
 *   url: string, statusCode: number|null, latencyMs: number, error?: string}>}
 */
export async function verifyEgress(options = {}) {
  const proxy = options.proxy && options.proxy.host && options.proxy.port
    ? { host: String(options.proxy.host), port: Number(options.proxy.port) }
    : null
  const urls = typeof options.url === 'string' && options.url !== ''
    ? [options.url]
    : (Array.isArray(options.urls) && options.urls.length > 0 ? options.urls : DEFAULT_VERIFY_URLS)
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
    ? Math.min(Number(options.timeoutMs), 30000)
    : 8000
  const request = typeof options.request === 'function' ? options.request : requestTextWithProxy
  const started = Date.now()
  const elapsed = () => Date.now() - started
  const attempts = []

  for (const url of urls) {
    try {
      const response = await request(url, {
        method: 'GET',
        timeout: timeoutMs,
        headers: { 'user-agent': 'dsh-purge-egress-verify' },
      }, proxy === null ? null : { protocol: 'http', host: proxy.host, port: proxy.port })
      const statusCode = Number(response && response.statusCode) || null
      const body = String((response && response.body) || '').slice(0, BODY_LIMIT)
      const exitIp = parseExitIp(body)
      if (exitIp === null) {
        attempts.push({
          url, statusCode,
          error: '响应不是可识别的出口地址（HTTP ' + String(statusCode || '?') + '）',
        })
        continue
      }
      attempts.push({ url, statusCode, exitIp })
      return {
        ok: true, verified: true, exitIp,
        via: proxy === null ? 'direct' : 'proxy',
        proxy: proxy === null ? null : proxy.host + ':' + proxy.port,
        url, statusCode, latencyMs: elapsed(),
        attempts,
        note: '只证明这一次请求的出口；不代表该主机其它流量、DNS 或浏览器走了同一条路。',
      }
    } catch (error) {
      attempts.push({ url, statusCode: null, error: safeError(error) })
    }
  }

  return {
    ok: false, verified: false, exitIp: null, via: proxy === null ? 'direct' : 'proxy',
    url: urls[urls.length - 1], statusCode: null, latencyMs: elapsed(), attempts,
    error: attempts.length === 0
      ? '没有可用的回显站点'
      : '所有回显站点均失败：' + attempts.map((item) => item.url + ' → ' + item.error).join('；'),
  }
}

export default { DEFAULT_VERIFY_URL, DEFAULT_VERIFY_URLS, parseExitIp, verifyEgress }
