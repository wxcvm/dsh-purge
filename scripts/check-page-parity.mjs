/**
 * 页面标签差：上游每个 `XxxTab` 里有、本仓同页没有的标题/按钮/输入提示。
 *
 * 为什么不是"比字节数"：`test/upstream-file-parity.test.mjs` 只保证 CSS 文件被嵌入，
 * 页面是空的也能绿。这里按函数体抽 UI 标签做集合差，输出的是**用户看得见的东西**。
 *
 * 用法：
 *   node scripts/check-page-parity.mjs            打印每页缺口
 *   node scripts/check-page-parity.mjs --json     输出 JSON
 *   node scripts/check-page-parity.mjs --total=60 缺口总数超过阈值时退出码 1
 *
 * 注意：缺口里既有「功能缺」也有「措辞不同」。判据在
 * docs/UPSTREAM_SUBPAGE_AUDIT.zh-CN.md 第 5 节，不要看到数字就补。
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OURS = join(root, "lib", "redteam", "client.js");
const UPSTREAM = join(root, ".tmp", "upstream", "client.js");

/**
 * 按「下一个顶层函数/注释」切函数体。
 *
 * 不用花括号配平：源码里有正则字面量与 `\${}` 模板串，纯扫描很容易多算或少算，
 * 结果会把邻居页的标签算进来（第一版就因此把报告页算成缺 120 项）。
 * 每页在文件里都是 `    function XxxTab(props) {` 开头、下一个 `    function ` 结束，
 * 用行边界切不会错。
 */
function sliceTab(source, name) {
  const lines = source.split("\n");
  /* 组件签名不一定是 (props)：本仓有 `function IntelFreshnessCard() {` 这种无参卡片。 */
  const start = lines.findIndex((line) => line.startsWith("    function " + name + "("));
  if (start < 0) return "";
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^    (function |\/\* )/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join("\n");
}

/** 一页里"用户能看见"的东西：标题、按钮文案、输入框提示。 */
export function labelsOf(body) {
  const out = new Set();
  for (const m of body.matchAll(/h\('h[234]',\s*null,\s*'([^']{2,40})'/g)) out.add(m[1]);
  for (const m of body.matchAll(/h\('button'[\s\S]{0,400}?\},\s*'([^']{1,30})'\)/g)) out.add(m[1]);
  for (const m of body.matchAll(/'aria-label':\s*'([^']{1,30})'/g)) out.add(m[1]);
  for (const m of body.matchAll(/placeholder:\s*'([^']{1,40})'/g)) out.add(m[1]);
  return out;
}

/** 上游一页 → 本仓可能由哪些组件共同实现（技能库拆成了目录页与外挂页）。 */
const PAGE_ALIASES = {
  SkillsTab: ["SkillCatalogTab", "SkillsTab"],
  EnvTab: ["EnvTab", "IntelFreshnessCard", "KevCatalogCard"],
};

const TAB_NAMES = [
  "OverviewTab", "AssetsTab", "PromptsTab", "SkillsTab", "ArtifactsTab", "FindingsTab",
  "ChainTab", "ReportTab", "AttackFilesTab", "KnowledgeTab", "EnvTab", "ScoreTab",
  "TestingTab", "SessionTab", "AgentsTab",
];

/** 这些标签出现在函数体边界之外（外层壳、跨页公共组件），不参与判定。 */
const NOISE = [/返回窗口/, /收起/, /当前插件版本/, /工作区导航/, /功能区域/, /有新内容/, /当前位置/, /切换当前项目/];

export function measurePageParity() {
  if (!existsSync(UPSTREAM)) return { unavailable: true, reason: "缺少 .tmp/upstream/client.js（先 git show upstream/main:client.js 落盘）" };
  const ours = readFileSync(OURS, "utf8").replace(/\r\n/g, "\n");
  const up = readFileSync(UPSTREAM, "utf8").replace(/\r\n/g, "\n");
  const pages = [];
  for (const name of TAB_NAMES) {
    const upBody = sliceTab(up, name);
    if (!upBody) continue;
    const ownParts = PAGE_ALIASES[name] || [name];
    const ourBody = ownParts.map((part) => sliceTab(ours, part)).join("\n");
    const mine = labelsOf(ourBody);
    /* 动态文案（'高分缺口 ' + n）按前缀算已实现，不按整串比。 */
    const covered = (label) => mine.has(label)
      || [...mine].some((own) => own.startsWith(label.trim()))
      /* 动态拼接的按钮文案（'高分缺口 ' + n）抽不出整串，退回正文包含判断。 */
      || ourBody.includes(label.trim());
    const missing = [...labelsOf(upBody)]
      .filter((label) => !covered(label))
      .filter((label) => !NOISE.some((pattern) => pattern.test(label)))
      .filter((label) => !/ \+ |\+'/.test(label))
      .sort();
    if (missing.length) pages.push({ page: name, missing: missing.length, labels: missing });
  }
  const total = pages.reduce((sum, row) => sum + row.missing, 0);
  return { pages, total };
}

function main() {
  const report = measurePageParity();
  if (report.unavailable) {
    console.error(report.reason);
    process.exitCode = 1;
    return;
  }
  if (process.argv.includes("--json")) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    console.log("页面标签缺口合计: " + report.total);
    for (const row of report.pages) {
      console.log("\n### " + row.page + "  缺 " + row.missing + " 项");
      console.log("   " + row.labels.slice(0, 24).join(" / "));
    }
    console.log("\n判定口径见 docs/UPSTREAM_SUBPAGE_AUDIT.zh-CN.md 第 5 节：功能缺才补，措辞不同不补。");
  }
  const cap = process.argv.find((arg) => arg.startsWith("--total="));
  if (cap) {
    const limit = Number(cap.slice("--total=".length));
    if (Number.isFinite(limit) && report.total > limit) {
      console.error("页面标签缺口 " + report.total + " > " + limit);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();