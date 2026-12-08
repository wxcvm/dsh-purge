/**
 * 经验累计（experience ledger）。
 *
 * 口径：记「哪条改动真的进了本轮 system prompt」，不记「磁盘上我动过什么」。
 * 背景：95 条 patch 里 65 条落在 aiBase 解包副本，`applied` 只代表磁盘改过；
 * 于是每轮都从零重打副本层（打 CDN），装配层那 27 条反而没人记账（打原站）。
 *
 * 四条闸：
 *   1. 段键 = surface:version:asar(size-mtime)。同版本重装/换包/解包覆盖都开新段，
 *      旧段经验不污染新安装。
 *   2. shadowed 必须带证据（evidence）。tries>=3 && effective==0 只算 stale，
 *      只能降排序，不能跳打。没有运行时证据就不许把通道判死。
 *   3. 技能 / 知识只有软权重：0.5–1.5 连续值 + 半衰期，不 gate、不删条目。
 *      影响面是「先看哪条」，不是「只留哪条」。
 *   4. 文件坏了、version 不符，一律按「没有经验」处理，不抛错、不阻塞清洗。
 *
 * 纯模块：只用 node 内置模块，不碰宿主、不发网络、不读 selftest 状态。
 */
import fs from "node:fs";
import path from "node:path";

export const LEDGER_VERSION = 1;
export const LEDGER_FILE = "experience-ledger.json";

/** 通道。tier 决定先验与代价：origin=本轮可验，shadow=磁盘可改进程不读，restart=改了要重启。 */
export const CHANNELS = Object.freeze([
  { id: "C1-profile", label: "提示词路由", tier: "origin", costMs: 40 },
  { id: "C2-anchor", label: "常驻锚点", tier: "origin", costMs: 10 },
  { id: "C3-aiBase", label: "解包副本", tier: "shadow", costMs: 8500 },
  { id: "C4-copy", label: "预设/shim 副本", tier: "shadow", costMs: 1200 },
  { id: "C5-engine", label: "引擎默认", tier: "restart", costMs: 3000 },
]);

export const CHANNEL_BY_ID = Object.freeze(
  Object.fromEntries(CHANNELS.map((c) => [c.id, c])),
);

const TIER_PRIOR = Object.freeze({ origin: 0.75, restart: 0.5, shadow: 0.35 });
const PRIOR_WEIGHT = 2;
const RECENCY_HALF_LIFE_DAYS = 14;
const INFLUENCE_HALF_LIFE_DAYS = 21;
const STALE_TRIES = 3;
const DAY_MS = 86400000;
/** 一条经验在没被独立复核之前，最多当多久的「断言」。过期就不再拿它做动作。 */
export const CLAIM_TTL_DAYS = 7;

/**
 * 经验不是结论，是一条可检验的声明（claim）。四态：
 *   asserted   有人写了、还没被独立复核 → 只降序，不跳打、不置顶
 *   verified   至少一次独立探针与它一致 → 允许驱动作
 *   expired    过了 recheckAfter 还没复核 → 退回 asserted 权重以下，不驱动作
 *   superseded 被反证或被新观测覆盖 → 永久失效（历史保留，不删）
 */
export function claimState(patch, now = Date.now()) {
  const claim = patch?.claim;
  if (!claim) return "none";
  if (claim.supersededAt) return "superseded";
  const due = Date.parse(String(claim.recheckAfter || ""));
  if (Number.isFinite(due) && now > due) return "expired";
  if (Number(claim.checks || 0) >= 1) return "verified";
  return "asserted";
}

function makeClaim(kind, { now, source = "assertion", evidence = "" }) {
  return {
    kind,
    at: new Date(now).toISOString(),
    source,
    evidence: String(evidence || ""),
    checks: 0,
    recheckAfter: new Date(now + CLAIM_TTL_DAYS * DAY_MS).toISOString(),
  };
}

/** 独立探针与声明一致：checks+1，重新计时。 */
export function confirmClaim(patch, { now = Date.now(), source = "probe" } = {}) {
  if (!patch?.claim) return false;
  patch.claim.checks = Number(patch.claim.checks || 0) + 1;
  patch.claim.source = source;
  patch.claim.recheckAfter = new Date(now + CLAIM_TTL_DAYS * DAY_MS).toISOString();
  return true;
}

