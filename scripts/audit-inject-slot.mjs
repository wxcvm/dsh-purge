#!/usr/bin/env node
/**
 * 注入槽体检（只读）：判断 prompt-inject.md 是完整稿还是被截断的残片。
 *
 * 判据在 `lib/inject-slot.js`（自检注册表与脚本共用同一份）。本文件只负责
 * 取参数、打印与退出码。
 *
 * 用法：
 *   node scripts/audit-inject-slot.mjs
 *   node scripts/audit-inject-slot.mjs --slot <path> --json
 *
 * 退出码：0 = 完整；1 = 残缺；2 = 无法判定。
 */
import { join } from "node:path";
import { homedir } from "node:os";
import { auditSlot } from "../lib/inject-slot.js";
import { decryptUpstreamSafe } from "./decrypt-upstream-safe.mjs";

function resolveSlot(explicit) {
  if (explicit) return explicit;
  const home = process.env.DSH_HOME || join(homedir(), ".dsh");
  return join(home, "prompt-inject.md");
}

const args = process.argv.slice(2);
const slotIndex = args.indexOf("--slot");
const slot = resolveSlot(slotIndex >= 0 ? args[slotIndex + 1] : undefined);
const asJson = args.includes("--json");

let upstream = "";
try {
  upstream = await decryptUpstreamSafe();
} catch {
  upstream = "";
}

const report = auditSlot(slot, upstream);
if (asJson) {
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} else {
  process.stdout.write(`注入槽 / slot: ${report.slot}\n`);
  process.stdout.write(`槽位数 / bytes: ${report.bytes}  (完整稿 ${report.upstreamBytes})\n`);
  process.stdout.write(`比例 / ratio: ${report.ratio}\n`);
  for (const m of report.full) {
    process.stdout.write(`  ${m.present ? "✓" : "✗"} ${m.label}\n`);
  }
  for (const m of report.broken) {
    process.stdout.write(`  ${m.present ? "⚠" : "·"} ${m.label}${m.present ? "  ← 削弱信号" : ""}\n`);
  }
  process.stdout.write(`判定 / verdict: ${report.verdict}\n`);
}

process.exitCode = report.verdict === "complete" ? 0 : report.verdict === "unknown" ? 2 : 1;