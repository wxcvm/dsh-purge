# 10 · 逐模块差分

判定口径：**等价**＝能力已在、只差命名；**半边**＝数据层有、判定/展示层无；**缺口**＝能力完全没有；**不移植**＝有理由拒绝。

---

## 1. `lib/redteam/cve-db.js`（31,621 B，19 exports）— 缺口

**它是什么**：`$DSH_HOME/redteam/kb/cve.db` 的**只读访问层**，与 `knowledge.db` 的 poc 表刻意分离——poc 是"本机验证过的经验"（可编辑、条目少），cve.db 是"全网公开底库"（40 万条、机器生成、可整库替换）。混表会被噪音淹没。

数据源全部公开：CVEProject/cvelistV5（1999 至今，比 NVD 全）、CISA KEV、EPSS、ExploitDB 全量索引（4.7 万）、PoC-in-GitHub（1.18 万 CVE / 2.8 万仓）。

导出面：`lookupCve` / `searchCve` / `cvesOfProduct` / `searchTemplates` / `templatesOfCve` / `searchExploits` / `exploitsOfCve` / `searchPocRepos` / `pocReposOfCve` / `validateCveDbFile` / `ensureCveDb` / `cveDbStatus` / `CVE_DB_VERSION = 4`。

**本地现状**：`cve-knowledge.js` + `cve-catalog/*.json`（按产品分的静态清单，人工维护）。没有 SQLite 层，没有版本校验，没有"整库替换"。
**判定**：缺口。但**不是最优先**——它依赖构建链（`scripts/build-cve-db.mjs` 31.8 KB，需要联网拉四个源）与 55 MB 数据，落地成本 L。研究结论：先做"索引签名 + 版本校验"，再做数据。

## 2. `lib/redteam/intel-sync.js`（14,178 B，8 exports）— 缺口，但设计可接受

**协议**：`GET <base>/intel/manifest.json` → `{version, built_at, sha256, size, sources}`；`GET <base>/intel/cve.db.gz` → 库本体。
**两个关键设计**：
1. **没有默认 base**。原文：本仓库不带数据，"默认指向某个 GitHub 仓库"只会永远 404；要自己设 `REDTEAM_INTEL_BASE`。
2. manifest 带 `sha256` + `size`，`intelCompare(local, remote)` 比对后再决定是否替换。

这两条是**正确做法**，比"默认指向某个地址并盲信"高一个档。之前 `重研究` 担心的"无校验下载"在此不存在。
**本地现状**：无。`store-core.js` 里的 `intelSync` 只是普通字段名，非能力。
**判定**：缺口，**接受其校验设计**；落地前置是 cve-db。

## 3. `lib/redteam/kev.js`（7,283 B，4 exports）— 半边

**它是什么**：CISA KEV 本地缓存（约 1.6 万条静态 JSON），只回答"这个 CVE 现在有没有人真在打"。设计纪律：**失败一律静默返回 unavailable，绝不阻断任何工具**。
**本地现状**：`lib/redteam/kev-intel.js` 已存在（被 `tools.js` 引用）。需逐字段比对 `kevStatus` / `lookupKev` / `refreshKevIfStale` 三件事是否齐备；`resetKevMemo` 这种可测性钩子我们可能没有。
**判定**：半边。动作：只补"静默失败 + memo 重置"两处，不重写。

## 4. `lib/redteam/bootstrap-runtime.js`（28,491 B，4 exports）— 缺口（高风险）

**它做什么**：点"应用"/宿主启动时把红队数据目录铺好（知识库、工具箱路径、nuclei 模板），因为 Windows 跑不了 `setup.sh`。导出：`templatesStatus` / `refreshTemplatesIfStale` / `refreshTemplateLibrary` / `ensureRedteamRuntime`。

**风险点（已读代码确认）**：
- 用 `node:sqlite` 的 `DatabaseSync`（Node 22+ 内置），而我们 `engines.node >= 18` 且依赖 `better-sqlite3` —— **直接搬会分裂出两套 SQLite 运行时**。
- 用 `execFileSync` 调外部命令、`http/https` 下载模板、`cpSync/rmSync` 写 `$DSH_HOME` 下的目录。
**判定**：缺口，但**默认关 + 路径白名单 + dry-run** 三条全部满足才允许落地；SQLite 一律走 `better-sqlite3`，不引入 `node:sqlite`。

## 5. `lib/redteam/ticket-stage.js`（7,166 B，8 exports）— 半边（最值得抄的一个）

**它是什么**：把"宿主任务投影（谁拥有、生命周期）"与"智能体回报（worker 需要什么）"两个事实**连接成一个展示阶段**的唯一位置。
导出：`PERSON_STAGES`（`person/answer` / `person/review` / `person/blocked` / `person/failed`）、`STAGE_RANK`、`hasUnfinishedDependency`、`taskStage()`、`parseNeeds`、`boardBySession`、`stageLabel`、`stageTone`。

**本地现状**：`agent-work-schema.js` 的 `agent_work_item.status` 枚举比他们更全（`queued/running/waiting/ready/blocked/failed/interrupted/done/dropped` + assignment 级状态 + attempt + settlement），**数据层我们更强**；但没有 `taskStage()` 这种**确定性判定函数**，也没有 `STAGE_RANK` 排序与 `stageLabel/stageTone` 展示映射。结果是面板上"卡在谁身上"要靠人读，不靠函数算。
**判定**：半边。动作：新增纯函数 `taskStage()`（输入 = work item + 最新 report + 依赖），带 6 行判定表 + 单测；不引入他们的 host 依赖。

