# 上游前端皮肤与模块入口对齐（2026-11-30 · 全量「有 + 接通」）

> 对应 upstream `CallMeGuLab/dsh-purge-safe` `upstream/main` = `8fa05a0c`。
> 本轮目标：上游有的文件/能力，本仓**全部要有**，并且**真的接进构建与运行时**。

## 1. 之前缺什么

用 `git ls-tree` 对比 `upstream/main` 与本仓 HEAD，上游独有 35 个文件，集中在三块：

| 类别 | 文件 | 之前的实际影响 |
| --- | --- | --- |
| 前端设计系统 | `lib/ui-theme.css`、`lib/product-shell.css`、`lib/glass-skin.css`、`lib/redteam/{workspace-skin,assets-view,collaboration-view,settings-view,skills-view,sessions-view,unified-layout,unified-components,studio-skin,overview-workbench,responsive-dock,detail-surfaces,workbench-layout}.css` | 本仓只有手写的 79KB/55KB 两段 CSS，没有 `--ui-*` 令牌层；上游的深/浅色皮肤、玻璃层、工作台布局全部没有 |
| 浏览器共享模块 | `lib/ui-theme.js`、`lib/ui-fullscreen.js` | 主题状态与全屏 hook 在上游是共享源码；本仓只有内联实现，构建脚本不认这两个文件 |
| host 模块入口 | `lib/send-json.js`、`lib/text-utils.js`、`lib/redteam/kev.js`、`lib/redteam/team-mode.js`、`lib/pe-enhance.js`、`lib/pe-rules.mjs`、`lib/drill-grant.js`、`lib/subagent-control.js` | 能力大多在本仓另有实现，但上游入口名不存在：按上游文档/脚本调用会 `ERR_MODULE_NOT_FOUND` |
| 工具与脚本 | `bin/dsh-purge-safe.js`、`verify-patches.js`、`scripts/{build-intel-manifest,check-redteam-preset,dump-pe-prompt}.mjs`、`scripts/install-local.{ps1,sh}`、`test/redteam-core.mjs`、`docs/drill-auth-legal.html` | 上游命令名/自检脚本不可用 |

工具面另有一处真实缺口：上游 68 个 `redteam_*` 工具里，`redteam_batch` 在本仓缺失（只有 `redteam_asset_batch`）。

## 2. 本轮做了什么

### 2.1 前端：皮肤真的嵌进两个浏览器半侧

- 16 个 CSS 文件按上游原文落位。
- `scripts/build-client.mjs` 增加与上游同口径的嵌入：
  - 演练台/studio：`lib/redteam/client.js` 的 `const CSS` ← `ui-theme.css` + 11 个视图皮肤 + `glass-skin.css` + `detail-surfaces.css` + `workbench-layout.css`（291,777 字节）
  - 外层产品壳：`client.js` 的 `const PURGE_CSS` ← `ui-theme.css` + `product-shell.css` + `glass-skin.css` + `workbench-layout.css`（98,118 字节）
  - `lib/ui-theme.js`、`lib/ui-fullscreen.js` 以源码形式嵌入两个 factory（`__DSH_PURGE_THEME_*`、`__DSH_PURGE_FULLSCREEN_*` 标记）
- 主题接线：`readThemeMode()` 在旧键缺失时回落到上游键 `dsh-purge-safe-ui-theme`；`choosePurgeTheme()` 同时写上游键与旧键；`usePurgeTheme()` 订阅 `productTheme` 外部变更。旧用户设置不丢，上游键也生效。
- 重建 `client.js`（1.62MB）与 `lib/redteam/client.js`（1.03MB），`--check` 可重复。

### 2.2 host：上游入口名全部可导入，且指向本仓真实实现

| 上游入口 | 本仓接法 |
| --- | --- |
| `lib/redteam/kev.js` | 复用 `kev-intel.js`；补 `refreshKevIfStale`、`resetKevMemo` |
| `lib/redteam/team-mode.js` | `ensureRedteamTeamMode` / `installTeamMode` 别名到 `native-team-mode.js`；补 `forgetTeamModeCheck` |
| `lib/pe-enhance.js` | `handle` / `looksLikeRedteamDraft` 来自 `prompt-enhance.js`，`validateRewrite` 来自 `prompt-enhance-rules.mjs`，补 `EnhanceFailure` |
| `lib/pe-rules.mjs` | `PE_RULES` + `peSystemPrompt()`，规则正文用本仓六维骨架 |
| `lib/send-json.js`、`lib/text-utils.js` | 上游原文，直接可用 |
| `lib/drill-grant.js` | Purge 变体：**恒授权**（不重新引入演练授权门），保留写/清接口供上游卸载脚本调用 |
| `lib/subagent-control.js` | 上游 P2（`approval/request` 恒 `allowed-once`）+ P3（旧会话 `danger-full-access+ask` 归一回 `never`）；P4 不重复，补丁 #51 已写宽档 |

`lib/index.js` 在 `installToolGateBypass` 之后安装 `installSubagentControl(ctx, cfg)`。

### 2.3 工具面：`redteam_batch` 补齐

`redteam_asset_batch` 抽成 spec 后同时注册：

- `redteam_asset_batch`（既有名）
- `redteam_batch`（上游名，同一 execute/参数）

`test/fixtures/tool-surface.json` 114 项，`docs/drill-tools-reference.md` 增加对应条目。

### 2.4 工具链

- `bin/dsh-purge-safe.js`（上游命令名）可直接运行并输出状态。
- `verify-patches.js` 按本仓两种补丁写法（`replacements` / `patterns+replace`）校验：90 patches / 226 替换，全绿。
- `scripts/build-intel-manifest.mjs`、`check-redteam-preset.mjs`、`dump-pe-prompt.mjs`、`install-local.ps1/sh` 落位；`dump-pe-prompt official` 输出 3,058 字节。
- `test/redteam-core.mjs` 改为守上游入口名（本仓 store API 已分叉，不照抄旧方法名）。

## 3. 验证

| 项 | 结果 |
| --- | --- |
| `npm test` | 2,505 tests / 2,476 pass / 0 fail / 29 skipped（本轮新增 9 个用例，含同树 Wave 6 用例） |
| `node scripts/build-client.mjs --check` | 通过（嵌入段与源码一致） |
| `node test/redteam-core.mjs` | 7/7 |
| `node verify-patches.js` | 90 patches / 226 replacements |
| `node --test test/upstream-file-parity.test.mjs` | 5/5（35 个上游文件存在 + 接线断言） |
| `node --test test/wiring-smoke.test.mjs` | 4/4（host 可 import；bundle 可注册并执行 factory；主题可实例化并持久化；两套皮肤含令牌） |

## 4. 边界

- 上游 CSS 按原文引入；本仓既有手写样式保留在原位置，上游皮肤作为同一 `const CSS` / `const PURGE_CSS` 的追加层，后写覆盖同名选择器。
- 上游 `drill-auth-legal.html` 只作为文档资源落位，未注册任何路由或授权门。
- 上游 0.2.x 的 `team-mode`/`kev`/`pe-*` 入口是对本仓既有实现的别名，不复制第二套逻辑。
- 未改动上游的 `proxy`、`update`、`catalog` 等本仓已有更强实现的模块。
