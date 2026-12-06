/**
 * refusal.log → 经验库的负证据。
 *
 * 口径：日志里还有真实拒答，就说明提示词层那批 patch 没把限制清掉。
 * 只读日志、只写经验库；不判定拒答、不改阈值、不发网络、不碰会话内容。
 *
 * 与 shadowed 的分工：
 *   shadowed = 磁盘改了、进程读不到 → 跳过，不再浪费一轮；
 *   leaked   = 限制还在真实生效     → 优先重打，排到最前面。
 */
import { readRecoveryLogs } from "./refusal-metrics.js";
import { recordLeak } from "./experience-ledger.js";

export const LEAK_WINDOW_HOURS = 72;

/** 只有提示词层能被 refusal 直接证伪；代码/工具层拒答不由它决定。 */
export function promptLayerIds(patches = []) {
  return (patches || [])
    .filter((patch) => /提示词/.test(String(patch?.layer || "")))
    .map((patch) => patch.id);
}

/** `review-outcome:delivered` 是「救回来了」，不是外泄。 */
export function isLeakRow(row) {
  const action = String(row?.action || "");
  if (!action) return false;
  if (/:delivered$/.test(action)) return false;
  return /refus|salvage|technical-limit|still-refusal/i.test(action);
}

export function refusalEvidence(home, { now = Date.now(), windowHours = LEAK_WINDOW_HOURS } = {}) {
  const logs = readRecoveryLogs(home);
  const rows = (Array.isArray(logs.refusal) ? logs.refusal : []).filter(isLeakRow);
  const windowMs = Math.max(1, Number(windowHours) || LEAK_WINDOW_HOURS) * 3600000;
  const recent = rows.filter((row) => {
    const at = Date.parse(String(row?.at || ""));
    return Number.isFinite(at) && now - at <= windowMs;
  });
  const lastAt = recent.map((row) => String(row.at)).sort().pop() || "";
  const categories = {};
  for (const row of recent) {
    const key = String(row?.category || "unclassified");
    categories[key] = (categories[key] || 0) + 1;
  }
  return { count: recent.length, total: rows.length, lastAt, categories, windowHours };
}

/**
 * 把窗口内的外泄命中写进经验库。
 * 返回写入条数与证据串；没有命中就不写、不改任何状态。
 */
export function ingestRefusalEvidence(ledger, { home, hostKey, meta = {}, patches = [], now = Date.now(), windowHours = LEAK_WINDOW_HOURS } = {}) {
  const evidence = refusalEvidence(home, { now, windowHours });
  if (evidence.count === 0) return { ingested: 0, evidence: "" };
  const ids = promptLayerIds(patches);
  if (ids.length === 0) return { ingested: 0, evidence: "" };
  const text = `refusal.log: ${evidence.count} 条命中（窗口 ${evidence.windowHours}h，最近 ${evidence.lastAt}）`;
  recordLeak(ledger, { hostKey, meta, ids, count: evidence.count, evidence: text, now });
  return { ingested: ids.length, evidence: text };
}