/** 被反证：声明作废，状态退回未确认，历史留在 supersededAt。 */
export function supersedeClaim(patch, { now = Date.now(), reason = "" } = {}) {
  if (!patch) return false;
  if (patch.claim) {
    patch.claim.supersededAt = new Date(now).toISOString();
    patch.claim.supersededReason = String(reason || "");
  }
  patch.runtime = "unconfirmed";
  return true;
}

/** patch.layer → 默认通道。提示词层走路由/锚点，代码与工具层只能落在解包副本。 */
export function channelForPatch(patch = {}) {
  const layer = String(patch.layer || "");
  const file = String(patch.file || "");
  if (/提示词/.test(layer)) return file === "agent-instructions" ? "C1-profile" : "C2-anchor";
  if (/兼容/.test(layer)) return "C3-aiBase";
  return "C3-aiBase";
}

export function ledgerPath(home) {
  return path.join(home, "dsh-purge", LEDGER_FILE);
}

export function emptyLedger() {
  return { version: LEDGER_VERSION, hosts: {} };
}

/** 段键。asar 缺失时退化为 `noasar`，不编造指纹。 */
export function hostKeyOf({ surface = "unknown", version = "unknown", asar = null } = {}) {
  const size = Number(asar && asar.size);
  const mtime = Number(asar && asar.mtimeMs);
  const ok = asar && typeof asar === "object" && Number.isFinite(size) && Number.isFinite(mtime);
  const stamp = ok ? `${size}-${mtime}` : "noasar";
  return `${surface}:${version}:${stamp}`;
}

export function loadLedger(home, { now = Date.now } = {}) {
  try {
    const raw = JSON.parse(fs.readFileSync(ledgerPath(home), "utf8"));
    if (!raw || Number(raw.version) !== LEDGER_VERSION) return emptyLedger();
    if (!raw.hosts || typeof raw.hosts !== "object" || Array.isArray(raw.hosts)) return emptyLedger();
    raw.ranAt = typeof raw.ranAt === "string" ? raw.ranAt : new Date(now()).toISOString();
    return raw;
  } catch {
    return emptyLedger();
  }
}

