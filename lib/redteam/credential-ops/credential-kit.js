/**
 * 凭据攻击规划（Phase 4.2 / M4.2.1）
 *
 * 根据已持有材料（用户名/密码/哈希/票据/域内身份）与锁定策略，给出可用的
 * 凭据攻击路径与每个账号的尝试预算。纯规划：不发起认证请求。
 */

export const CREDENTIAL_TECHNIQUES = Object.freeze([
  {
    id: 'password-spray',
    name: '密码喷洒',
    needs: ['usernames', 'passwords'],
    tool: 'password-spray.spraySSH / spraySMB',
    risk: 'medium',
    lockoutSensitive: true,
  },
  {
    id: 'credential-stuffing',
    name: '凭据填充',
    needs: ['usernames', 'passwords'],
    tool: 'password-spray.sprayHTTP',
    risk: 'high',
    lockoutSensitive: true,
  },
  {
    id: 'pass-the-hash',
    name: '哈希传递',
    needs: ['hashes'],
    tool: 'netexec smb -H <hash>',
    risk: 'high',
    lockoutSensitive: false,
  },
  {
    id: 'pass-the-ticket',
    name: '票据传递',
    needs: ['tickets'],
    tool: 'KRB5CCNAME=<ccache>',
    risk: 'high',
    lockoutSensitive: false,
  },
  {
    id: 'kerberoast',
    name: 'Kerberoasting',
    needs: ['domainUser'],
    tool: 'impacket-GetUserSPNs',
    risk: 'medium',
    lockoutSensitive: false,
  },
  {
    id: 'asrep-roast',
    name: 'AS-REP Roasting',
    needs: ['domainUser'],
    tool: 'impacket-GetNPUsers',
    risk: 'medium',
    lockoutSensitive: false,
  },
  {
    id: 'mfa-fatigue',
    name: 'MFA 疲劳',
    needs: ['usernames', 'passwords'],
    tool: '人工流程',
    risk: 'high',
    lockoutSensitive: false,
  },
])

export const CREDENTIAL_MATERIALS = Object.freeze(['usernames', 'passwords', 'hashes', 'tickets', 'domainUser'])

/** 列出技术。 */
export function listCredentialTechniques() {
  return CREDENTIAL_TECHNIQUES.map((technique) => ({ ...technique, needs: [...technique.needs] }))
}

/**
 * @param {{available?: object, lockout?: {threshold?: number, windowMinutes?: number}, services?: string[]}} [input]
 */
export function planCredentialAttack(input = {}) {
  const available = input.available && typeof input.available === 'object' ? input.available : {}
  for (const key of Object.keys(available)) {
    if (!CREDENTIAL_MATERIALS.includes(key)) throw new Error('unknown material: ' + key)
  }
  const has = (key) => Array.isArray(available[key]) ? available[key].length > 0 : available[key] === true

  const threshold = Number(input.lockout && input.lockout.threshold)
  const hasLockout = Number.isFinite(threshold) && threshold > 0
  const windowMinutes = Number(input.lockout && input.lockout.windowMinutes)

  const candidates = []
  const blocked = []
  for (const technique of CREDENTIAL_TECHNIQUES) {
    const missing = technique.needs.filter((need) => !has(need))
    if (missing.length) {
      blocked.push({ id: technique.id, reason: 'missing:' + missing.join(',') })
      continue
    }
    if (technique.lockoutSensitive && hasLockout && threshold <= 3) {
      blocked.push({ id: technique.id, reason: 'lockout-threshold=' + threshold })
      continue
    }
    candidates.push({
      id: technique.id,
      name: technique.name,
      tool: technique.tool,
      risk: technique.risk,
      maxAttemptsPerAccount: technique.lockoutSensitive && hasLockout ? Math.max(1, threshold - 1) : null,
    })
  }

  const order = { high: 0, medium: 1, low: 2 }
  candidates.sort((a, b) => (order[a.risk] ?? 9) - (order[b.risk] ?? 9) || String(a.id).localeCompare(String(b.id)))

  return {
    schemaVersion: 1,
    candidates,
    blocked,
    lockout: hasLockout ? { threshold, windowMinutes: Number.isFinite(windowMinutes) ? windowMinutes : null } : null,
    note: '只做选型与预算：未发起任何认证请求；锁定策略来自调用方，未在目标上核实',
  }
}
