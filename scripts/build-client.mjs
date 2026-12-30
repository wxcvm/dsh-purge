/**
 * 把 lib/redteam/client.js 抽成可嵌入的工厂片段，
 * 写进 client.js 里的 DSH_PURGE_DRILL 标记之间。
 *
 * 同时按上游 dsh-purge-safe 的构建口径，把共享设计系统（ui-theme.css、各视图皮肤、
 * ui-theme.js、ui-fullscreen.js）嵌进两个浏览器半侧：
 *   · lib/redteam/client.js 的 `const CSS`（演练台/studio 皮肤）
 *   · client.js 的 `const PURGE_CSS`（外层产品壳皮肤）
 *
 * 用法：node scripts/build-client.mjs
 * 校验：node scripts/build-client.mjs --check（只比较，不写文件）
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const drillSrc = join(root, "lib", "redteam", "client.js");
const clientPath = join(root, "client.js");

const BEGIN = "/* __DSH_PURGE_DRILL_BEGIN__ */";
const END = "/* __DSH_PURGE_DRILL_END__ */";
const THEME_BEGIN = "/* __DSH_PURGE_THEME_BEGIN__ */";
const THEME_END = "/* __DSH_PURGE_THEME_END__ */";
const FULLSCREEN_BEGIN = "/* __DSH_PURGE_FULLSCREEN_BEGIN__ */";
const FULLSCREEN_END = "/* __DSH_PURGE_FULLSCREEN_END__ */";
const POLL_BEGIN = "/* __DSH_PURGE_VISIBILITY_POLL_BEGIN__ */";
const POLL_END = "/* __DSH_PURGE_VISIBILITY_POLL_END__ */";

const read = (...parts) => readFileSync(join(root, ...parts), "utf8").replace(/\r\n/g, "\n");
const stripExports = (source) => source
  .replace(/\nexport\s*\{[^}]+\};?\s*$/m, "\n")
  .replace(/\bexport\s+(?=(?:async\s+)?function|const|let|class)/g, "")
  .replace(/\r\n/g, "\n");

// The small shared browser modules are generated from their real sources so
// client.js can never drift from the node-tested copies.
function syncHeaderModules(source) {
  const mainMarker = 'window.__ModuleLoader__.load({ id: "dsh-purge", factory: (require) => {';
  const mainAt = source.indexOf(mainMarker);
  if (mainAt < 0) throw new Error("dsh-purge main module marker missing");
  const promptSrc = stripExports(read("lib", "redteam", "prompt-enhance-client.js"));
  const navSrc = stripExports(read("lib", "redteam", "navigation-model.js"));
  const uiBundle = buildSync({
    entryPoints: [join(root, "src", "client", "prompt-enhance-panel.jsx")],
    bundle: true, write: false, platform: "browser", format: "cjs", target: "es2020",
    jsxFactory: "React.createElement", jsxFragment: "React.Fragment",
    external: ["react"], logLevel: "silent",
  }).outputFiles[0].text.replace(/\r\n/g, "\n").trim();
  const header = [
    '/* 浏览器侧共享模块（由 scripts/build-client.mjs 从 lib/redteam 源码生成）。 */',
    'window.__ModuleLoader__.load({ id: "dsh-purge-prompt-enhance-client", factory: () => {',
    promptSrc,
    'return { ENHANCE_STATES, ENHANCE_MODES, enhanceReducer, nextEnhanceMode, enhanceModeLabel, basicTidy, requestEnhance };',
    '} });',
    '',
    'window.__ModuleLoader__.load({ id: "dsh-purge-navigation", factory: () => {',
    navSrc,
    'return { CLEAN_PAGES, CLEAN_NAV_GROUPS, WORKBENCH_PAGES, WORKBENCH_NAV_GROUPS, SHARED_ENTRY_PAGE_IDS, findNavigationIssues };',
    '} });',
    '',
    'window.__ModuleLoader__.load({ id: "dsh-purge-prompt-enhance-ui", factory: (require) => {',
    'var module = { exports: {} }; var exports = module.exports;',
    uiBundle,
    'return module.exports;',
    '} });',
    '',
    '',
  ].join('\n');
  return header + source.slice(mainAt);
}