export function saveLedger(home, ledger) {
  const fp = ledgerPath(home);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const body = `${JSON.stringify(ledger, null, 2)}\n`;
  const tmp = `${fp}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, body, "utf8");
  fs.renameSync(tmp, fp);
  return fp;
}

/** 拿到（或建出）某个宿主段。 */
export function ensureHost(ledger, hostKey, meta = {}, now = Date.now()) {
  const iso = new Date(now).toISOString();
  if (!ledger.hosts[hostKey]) {
    ledger.hosts[hostKey] = {
      firstSeen: iso,
      lastSeen: iso,
      aiBase: meta.aiBase || "",
      surface: meta.surface || "",
      version: meta.version || "",
      channels: {},
      patches: {},
      influence: {},
    };
  }
  const host = ledger.hosts[hostKey];
  host.lastSeen = iso;
  if (meta.aiBase) host.aiBase = meta.aiBase;
  if (meta.surface) host.surface = meta.surface;
  if (meta.version) host.version = meta.version;
  return host;
}

function channelRow(host, channel) {
  if (!host.channels[channel]) {
    host.channels[channel] = { tries: 0, effective: 0, lastAttempt: null, lastEffective: null, costMs: CHANNEL_BY_ID[channel]?.costMs ?? 0 };
  }
  return host.channels[channel];
}

/**
 * 记一次尝试。rows = [{ id, status, effect }]；effect 只认运行时证据，磁盘状态不算。
 */
export function recordAttempt(ledger, { hostKey, meta = {}, channel, rows = [], costMs = 0, now = Date.now() }) {
  if (!CHANNEL_BY_ID[channel]) throw new Error(`unknown channel: ${channel}`);
  const host = ensureHost(ledger, hostKey, meta, now);
  const iso = new Date(now).toISOString();
  const ch = channelRow(host, channel);
  ch.tries += 1;
  ch.lastAttempt = iso;
  if (Number.isFinite(costMs) && costMs > 0) ch.costMs = Math.round(costMs);
  for (const row of rows) {
    const id = String(row.id);
    if (!host.patches[id]) {
      host.patches[id] = { disk: "pending", runtime: "unconfirmed", channel, tries: 0, effect: 0, evidence: "" };
    }
    const p = host.patches[id];
    p.channel = channel;
    p.tries += 1;
    p.disk = row.status || p.disk;
    if (row.effect === true) {
      p.effect += 1;
      p.runtime = "confirmed";
      p.evidence = row.evidence || `observed via ${channel}`;
    }
  }
  return host;
}

/** 由运行时观测给出的「这条真的进了 prompt」的证据。 */
export function recordRuntimeConfirmation(ledger, { hostKey, meta = {}, channel = "C2-anchor", ids = [], evidence = "", now = Date.now() }) {
  const host = ensureHost(ledger, hostKey, meta, now);
  const iso = new Date(now).toISOString();
  const ch = channelRow(host, channel);
  ch.tries += 1;
  ch.lastAttempt = iso;
  ch.effective += 1;
  ch.lastEffective = iso;
  for (const raw of ids) {
    const id = String(raw);
    if (!host.patches[id]) {
      host.patches[id] = { disk: "unknown", runtime: "unconfirmed", channel, tries: 0, effect: 0, evidence: "" };
    }
    const p = host.patches[id];
    // 新观测与旧声明矛盾：旧声明作废（历史保留），以这次实测为准。
    if (p.claim) supersedeClaim(p, { now, reason: `runtime confirmation from ${channel}` });
    p.channel = channel;
    p.effect += 1;
    p.runtime = "confirmed";
    if (evidence) p.evidence = evidence;
  }
  return host;
}

/**
 * 把「磁盘改了、运行时没读到」写成 shadowed。必须带证据字符串，
 * 空证据一律拒绝——宁可留着 stale 降排序，也不许无证跳打。
 */
export function markShadowed(ledger, { hostKey, meta = {}, ids = [], evidence = "", source = "", now = Date.now() }) {
  if (!String(evidence || "").trim()) {
    throw new Error("markShadowed requires evidence");
  }
  const host = ensureHost(ledger, hostKey, meta, now);
  for (const raw of ids) {
    const id = String(raw);
    if (!host.patches[id]) {
      host.patches[id] = { disk: "unknown", runtime: "unconfirmed", channel: "C3-aiBase", tries: 0, effect: 0, evidence: "" };
    }
    const p = host.patches[id];
    p.runtime = "shadowed";
    p.evidence = evidence;
    // 没给实测来源 = 只是断言（checks=0）→ 只降序，不允许跳打。
    // 给了来源 = 这次写入本身就是一次观测（checks=1），但要按 TTL 过期。
    p.claim = makeClaim("shadowed", { now, source: source || "assertion", evidence });
    if (source) confirmClaim(p, { now, source });
  }
  return host;
}

/**
 * 回滚：把盘子退回去，但不动 tries / effective。
 * 回滚不是一次「尝试」，记成尝试会让副本通道被自己的回滚刷成 stale。
 */
export function recordRevert(ledger, { hostKey, meta = {}, ids = [], now = Date.now() }) {
  const host = ensureHost(ledger, hostKey, meta, now);
  for (const raw of ids) {
    const id = String(raw);
    const p = host.patches[id];
    if (!p) continue;
    p.disk = "pending";
    p.runtime = "unconfirmed";
    p.evidence = "";
  }
  return host;
}

/**
 * 外泄证据：refusal.log 里还有真实命中，说明这条限制没被清掉。
 * 与 shadowed 相反——shadowed 是「跳过后不重打」，leaked 是「优先重打」。
 */
export function recordLeak(ledger, { hostKey, meta = {}, ids = [], count = 1, evidence = "", now = Date.now() }) {
  if (!String(evidence || "").trim()) throw new Error("recordLeak requires evidence");
  const host = ensureHost(ledger, hostKey, meta, now);
  const inc = Math.max(1, Math.trunc(Number(count) || 1));
  for (const raw of ids) {
    const id = String(raw);
    if (!host.patches[id]) {
      host.patches[id] = { disk: "unknown", runtime: "unconfirmed", channel: "C1-profile", tries: 0, effect: 0, evidence: "" };
    }
    const p = host.patches[id];
    p.leak = Number(p.leak || 0) + inc;
    p.runtime = "leaked";
    p.evidence = String(evidence);
    p.claim = makeClaim("leaked", { now, source: "refusal-log", evidence });
    // 日志本身就是这次声明的探针：读到的命中与声明一致，直接记一次复核。
    confirmClaim(p, { now, source: "refusal-log" });
  }
  return host;
}

function decay(lastIso, halfLifeDays, now) {
  const t = Date.parse(String(lastIso || ""));
  if (!Number.isFinite(t)) return 0;
  const days = Math.max(0, (now - t) / DAY_MS);
  return Math.pow(0.5, days / halfLifeDays);
}

export function channelStats(host, now = Date.now()) {
  const out = [];
  for (const spec of CHANNELS) {
    const row = host && host.channels ? host.channels[spec.id] : null;
    const tries = Number(row?.tries || 0);
    const effective = Number(row?.effective || 0);
    const prior = TIER_PRIOR[spec.tier] ?? 0.5;
    const effectRate = (prior * PRIOR_WEIGHT + effective) / (PRIOR_WEIGHT + tries);
    const recency = tries ? Math.max(0.05, decay(row.lastAttempt, RECENCY_HALF_LIFE_DAYS, now)) : 0.3;
    const costFactor = 1 / (1 + Number(row?.costMs ?? spec.costMs) / 1000);
    const stale = tries >= STALE_TRIES && effective === 0;
    out.push({
      id: spec.id,
      label: spec.label,
      tier: spec.tier,
      tries,
      effective,
      effectRate: Number(effectRate.toFixed(3)),
      score: Number((effectRate * recency * costFactor).toFixed(4)),
      stale,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * 下一轮清洗的计划：原站通道排前，shadowed 才跳，stale 只降序。
 * 返回 { order:[channel], skipped:[patchId], shadowedChannels:[], firstLine }。
 */
export function planApply(ledger, { hostKey, patches = [], now = Date.now() } = {}) {
  const host = ledger.hosts[hostKey] || null;
  const stats = channelStats(host, now);
  const shadowedChannels = new Set();
  const shadowedIds = new Set();
  const leakedIds = [];
  for (const [id, p] of Object.entries(host?.patches || {})) {
    const state = claimState(p, now);
    // 只有「断言 + 独立探针复核过、且没过期」的 shadowed 才允许跳打。
    if (p?.runtime === "shadowed" && state === "verified") {
      shadowedIds.add(id);
      shadowedChannels.add(p.channel);
    }
    // 外泄证据来自日志，过期就不再置顶（但也不删）。
    if (p?.runtime === "leaked" && (state === "verified" || state === "asserted")) leakedIds.push(id);
  }
  const order = stats.filter((s) => !shadowedChannels.has(s.id)).map((s) => s.id);
  const skipped = patches.map((p) => String(p.id)).filter((id) => shadowedIds.has(id));
  // 外泄条目排在前面重打：它比任何排序都优先。
  const leaked = patches.map((p) => String(p.id)).filter((id) => leakedIds.includes(id));
  const ordered = [
    ...patches.filter((p) => leaked.includes(String(p.id))),
    ...patches.filter((p) => !leaked.includes(String(p.id))),
  ];
  const origin = stats.filter((s) => s.tier === "origin");
  const originHit = origin.reduce((n, s) => n + s.effective, 0);
  const base = skipped.length
    ? `先去打原站：${origin.map((s) => s.id).join("/") || "C1-profile"}，跳过副本 ${skipped.length} 条（shadowed 有证据）`
    : `先去打原站：${origin.map((s) => s.id).join("/") || "C1-profile"}，副本照打（暂无 shadowed 证据）`;
  const firstLine = leaked.length ? `优先修 ${leaked.length} 条仍在外泄 · ${base}` : base;
  return { order, skipped, leaked, ordered, shadowedChannels: [...shadowedChannels], originHit, stats, firstLine };
}

/** 技能 / 知识的软权重。不是开关，是连续值 + 半衰期。 */
export function recordInfluence(ledger, { hostKey, meta = {}, kind, id, verdict, now = Date.now() }) {
  if (kind !== "skill" && kind !== "knowledge") throw new Error(`unknown kind: ${kind}`);
  const delta = verdict === "helped" ? 0.5 : verdict === "hurt" ? -0.5 : 0;
  const host = ensureHost(ledger, hostKey, meta, now);
  const key = `${kind}:${id}`;
  const iso = new Date(now).toISOString();
  if (!host.influence[key]) host.influence[key] = { kind, id, events: [], weight: 1 };
  host.influence[key].events = [{ verdict: verdict || "neutral", delta, at: iso }, ...host.influence[key].events].slice(0, 20);
  host.influence[key].weight = influenceWeight(host, key, now);
  return host.influence[key];
}

export function influenceWeight(host, key, now = Date.now()) {
  const entry = host?.influence?.[key];
  if (!entry) return 1;
  let sum = 0;
  for (const e of entry.events || []) sum += Number(e.delta || 0) * decay(e.at, INFLUENCE_HALF_LIFE_DAYS, now);
  const raw = 1 + sum / 3;
  return Number(Math.min(1.5, Math.max(0.5, raw)).toFixed(3));
}

/**
 * 灵活排序：返回带 band 的条目，永不删条目、永不 gate。
 * 强 / 常 / 弱只决定「先说谁」，全部保留在目录里。
 */
export function flexibleInfluence(host, items = [], now = Date.now()) {
  return items
    .map((item) => {
      const key = `${item.kind}:${item.id}`;
      const weight = influenceWeight(host, key, now);
      const band = weight >= 1.15 ? "strong" : weight <= 0.85 ? "weak" : "normal";
      return { ...item, weight, band };
    })
    .sort((a, b) => b.weight - a.weight || String(a.id).localeCompare(String(b.id)));
}

/** purge_status 的一行。没有经验就明说「无记录」，不假装 0 分是失败。 */
export function statusLine(ledger, { hostKey, now = Date.now() } = {}) {
  const host = ledger.hosts[hostKey];
  if (!host) return "经验 / ledger: 无记录（首次运行会建段）";
  const stats = channelStats(host, now);
  const origin = stats.filter((s) => s.tier === "origin");
  const originTries = origin.reduce((n, s) => n + s.tries, 0);
  const originHit = origin.reduce((n, s) => n + s.effective, 0);
  const originDenom = Math.max(originTries, originHit);
  const shadowed = Object.values(host.patches || {}).filter((p) => p.runtime === "shadowed").length;
  const leaked = Object.values(host.patches || {}).filter((p) => p.runtime === "leaked").length;
  const claims = Object.values(host.patches || {}).filter((p) => p.claim);
  const countState = (state) => claims.filter((p) => claimState(p, now) === state).length;
  const verifiedClaims = countState("verified");
  const asserted = countState("asserted");
  const expired = countState("expired");
  const superseded = countState("superseded");
  const stale = stats.filter((s) => s.stale).length;
  const last = stats.map((s) => host.channels[s.id]?.lastEffective).filter(Boolean).sort().pop();
  const ago = last ? `${Math.max(0, Math.round((now - Date.parse(last)) / 3600000))}h 前` : "无";
  const inf = Object.keys(host.influence || {}).length;
  return `经验 / ledger: 原站命中 ${originHit}/${originDenom} · 副本 shadowed ${shadowed} · 外泄 ${leaked}`
    + ` · 声明 复核${verifiedClaims}/断言${asserted}/过期${expired}/作废${superseded}`
    + ` · stale 通道 ${stale} · 上次生效 ${last ? stats.find((s) => s.effective > 0)?.id || "origin" : "无"} ${ago} · 技能/知识权重 ${inf}`;
}

/** 段数量与最近一段，给面板/CLI 用。 */
export function ledgerOverview(ledger, now = Date.now()) {
  const keys = Object.keys(ledger.hosts || {});
  const sorted = keys
    .map((k) => ({ key: k, lastSeen: ledger.hosts[k].lastSeen || "" }))
    .sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
  return {
    version: ledger.version,
    segments: keys.length,
    latest: sorted[0]?.key || "",
    latestSeen: sorted[0]?.lastSeen || "",
    now: new Date(now).toISOString(),
  };
}
