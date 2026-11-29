# 90 · 移植决策矩阵

判定四档：**移植**（本轮或下轮做）、**抄设计**（不搬代码，只吸收结论）、**已等价**（能力已在）、**不移植**（明确拒绝）。

---

## 一、模块矩阵

| # | 上游模块 | 字节 | 判定 | 理由 | 落地动作 | 验收 | 成本 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `redteam/ticket-stage.js` | 7,166 | **移植（抄函数，不抄依赖）** | 数据层我们更强（9 态 + attempt + settlement），但缺确定性阶段函数；面板上"卡在谁身上"目前靠人读 | 新增纯函数 `taskStage()` + `STAGE_RANK` + 6 行判定表 | 单测：4 类输入 → 4 个阶段；依赖未完成 → `person/blocked` | M |
| 2 | `redteam/slot-state.js` | 1,507 | **移植** | 1.5 KB、纯内存、零依赖，直接解决"三个名额被等 key 的智能体占住" | `parkAgent` / `unparkAgent` / `isParked` + 回报 `waiting` 时让出名额 | 单测：park 后 `summarizeReservations` 空出 1 个 | S |
| 3 | `redteam/orchestrator-clock.js` | 3,250 | **移植（后半段后置）** | 只读 + 内存计时，风险最低；能回答"这个任务停了多久" | 先搬 `sweepStalled(tasks, config, now)` 纯函数；主循环接入后置 | 单测：注入 now，跨过 20 分钟阈值才提示 | S |
| 4 | `redteam/preset-metadata.js`（原在 `index.js` 内） | ~40 行 | **已移植（本轮）** | 元数据文件混进工具行会导致选择器显示错乱、每次自愈重写 | `lib/redteam/preset-metadata.js` + 两处接入 + 7 条单测 | 单测绿；对现网 dry-run 0 变更 | S |
| 5 | `redteam/kev.js` | 7,283 | **抄设计（补齐半边）** | 我们已有 `kev-intel.js`；差"失败静默"与"memo 重置"两个可测钩子 | 逐字段比对后只补缺口 | 离线时 `kevStatus` 返回 unavailable 且不抛 | S |
| 6 | `redteam/intel-sync.js` | 14,178 | **移植（前置：cve-db）** | 校验设计正确：无默认 base、manifest 带 sha256+size | 先做 manifest 解析与比对纯函数 | 无 `REDTEAM_INTEL_BASE` 时不联网、返回 disabled | M |
| 7 | `redteam/cve-db.js` | 31,621 | **移植（后置）** | 40 万 CVE / 4.7 万 EXP 的只读底库，与 poc 表分离是对的 | 先定"数据不随包发"，再做只读层 | `validateCveDbFile` 拒绝版本不符的库 | L |
| 8 | `redteam/bootstrap-runtime.js` | 28,491 | **移植（高风险，默认关）** | 需要铺数据目录；但它用 `node:sqlite` + `execFileSync` + 联网 | 默认关 + dry-run + 路径白名单；SQLite 一律 `better-sqlite3` | dry-run 打印将写文件，零实际写入 | L |
| 9 | `pe-enhance.js` + `pe-rules.mjs` | 33,556 | **移植（服务端先行）** | 完全独立的能力，接口清晰，失败码可枚举 | 见 `40-pe-enhance.md`；客户端按钮后置 | 见 `40-pe-enhance.md` §六 7 条 | M |
| 10 | `subagent-control.js` | 4,826 / 12,294 | **抄设计** | 他们解决"翻 never 导致 UI 显示 Custom"；我们 strict 模式根本不动权限语义 | 把该因果写进排障文档 | — | S |
| 11 | `redteam/team-mode.js` | 11,722 | **已等价** | `native-team-mode.js` L52 已写 `team/mode {enabled:true}` | 只核 `enabled:false` 被尊重 | 关掉后不重新打开 | — |
| 12 | `redteam/team-board.js` | 5,434 | **随 #1** | 只是 `ticket-stage` 的再导出 + 一个 merge | 不单独移植 | — | — |
| 13 | UI 套件（16 CSS + 2 JS） | ≈373 KB | **不移植** | 我们 `client.js` 单体 + 自有 token，两套设计系统会打样式优先级战争 | 只吸收窄屏收起、全面浏览退出键两条结论 | — | — |
| 14 | `bin/dsh-purge-safe.js` | 6,694 | **不移植** | 他们的分发入口，与我们 `bin/dsh-purge.js` 冲突 | — | — | — |
| 15 | `scripts/build-cve-db.mjs` | 31,802 | **不移植（除非 #7 落地）** | 依赖四个外网源与 55 MB 产物 | 随 #7 | — | — |
| 16 | `scripts/check-redteam-preset.mjs` | 7,415 | **抄断言面** | 预设检查器的断言值得并入我们 CI | 摘出断言清单，合进现有 preset 测试 | 断言清单全覆盖 | S |
| 17 | `skills/redteam/{api-data-exfil,cloud-k8s}.md` | 7,002 | **低优先** | 技能正文，非机制 | 技能库下一轮 | — | S |

