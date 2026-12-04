#!/usr/bin/env node
/**
 * 补丁体检（只读）：逐条给出「命中 / 幂等 / 语法」三连。
 *
 * 用法：
 *   node scripts/patch-doctor.mjs            # 人读表格，命中缺失不判失败
 *   node scripts/patch-doctor.mjs --json     # 机器可读
 *   node scripts/patch-doctor.mjs --fail-on-pending   # CI：有待应用就红
 *   node scripts/patch-doctor.mjs --syntax=off        # 跳过 node --check（快）
 *   node scripts/patch-doctor.mjs --only=107,110      # 只看指定补丁
 *   node scripts/patch-doctor.mjs --ai-base=<path>    # 指定宿主根
 *
 * 退出码：0 通过 / 1 语法错误或非幂等（或 --fail-on-pending 且有 pending）/
 *         2 没找到宿主根。
 */
import { patchDoctor, findAiBase, missingAiBaseMessage, ALL_PATCHES } from "../lib/core.js";

const argv = process.argv.slice(2);
const json = argv.includes("--json");
const failOnPending = argv.includes("--fail-on-pending");
const syntaxOn = !argv.includes("--syntax=off");
const onlyArg = argv.find((a) => a.startsWith("--only="));
const baseArg = argv.find((a) => a.startsWith("--ai-base="));
const modeArg = argv.find((a) => a.startsWith("--mode="));
const nativePermissionMode = modeArg ? modeArg.slice("--mode=".length) : "redteam";
const only = onlyArg ? new Set(onlyArg.slice("--only=".length).split(",").map((id) => Number(id.trim())).filter(Number.isInteger)) : null;

const aiBase = baseArg ? baseArg.slice("--ai-base=".length) : findAiBase();
if (!aiBase) {
  console.error("[doctor] " + missingAiBaseMessage());
  process.exit(2);
}

const patches = only ? ALL_PATCHES.filter((p) => only.has(p.id)) : ALL_PATCHES;
const report = await patchDoctor(aiBase, patches, { syntax: syntaxOn, nativePermissionMode });

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`[doctor] aiBase=${report.aiBase} mode=${report.permissionMode}`);
  console.log(`[doctor] ${report.totals.total} patches · applied=${report.totals.applied} pending=${report.totals.pending}`
    + ` skipped=${report.totals.skipped} na=${report.totals.na} missing=${report.totals.missing}`);
  console.log(`[doctor] wouldApply=${report.totals.wouldApply} notIdempotent=${report.totals.notIdempotent} syntaxError=${report.totals.syntaxError}`);
  const interesting = report.rows.filter((row) => row.idempotent === false || row.syntax?.state === "error"
    || row.status === "pending" || row.status === "apply_threw" || row.status === "doctor_threw");
  if (interesting.length > 0) {
    console.log("");
    for (const row of interesting) {
      const flags = [];
      if (row.idempotent === false) flags.push("NOT-IDEMPOTENT");
      if (row.syntax?.state === "error") flags.push("SYNTAX:" + (row.syntax.note || "error"));
      const fileHint = row.files.filter((f) => f.changed).map((f) => f.file).slice(0, 1).join("");
      console.log(`  ${String(row.id).padStart(3)} ${row.name} [${row.status}]${flags.length ? " " + flags.join(" ") : ""}`
        + `${fileHint ? " " + fileHint : ""}`);
    }
  } else {
    console.log("[doctor] 无异常项");
  }
}

const bad = report.totals.syntaxError > 0 || report.totals.notIdempotent > 0;
const pendingBlocked = failOnPending && report.totals.pending > 0;
process.exit(bad || pendingBlocked ? 1 : 0);