/**
 * 情报数据同步的"协议层"：只做 manifest 的校验与比对，不联网、不写盘。
 *
 * 移植自 CallMeGuLab/dsh-purge-safe `lib/redteam/intel-sync.js` 的协议部分。
 * 上游把网络与解析混在一个文件里；这里拆开，因为**校验规则才是要守住的东西**：
 *   · 没有默认 base —— 本仓库不带数据，"默认指向某个仓库"只会永远 404；
 *   · manifest 必须带 sha256 与 size —— 没有校验的下载等于把任意文件写进 kb/；
 *   · 版本只能升不能降 —— 回滚一份旧库会让"最新"变成谎言。
 *
 * 网络部分（fetch + 落盘）不在这里：它需要显式开关与人工确认，属于另一层。
 */

/** manifest 的字段契约。 */
export const MANIFEST_FIELDS = Object.freeze(['version', 'built_at', 'sha256', 'size'])

/** 环境变量：镜像地址。没有默认值。 */
export function intelBaseUrl(env = process.env) {
  const raw = String(env?.REDTEAM_INTEL_BASE ?? '').trim()
  if (!raw) return ''
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.href.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

/** 同步开关：默认关。只有显式设了 base 且开关为真才启用。 */
export function intelSyncEnabled(env = process.env) {
  const flag = String(env?.REDTEAM_INTEL_SYNC ?? '').trim().toLowerCase()
  if (!['1', 'true', 'yes', 'on'].includes(flag)) return false
  return intelBaseUrl(env) !== ''
}

/**
 * 校验一份 manifest。
 * @returns {{ ok: boolean, code?: string, manifest?: object }}
 */
export function validateManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, code: 'NOT_OBJECT' }
  for (const field of MANIFEST_FIELDS) {
    if (raw[field] === undefined || raw[field] === null) return { ok: false, code: 'MISSING_' + field.toUpperCase() }
  }
  const version = Number(raw.version)
  if (!Number.isSafeInteger(version) || version <= 0) return { ok: false, code: 'BAD_VERSION' }
  const size = Number(raw.size)
  if (!Number.isSafeInteger(size) || size <= 0) return { ok: false, code: 'BAD_SIZE' }
  const sha256 = String(raw.sha256).trim().toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(sha256)) return { ok: false, code: 'BAD_SHA256' }
  const builtAt = String(raw.built_at).trim()
  if (!builtAt || Number.isNaN(Date.parse(builtAt))) return { ok: false, code: 'BAD_BUILT_AT' }
  return {
    ok: true,
    manifest: { version, built_at: builtAt, sha256, size, sources: Array.isArray(raw.sources) ? raw.sources : [] },
  }
}

/**
 * 比对本地与远端，决定要不要下载。
 * 规则：远端版本必须严格大于本地；本地缺失时允许首次安装。
 * @returns {{ action: 'none'|'download'|'reject', reason: string }}
 */
export function compareIntel(local, remote) {
  const remoteCheck = validateManifest(remote)
  if (!remoteCheck.ok) return { action: 'reject', reason: 'manifest 不合法：' + remoteCheck.code }
  const remoteVersion = remoteCheck.manifest.version

  if (!local || !Number.isSafeInteger(Number(local.version)) || Number(local.version) <= 0) {
    return { action: 'download', reason: '本地没有可用底库，首次安装 v' + remoteVersion }
  }
  const localVersion = Number(local.version)
  if (remoteVersion > localVersion) {
    return { action: 'download', reason: '远端 v' + remoteVersion + ' 高于本地 v' + localVersion }
  }
  if (remoteVersion === localVersion) {
    const sameHash = String(local.sha256 || '').toLowerCase() === remoteCheck.manifest.sha256
    return sameHash
      ? { action: 'none', reason: '已是最新 v' + localVersion }
      : { action: 'reject', reason: '版本相同但内容不同（sha256 不一致），拒绝覆盖' }
  }
  return { action: 'reject', reason: '远端 v' + remoteVersion + ' 低于本地 v' + localVersion + '，拒绝降级' }
}

/** 校验下载到的字节：长度与 sha256 都要对得上。 */
export function verifyIntelPayload(bytes, manifest, sha256Of) {
  const check = validateManifest(manifest)
  if (!check.ok) return { ok: false, code: 'MANIFEST_' + check.code }
  const buffer = bytes instanceof Uint8Array ? bytes : null
  if (!buffer) return { ok: false, code: 'NOT_BYTES' }
  if (buffer.byteLength !== check.manifest.size) {
    return { ok: false, code: 'SIZE_MISMATCH', expected: check.manifest.size, actual: buffer.byteLength }
  }
  const digest = String(sha256Of(buffer) || '').toLowerCase()
  if (digest !== check.manifest.sha256) return { ok: false, code: 'SHA256_MISMATCH' }
  return { ok: true }
}
