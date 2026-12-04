#!/usr/bin/env node
/**
 * 上游增量对比（只读，不 fetch）。
 *
 * 目的：把「上游 dsh-purge-safe 又多了什么」变成一条可重复的命令，而不是每次
 * 人工 diff。两个仓没有共同祖先（merge-base 为空），所以只能按树比。
 *
 * 用法：
 *   node scripts/upstream-delta.mjs                 # 人读摘要
 *   node scripts/upstream-delta.mjs --json          # 机器可读
 *   node scripts/upstream-delta.mjs --update        # 写 docs/upstream-baseline.json
 *   node scripts/upstream-delta.mjs --fail          # 出现上游独有文件时退出 1（CI 用）
 *   node scripts/upstream-delta.mjs --ref=upstream/main
 *
 * 退出码：0 正常 / 1 --fail 且 upOnly>0 / 2 git 不可用或 ref 不存在。
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const json = argv.includes("--json");
const update = argv.includes("--update");
const failOnUpOnly = argv.includes("--fail");
const refArg = argv.find((a) => a.startsWith("--ref="));
const ref = refArg ? refArg.slice("--ref=".length) : "upstream/main";
const baselinePath = path.join(root, "docs", "upstream-baseline.json");

function git(args, opts = {}) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, timeout: 30000, maxBuffer: 64 * 1024 * 1024, ...opts });
}

function listTree(treeish) {
  const out = git(["ls-tree", "-r", "-l", treeish]);
  const rows = new Map();
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    // <mode> SP <type> SP <object> SP <size> TAB <path>
    const tab = line.indexOf("\t");
    if (tab === -1) continue;
    const meta = line.slice(0, tab).trim().split(/\s+/);
    const file = line.slice(tab + 1);
    rows.set(file, { size: Number(meta[3]) || 0, oid: meta[2] });
  }
  return rows;
}

function showFile(treeish, file) {
  try { return git(["show", `${treeish}:${file}`], { maxBuffer: 8 * 1024 * 1024 }); } catch { return ""; }
}

let upstream;
try {
  upstream = listTree(ref);
} catch (error) {
  console.error(`[upstream-delta] cannot read ${ref}: ${String(error?.message || error).split("\n")[0]}`);
  process.exit(2);
}
const local = listTree("HEAD");

const upOnly = [];
const shims = [];
const localOnly = [];
const sizeDeltas = [];
for (const [file, meta] of upstream) {
  const ours = local.get(file);
  if (!ours) { upOnly.push({ file, size: meta.size }); continue; }
  const delta = ours.size - meta.size;
  if (delta !== 0) sizeDeltas.push({ file, upstream: meta.size, local: ours.size, delta });
  if (delta < 0) {
    // 我方更小的文件：要么是 re-export shim，要么是能力被裁。两种都要人看。
    const head = showFile("HEAD", file).slice(0, 8000);
    const isShim = /export\s+\*\s+from\s+['"]\.\//.test(head)
      || /export\s*\{[\s\S]{0,2000}?\}\s*from\s+['"]\.\//.test(head)
      || /module\.exports\s*=\s*require\(/.test(head);
    shims.push({ file, upstream: meta.size, local: ours.size, shim: isShim });
  }
}
for (const file of local.keys()) {
  if (!upstream.has(file)) localOnly.push(file);
}

const report = {
  ref,
  upstreamTip: git(["rev-parse", ref]).trim(),
  upstreamCommitAt: git(["log", "-1", "--format=%cI", ref]).trim(),
  upstreamFiles: upstream.size,
  localFiles: local.size,
  upOnly,
  shims: shims.filter((row) => row.shim),
  // 文档/元数据变小是正常的裁剪；代码文件变小才是要人确认的「能力是否被裁」。
  shrunkWithoutShim: shims.filter((row) => !row.shim
    && /\.(js|mjs|cjs|ts|css)$/.test(row.file)
    && /^(lib|bin|scripts|maintenance)\//.test(row.file)),
  localOnlyCount: localOnly.length,
  largestDeltas: sizeDeltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 15),
};

if (update) {
  fs.writeFileSync(baselinePath, JSON.stringify({
    schemaVersion: 1,
    note: "上游 dsh-purge-safe 基线。--update 只在人工确认「上游新增已被评估」后运行。",
    ...report,
  }, null, 2) + "\n", "utf8");
}

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`[upstream-delta] ${ref} = ${report.upstreamTip.slice(0, 8)} (${report.upstreamCommitAt})`);
  console.log(`[upstream-delta] upstream ${report.upstreamFiles} files · local ${report.localFiles} files`);
  console.log(`[upstream-delta] 上游独有 ${upOnly.length} · 我方独有 ${localOnly.length} · 上游更大的文件 ${report.shrunkWithoutShim.length} · shim ${report.shims.length}`);
  for (const row of upOnly.slice(0, 20)) console.log(`  ✗ 上游独有 ${row.file} (${row.size}B)`);
  for (const row of report.shrunkWithoutShim.slice(0, 20)) {
    console.log(`  ! 我方更小 ${row.file} ${row.upstream}B → ${row.local}B（不是 shim，需确认能力是否被裁）`);
  }
  if (update) console.log(`[upstream-delta] baseline written: ${path.relative(root, baselinePath)}`);
}

process.exit(failOnUpOnly && upOnly.length > 0 ? 1 : 0);