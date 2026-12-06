#!/usr/bin/env node
/**
 * 回归体检（自检注册表的 CLI 消费者）。
 *
 * 判据全部在 `lib/self-check.js`；本脚本只负责参数、打印与退出码。
 *
 * 用法：
 *   node scripts/check-all-fixes.mjs                     # 全部项（含慢检查）
 *   node scripts/check-all-fixes.mjs --fast              # 跳过 patchDoctor / 构建检查
 *   node scripts/check-all-fixes.mjs --group=structure,security
 *   node scripts/check-all-fixes.mjs --only=net-scope-limits-off
 *   node scripts/check-all-fixes.mjs --refresh           # 忽略指纹与 TTL，强制重跑
 *   node scripts/check-all-fixes.mjs --json
 *   node scripts/check-all-fixes.mjs --home <dir> --ai-base <dir>
 *
 * 参数两种写法都认：`--key=value` 与 `--key value`。
 * 退出码：0 全绿 / 1 有失败项。
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAndRecord, renderSelfCheckTable, CHECK_GROUPS } from "../lib/self-check.js";

const VALUE_KEYS = new Set(["--group", "--only", "--home", "--ai-base"]);

function parseArgs(argv) {
  const out = { groups: [], only: [], home: "", aiBase: "", json: false, fast: false, refresh: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.indexOf("=");
    const key = eq > 0 ? arg.slice(0, eq) : arg;
    const inline = eq > 0 ? arg.slice(eq + 1) : "";
    const take = () => {
      if (inline) return inline;
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) { i += 1; return next; }
      return "";
    };
    if (key === "--group") out.groups.push(...take().split(",").map((s) => s.trim()).filter(Boolean));
    else if (key === "--only") out.only.push(...take().split(",").map((s) => s.trim()).filter(Boolean));
    else if (key === "--home") out.home = take();
    else if (key === "--ai-base") out.aiBase = take();
    else if (key === "--json") out.json = true;
    else if (key === "--fast") out.fast = true;
    else if (key === "--refresh") out.refresh = true;
    else if (VALUE_KEYS.has(key)) take();
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));
const unknownGroups = opts.groups.filter((group) => !CHECK_GROUPS.includes(group));
if (unknownGroups.length) {
  console.error(`未知分组：${unknownGroups.join(", ")}（可选 ${CHECK_GROUPS.join(" / ")}）`);
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let aiBase = opts.aiBase || null;
const needsHostByDefault = opts.groups.length === 0 || opts.groups.includes("host");
if (!aiBase && (needsHostByDefault || opts.only.length > 0)) {
  try {
    const core = await import("../lib/core.js");
    aiBase = core.findAiBase() || null;
  } catch { aiBase = null; }
}

const env = { root, home: opts.home || undefined, aiBase };
const result = await runAndRecord({
  groups: opts.groups,
  only: opts.only,
  slow: !opts.fast,
  refresh: opts.refresh,
  env,
});

if (opts.json) {
  console.log(JSON.stringify({
    fingerprint: result.fingerprint,
    ranAt: result.ranAt,
    cached: result.cached,
    summary: result.summary,
    rows: result.rows,
  }, null, 2));
} else {
  console.log(`[self-check] root=${root} home=${env.home || process.env.DSH_HOME || "(default)"} host=${aiBase || "未定位"}`);
  console.log(renderSelfCheckTable(result));
}

process.exit(result.summary.ok ? 0 : 1);
