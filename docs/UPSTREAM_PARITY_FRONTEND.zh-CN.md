# 上游前端皮肤与模块入口对齐（2026-11-30 · 全量「有 + 接通」）

> 对应 upstream `CallMeGuLab/dsh-purge-safe` `upstream/main` = `8fa05a0c`。
> 本轮目标：上游有的文件/能力，本仓**全部要有**，并且**真的接进构建与运行时**。

## 1. 之前缺什么

用 `git ls-tree` 对比 `upstream/main` 与本仓 HEAD，上游独有 35 个文件，集中在三块：

| 类别 | 文件 | 之前的实际影响 |
| --- | --- | --- |
| 前端设计系统 | `lib/ui-theme.css`、`lib/product-shell.css`、`lib/glass-skin.css`、`lib/redteam/{workspace-skin,assets-view,collaboration-view,settings-view,skills-view,sessions-view,unified-layout,unified-components,studio-skin,overview-workbench,responsive-dock,detail-surfaces,workbench-layout}.css` | 本仓只有手写的 79KB/55KB 两段 CSS，没有 `--ui-*` 令牌层；上游的深/浅色皮肤、玻璃层、工作台布局全部没有 |
| 浏览器共享模块 | `lib/ui-theme.js`、`lib/ui-fullscreen.js` | 主题状态与全屏 hook 在上游是共享源码；本仓只有内联实现，构建脚本不认这两个文件 |
| host 模块入口 | `lib/send-json.js`、`lib/text-utils.js`、`lib/redteam/kev.js`、`lib/redteam/team-mode.js`、`lib/drill-grant.js`、`lib/subagent-control.js` | 能力大多在本仓另有实现，但上游入口名不存在：按上游文档/脚本调用会 `ERR_MODULE_NOT_FOUND` |
| 工具与脚本 | `bin/dsh-purge-safe.js`、`verify-patches.js`、`scripts/{build-intel-manifest,check-redteam-preset}.mjs`、`scripts/install-local.{ps1,sh}`、`test/redteam-core.mjs`、`docs/drill-auth-legal.html` | 上游命令名/自检脚本不可用 |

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
| ~~`lib/pe-enhance.js` / `lib/pe-rules.mjs`~~ | 已在提示词增强重做中移除；改由 `lib/prompt-enhance/` 直接实现，见 [PROMPT_ENHANCE_ENGINE.zh-CN.md](PROMPT_ENHANCE_ENGINE.zh-CN.md) |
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
- `scripts/build-intel-manifest.mjs`、`check-redteam-preset.mjs`、`install-local.ps1/sh` 落位。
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


---

# 第二轮：上游 dsh-purge-safe 3.0.0 吸收与前端收敛（2026-12-30）

> upstream/main = `8302b2e2`（代码提交 `491c37e5`「版本更新 3.0.0」，2026-12-29）；三方合并基准树 `e774b81f`（与上一个记录基线 `cc881fbd` 树相同）。
> 本地 master 基线 `05e16ced`（1.1.92-wxcvm.83）→ 本轮 `1.1.92-wxcvm.84`。

## 1. 合并方式

- 本地与 upstream/main **无共同祖先**（本地 root `abaa4ed2`，上游 root `4582e33c`），不能 `git merge`。
- 对上游改过的 61 个共同文件用 `git merge-file --diff3`（base=e774b81f / ours=master / theirs=upstream/main）做文件级三方合并：7 个干净合并（skills），54 个冲突文件逐文件人工裁决并 `node --check`。
- 上游独有 33 个文件直接落地：25 个 `lib/*.js`（armor-rules、assembly-diagnostics、auto-file、compaction-guard、cot-guard、delivery-shapes、escape、escape-text、fs-atomic、lexicon、normalize、notation、outbound、preheat、probe、prompt-history、reframe、refusal-resample、refusal-retry、reminder、rollback-settings、runtime-diagnostics、session-adaptation、thinking-effort、tool-pair-clean）、`lib/v8-gateway.mjs`、`lib/preheat-card.md`、worker 模板与 4 个脚本。
- 有意识跳过上游 `lib/pe-enhance.js`/`lib/pe-rules.mjs`：本仓 12-27 已用 `lib/prompt-enhance/` 重建增强引擎，不并存第二套；`scripts/dump-pe-prompt.mjs` 已改为调用本地 `buildGeneralSystemPrompt`/`buildRedteamSystemPrompt`。

