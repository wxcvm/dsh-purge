# 99 · 第二轮落地报告

第一轮（`a54d71c3`）只做了研究 + 两条小补丁。这一轮把决策矩阵里"该做"的六项全部落地。

## 一、补丁：上游四条真实缺口 + 一条健壮性

上游 id 与本仓库 id 会撞车（上游 #95/#96 与本地 #95/#96 是两回事），所以本地重新编号，
按语义对应：

| 本地 id | 名称 | 上游 id | 目标宿主文件 | 语义 |
| --- | --- | --- | --- | --- |
| 102 | `SESSION_TELEMETRY_OTEL_DISABLED` | 95 | `dsh-session-telemetry-otel/lib/index.js` | 会话遥测默认 `FEEDBACK_ONLY` → `DISABLED`，反馈不再走 OTLP |
| 103 | `SKILL_OFFICE_ASSET_FALLBACK` | 96 | `dsh-skill-office/lib/index.js` | `assetRoot` 缺 `SKILL.md` 时回退包内 assets，桌面 Host 不再 ENOENT |
| 104 | `BLANK_REUSE_KEEPS_RECORDED_PRESET` | 97 | `dsh-api-session-controller/lib/index.js` | 冷路径：复用空白会话沿用日志里记下的预设 |
| 105 | `LIVE_BLANK_REUSE_KEEPS_RECORDED_PRESET` | 98 | 同上 | 活路径：堵住 `reuseLive()` 把红队写回 standard |
| 106 | `TYPES_AGENT_CLAIM_KEEPS_RECORDED_PRESET` | 99 | `dsh-api-session-controller/lib/types/agent.js` | types 独立入口里的同一份 `claim()` |

上游 #93 / #94（`product-analytics`、`product-telemetry-otel`）**不移植**：这两个包在 rc.5 上不存在，
补丁无处可打。已用 `Test-Path` 与 `targetFiles` 双重确认。

`#103` 比上游多一处改动：宿主只从 `node:fs/promises` 引了 `readFile`，没有 `statSync`，
上游的替换体直接调用 `statSync` 会在运行时抛 `ReferenceError`。本地补丁先加一行
`import { statSync } from "node:fs";` 再改 `assetRoot`，两处替换同属一条补丁。

新增目标键（`lib/core.js`）：`api-session-controller-types`、`session-telemetry-otel`、`skill-office`。

## 二、保护清单 H1–H4 补测

`docs/upstream-study/95-protection-list.md` 里四条"只有代码、没有测试"的行为，现在都有测试：

| 项 | 测试 | 断言数 |
| --- | --- | --- |
| H1 并发预留只放最早一条 | `test/protection-list.test.mjs` | 3（含"已认领的不被带走"） |
| H2 `.env` 认 `export` 与行内 `#` | 同上 | 2 |
| H3 IPv6 倍率 ≥2 冒号 | 同上 | 2 |
| H4 计分带 `enabledOnly` | 同上 | 1（源码级断言，含 `scoreChain` 那一处） |

H2 顺带做了一次小重构：把 `.env` 的格式规则从 `tools.js` 的读盘循环里抽成
`lib/redteam/env-file.js` 的纯函数（`parseEnvText` / `mergeEnvRows`），
`tools.js` 改为调用它。行为不变，但格式规则现在可以被单测钉住。

## 三、slot-state：等 key 的智能体不再占名额

`lib/redteam/slot-state.js`（1.5 KB 级、纯内存、零 host 依赖）：

- `parkAgent` / `unparkAgent` / `isParked` / `parkedChildren` / `parkedCount` / `clearParked`
- `statusParksSlot(status)`：只有 `waiting` / `blocked` 让出名额

接入两处：

1. `lib/redteam/tools.js` 的 work-item `report` 分支：回报 `waiting`/`blocked` → park，
   `ready`/`failed`/`interrupted` → unpark。
2. `lib/redteam/agent-reservations.js` 的 `withReservationUsage`：占用数扣掉挂起数，
   面板与工具读同一份状态，不会出现"工具说还有名额、面板说满了"。

`test/slot-state.test.mjs` 6 条断言，含"挂起后 free 从 0 变 1""挂起数多于观测数时占用不为负"。