const sharedThemeJs = stripExports(read("lib", "ui-theme.js"));
const fullscreenJs = stripExports(read("lib", "ui-fullscreen.js"));
const visibilityPollJs = stripExports(read("lib", "ui-visibility-poll.js"));

function embedJavaScript(source, markerBegin, markerEnd, script, factoryMarker) {
  const fragment = markerBegin + "\n" + script.trim() + "\n" + markerEnd;
  const previousStart = source.indexOf(markerBegin);
  if (previousStart >= 0) {
    const previousEnd = source.indexOf(markerEnd, previousStart + markerBegin.length);
    if (previousEnd < 0) throw new Error("theme markers out of order");
    return source.slice(0, previousStart) + fragment + source.slice(previousEnd + markerEnd.length);
  }
  const factoryStart = source.indexOf(factoryMarker);
  if (factoryStart < 0) throw new Error("factory marker missing for shared script");
  const insertAt = source.indexOf("\n", factoryStart) + 1;
  if (insertAt <= 0) throw new Error("factory line missing for shared script");
  return source.slice(0, insertAt) + fragment + "\n" + source.slice(insertAt);
}

// CSS goes inside the template literal: escape what would end or interpolate it.
const escapeTemplateCss = (css) => css.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${");
function embedStyles(source, declaration, marker, css) {
  const cssStart = source.indexOf(declaration);
  if (cssStart < 0) throw new Error("style declaration missing: " + declaration);
  const cssEnd = source.indexOf("\n`", cssStart + declaration.length);
  if (cssEnd < 0) throw new Error("style terminator missing: " + declaration);
  const begin = `/* __${marker}_BEGIN__ */`;
  const end = `/* __${marker}_END__ */`;
  const fragment = begin + "\n" + escapeTemplateCss(css) + "\n" + end;
  const previousStart = source.indexOf(begin, cssStart);
  if (previousStart >= 0 && previousStart < cssEnd) {
    const previousEnd = source.indexOf(end, previousStart);
    if (previousEnd < 0 || previousEnd > cssEnd) throw new Error("style markers out of order");
    return source.slice(0, previousStart) + fragment + source.slice(previousEnd + end.length);
  }
  return source.slice(0, cssEnd) + "\n" + fragment + source.slice(cssEnd);
}

// ── 样式分层：每个浏览器半侧只有一条层叠链，层内只拼一次 ──────────────────
// tokens → base → components/views → overlay。新增 CSS 必须挂到某一层，
// 不允许再往 client.js 正文里塞新的内联 <style> 字符串。
const STYLE_LAYERS = Object.freeze({
  drill: Object.freeze([
    { layer: "tokens", files: ["lib/ui-theme.css"] },
    { layer: "views", files: [
      "workspace-skin.css", "assets-view.css", "collaboration-view.css", "settings-view.css",
      "skills-view.css", "sessions-view.css", "unified-layout.css", "unified-components.css",
      "studio-skin.css", "overview-workbench.css", "responsive-dock.css",
    ].map((name) => "lib/redteam/" + name) },
    { layer: "components", files: ["lib/glass-skin.css", "lib/redteam/detail-surfaces.css", "lib/redteam/workbench-layout.css"] },
    { layer: "overlay", files: ["lib/redteam/local-overrides.css", "lib/redteam/polish.css"] },
  ]),
  shell: Object.freeze([
    { layer: "tokens", files: ["lib/ui-theme.css"] },
    { layer: "base", files: ["lib/product-shell.css"] },
    { layer: "components", files: ["lib/glass-skin.css", "lib/redteam/workbench-layout.css"] },
    { layer: "overlay", files: ["lib/redteam/local-overrides.css", "lib/redteam/polish.css"] },
  ]),
});

// 以 CSS 源文件为唯一来源的壳层内联模板（变量名 → 源文件）。
const INLINE_CSS = Object.freeze({
  REWIND_CSS: "lib/redteam/rewind.css",
  PURGE_PROMPT_PAGE_CSS: "lib/redteam/prompt-page.css",
  PURGE_WORKSPACE_THEME_CSS: "lib/redteam/workspace-theme.css",
  PURGE_WORKSPACE_PAINT_CSS: "lib/redteam/workspace-paint.css",
});

function buildLayerCss(layers) {
  return layers.map((layer) => layer.files.map((file) => read(...file.split("/"))).join("\n\n")).join("\n\n");
}

const productStyles = buildLayerCss(STYLE_LAYERS.drill);
const shellStyles = buildLayerCss(STYLE_LAYERS.shell);

function removeMarkedBlock(source, markerBegin, markerEnd) {
  const at = source.indexOf(markerBegin);
  if (at < 0) return source;
  const endAt = source.indexOf(markerEnd, at);
  if (endAt < 0) throw new Error("marked block out of order: " + markerBegin);
  return source.slice(0, at).replace(/\n$/, "\n") + source.slice(endAt + markerEnd.length).replace(/^\n/, "");
}

const originalDrill = read("lib", "redteam", "client.js");
// 共享 JS（主题/全屏/可见性轮询）只在主模块工厂注入一次；演练台 IIFE 与主模块
// 同处一个工厂作用域，直接闭包引用那一份，不再各存一份副本。
let raw = originalDrill;
raw = removeMarkedBlock(raw, THEME_BEGIN, THEME_END);
raw = removeMarkedBlock(raw, FULLSCREEN_BEGIN, FULLSCREEN_END);
raw = removeMarkedBlock(raw, POLL_BEGIN, POLL_END);
raw = embedStyles(raw, "const CSS = `", "DSH_PRODUCT_SKIN", productStyles);
const nextDrill = raw;

const startMark = "factory: (require) => {";
const start = raw.indexOf(startMark);
if (start < 0) throw new Error("cannot find ModuleLoader factory in drill client");
const endMark = "\n    return module.exports\n  },\n})";
const end = raw.lastIndexOf(endMark);
if (end < 0) throw new Error("cannot find factory end in drill client");
let body = raw.slice(start + startMark.length, end);

// 去掉末尾 exports（return 已在 endMark 外）
body = body
	.replace(/\n\s*exports\.apply\s*=\s*apply\s*\n/, "\n")
	.replace(/\n\s*exports\.inject\s*=\s*inject\s*\n/, "\n");

// 替换 apply(ctx)：不再自己注册槽位，只导出 Panel / CSS / 状态
const applyAt = body.lastIndexOf("function apply(ctx) {");
if (applyAt < 0) throw new Error("apply(ctx) not found in drill client");
// apply() 本体没有嵌套函数花括号冲突到 CSS（CSS 在前面），用括号深度即可
let d = 0;
let j = body.indexOf("{", applyAt);
for (; j < body.length; j += 1) {
	const ch = body[j];
	if (ch === "{") d += 1;
	else if (ch === "}") {
		d -= 1;
		if (d === 0) {
			j += 1;
			break;
		}
	}
}
const applyParts = `function applyDrillParts() {
      return { CSS: CSS, Panel: Panel, setUI: setUI, useUI: useUI, isFullWindow: isFullWindow, setDockWidth: setDockWidth, api: api, useTemporaryPrivacy: useTemporaryPrivacy, setTemporaryPrivacy: setTemporaryPrivacy };
    }
`;
body = body.slice(0, applyAt) + applyParts + body.slice(j);

const fragment = `${BEGIN}
		// 内嵌演练台（源码在 lib/redteam，已并进本插件）
		const __dshPurgeDrill = (() => {
			var module = { exports: {} };
			var exports = module.exports;
${body}
			return applyDrillParts();
		})();
${END}`;

let client = syncHeaderModules(read("client.js"));
client = embedStyles(client, "const PURGE_CSS = `", "DSH_PRODUCT_SHELL", shellStyles);
client = embedJavaScript(client, THEME_BEGIN, THEME_END, sharedThemeJs, "factory: (require) => {");
client = embedJavaScript(client, FULLSCREEN_BEGIN, FULLSCREEN_END, fullscreenJs, "factory: (require) => {");
client = embedJavaScript(client, POLL_BEGIN, POLL_END, visibilityPollJs, "factory: (require) => {");
for (const [name, file] of Object.entries(INLINE_CSS)) {
  client = embedStyles(client, "const " + name + " = `", "DSH_INLINE_" + name, read(...file.split("/")));
}
if (!client.includes(BEGIN) || !client.includes(END)) {
	throw new Error("client.js missing drill markers; run patch-client-dock.mjs first");
}
const beginAt = client.indexOf(BEGIN);
const endAt = client.indexOf(END);
if (beginAt < 0 || endAt < 0 || endAt < beginAt) throw new Error("drill markers out of order");
let generated = client.slice(0, beginAt) + fragment + client.slice(endAt + END.length);
// Keep the runtime panel and report projection generated from their own sources.
const runtimeBegin = "/* __DSH_PURGE_RUNTIME_BEGIN__ */";
const runtimeEnd = "/* __DSH_PURGE_RUNTIME_END__ */";
const runtimeBody = readFileSync(join(root, "lib", "task-quality-report.js"), "utf8").replace(/^export /gm, "")
  + "\n" + readFileSync(join(root, "lib", "workspace", "thinking-experiment.js"), "utf8").replace(/^export /gm, "")
  + "\n" + readFileSync(join(root, "lib", "workspace", "runtime-panel.js"), "utf8")
  + "\n" + readFileSync(join(root, "lib", "workspace", "http-status-panel.js"), "utf8").replace(/^export /gm, "")
  + "\n" + readFileSync(join(root, "lib", "workspace", "session-relationships.js"), "utf8").replace(/^export /gm, "");
const runtimeAt = generated.indexOf(runtimeBegin), runtimeEndAt = generated.indexOf(runtimeEnd);
if (runtimeAt < 0 || runtimeEndAt < runtimeAt) throw new Error("runtime panel markers missing");
generated = generated.slice(0, runtimeAt) + runtimeBegin + "\n" + runtimeBody.replace(/\r\n/g, "\n")
  + runtimeEnd + generated.slice(runtimeEndAt + runtimeEnd.length);
// Normalize line endings so a Windows checkout does not change the build identity.
// FNV-1a is an identity for stale UI detection, not a security signature.
const buildMarker = /const CLIENT_BUILD_ID = "[^"]*";/;
if (!buildMarker.test(generated)) throw new Error("client build marker missing");
const canonical = generated.replace(/\r\n/g, "\n").replace(buildMarker, 'const CLIENT_BUILD_ID = "";');
let buildHash = 0xcbf29ce484222325n;
for (let i = 0; i < canonical.length; i++) {
  buildHash = BigInt.asUintN(64, (buildHash ^ BigInt(canonical.charCodeAt(i))) * 0x100000001b3n);
}
generated = generated.replace(buildMarker, 'const CLIENT_BUILD_ID = "' + buildHash.toString(16).padStart(16, "0") + '";');
if (process.argv.includes("--check")) {
  const currentClient = readFileSync(clientPath, "utf8");
  const currentDrill = readFileSync(drillSrc, "utf8");
  if (generated !== currentClient || nextDrill !== currentDrill) {
    console.error("client.js is stale; run node scripts/build-client.mjs and commit the generated client.js");
    process.exitCode = 1;
  } else {
    console.log("client.js embedded drill matches lib/redteam/client.js; product skin matches its sources");
  }
} else {
  if (nextDrill !== originalDrill) writeFileSync(drillSrc, nextDrill);
  writeFileSync(clientPath, generated);
  console.log("embedded drill client into client.js (" + Buffer.byteLength(fragment) + " bytes fragment)");
  console.log("embedded product skin (" + Buffer.byteLength(productStyles) + " bytes studio, "
    + Buffer.byteLength(shellStyles) + " bytes shell)");
}
