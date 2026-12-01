/**
 * egress 配置持久化。
 *
 * 与 `platform-config.js` 的 `config.json` 分开存：egress 是一个独立的运行面，
 * 且它的字段集（上游端口、是否接管 harness）会频繁改动，不值得牵动那份 976 行
 * 的主配置与它的 revision 校验。
 *
 * 落盘：`$DSH_HOME/redteam/egress.json`（0600，原子替换）。
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { atomicWriteFileSync } from './atomic-write.js'
import { normalizeEgressConfig } from './egress-controller.js'

/** 配置文件路径；`root` 应传入 `redteamRoot()`。 */
export function egressConfigPathOf(root) {
  return join(root, 'egress.json')
}

/**
 * 读取配置。文件缺失或损坏时返回默认值，并带上可判定的状态字段。
 * @param {string} root
 */
export function loadEgressConfig(root) {
  const file = egressConfigPathOf(root)
  const base = normalizeEgressConfig({}).config
  if (!existsSync(file)) return { ...base, path: file, exists: false }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const { config } = normalizeEgressConfig(raw)
    return { ...config, path: file, exists: true }
  } catch {
    // 不引用文件内容：它可能有手工写入的凭据片段
    return { ...base, path: file, exists: true, error: 'egress 配置无法读取或格式无效' }
  }
}

/**
 * 合并写入。只接受 egress 白名单字段；未知字段丢弃。
 * @param {object} patch
 * @param {string} root
 * @returns {{config: object, warnings: string[], path: string}}
 */
export function saveEgressConfig(patch, root) {
  const current = loadEgressConfig(root)
  const merged = { ...current, ...(patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}) }
  const { config, warnings } = normalizeEgressConfig(merged)
  const file = egressConfigPathOf(root)
  mkdirSync(dirname(file), { recursive: true })
  atomicWriteFileSync(file, JSON.stringify(config, null, 2) + '\n')
  return { config: { ...config, path: file }, warnings }
}

export default { egressConfigPathOf, loadEgressConfig, saveEgressConfig }