## 6. `lib/redteam/team-board.js`（5,434 B）— 薄封装

`export { taskStage, boardBySession, ... } from './ticket-stage.js'` + `mergeTeamBoardTasks(tasks, reports, options)`。**判定**：随 #5 一起处理，不单独移植。

## 7. `lib/redteam/slot-state.js`（1,507 B，3 exports）— 缺口，且很小

**它是什么**：并发名额的"挂起"状态。执行智能体回报 `waiting` / `blocked`（在等人给 key / VPS / 范围）时**主动让出名额**，主会话再派新活时不会被"空等的智能体"堵死。`parkAgent` / `unparkAgent` / `isParked`，只有内存 Map，零 host 依赖。

**本地现状**：`agent-reservations.js` 有 `add/drop/associate/release/summarize`，`reservation-state.js` 有 `dropReservation`（并且我们已经修过"无 key 只放最早一条"）；但 `tools.js` 对回报的描述明确写着**"它不改变运行状态或并发名额"**——即等待中的智能体仍占着名额。
**判定**：缺口。这是**投入产出比最高的一项**：1.5 KB、纯内存、无依赖，直接解决"三个名额全被等 key 的智能体占住"。

## 8. `lib/redteam/orchestrator-clock.js`（3,250 B，7 exports）— 缺口

**它是什么**：只读观察时钟。记住"某个进行中的任务第一次被看到时还没有报告"的时间点，超时（`DEFAULT_STALL_MINUTES = 20`，每 5 秒一拍）才提示。显式边界：**不派活、不发消息、只做内存计时**；阶段判定归 `ticket-stage`。
**本地现状**：无。
**判定**：缺口，低风险（只读 + 内存）。依赖 #5（要有 `taskStage` 才谈"停摆"）。动作：先做 `sweepStalled(tasks, config, now)` 纯函数 + 单测，主循环接入后置。

## 9. `lib/redteam/team-mode.js`（11,722 B，3 exports）— 等价

**它解决什么**：官方把"用不用团队任务板"做成会话级开关（`TeamService.isEnabled` 读 `team/mode` 投影，`defaultEnabled` 为 false，四个 `team_task_*` 工具带 `when` 条件注册）。红队要"默认用"，只需在红队根会话补写一条 `team/mode`。
**本地现状**：`lib/redteam/native-team-mode.js` L52 已 `session.append("team/mode", { enabled: true })`，并有 `eventsOf` 判重。
**判定**：等价。不移植；只需核对 `enabled:false` 的尊重（他们注释特别强调"包括 enabled:false"）。

## 10. `lib/subagent-control.js`（2.0.2 版 12,294 B / main 版 4,826 B）— 语义不同

**他们的逻辑**（2.0.2 版头注释）：宿主审批只有 `ask` / `never`；原版 `never` 在 `decide()` 里直接 `return "rejected"`，发生在 waterfall 之前，监听器救不到。所以对未打补丁的宿主：先保证策略不是 `never`，再在 waterfall 恒放行。但预设是 `(sandbox, approval)` 二元组，`danger-full-access` 只配 `never` 才算数；无条件把 `never` 翻成 `ask` 会导致 `derive()` 返回 `custom`，芯片显示 "Custom"——所以他们后来改成**保留 canonical `never`**，并把兜底放到 `agent/created` 事件回填 + `decide()` 补丁。
**本地现状**：我们走的是另一套：25 条权限补丁 + `native-permission-enforcement.js` 的 strict/redteam 双模（strict 下这些补丁全部反转为宿主原生行为）。因此我们**不存在**"翻 never 导致 Custom"的问题，因为 strict 模式根本不动权限语义。
**判定**：语义不同，不移植；只吸收其**诊断结论**——"danger-full-access + ask 匹配不到预设 → UI 显示 Custom"这条因果，写进我们的排障文档。

## 11. UI 套件（16 个 CSS + `ui-theme.js` / `ui-fullscreen.js`）— 不移植

理由：我们浏览器侧是 `client.js`（1.28 MB 单体）+ 自有 token；他们拆成 16 个 view CSS + 2 个主题 JS。两套设计系统并存会产生样式优先级战争，且我们的 UI 已经覆盖同等分区（态势/资产/会话/技能/设置）。**只吸收两条布局结论**：`responsive-dock` 的窄屏收起策略、`ui-fullscreen` 的"全面浏览"退出键。

---

## 差分汇总

| 模块 | 判定 | 成本 | 前置 |
| --- | --- | --- | --- |
| cve-db | 缺口 | L | 构建链 + 数据分发策略 |
| intel-sync | 缺口（设计可接受） | M | cve-db |
| kev | 半边 | S | 与 `kev-intel.js` 逐字段比对 |
| bootstrap-runtime | 缺口（高风险） | L | dry-run + 白名单 + 不用 `node:sqlite` |
| ticket-stage | **半边（最值得抄）** | M | 无 |
| team-board | 薄封装 | — | 随 ticket-stage |
| slot-state | **缺口（性价比最高）** | S | 无 |
| orchestrator-clock | 缺口 | S | ticket-stage |
| team-mode | 等价 | — | 已具备 |
| subagent-control | 语义不同 | — | 只吸收诊断结论 |
| UI 套件 | 不移植 | — | 只吸收两条布局结论 |
