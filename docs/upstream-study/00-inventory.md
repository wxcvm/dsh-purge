# 00 · 上游基线清点

研究基线（2026-12-04 取样）：

| 线 | commit | 宿主目标 | 文件数 | 用途 |
| --- | --- | --- | --- | --- |
| `upstream/main` | `669d6b79` | 0.2.2-rc.5（上游 2.0.5） | 154 | 公开分发线；preset 正文与工具的对照源 |
| `upstream/2.0.2` | `28f94bd1` | 0.2.2-rc.5 | 160 | 历史线，2026-11-29 取样 |
| 本地 `master` | `755f7eb6` | 0.2.2-rc.5 / 0.2.3-alpha.2 | 1181 | 基准（1.1.92-wxcvm.69） |

两条线无共同祖先（`git merge-base HEAD upstream/main` 为空），因此不存在 merge 语义，只有**按机制移植**。

**preset 正文**单独有回归门：段落清单、检删用例与双向同步命令见
[UPSTREAM_PRESET_PARITY.zh-CN.md](../UPSTREAM_PRESET_PARITY.zh-CN.md)；基线是
`presets/redteam/preset-baseline.json`（21 段，含上游 9 段 + 本地 12 段），
CI 在 `compatibility.yml` 跑 `test/preset-parity.test.mjs`。

## 一、41 个上游独有文件（725,830 字节）

按类别聚合：

| 类别 | 文件数 | 字节 | 结论方向 |
| --- | --- | --- | --- |
| 样式（CSS） | 16 | ≈373 KB | 不移植（我们 `client.js` 是单体 + 自有 token） |
| 设计文档 | 7 | 186,017 | 只读，摘成机制卡（`01-mechanisms.md`） |
| 运行时 JS | 12 | 152,015 | 逐模块判定（`10-module-diff.md`） |
| 构建/校验脚本 | 3 | 42,390 | 选移植（`check-redteam-preset.mjs` 的断言面） |
| skills | 2 | 7,002 | 低优先（技能正文，非机制） |
| 分发脚本 | 1 | 6,694 | 不移植（`bin/dsh-purge-safe.js` 是他们的分发入口） |

逐个文件（字节 / 导出数 / 上游内部被 import 次数）：

| 字节 | 导出 | 被引用 | 路径 |
| --- | --- | --- | --- |
| 60456 | 0 | 0 | `lib/redteam/studio-skin.css` |
| 48703 | 0 | 0 | `lib/product-shell.css` |
| 39508 | 0 | 0 | `docs/redteam-port-plan-1-3-4-5-6.md` |
| 36910 | 0 | 0 | `docs/redteam-superagent-dev.md` |
| 36892 | 0 | 0 | `docs/redteam-superagent-design.md` |
| 36721 | 0 | 0 | `lib/redteam/collaboration-view.css` |
| 34135 | 0 | 0 | `docs/redteam-superagent-cve-skills-plan.md` |
| 31802 | 0 | 0 | `scripts/build-cve-db.mjs` |
| 31621 | 19 | 1 | `lib/redteam/cve-db.js` |
| 28740 | 0 | 0 | `lib/glass-skin.css` |
| 28491 | 4 | 1 | `lib/redteam/bootstrap-runtime.js` |
| 24676 | 0 | 0 | `docs/redteam-inconsistency-essence.md` |
| 24396 | 0 | 0 | `lib/redteam/settings-view.css` |
| 23370 | 0 | 0 | `lib/redteam/skills-view.css` |
| 18113 | 0 | 0 | `lib/redteam/assets-view.css` |
| 17326 | 0 | 0 | `lib/redteam/overview-workbench.css` |
| 16522 | 0 | 0 | `lib/redteam/workspace-skin.css` |
| 14178 | 8 | 0 | `lib/redteam/intel-sync.js` |
| 12423 | 0 | 0 | `lib/redteam/sessions-view.css` |
| 12294 | 2 | 1 | `lib/subagent-control.js`（2.0.2 版；main 版 4826） |
| 11772 | 0 | 0 | `lib/ui-theme.css` |
| 11722 | 3 | 1 | `lib/redteam/team-mode.js` |
| 10803 | 0 | 0 | `lib/redteam/workbench-layout.css` |
| 10673 | 0 | 0 | `lib/redteam/unified-components.css` |
| 10415 | 1 | 0 | `lib/ui-fullscreen.js` |
| 10242 | 0 | 0 | `lib/redteam/detail-surfaces.css` |
| 8654 | 1 | 0 | `lib/ui-theme.js` |
| 8008 | 0 | 0 | `docs/redteam-offline-adapt.md` |
| 7415 | 0 | 0 | `scripts/check-redteam-preset.mjs` |
| 7283 | 4 | 2 | `lib/redteam/kev.js` |
| 7166 | 8 | 1 | `lib/redteam/ticket-stage.js` |
| 7120 | 0 | 0 | `lib/redteam/unified-layout.css` |
| 6694 | 0 | 0 | `bin/dsh-purge-safe.js` |
| 5888 | 0 | 0 | `docs/redteam-vs-upstream-0.14.3.md` |
| 5434 | 2 | 1 | `lib/redteam/team-board.js` |
| 4332 | 0 | 0 | `lib/redteam/responsive-dock.css` |
| 3935 | 0 | 0 | `skills/redteam/cloud-k8s.md` |
| 3250 | 7 | 1 | `lib/redteam/orchestrator-clock.js` |
| 3173 | 0 | 0 | `scripts/build-intel-manifest.mjs` |
| 3067 | 0 | 0 | `skills/redteam/api-data-exfil.md` |
| 1507 | 3 | 2 | `lib/redteam/slot-state.js` |

