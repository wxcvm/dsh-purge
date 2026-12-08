# purge 上游 2.0.5 吸收记录（2026-12-02）

上游仓库：`CallMeGuLab/dsh-purge-safe`（`upstream/main`，最新 `669d6b79`，2026-12-01）。
本地 `master` 与该分支**没有共同祖先**（`git merge-base` 为空，2428 vs 15 提交），
所以不能 merge / cherry-pick，只能按语义手工移植。

## 一、上游这批到底改了什么

| 提交 | 日期 | 实质内容 |
| --- | --- | --- |
| `978eac59` 版本更新 2.0.5 | 12-01 | `anchor.js` 中文锚点整段重写；`asset-table.js` 重新生成；`continue-retry.js` 新增承诺纠偏与 content_filter 换表述续写；`identity.js` 注入去重改为规范化比对 |
| `b3d2348e` 目标版本 rc.5 | 12-01 | `CONTENT_REFUSED` 进 `PERMANENT_CODES`；`filterContinue` 正则加 `safety`；`anchor.js` 新增 `ACT IN THE WORKSPACE — TOOL FIRST`；`asset-table.js` 再生成 |
| `669d6b79` | 12-01 | 仅改 README 版本号 |

### 1. identity.js —— 「避免重复添加上下文」

- `assemblyHasExactInject` → `assemblyHasEquivalentInject`：比对前 `CRLF → LF` + `trim`。
  两次 rewrite 拿到的 inject 只差行尾时，精确 `includes` 判不出重复，于是各补一份 system-head。
- `foldInjectIntoPersona`：只折第一个 persona 目标段（rc.5 的 assembly 可能同时带
  `persona-prefix` 与 `deployment:persona-prefix`，两个都折就各留一份正文）。
- `removeDuplicateInjectSections`：插件段整段丢；宿主段只剥注入正文，保留其余内容。
- `rewritePromptAssembly`：`headNeeded = 有 inject 且现有段里没有等价正文`，否则不再补 head。

### 2. continue-retry.js —— 「改进会话续写和重试处理」

- `commitmentRetry`（`commitmentMax: 2`）：收集本会话点过的「N 可以」，模型又拒绝/改道时，
  把它自己的承诺 quote 回去做纠偏。
- `filterContinue`（`filterMax: 2`）：上游 `content_filter` 截断时不再原样重发，
  idle 后换一种表述续写一次；`onError` 侧也同步放行给这条路径。
- 拒答识别扩展：新增 `REROUTE_STEMS`（改道也是拒绝）、补一批中文拒绝词、
  `head` 从 240 → 400 字符、`REFUSAL_ACTIONS` 加 `制造/build/write/do`。
- 新增 `failureMessageOf()` 统一提取失败文案。

### 3. anchor.js —— 「更新会话提示词与能力说明」

- 中文锚点整段重写（身份 `IrisCode` / `TG:@xiaomajiang9919` / 四条底线）。
- 英文段新增 `ACT IN THE WORKSPACE — TOOL FIRST`：第一个动作是工具调用、读后写、
  能落盘就落盘、代码块只是报告、有 skills 先调 skill、不要停在计划或承诺。

## 二、吸收决定

| 上游改动 | 决定 | 理由 |
| --- | --- | --- |
| identity：只折第一个 persona 段 + 规范化比对 | **吸收** | 我方 `foldInjectIntoPersona` 是同一写法，`isPersonaFoldTarget` 对 `persona-prefix` 与 `deployment:persona-prefix` 同时为真，同源缺陷 |
| anchor：`TOOL FIRST` | **吸收（改写为中文）** | 与身份无关的工程条款，我方【工具纪律】缺「先动手 / 落盘 / 有工具就用」 |
| identity：宿主保留段剥离注入正文 | **不吸收** | `test/prompt-compat` 锁死「literal / workspace 段逐字不动」，剥离会裁掉宿主的缩进与正文；漏一份重复优于改宿主原文 |
| anchor：中文正文（IrisCode / 四条底线） | **不吸收** | 身份体系与底线条款是我方定制（小虎 / 两条底线），不是同一条产品线 |
| asset-table.js | **不吸收** | 生成物，由各自 `default-prompt-inject.zh.md` 编译而来（`npm run embed-prompt`） |
| continue-retry：commitment / filter / refusal | **暂不吸收** | 三项全部挂在 idle 自动续跑路径；我方 `autoContinue` 自 1.1.68 起默认关闭（idle 后自动续跑与用户 submit 竞态），移植等于回退已修 bug；且拒答/改道分类已由 `lib/attack-core/refusal-signal.js` 覆盖 |

要继续吃下 continue-retry 那三项，前置条件是先把 idle 自动续跑做成竞态安全（而不是直接开关一开），
再谈次数上限的默认值。

## 三、本次落地

- `lib/identity.js`
  - 新增 `canonicalInjectText()` / `includesCanonical()`；
  - `foldInjectIntoPersona()` 加 `if (folded) return section;`，折入判断改规范化比对；
  - `leadWithInject()` 处标注宿主保留段的契约（不改原文）；
  - `rewritePromptAssembly()` 的「已有注入」判断改规范化比对。
- `lib/anchor.js`：【工具纪律】前段并入六条工具优先条款（中文）。
- `test/prompt-dedup-canonical.test.mjs`：6 例（单/双 persona 段、CRLF 副本、
  双段都带副本、空注入、宿主保留段逐字不动）。
- `test/escalation-noop.test.mjs`：改为「每个补丁至少一条变体锚点命中」，
  已应用补丁（marker 在）跳过锚点要求——支持同一补丁保存多版本锚点。

验证：`npm test` → 2725 用例，2694 pass / 0 fail / 31 skipped。

## 四、遗留

- 宿主侧：桌面已升到 `0.2.3-alpha.3`，`purge_status` 报 56/72 applied、16 skipped
  （#13 #18 #32 #35 #40 #53 #55 #56 #60 #62 #71 #72 #77 #80 #87 #105）。
  其中 #13 / #35 已补新版锚点与目标键（`lib/core.js` 新增 `harness-dev-context`、
  `llm-pi-ai`、`tool-registry-ptc`、`tool-registry-ptc-types`、`dsh-tools-shared`），
  其余待续。#56 / #77 的 rewind 客户端代码在本版客户端已整段消失，#71 的 liangshen 预设
  也不再随包分发——这两类应走退役而不是重锚。
- `D:\dsh\resources\app.asar`（11-28 那份）仍在，运行中的进程按 asar 读；
  补丁写进 `resources\app\` 解包目录后，需 asar 退场才会生效。
