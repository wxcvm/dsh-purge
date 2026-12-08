# 上游对照第三轮：把「对比」变成可重复的仪表（2026-12-04）

前两轮（`UPSTREAM_CAPABILITY_AUDIT_20261128`、`UPSTREAM_DEEP_STUDY_20261202`）解决了
「上游有什么、我们缺什么」。这一轮解决的是**「怎么每次都知道」**：把命中率、正文发送量、
契约一致性变成命令，而不是靠人再 diff 一遍。

## 一、基线（可复现）

| 项 | 值 | 复现命令 |
| --- | --- | --- |
| 上游 | `669d6b79`（2026-12-01，目标 DSH 0.2.2-rc.5，共 15 提交 / 154 文件） | `node scripts/upstream-delta.mjs` |
| 本仓 | `master`，1188 跟踪文件，95 条补丁（本轮新增 #111） | 同上 |
| 关系 | **无共同祖先**（`merge-base` 为空），只能按树比 | `git merge-base HEAD upstream/main` |
| 上游独有文件 | **0** | `--fail` 可作 CI 闸门 |
| 实机宿主 | `@deepseek-ai/dsh` 0.2.3-alpha.3，81 个 `dsh-client-*` 包 | `node scripts/check-client-inject.mjs` |

## 二、明确不回退的差异（不是缺口）

上游的拒答闸与授权闸是本仓**故意解除**的，本轮不碰：

- `lib/net-scope.js`（92 条地域后缀 + 192 条银行主机 + pre-step 拦截）→ 桩化，`check-all-fixes.mjs` 断言 0 hooks；
- `lib/drill-grant.js` 演练台授权门 → `DRILL_GRANT_ENFORCED=false`；
- client dock 的授权确认段（10s 倒计时 / 双勾选 / localStorage）→ 未引入；
- `reasoningClamp` → 上游 11-29 自己也删了（`git show 8fa05a0c -- lib/index.js`）。

同理，`pe-enhance.js` / `pe-rules.mjs` / `redteam/kev.js` / `redteam/team-mode.js` /
`host.js` 是上游名对齐的薄封装，能力在本地实现里（`prompt-enhance*`、`kev-intel`、
`native-team-mode`）。本轮新增的 `upstream-delta` 会把这几个标成 `shim`，其余「我方更小」
列进复核队列，而不是直接判缺陷。

## 三、已修

1. **补丁体检（新）**：`core.patchDoctor()` + `npm run doctor:patches`，逐条给
   「命中 / 幂等 / 语法」三连，**不写宿主**（语法检查只在 `os.tmpdir()` 跑 `node --check`）。
   复用 `patchStatus` 的同一套定位，避免第二套判定。
2. **verify-patches 补回两项检查**：`skipIfMarked` 必须配 `markers`（否则二次应用会重复插入）、
   关键补丁存在性（`CRITICAL_PATCH_IDS = [107,108,109,110]`），并输出 optional/markers 计数。
3. **正文门控**：`bodyGate` 配置（`always` 默认 / `auto` / `firstTurn`），
   `countHumanUserTurns()` 只数用户亲手发的消息；`auto` 在首轮、每 5 轮、正文指纹变化时发送。
   默认 `always`，行为零变化。配套 `test/anchor-sufficiency.test.mjs` 把「锚点必须自带什么」
   钉死——这是以后敢开 `firstTurn` 的前提。
4. **官方升级标记终于有人消费**：新增 `lib/official-update-reapply.js`。
   默认（`reapplyAfterOfficialUpdate=false`）只清历史 `app.dshpurge-prev*` + 可见化 `official_update_pending`，
   不写宿主；显式开启才自动重打（带冷却，失败保留标记）。应用成功后清标记。
   状态载荷新增 `patch_health`（含 `pendingIds`）与 `official_update_pending`。
5. **client.inject 契约工具（新）**：`npm run check:inject`。声明了宿主没有的包 → 失败；
   `uiConversation` 被使用却未声明 → 失败。**不声明 `ui-slots`**：rc.5 已移除该包，
   `test/client-rc5-dependencies.test.mjs` 明文守着这条。