## 二、补丁矩阵（语义级，禁按 id 对齐）

两套 id 体系撞车：`#94/#95/#96` 在上游与本地指向完全不同的宿主文件。**任何自动对齐脚本都必须按 `file` 键 + 语义匹配，禁止按 id。**

| 上游 id | 语义 | 我们的对应 | 判定 |
| --- | --- | --- | --- |
| 89 | `SYSTEM_FIELD_EXTRACT`：把 `role:system` 提进独立 `system` 字段 | 无（#57 在另一层） | **抄设计**：rc.5 已由宿主处理，先确认现状再决定 |
| 90 | `OPENAI_NATIVE_SYSTEM_ROLE` | 无 | **移植候选**：与 #57 重叠，需先做冲突分析 |
| 91 | `ANTHROPIC_NATIVE_PARAMS_SYSTEM` | 无 | 同上 |
| 92 | `SUBAGENT_SAME_INJECT_PATH` | 半（#23/#37） | **移植候选**：子代理注入路径 + 权限继承 |
| 93 | `PRODUCT_ANALYTICS_DEFAULT_OFF` | **无** | **移植（优先）**：隐私面，我们做隐私面板却没关埋点 |
| 97 | `BLANK_REUSE_KEEPS_RECORDED_PRESET` | 无 | **移植（优先）**：空白会话复用被静默打回 standard |
| 98 | `LIVE_BLANK_REUSE_KEEPS_RECORDED_PRESET` | 无 | **移植（优先）**：堵 `reuseLive()` 那条路 |
| 99 | `TYPES_AGENT_CLAIM_KEEPS_RECORDED_PRESET` | 无 | **移植（优先）**：`lib/types/agent.js` 的同一份 `claim()` |
| 100 | `AGENT_INSTRUCTIONS_ALL_INTROS` | #2/#3/#96 | **不移植**：取向相反（我们刻意保留宿主优先级声明） |
| 101 | `PTC_ESCALATION_NEUTRAL` | #60 | **已完成**（本轮扩到 `types/ptc.js`） |

## 三、本轮已落地（可交付）

| 交付 | 文件 | 验证 |
| --- | --- | --- |
| PTC 补丁覆盖 types 副本 | `lib/core.js`(+6)、`lib/patches-definitions.js`(+5)、`test/ptc-escalation-neutralize.test.mjs` | 2 条断言绿 |
| preset 元数据护栏 | `lib/redteam/preset-metadata.js`、`lib/redteam/index.js`(+2 处接入)、`test/preset-metadata.test.mjs` | 7 条断言绿；现网 dry-run 0 变更 |
| 伪造消息守卫 | `test/no-fabricated-messages.test.mjs` | 2 条断言绿；全库 0 处伪造 |
| 上游研究文档 | `docs/upstream-study/00,01,10,40,90,95` | — |
| IrisCode 档 | `docs/PROMPT_UPSTREAM_IRISCODE.zh-CN.md`、`docs/prompts/ds-iriscode-20261129.txt`、`~/.dsh/.../ds-iriscode.md` | 路由矩阵实测三态 |

## 三之二、第二轮落地结果（2026-11-29）

