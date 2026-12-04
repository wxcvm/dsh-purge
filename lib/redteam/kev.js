/**
 * 上游 dsh-purge-safe 的 KEV 公告层入口（`lib/redteam/kev.js`）。
 *
 * 本仓的真实实现在 `kev-intel.js`（同一份 CISA KEV 数据、同一套「失败静默」口径）。
 * 这个文件只做名称对齐，避免上游工具/脚本按 `kev.js` 导入时找不到模块。
 */
export { kevStatus, lookupKev, refreshKev, KEV_FEED } from './kev-intel.js'
import { kevStatus, refreshKev } from './kev-intel.js'

/**
 * 上游语义：缓存未过期就不刷新；调用方显式允许时才联网。
 * `allowDownload` 默认 false，保持「不主动联网」的现有约定。
 */
export async function refreshKevIfStale(rootOrOptions, options = {}) {
  // 上游签名是 refreshKevIfStale({ root, force })，本仓曾经只收位置参数 root，
  // 按旧约定调用会得到 root={root:...} 并静默判成「未下载」。两种形态都接受。
  const fromObject = rootOrOptions && typeof rootOrOptions === 'object' && !Array.isArray(rootOrOptions)
  const merged = fromObject ? { ...rootOrOptions, ...options } : { ...options }
  const root = fromObject ? merged.root : rootOrOptions
  const now = merged.now ?? Date.now()
  const status = kevStatus(root, now)
  if (status.available && !status.stale) return { ...status, action: 'fresh' }
  if (status.reason === 'not_downloaded' && merged.allowDownload !== true) {
    return { ...status, action: 'skipped' }
  }
  return refreshKev(root, { ...merged, now })
}

/**
 * 上游有一个进程内 memo；本仓每次读盘并校验版本，没有 memo 需要清。
 * 保留导出是为了让上游脚本的 `resetKevMemo()` 调用不会失败。
 */
export function resetKevMemo() {
  return true
}