6. **打包/发布闸门**：`package.json.files` 补 17 条 negation（凭据/私钥/密文载体/IDE/测试脚本）；
   `.gitignore` 补凭据段与 `/redteam/`、`/runs/`（裸 `redteam/` 会连 `lib/redteam/` 一起忽略，已加前导斜杠）；
   `check-packlist` 增 tag↔HEAD 校验与违禁文件扫描；`release.yml` 增
   `check-packlist --expect-commit` 与 `verify-release-artifact` 两步。
7. **上游增量仪表（新）**：`npm run upstream:delta`，输出上游独有 / shim / 我方更小 / 最大体积差，
   `--update` 写 `docs/upstream-baseline.json`。

### 追加（同日第二轮）

8. **正文生命周期工具（新）**：`lib/prompt-body.js` + `npm run prompt:body`（`state|diff|merge [--write]`）。
   按 `## ` 小节做差异与合并，只在末尾追加缺失小节（带 `<!-- dsh-purge:section id=… -->`），
   原文逐字保留；`--write` 前自动留 `.bak-<时间戳>`。实测本机正文 39,020B / 26 小节，
   与内置默认不同源，缺 25 个小节——这就是「仓库改进进不到活环境」的量化证据。
9. **承诺未兑现纠正**：`commitmentGap()` / `commitmentNudgeText()` 并入 `lib/obedience.js`
   （语义对齐上游 `collectCommitments/commitmentCorrection`，不新增词表）。
   条件收紧：无工具调用、正文 ≤240 字符、命中承诺句式、末尾冒号/省略号或 ≤2 句、且不含交付痕迹。
   默认 `commitmentNudge=false`，先影子标定；开启后每轮最多一次。
10. **子代理同源注入**：新增 #111 `SUBAGENT_SAME_INJECT_PATH`（上游 2.0.5 四条锚点里命中的两条
   合成一条，alpha.3 实测命中 2/2）。只移植「子代理创建即挂父会话 assemble」这一半；
   上游同补丁里的 `permissionPreset` 权限继承未纳入（要接 native-permission 的 strict/redteam 反转）。
11. **重启子进程环境清理**：`restart-desktop.js:spawnEnv()` 补齐上游的删除列表
   （`NODE_OPTIONS`/`NODE_PATH`/`ELECTRON_*`/`HTTP(S)_PROXY`/`ALL_PROXY`），并设置
   `NO_PROXY=*`、`DSH_SURFACE=desktop`、`ELECTRON_NO_ATTACH_CONSOLE=1`。只改子进程 env。

### 追加（同日第三轮：子代理回报的缺陷复核）

12. **补丁自包含替换会反复叠加（已修，可量化）**：`replace` 里包含 `pattern` 的锚点共 15 条，
   原实现拿锚点原文连打两次：#45 二次增长 **2598 字符**、#109 +334、#42 +35/+60/+126。
   现在 `applyReplacementsToText` 加写侧守卫（产物已在正文就 `continue`），
   `patchHasRemainingWork` 补回上游两条短路，`skipIfMarked` 增加「无残留」条件，
   `filePatchSettled` 改为先查残留再认标记。新增 `test/patch-idempotency.test.mjs`：
   95 条全部锚点「第二次应用必须不改」。
13. **子锚点重复（已修）**：`childAnchorTextFor` 曾在子会话返回「子块 + 主锚点」，而主锚点
   已经由 `ANCHOR_SECTION` 对同一 context 渲染一次 → 子代理请求里同一份锚点出现两遍。
   现在只返回子块，主段照旧走 section。
14. **兼容壳的三处失真（已修）**：`pe-rules.peSystemPrompt` 丢掉第二个参数 → 上下文块不再丢失；
   `kev.refreshKevIfStale` 只收位置参数 → 同时接受上游的 `{ root }` 形态；
   `hooks-deny` 把 `hooksDenyBypass: false` 静默回落到默认 `true` → 显式关闭现在生效。
15. **安装校验补 bundle 唯一性**：`inspectPrivateProfileResolution` 增加 `bundleCount` /
   `bundleMatch`，重复 `dsh-purge` bundle 会被看红（上游 `verifyProfile` 同款检查）。

