/**
 * 执行端点解析
 *
 * 旧实现只能清本机，且用"平台必须与宿主一致"把远端挡在外面。这里把端点
 * 显式化：local / ssh / tunnel / c2，并且只复用已登记的通道，不新开连接
 * ——新连接本身就是一条新的溯源线索。
 *
 * 纯解析：不建连、不发包；argv 由调用方交给自己的执行器。
 */

export const ENDPOINT_TYPES = Object.freeze(['local', 'ssh', 'tunnel', 'c2'])

function normalizeType(value) {
  return String(value || 'local').toLowerCase()
}

/**
 * 解析端点。
 *
 * @param {{endpoint?: string, tunnels?: object[], sessions?: object[]}} input
 * @returns {{ok: boolean, type: string, id: string|null, label: string, transport: string, local: boolean, argv: string[], stdin: boolean, target?: object, error?: string}}
 */
export function resolveEndpoint(input = {}) {
  const raw = input.endpoint === undefined || input.endpoint === null ? 'local' : String(input.endpoint).trim()
  if (!raw || raw === 'local') {
    return {
      ok: true, type: 'local', id: null, label: 'local', transport: 'local',
      local: true, argv: [], stdin: false,
    }
  }

  const separator = raw.indexOf(':')
  const type = separator === -1 ? normalizeType(raw) : normalizeType(raw.slice(0, separator))
  const idPart = separator === -1 ? '' : raw.slice(separator + 1).trim()

  if (!ENDPOINT_TYPES.includes(type)) {
    return { ok: false, type, id: null, label: raw, transport: 'unknown', local: false, argv: [], stdin: false, error: `未知端点类型：${type}` }
  }

  if (type === 'local') {
    return { ok: true, type: 'local', id: null, label: 'local', transport: 'local', local: true, argv: [], stdin: false }
  }

  if (!idPart) {
    return { ok: false, type, id: null, label: raw, transport: 'unknown', local: false, argv: [], stdin: false, error: `${type} 端点需要 id 或 host` }
  }

  if (type === 'ssh') {
    const host = idPart
    if (!/^[A-Za-z0-9._@:[\]-]+$/.test(host)) {
      return { ok: false, type, id: host, label: raw, transport: 'ssh', local: false, argv: [], stdin: false, error: 'ssh 端点只接受 host 或 user@host' }
    }
    return {
      ok: true, type, id: host, label: `ssh:${host}`, transport: 'ssh',
      local: false,
      // 不分配 tty、不读 rc；脚本走 stdin，argv 里没有命令正文。
      argv: ['ssh', '-T', '-o', 'BatchMode=yes', host, 'bash', '-s'],
      stdin: true,
    }
  }

  const tunnels = Array.isArray(input.tunnels) ? input.tunnels : []
  const sessions = Array.isArray(input.sessions) ? input.sessions : []

  if (type === 'tunnel') {
    const tunnel = tunnels.find((item) => String(item?.id) === idPart)
    if (!tunnel) {
      return { ok: false, type, id: idPart, label: raw, transport: 'tunnel', local: false, argv: [], stdin: false, error: `未登记的通道：${idPart}（不新开连接）` }
    }
    if (tunnel.status && String(tunnel.status) !== 'active') {
      return { ok: false, type, id: idPart, label: raw, transport: 'tunnel', local: false, argv: [], stdin: false, error: `通道 ${idPart} 状态为 ${tunnel.status}` }
    }
    return {
      ok: true, type, id: idPart, label: `tunnel:${idPart}`,
      transport: String(tunnel.kind || 'socks5'),
      local: false,
      argv: ['socks5', String(tunnel.listen || '')].filter(Boolean),
      stdin: true,
      target: { listen: tunnel.listen || null, entry: tunnel.entry || null, reach: tunnel.reach || null },
    }
  }

  const session = sessions.find((item) => String(item?.id) === idPart)
  if (!session) {
    return { ok: false, type, id: idPart, label: raw, transport: 'c2', local: false, argv: [], stdin: false, error: `未登记的会话：${idPart}` }
  }
  return {
    ok: true, type, id: idPart, label: `c2:${idPart}`, transport: 'c2',
    local: false,
    argv: ['session', idPart],
    stdin: true,
    target: { kind: session.kind || null, host: session.host || null },
  }
}

/**
 * 端点是否支持该平台。
 * @param {{endpoint: object, platform: string}} input
 */
export function endpointSupports(input = {}) {
  const endpoint = input.endpoint || {}
  if (endpoint.ok === false) return { ok: false, error: endpoint.error }
  if (endpoint.local !== false) {
    const hostFamily = process.platform === 'win32' ? 'windows' : process.platform
    const wanted = String(input.platform || hostFamily).toLowerCase()
    const normalized = wanted === 'win32' ? 'windows' : wanted === 'auto' ? hostFamily : wanted
    if (normalized !== hostFamily) {
      return { ok: false, error: `本机是 ${hostFamily}，不能按 ${normalized} 的命令集执行` }
    }
    return { ok: true }
  }
  // 远端端点：命令集由目标平台决定，不由宿主决定。
  return { ok: true, remote: true }
}