## 2. 补丁表

- 本地 `lib/patches-definitions.js`（95 条，适配宿主 0.4.0-alpha.1）是唯一数据源，继续被 `lib/core.js` 等引用。
- 上游 `lib/patches.json` 的 79 条与本地 id/内容有 51 处不同（同名不同号、同号不同义），不直接合并。`lib/patches.json` 改为由 `node scripts/export-patches-json.mjs` 从本地补丁表导出的**同步镜像**（RegExp → {`$regex`,`$flags`}），`npm run verify` 带 `--check` 门禁。

## 3. 前端（本轮重点）

### 3.1 合入的上游 3.0.0 前端改动（client.js / lib/redteam/client.js）
- 宿主面识别：`SURFACE_STORE`、`liveElectronSurface()`、`storedUiSurface()`、`uiSurfaceOf()`、`hostReportedSurface`、`surfaceForRequests()`、`rememberUiSurface()`、`withSurfaceHeaders()`，`apiJson` 带 surface 头。
- 回退语义：同会话表面回退（`rewind.once.hint`/`rewind.round.hint` 中英新文案）；回退草稿恢复助手（`rollbackDraftPayload/fetchRollbackDraftFiles/createDraftAttachments/addDraftAttachmentIds/restoreRollbackDraft/restoreNotice`，附件接口改本地 `/dsh-purge/attachment`）。
- 概览页新增设置卡：回退（/rollback-settings）、出站转换（outbound）、自动转写（auto-file）、重采样（refusal-resample）、词表（lexicon/lexicon-test）、会话自适应（adaptation）、尾部强化+注入探针（reminder 含 `toolFirst` 复选框、probe）、逃逸测试（escape）、回退历史/链路。全部使用本地 `/dsh-purge/*` 路由（共 14 条新路由，见 lib/index.js）。
- 协作页角色：`internal-recon`（内网信息收集）加入 `ROLE_LABEL`、`SESSION_MAP_ROLE_NAMES`、8 项协作角色卡。
- 前端不引入：`WelcomeNotice`、`AuthGate` 授权门（本地红线：恒授权）；上游 `PromptEnhanceButton`（输入框旁四态按钮，带「本地假改写」兜底，与本地增强 v2「失败即报错、不做本地假改写」冲突且会与本地 `PurgePromptEnhanceDock` 形成两个入口）→ 保留本地 v2 入口。`StudioChapter`/`ReportV2`/`Markdown`/`prompt-history UI` 等未移植（本地已有 `ReportTab` 等实现），列为后续可选。

### 3.2 样式收敛
- `scripts/build-client.mjs` 新增唯一 `STYLE_LAYERS`（tokens → base/views → components → overlay）与 `INLINE_CSS` 源表；壳层与演练台各拼一次。
- 5 个内联 CSS 模板中的 4 个已迁为源文件并由构建注入：`lib/redteam/{rewind,prompt-page,workspace-theme,workspace-paint}.css`（`SESSION_RELATIONSHIP_CSS` 仍由 `lib/workspace/session-relationships.js` 经 RUNTIME 段生成）。
- 共享 JS 去重：`ui-theme.js`/`ui-fullscreen.js`/`ui-visibility-poll.js` 只在主模块工厂注入一次，演练台 IIFE 闭包复用（`client.js` 各标记从 2 份降为 1 份，`lib/redteam/client.js` 0 份）；`polish.css` 通过 shell 的 overlay 层进入壳层。
- 新增测试：`test/style-layers.test.mjs`（5 项：分层声明、单次注入、内联 CSS 标记、演练台皮肤、patches.json 同步）、`test/upstream-3-parity.test.mjs`（5 项：新文件落地/可 import/补丁镜像/接线/红线）。