上游不引用的两个大件：`intel-sync.js`（0 内部引用）与 `ui-fullscreen.js` / `ui-theme.js`（0 引用）——说明它们是**入口级**模块（由 `lib/index.js` 或 client bundle 直接挂），不是库内依赖。

## 二、补丁对账：64 vs 85，且 id 会撞车

上游 `lib/core.js` 内联 64 条，本地 `lib/patches-definitions.js` 85 条。**两套 id 编号体系互不兼容**，同名 id 常指向完全不同的宿主文件：

| id | 上游 | 本地 |
| --- | --- | --- |
| 94 | `product-telemetry-otel` | `escalation` |
| 95 | `session-telemetry-otel` | `ask-user` |
| 96 | `skill-office` | `agent-instructions`（rc.5 三条 intro） |

结论：**移植补丁必须按语义 + 目标宿主文件匹配，禁止按 id 对齐**。这条要写进任何后续脚本的断言里。

### 上游独有 10 条（本地完全没有对应能力）

| id | 名称 | 语义 | 我们的对应 |
| --- | --- | --- | --- |
| 89 | `SYSTEM_FIELD_EXTRACT` | `buildRequest` 把 `role:system` 消息提出来放进独立 `system` 字段，避免 0.2.0 把系统提示词当对话历史 | 无（我们用 #57 `DEEPSEEK_SYSTEM_ROLE` 在另一层处理） |
| 90 | `OPENAI_NATIVE_SYSTEM_ROLE` | openai-completions：把挂针塞进 `messages[0].role=system` | 无 |
| 91 | `ANTHROPIC_NATIVE_PARAMS_SYSTEM` | anthropic-messages：塞进 `params.system` | 无 |
| 92 | `SUBAGENT_SAME_INJECT_PATH` | 子代理 spawn 时立刻挂 assemble 注入 + 继承父会话权限预设 | 半（我们有 `native-permission-enforcement` 与 `subagent` 相关补丁 #23/#37） |
| 93 | `PRODUCT_ANALYTICS_DEFAULT_OFF` | 产品埋点默认关闭 | **无**（`product-analytics` 键在我们目录里根本不存在） |
| 97 | `BLANK_REUSE_KEEPS_RECORDED_PRESET` | 复用空白会话时沿用日志记下的预设，不被部署默认静默覆盖 | 无 |
| 98 | `LIVE_BLANK_REUSE_KEEPS_RECORDED_PRESET` | 同上，堵 `reuseLive()` 把红队写回 standard | 无（我们另有 `#51 FRESH_SESSION_FULL_ACCESS`，语义不同） |
| 99 | `TYPES_AGENT_CLAIM_KEEPS_RECORDED_PRESET` | `lib/types/agent.js` 里同一份 `claim()` 也沿用记录预设 | 无 |
| 100 | `AGENT_INSTRUCTIONS_ALL_INTROS` | 三条 intro 一律换强指令 | 有（#2/#3/#96），但**取向相反**：我们保留宿主优先级声明 |
| 101 | `PTC_ESCALATION_NEUTRAL` | run_code 沙箱升级字段去掉「需批准/被拒即终局」 | 有（#60，本轮已扩到 `types/ptc.js`） |

`#93 / #97 / #98 / #99` 是四条**真实缺口**：埋点默认关 + 空白会话预设保真。前者是隐私面（我们做隐私面板却没打这条），后者会让红队预设被静默打回 `standard`——这正是我们在 rc.5 上见过的那类症状。

### 目标键差异

上游有、我们没有的宿主键：`product-analytics`、`product-telemetry-otel`、`session-telemetry-otel`、`skill-office`、`api-session-controller-types`、`tool-executor-ptc(-types)`。

我们有、上游没有的：`desktop-shell`（#82/#83/#84 桌面自愈）、`hooks-*`（#30/#31/#64/#65）、`preset-liangshen*`、`web-app-lib`、`conversation-client`、`ask-user`、`dsh-tools-*-live` 这些 rc.1→rc.5 的迁移别名。

## 三、Phase 0 结论

1. 真正的能力缺口只有 **4 类**：情报底座（cve-db/intel-sync/kev）、运行时铺装（bootstrap-runtime）、任务板状态机（ticket-stage 一族）、提示词增强（pe-enhance）。
2. 补丁层缺口是 **4 条语义**：埋点默认关、空白会话预设保真 ×3。
3. UI 套件（16 个 CSS + 3 个 JS）判定为不移植，理由见 `90-decision-matrix.md`。
4. 两套 id 体系撞车，是本轮最容易踩的工程陷阱，已写进验收规则。