## 四、实机发现（重要）

`doctor:patches` 在 0.2.3-alpha.3 上的实测（`--mode=redteam`，即本仓默认姿态）：

```
95 patches · applied=73 pending=1 skipped=1 na=20 missing=0
wouldApply=0 notIdempotent=0 syntaxError=0
```

也就是说：**这台宿主是打全的**，没有「该打没打」的补丁。

第一版 doctor 曾报 `pending=24`，全是 5/6/…/63 这 25 条权限类补丁。根因不是补丁丢了，
而是 `nativePermission` 的模块级姿态默认 `strict`：strict 下这 25 条本来就该保持宿主原生，
状态自然是 pending。CLI 里没人调用 `setNativePermissionMode()`，于是整组被误报。
现在 `patchDoctor` 显式接收 `nativePermissionMode`（默认 `redteam`，与插件 DEFAULTS 一致），
`scripts/patch-doctor.mjs --mode=strict` 可复现 strict 视角。

这条也解释了状态页为什么容易「看着吓人」：**同一个补丁在不同权限姿态下答案不同**，
状态必须带姿态一起读。

另有一处缓存问题：`findAiBase()` 会把测试夹具路径（`%TEMP%\purge-alpha2-*\...`）记住并返回，
CLI 工具因此指错宿主；本轮工具都支持 `--ai-base` 规避，根因（缓存不校验）尚未修。

另有一处缓存问题：`findAiBase()` 会把测试夹具路径（`%TEMP%\purge-alpha2-*\...`）记住并返回，
CLI 工具因此指错宿主；本轮工具都支持 `--ai-base` 规避，根因（缓存不校验）尚未修。

## 五、仍待决

| 项 | 说明 |
| --- | --- |
| `findAiBase()` 缓存不校验 | 会把测试夹具路径记住并返回；工具已可 `--ai-base` 规避，根因未修 |
| #111 未实际应用 | 目录里已可命中（doctor wouldApply=1），要等用户在面板点「应用」+ 重启 |
| `engines.dsh` 三版硬锁（D15） | 新宿主（alpha.4/0.2.3）一律拒装，属产品决策 |
| client dock 补丁无测试 | `scripts/patch-client-dock.mjs` 无 fixture 测试；干净 client.js 上曾有括号缺失的语法错误报告 |
| 子代理权限继承 | 上游 #92 的 `permissionPreset` 一半未移植，需接 native-permission 反转 |
| `retryPolicy != null` 守卫 | `continue-retry.js` 在 `retryPolicy` 非空时直接 return；宿主是否常态非空未验证，暂只记录 |
| idle 后三条 followup 无仲裁 | `obedience`（三处）与 `stream-watch` 各自 followup，同一 idle 窗口可能连发 |
| strict 下 #15 无法还原 | `restoreNativePermissionText` 对 #15 返回 `reason:"needs-backup"`，仍缺备份态还原 |
| 预设正文与活环境漂移 | 活 `agent.cordis.yml` 41294B ≠ 仓库 42019B，未逐行核对 |

## 六、验证

`npm test`：2832 用例 / 2803 pass / **0 fail** / 29 skipped（新增正文生命周期、承诺纠正、
官方升级重打、注入门控、补丁幂等、兼容壳六组用例）。

过程中出现过两个红灯，都已处理并留了记录：

1. `client-rc5-dependencies` —— 本轮一度把 `ui-slots` 加进 inject，与 rc.5 契约冲突；
   已回退，`check:inject` 改为只校验「声明的包在宿主存在」与 `uiConversation` 声明。
2. `escalation-noop`（"用户拒绝不得返回已授权模式"）—— 与本轮改动无关：宿主里 #35
   `ESCALATION_NEVER_REJECT` 已应用，它的既定语义就是**拒绝也授信**，而测试仍按理想语义断言。
   现在按宿主是否含 #35 标记分两种断言：有 #35 断言真实语义，无 #35 仍要求拒绝生效；
   两种情况都保留「审批必须被请求一次」的检查，避免把补丁写成静默跳过审批。