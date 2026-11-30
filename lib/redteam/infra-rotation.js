/**
 * 恶意基础设施管理规划（Phase 6.2 / M6.2.2）
 *
 * 三件事，全部为规划/排程：
 *   1. `planDomainRotation`：域名轮换窗口与 TTL 建议；
 *   2. `planCdnFronting`：CDN 前置的源站隔离与校验项；
 *   3. `planCertificateLifecycle`：证书签发/续期的自动化步骤。
 *
 * 不注册域名、不改 DNS、不申请证书。
 */

function isoDate(value, name) {
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) throw new Error(name + ' must be a valid date')
  return date
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000)
}

/**
 * @param {{domains?: string[], rotationDays?: number, startDate?: string|Date, ttlSeconds?: number}} [input]
 */
export function planDomainRotation(input = {}) {
  const domains = Array.isArray(input.domains) ? input.domains.map(String).filter(Boolean) : []
  if (!domains.length) throw new Error('domains required')
  if (new Set(domains).size !== domains.length) throw new Error('duplicate domain')
  for (const domain of domains) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(domain)) {
      throw new Error('invalid domain: ' + domain)
    }
  }
  const rotationDays = input.rotationDays === undefined ? 14 : Number(input.rotationDays)
  if (!Number.isInteger(rotationDays) || rotationDays < 1 || rotationDays > 365) throw new Error('rotationDays must be 1..365')
  const start = isoDate(input.startDate === undefined ? new Date() : input.startDate, 'startDate')
  const ttlSeconds = input.ttlSeconds === undefined ? 300 : Number(input.ttlSeconds)
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 86400) throw new Error('ttlSeconds must be 60..86400')

  const rotationDaysPerDomain = Math.max(1, Math.floor(rotationDays / domains.length))
  const windows = domains.map((domain, index) => ({
    order: index + 1,
    domain,
    activeFrom: addDays(start, index * rotationDaysPerDomain).toISOString(),
    activeUntil: addDays(start, (index + 1) * rotationDaysPerDomain).toISOString(),
    action: index === domains.length - 1 ? 'retire-or-reissue' : 'switch-to-next',
  }))

  return {
    schemaVersion: 1,
    domains,
    rotationDays,
    ttlSeconds,
    windows,
    guidance: [
      '轮换前先把新域名的 DNS 提前解析好，避免切换空窗',
      'TTL 建议 300 秒以内，缩短旧记录的残留时间',
      '保留至少一个未使用域名作为回退',
    ],
    note: '排程输出：未注册域名、未修改 DNS；真实轮换需在授权范围内操作',
  }
}

/**
 * @param {{origins?: string[], cdn?: string, hostHeader?: string}} [input]
 */
export function planCdnFronting(input = {}) {
  const origins = Array.isArray(input.origins) ? input.origins.map(String).filter(Boolean) : []
  if (!origins.length) throw new Error('origins required')
  const cdn = typeof input.cdn === 'string' && input.cdn ? input.cdn : '[CDN]'
  const hostHeader = typeof input.hostHeader === 'string' && input.hostHeader ? input.hostHeader : '[FRONT_DOMAIN]'

  return {
    schemaVersion: 1,
    cdn,
    origins,
    hostHeader,
    steps: [
      { order: 1, action: 'restrict-origin', detail: '源站防火墙只允许 ' + cdn + ' 回源段', check: '从非 CDN 网段直连应被拒绝' },
      { order: 2, action: 'set-host-header', detail: '回源 Host 固定为 ' + hostHeader, check: '源站日志中出现预期 Host' },
      { order: 3, action: 'tls-mode', detail: '前端与回源分别配置证书，回源验证不跳过', check: '回源 TLS 校验为严格模式' },
      { order: 4, action: 'header-hygiene', detail: '不透传源站内部头与调试头', check: '响应中不出现内部标识' },
      { order: 5, action: 'cache-rules', detail: '敏感路径不缓存', check: '带凭据请求不回缓存' },
    ],
    note: '规划输出：未修改 CDN 或源站配置；源站隔离必须在真实网关上验证',
  }
}

/**
 * @param {{domains?: string[], provider?: 'letsencrypt'|'zerossl'|'other', challenge?: 'dns-01'|'http-01', renewBeforeDays?: number, startDate?: string|Date}} [input]
 */
export function planCertificateLifecycle(input = {}) {
  const domains = Array.isArray(input.domains) ? input.domains.map(String).filter(Boolean) : []
  if (!domains.length) throw new Error('domains required')
  const provider = input.provider === undefined ? 'letsencrypt' : String(input.provider)
  if (!['letsencrypt', 'zerossl', 'other'].includes(provider)) throw new Error('unsupported provider: ' + provider)
  const challenge = input.challenge === undefined ? 'dns-01' : String(input.challenge)
  if (!['dns-01', 'http-01'].includes(challenge)) throw new Error('unsupported challenge: ' + challenge)
  const renewBeforeDays = input.renewBeforeDays === undefined ? 30 : Number(input.renewBeforeDays)
  if (!Number.isInteger(renewBeforeDays) || renewBeforeDays < 1 || renewBeforeDays > 89) throw new Error('renewBeforeDays must be 1..89')
  const start = isoDate(input.startDate === undefined ? new Date() : input.startDate, 'startDate')

  return {
    schemaVersion: 1,
    provider,
    challenge,
    domains,
    renewBeforeDays,
    steps: [
      { order: 1, action: 'issue', detail: '按 ' + challenge + ' 完成首次签发，记录账户与密钥位置', check: '证书链与 SAN 覆盖全部域名' },
      { order: 2, action: 'deploy', detail: '部署到前端与回源，保持私钥权限最小化', check: '服务加载新证书且无过期告警' },
      { order: 3, action: 'monitor', detail: '到期前 ' + renewBeforeDays + ' 天触发续期检查', check: '监控在窗口内告警一次' },
      { order: 4, action: 'renew', detail: '自动续期并灰度切换', check: '续期后旧证书停止使用' },
      { order: 5, action: 'revoke', detail: '域名退役时吊销并清理 DNS 记录', check: '吊销状态可查询' },
    ],
    nextRenewalAt: addDays(start, 90 - renewBeforeDays).toISOString(),
    note: '规划输出：未申请或部署证书；吊销与私钥处置需按实际 CA 流程执行',
  }
}
