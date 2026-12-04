#!/usr/bin/env node
/**
 * 注入正文体检（只读；--write 才落盘，且先留 .bak）。
 *
 * 用法：
 *   node scripts/prompt-body.mjs state [--home=PATH] [--json]
 *   node scripts/prompt-body.mjs diff  [--home=PATH]
 *   node scripts/prompt-body.mjs merge [--write] [--home=PATH]
 *
 * `diff` 只列出「内置默认里有、磁盘正文没有」的小节；
 * `merge` 把这些小节按 `## ` 切分后追加到末尾，原文逐字保留；
 * 不加 `--write` 时只打印将要追加的标题，不写盘。
 */
import fs from "node:fs";
import { promptBodyState, mergePromptBody, writeMergedBody } from "../lib/prompt-body.js";
import { defaultOverrideText, findDshHome } from "../lib/core.js";

const argv = process.argv.slice(2);
const command = (argv[0] || "state").toLowerCase();
const json = argv.includes("--json");
const write = argv.includes("--write");
const homeArg = argv.find((a) => a.startsWith("--home="));
const home = homeArg ? homeArg.slice("--home=".length) : (findDshHome() || "");

if (!home) {
  console.error("[body] 找不到 DSH_HOME；用 --home= 指定。");
  process.exit(2);
}

if (command === "state") {
  const state = promptBodyState(home);
  if (json) {
    console.log(JSON.stringify(state, null, 2));
  } else {
    console.log(`[body] ${state.path}`);
    console.log(`[body] 磁盘=${state.bytes}B hash=${state.diskHash} 小节=${state.sections}`
      + ` · 内置=${state.bundledHash} · 上次 seed=${state.lastSeed || "(无记录)"}`);
    console.log(`[body] 与内置一致=${state.sameAsBundled} 用户自定义=${state.userCustom}`);
    console.log(`[body] 缺失小节 ${state.missingSections.length} 个`);
    for (const section of state.missingSections.slice(0, 12)) console.log(`  · ${section.title}`);
  }
  process.exit(0);
}

if (command === "diff" || command === "merge") {
  const disk = fs.existsSync(`${home}/prompt-inject.md`)
    ? fs.readFileSync(`${home}/prompt-inject.md`, "utf8")
    : "";
  const merged = mergePromptBody(defaultOverrideText(), disk);
  if (command === "diff") {
    console.log(`[body] 可追加小节: ${merged.added.length}`);
    for (const section of merged.added) console.log(`  + ${section.title}`);
    process.exit(0);
  }
  if (merged.added.length === 0) {
    console.log("[body] 没有缺失小节，什么都不做。");
    process.exit(0);
  }
  if (!write) {
    console.log(`[body] 将追加 ${merged.added.length} 个小节（未写盘，加 --write 才写）：`);
    for (const section of merged.added) console.log(`  + ${section.title}`);
    process.exit(0);
  }
  const result = writeMergedBody(home, merged.text);
  console.log(`[body] 已写回 ${result.path}（备份 ${result.backup || "无"}），追加 ${merged.added.length} 个小节。`);
  process.exit(0);
}

console.error(`[body] 未知命令: ${command}`);
process.exit(2);