## 4. 验证（本轮实跑）

| 项 | 结果 |
| --- | --- |
| `npm run verify` | 通过（client --check、957 模块语法、项目契约 1.1.92-wxcvm.84、embed-check、skill manifest 58 项、patches.json 95 条一致） |
| `npm test` | 3295 tests / 3264 pass / 0 fail / 31 skipped |
| `npm run check:self` | PASS 33 项（通过 29 / 跳过 4 / 待处理 0） |
| `node scripts/verify.mjs` | 54 passed, 0 failed（装配形态/默认稿判据按本仓契约改写） |
| `node verify-patches.js` | rc=0 |
| `node scripts/check-skin-coverage.mjs` / `check-page-parity.mjs` | rc=0（诊断输出照旧：skin dead 178、page parity 缺口 24，均为存量） |

## 5. 有意偏差

- 未采用上游 JSON 补丁表加载器；`lib/patches.json` 仅为镜像。
- `lib/identity.js` 未采用上游 3.0.0 的 `rewritePromptAssembly` 拆分（system-head / inject-tail 桶排序），保留本地单一 `dsh-purge` 注入段契约（14 个 prompt-* 测试锁定）。
- `lib/index.js` 未采用上游 `peEnhance.handle`；`lib/continue-retry.js` 保持 `autoContinue=false` 默认；`presets/redteam/agent.cordis.yml` 保留本地增强段并合入 worker 预设配置。
- 源码中 `dsh-purge-safe:*` 段名/前缀与本地 `dsh-purge:*` 约定并存的点（如 probe/reminder 段名）按上游原文保留，接线处用本地前缀。

---

# 第三轮：实机反馈后的可见对齐（2026-12-30 晚）

- **样式基线**：6 个与上游有差异的 CSS 文件改为 upstream/main 原文（ui-theme.css 的 #f1f4f8 画布 / 16px 圆角 / 玻璃 .66 透明度 / 13px 正文 / 22px 标题 / 深色 #111820；product-shell.css；overview-workbench.css；workbench-layout.css；workspace-skin.css；responsive-dock.css）。本地独有规则（含 --ui-control-outline 描边、.rt-full 三行网格、无障碍修正等）迁入新文件 `lib/redteam/local-overrides.css`，在 STYLE_LAYERS 的 overlay 层（polish.css 之前）恢复。
- **顶部入口芯片对齐上游**：client.js 的 HeroNewSessionMount/TabRowPurgeMount 改用上游 3.0.0 的 `NativeChipMount`（hero/tab 共用，portal 注入；tab 芯片并入最后一个官方页签之后，MutationObserver + 2s 轮询校正）；芯片 CSS 换成上游中性胶囊（32px 高 / currentColor 22% 边框），移除本地绿色 !important 覆盖与 live-dot。
- **信息架构**：`navigation-model.js` 新增清洗台页 `runtime`（运行控制，归入「提示词」组）；概览只保留「本轮链路」，回退 / 出站转换 / 词表 / 会话自适应 / 尾部强化+探针 5 张卡迁到「运行控制」页。
- **状态轮询防护**：`/dsh-purge/status` 后端对 `gatherState()` 做 1.5s TTL 共享缓存 + 单飞合并（`statusGatherCached`）；前端 loadAll 单飞（`statusPollInFlight`）并在刷新失败时保留上一份状态（不再把界面打回「还没定位到本机 Harness」）。
- 验证：npm run verify rc=0；npm test 3295 / 3264 pass / 0 fail / 31 skipped；build-client --check 通过。
