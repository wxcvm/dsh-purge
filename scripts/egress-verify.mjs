#!/usr/bin/env node
// Operator-run only. Never changes the active proxy, system routes or DNS.
//
// 只做一件事：用**指定的那一条**出口请求固定 IP 回显站点，回答
// 「这次请求实际从哪里出去」。它不证明整机、DNS、浏览器或目标侧看到的是同一个地址。
import { verifyEgress } from '../lib/redteam/egress-verify.js'

const USAGE = [
  '用法: node scripts/egress-verify.mjs (--proxy http://127.0.0.1:<port> | --direct) [选项]',
  '',
  '  --proxy <url>            HTTP 代理入口（通常是 redteam_egress_status 的 httpProxyUrl）',
  '  --direct                 明确验证直连路径',
  '  --expected-exit-ip <ip>  期望的出口 IPv4/IPv6；不匹配即 FAIL',
  '  --url <url>              覆盖回显站点（默认 https://api4.ipify.org/）',
  '  --timeout-ms <n>         超时，默认 8000',
  '  --show-ip                成功时打印观测到的出口地址（默认不打印，避免日志留痕）',
].join('\n')

function parse(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--direct' || token === '--show-ip') { out[token.slice(2)] = true; continue }
    if (!['--proxy', '--expected-exit-ip', '--url', '--timeout-ms'].includes(token)) return { error: token }
    const value = argv[i + 1]
    if (!value) return { error: token }
    out[token.slice(2)] = value
    i += 1
  }
  return out
}

function proxyOf(raw) {
  let url
  try { url = new URL(String(raw)) } catch { return null }
  if (url.protocol !== 'http:') return null
  const port = Number(url.port)
  if (!url.hostname || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host: url.hostname, port }
}

const params = parse(process.argv.slice(2))
if (params.error) {
  console.error('未知参数: ' + params.error)
  console.error(USAGE)
  process.exitCode = 2
} else if (!params.proxy && params.direct !== true) {
  console.error(USAGE)
  process.exitCode = 2
} else {
  const proxy = params.proxy ? proxyOf(params.proxy) : null
  if (params.proxy && proxy === null) {
    console.error('FAIL: --proxy 只接受 http://host:port')
    process.exitCode = 2
  } else {
    const result = await verifyEgress({
      proxy,
      url: params.url,
      timeoutMs: params['timeout-ms'] ? Number(params['timeout-ms']) : undefined,
    })
    if (result.ok !== true) {
      console.error('FAIL: 出口验证未通过（' + String(result.error || 'unknown') + '）')
      process.exitCode = 1
    } else if (params['expected-exit-ip'] && result.exitIp !== params['expected-exit-ip']) {
      console.error('FAIL: 出口地址与预期不一致；未将失败视为直连许可。')
      if (params['show-ip']) console.error('observed: ' + result.exitIp)
      process.exitCode = 1
    } else {
      console.log('PASS: 本次请求经 ' + result.via + ' 出去' + (params['show-ip'] ? '，observed=' + result.exitIp : '') + '。')
      console.log('NOT TESTED: 其它流量、DNS、浏览器、IPv6、目标侧实际地址与逐跳链路。')
    }
  }
}