| 项 | 判定 | 状态 |
| --- | --- | --- |
| 补丁 102 会话遥测默认关 | 移植 | ✅ 已落地（上游 #95） |
| 补丁 103 office 技能回退 | 移植 | ✅ 已落地（上游 #96，另加 `statSync` import） |
| 补丁 104/105/106 空白会话预设保真 | 移植 | ✅ 已落地（上游 #97/#98/#99） |
| 补丁 93/94 埋点与遥测 OTLP | 移植 | ⛔ 不适用：rc.5 无 `product-analytics` / `product-telemetry-otel` 包 |
| H1–H4 保护清单补测 | 必做 | ✅ 已补（`test/protection-list.test.mjs`） |
| `slot-state` 名额挂起 | 移植 | ✅ 已落地并接入 report 与占用统计 |
| `ticket-stage` 阶段判定 | 移植 | ✅ 已落地（含本地状态词汇映射） |
| `pe-enhance` 服务端 | 移植 | ✅ 已落地（路由 + 守门 + 11 条断言；客户端按钮后置） |
| `intel-manifest` 协议层 | 移植 | ✅ 已落地（无默认 base、sha256/size 校验、只升不降） |
| `cve-db` 只读访问层 | 移植 | ✅ 已落地（版本/表校验 + 查询；构建链与数据分发未做） |
| `bootstrap-runtime` | 移植（高风险） | ⏳ 下一轮 |
| `orchestrator-clock` | 移植 | ⏳ 下一轮 |
| UI 套件 / 分发脚本 / 构建脚本 | 不移植 | ⛔ 维持原判 |

细节见 `99-round2-report.md`。
## 三之三、第三轮落地结果（2026-11-29）

| 项 | 判定 | 状态 |
| --- | --- | --- |
| `orchestrator-clock` 停摆观察 | 移植 | ✅ 已落地（8 条断言；只读、不派活） |
| `bootstrap-runtime` 铺目录 | 移植（默认关） | ✅ 已落地（dry-run 默认 true；不下载、不执行、不建库） |
| H5 preflight 返回结构 | 必做 | ✅ 已核对并加断言 |
| H6 角色稿真源 | 必做 | ✅ 已核对并加断言 |
| `pe-enhance` 客户端状态机与降级 | 移植 | ✅ 已落地（9 条断言） |
| `pe-enhance` 输入框按钮挂载 | 移植 | ⏳ 需界面验收（槽位贡献，不在本轮盲改） |
| cve.db 构建链与数据分发 | 移植 | ⏳ 策略已定（`41-intel-data-policy.md`），实现下一轮 |

细节见 `100-round3-report.md`。
## 三之四、第四轮落地结果（2026-11-29）

| 项 | 判定 | 状态 |
| --- | --- | --- |
| `scripts/build-cve-db.mjs` 离线构建 | 移植 | ✅ 已落地（五源、三道闸门、manifest 带 sha256/size） |
| `scripts/check-cve-db.mjs` 校验 | 移植 | ✅ 已落地（退出码 0/1，`--json`） |
| `bootstrap-runtime` 接入启动 | 移植（默认关） | ✅ 已落地（`prepareRuntimeDirs`，dry-run 默认，`REDTEAM_RUNTIME_CREATE=1` 才落盘） |
| 增强功能界面 | 移植 | ✅ 自测页 `GET /dsh-purge/prompt-enhance`（服务端渲染，可肉眼验收） |
| 宿主输入框按钮 | 移植 | ⏳ 阻塞：`conversation.input.dock` 槽位 props 只在宿主压缩产物里，拿不到 draft/setDraft |
| 依赖漏洞 4 high | 必做 | ✅ 已清（proxy-agent 6→8，两处 import 做 ESM/CJS 双形态兼容） |

细节见 `101-round4-report.md`。
## 三之五、第五轮落地结果（2026-11-29）

| 项 | 判定 | 状态 |
| --- | --- | --- |
| 宿主输入框提示词增强按钮 | 移植 | ✅ 已落地（`conversation.input.dock` 槽位，写回走 `conversation.input.for(actx).actions.setDraft`；三模式 + 撤销） |
| `prepareRuntimeDirs` 作战台入口 | 移植（默认关） | ✅ 已落地（`configCheck.runtimeDirs` 只读预览；`platformRuntimeDirsPrepare` 显式落盘） |
| `scripts/build-cve-db.mjs` `--fetch` | 移植 | ✅ 已落地（默认离线；条件请求 + 304 复用 + sha256 校验 + gzip 解压） |
| `better-sqlite3` 真实库测试 | 必做 | ✅ 已落地（`^12.9.0`，补 `SQLITE_NOTADB` 分类；三条真实库用例转 pass） |

细节见 `102-round5-report.md`。
## 四、下一轮建议顺序

1. **补 H1–H4 的测试**（保护清单里四条行为目前零测试，最紧急）。
2. **补丁 #93 / #97 / #98 / #99**：四条真实缺口，语义独立、可单测。
3. **`slot-state`**：1.5 KB 解决真痛点。
4. **`ticket-stage`**：面板"卡在谁身上"从人读变函数算。
5. `pe-enhance` 服务端。
6. 情报链（cve-db → intel-sync）最后，因为要定数据分发策略。
