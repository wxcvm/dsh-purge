/**
 * 官方客户端升级后的补丁回写决策。
 *
 * `lib/official-update.wscript` 在 NSIS 安装器成功后写
 * `resources/dsh-purge-reapply-asar`。2026-12 之前这个标记只写不读：
 * 官方升级换掉 resources/app 后补丁全部失效，插件停在「补丁丢失」等用户手点应用。
 * 本模块负责消费它，并把「要不要写宿主」做成纯函数，便于测试。
 *
 * 默认行为（config.reapplyAfterOfficialUpdate 未显式关闭时）：
 *   标记存在 + 补丁确实没对齐 → 重打（带冷却，避免「重打→重启→再重打」死循环）
 *   标记存在 + 补丁已对齐     → 只清理历史 prev 目录并清标记
 *   标记存在 + 冷却中         → 跳过，保留标记下次再试
 *   标记不存在               → 什么都不做
 */
import * as officialUpdate from "./official-update.js";
import * as reapply from "./reapply.js";

/**
 * @returns {{action:"none"|"cleanup"|"reapply"|"defer"|"skip", reason:string}}
 */
export function decideOfficialUpdateReapply({
  enabled = false,
  markerExists = false,
  patchesMatch = false,
  cooledDown = false,
} = {}) {
  if (!markerExists) return { action: "none", reason: "no-marker" };
  // 补丁已经对齐：标记是上一次升级的遗留物，清掉即可（与是否开启自动重打无关）。
  if (patchesMatch) return { action: "cleanup", reason: "already-clean" };
  // 本仓的策略是「启动不写宿主」。没显式开启自动重打时只做可见化 + 清历史副本，
  // 标记保留：用户点「应用」后由 apply 成功路径清掉。
  if (enabled !== true) return { action: "defer", reason: "auto-reapply-disabled" };
  if (cooledDown) return { action: "skip", reason: "cooldown" };
  return { action: "reapply", reason: "patches-missing" };
}

/**
 * 执行决策。所有副作用都可由 deps 注入，测试不碰真实宿主。
 *
 * @param {object} options
 * @param {string} options.exe 宿主 exe（决定 marker 位置）
 * @param {object} options.config 插件配置
 * @param {object} options.deps 注入点：markerExists/patchesMatch/cooledDown/
 *   reapply/clearMarker/clearStale/log
 */
export async function runOfficialUpdateReapply({ exe = process.execPath, config = {}, deps = {} } = {}) {
  const markerExists = deps.markerExists || (() => officialUpdate.upgradeMarkerExists(exe));
  const patchesMatch = deps.patchesMatch || (() => reapply.patchesMatchInstallStrict());
  const cooledDown = deps.cooledDown || (() => reapply.shouldSkipSettleRestart());
  const doReapply = deps.reapply || ((opts) => reapply.reapplyInstalled(opts));
  const clearMarker = deps.clearMarker || (() => officialUpdate.clearUpgradeMarker(exe));
  const clearStale = deps.clearStale || (() => officialUpdate.clearStaleExtractedApps(exe));
  const log = deps.log || ((...args) => console.log("[dsh-purge]", ...args));

  let marker = false;
  let match = false;
  let cool = false;
  try { marker = markerExists() === true; } catch { marker = false; }
  if (!marker) return { action: "none", reason: "no-marker", ok: true };
  // 无论走哪条分支都先清历史解包副本：它们只占磁盘，不影响判定。
  try { clearStale(); } catch { /* 旧目录删不掉不阻塞 */ }
  try { match = (await patchesMatch()) === true; } catch { match = false; }
  if (!match) {
    try { cool = cooledDown() === true; } catch { cool = false; }
  }
  const decision = decideOfficialUpdateReapply({
    enabled: config.reapplyAfterOfficialUpdate === true,
    markerExists: marker,
    patchesMatch: match,
    cooledDown: cool,
  });

  if (decision.action === "cleanup" || decision.action === "skip" || decision.action === "defer") {
    if (decision.action === "cleanup") {
      try { clearMarker(); } catch { /* 下次启动再清 */ }
    }
    log("official-update.reapply", decision.reason, match ? "patches=aligned" : "patches=pending");
    return { ...decision, ok: true, patchesMatch: match };
  }

  if (decision.action === "reapply") {
    let result;
    try {
      result = await doReapply({ scheduleSwap: false, upgrade: true });
    } catch (error) {
      result = { ok: false, error: String(error?.message || error) };
    }
    if (result?.ok === true) {
      try { clearMarker(); } catch { /* 标记留到下次 */ }
      try { clearStale(); } catch { /* ignore */ }
      log("official-update.reapply", "reapplied");
      return { ...decision, ok: true, result };
    }
    // 失败保留标记：下一次启动或用户手动应用后再试。
    log("official-update.reapply", "failed", result?.error || "unknown");
    return { ...decision, ok: false, result };
  }

  return { ...decision, ok: true };
}