## 四、ticket-stage：把"卡在谁身上"变成函数

`lib/redteam/ticket-stage.js`：`taskStage()` / `STAGE_RANK` / `PERSON_STAGES` /
`hasUnfinishedDependency` / `parseNeeds` / `boardBySession` / `stageLabel` / `stageTone`。

与上游的差别：上游的 `task` 是宿主任务板形状（`pending/in_progress/completed/deleted`），
我们的 work item 是 `queued/running/waiting/ready/blocked/failed/interrupted/done/dropped`。
本地加了一层 `normalizeTask()` 做词汇映射，判定表本身原样沿用。
回报表 `agent_attention` 的字段（`status/needs/blocked_reason/acknowledged_at/created_at`）
与上游一致，所以判定逻辑不需要改写。

`test/ticket-stage.test.mjs` 12 条断言，含"未知依赖按未完成处理""停摆 30 分钟转 person/blocked"。

## 五、pe-enhance：服务端先行

- `lib/prompt-enhance-rules.mjs`：六维骨架 + 两种模式段 + 输出契约（`ENHANCED`/`UNCHANGED`）、
  `dominantLanguage` / `extractFacts` / `classifyEnhancementOutput` / `validateRewrite`。
- `lib/prompt-enhance.js`：`handle()` 实现 `POST /dsh-purge/prompt-enhance`，
  失败码 `DRAFT_EMPTY / DRAFT_TOO_LONG / UNAVAILABLE / NO_MODEL / TIMEOUT / ABORTED / BAD_OUTPUT / INTERNAL`，
  所有错误文案都带「草稿保持不变」。
- 路由挂在 `ctx.inject(["llm"], …)` 里：**llm 缺失时整条路由不装**（客户端拿到 404 后退化为本地改写），
  插件不会因为宿主没有 llm 而整体激活失败。

一处与上游不同的判断：`dominantLanguage` 不能用字符占比。中文草稿常常只有两三个汉字
后面跟一长串 URL（`打穿 http://shop.example.com`），按占比会被判成英文，
"中文草稿必须中文输出"这条守门直接失效。改成"出现两个以上汉字即按中文算"。

`test/prompt-enhance.test.mjs` 11 条断言，覆盖契约、语言、事实保留、长度上限、模式判定、失败码集合。

## 六、情报链：协议层 + 只读访问层

- `lib/redteam/intel-manifest.js`：`intelBaseUrl`（无默认 base）、`intelSyncEnabled`（默认关，
  需显式开关 + base）、`validateManifest`（version/built_at/sha256/size 四字段强校验）、
  `compareIntel`（只升不降；同版本不同哈希拒绝覆盖）、`verifyIntelPayload`（长度 + sha256）。
- `lib/redteam/cve-db.js`：`CVE_DB_VERSION = 4`、`validateCveDbFile`（版本 + 必需表 + 可读性）、
  `cveDbStatus`、`lookupCve`、`searchCve`、`exploitsOfCve`。只读、库不在时返回空、不抛错。

**没有做的**：构建链（`build-cve-db.mjs`，需要联网拉四个源、产出 55 MB）与数据分发。
这两件事需要先定"数据不随包发"的策略，属于下一轮。

一个实现细节：开发检出里 `better-sqlite3` 常常没有编译产物。访问层先探测绑定，
不可用时返回 `NO_SQLITE` 而不是把"没编译"误报成"库文件坏了"；
`test/intel-chain.test.mjs` 里真实库的三条测试在这种情况下 skip，另有一条专门断言降级行为。

## 七、验证

```
npm test        2214 tests / 2184 pass / 0 fail / 30 skipped
新增测试文件     6 个（protection-list / slot-state / ticket-stage / prompt-enhance /
                intel-chain / upstream-patch-ports）
新增断言         约 60 条
```

## 八、下一轮

1. `bootstrap-runtime`（默认关 + dry-run + 路径白名单；SQLite 一律 `better-sqlite3`，不引 `node:sqlite`）。
2. `orchestrator-clock`（`sweepStalled` 纯函数先行）。
3. cve.db 构建链与数据分发策略。
4. 客户端提示词增强按钮（四态图标 + 本地降级）。
5. H5/H6 两条未核对项（preflight 返回结构、角色稿真源）。
