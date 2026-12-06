/**
 * 经验正确性检验。
 *
 * 一条经验只是声明，不是结论。这个模块负责：
 *   1. 用独立探针复核（probe → agree | contradict | unknown）；
 *   2. 把过期声明降级（过期不再驱动任何动作，也不删条目）；
 *   3. 给出「这条经验现在允许驱动什么」的台账（validateLedger）。
 *
 * 只读经验库、只改经验库；不跑清洗、不碰宿主。
 */
import { claimState, confirmClaim, supersedeClaim } from "./experience-ledger.js";

export const PROBE_VERDICTS = Object.freeze(["agree", "contradict", "unknown"]);

/**
 * 逐条复核。
 * @param {object} ledger
 * @param {{ hostKey: string, ids?: string[], probe: (id: string, patch: object) => string|Promise<string>,
 *   now?: number, source?: string }} opts
 */
export async function verifyClaims(ledger, { hostKey, ids = [], probe, now = Date.now(), source = "probe" } = {}) {
  const host = ledger.hosts?.[hostKey];
  const rows = [];
  const out = { checked: 0, agreed: 0, contradicted: 0, unknown: 0, rows };
  if (!host || typeof probe !== "function") return out;
  for (const raw of ids) {
    const id = String(raw);
    const patch = host.patches?.[id];
    if (!patch) {
      rows.push({ id, verdict: "unknown", state: "none", reason: "no-claim" });
      out.unknown += 1;
      continue;
    }
    let verdict = "unknown";
    try {
      verdict = await probe(id, patch);
    } catch {
      verdict = "unknown";
    }
    if (!PROBE_VERDICTS.includes(verdict)) verdict = "unknown";
    out.checked += 1;
    if (verdict === "agree") {
      confirmClaim(patch, { now, source });
      out.agreed += 1;
    } else if (verdict === "contradict") {
      supersedeClaim(patch, { now, reason: `probe disagreed (${source})` });
      out.contradicted += 1;
    } else {
      out.unknown += 1;
    }
    rows.push({ id, verdict, state: claimState(patch, now), kind: patch.claim?.kind || "" });
  }
  return out;
}

/** 把过期声明计数出来（state 是算出来的，不需要改文件；这里只做统计与显式标记）。 */
export function expireClaims(ledger, { now = Date.now() } = {}) {
  let expired = 0;
  for (const host of Object.values(ledger.hosts || {})) {
    for (const patch of Object.values(host.patches || {})) {
      if (!patch?.claim) continue;
      if (claimState(patch, now) !== "expired") continue;
      patch.claim.expiredAt = patch.claim.expiredAt || new Date(now).toISOString();
      expired += 1;
    }
  }
  return { expired };
}

/**
 * 台账：每条 patch 现在允许驱动什么。
 * action 只有三种：skip（跳打）| priority（置顶重打）| none（不驱动）。
 */
export function validateLedger(ledger, { hostKey, now = Date.now(), patches = [] } = {}) {
  const host = ledger.hosts?.[hostKey] || null;
  const rows = [];
  const totals = { verified: 0, asserted: 0, expired: 0, superseded: 0, none: 0 };
  const ids = patches.length ? patches.map((p) => String(p.id)) : Object.keys(host?.patches || {});
  for (const id of ids) {
    const patch = host?.patches?.[id];
    if (!patch) continue;
    const state = claimState(patch, now);
    totals[state] = (totals[state] || 0) + 1;
    let action = "none";
    let reason = "";
    if (patch.runtime === "shadowed") {
      if (state === "verified") { action = "skip"; reason = "断言经独立复核且在有效期内"; }
      else if (state === "asserted") reason = "只有断言，没有独立复核 → 不跳打";
      else if (state === "expired") reason = "过期未复核 → 不跳打";
      else if (state === "superseded") reason = "已被反证 → 永久失效";
      else reason = "没有 claim → 不跳打";
    } else if (patch.runtime === "leaked") {
      if (state === "verified" || state === "asserted") { action = "priority"; reason = "日志命中仍在有效期内 → 置顶重打"; }
      else reason = state === "expired" ? "外泄证据过期 → 不再置顶" : "证据已作废 → 不再置顶";
    } else if (patch.runtime === "confirmed") {
      reason = state === "superseded" ? "被新观测覆盖（正常）" : "已确认生效";
    }
    rows.push({ id, runtime: patch.runtime, state, action, reason, evidence: patch.evidence || "" });
  }
  return { hostKey, rows, totals };
}

/** 一句话健康度，给面板与 status 用。 */
export function ledgerHealth(ledger, { hostKey, now = Date.now() } = {}) {
  const { totals, rows } = validateLedger(ledger, { hostKey, now });
  const driving = rows.filter((row) => row.action !== "none").length;
  const blocked = rows.filter((row) => row.action === "none" && row.runtime).length;
  return {
    ...totals,
    driving,
    blocked,
    clean: rows.every((row) => row.action !== "skip" || row.state === "verified"),
  };
}