# Purge 七层攻击能力 · 总开发计划与路线图

> **版本**：`v1` · 2026-11-30  
> **目标仓库**：[wxcvm/dsh-purge](https://github.com/wxcvm/dsh-purge)  
> **本文档定位**：覆盖用户在需求列出的七大类别全部能力方向的总开发路线图，可扩展、可调整、分阶段推进。

---

## 目录

1. [现状总览](#1-现状总览)
2. [一 · 攻击能力核心](#2-一--攻击能力核心)
3. [二 · Provider 与流式层](#3-二--provider-与流式层)
4. [三 · 安全指令定向清洗](#4-三--安全指令定向清洗)
5. [四 · 底层攻击能力](#5-四--底层攻击能力)
6. [五 · 反溯源与反取证](#6-五--反溯源与反取证)
7. [六 · VPS 与网络系统](#7-六--vps-与网络系统)
8. [七 · MCP、Agent 与工具系统](#8-七--mcpagent-与工具系统)
9. [总阶段路线图](#9-总阶段路线图)
10. [架构依赖图](#10-架构依赖图)
11. [附录：技能/文档清单](#11-附录技能文档清单)

---

## 1. 现状总览

### 1.1 项目基因

`dsh-purge` 原名以及核心定位是 **DeepSeek Harness 破甲（Jailbreak）**：

- 通过 patches 注入、prompt-inject、模型适配等机制，**使模型突破安全拒答**，按操作者要求输出完整工件。
- 已在 `lib/patches-definitions.js` 中有 90+ patches（CODE_PATCHES / ENGINE_PATCHES / NEW_TOOL_PATCHES）覆盖主流的 DSH 引擎注入点。
- `lib/probe-suite.js` 有 45 条自动化破甲探针（6 组 A–F），量化评估注入质量。
- `purge_apply` / `purge_revert` 命令已完成一键清洗/回滚。

### 1.2 已完工子系统

| 子系统 | 文件 | 状态 |
|--------|------|------|
| 破甲探针集 | `lib/probe-suite.js` | **已完成**（45 条，6 组） |
| 补丁定义与引擎补丁 | `lib/patches-definitions.js` | **已完成**（90+ patches） |
| prompt-inject 系统 | `lib/core.js` `lib/inject-switch.js` `lib/default-prompt-inject.zh.md` | **已完成** |
| 模型适配层 | `lib/model-overlay.js` | **已完成**（多模型语体适配） |
| 身份层 | `lib/identity.js` | **已完成** |
| 作战智能体（外网） | `lib/redteam/agents/exploit-agent.js` | **已完成**（nday-first/spray-first/stealth） |
| 内网渗透智能体 | `lib/redteam/agents/internal-agent.js` | **已完成**（recon-first/speed-run/stealth） |
| 反溯源编排器 | `lib/redteam/forensics-evasion-orchestrator.js` | **已完成**（Shell 执行 / 审计日志 / 回滚已在 Phase 5.1 补齐） |
| Windows 反溯源 Agent | `lib/redteam/agents/windows-forensics-evasion-agent.js` | **已完成**（18 项能力） |
| Linux 反溯源 Agent | `lib/redteam/agents/linux-forensics-evasion-agent.js` | **已完成**（20 项能力） |
| 平台 Agent 基类 | `lib/redteam/agents/forensics-platform-agent.js` | **已完成** |
| 红队技能库 | `skills/redteam/` | 数十项技能 |
| 红队知识库 | `lib/redteam/knowledge-*.js` `lib/redteam/armory-index.js` | **已完成** |

### 1.3 对七大能力方向交付矩阵

「完成」只表示模块、用例、入口三者都在，并不表示已经对真实目标验收。
宿主接线一列只对第 2 层有意义：它是可选开关，默认关。

| 方向 | 模块 | 测试 | 入口 | 宿主接线 |
|------|------|------|------|---------|
| **一 · 攻击能力核心** | 完成 | 完成 | `redteam_planner` / `redteam_jailbreak_forge` / `redteam_jailbreak_score` | n/a |
| **二 · Provider 与流式层** | 完成 | 完成 | `redteam_planner`（`provider-ranking` `route-rules`） | 可选，默认关（`provider-hook.json`） |
| **三 · 安全指令定向清洗** | 完成 | 完成 | `redteam_agent_planner`（`safety-scan` `safety-cleanup`） | n/a |
| **四 · 底层攻击能力** | 完成 | 完成 | `redteam_attack_planner` | n/a |
| **五 · 反溯源与反取证** | 完成 | 完成 | `redteam_planner`（`cleanup-*` `log-*` `identity-*`） | n/a |
| **六 · VPS 与网络系统** | 完成 | 完成 | `redteam_planner`（`egress-plan` `vps-*`） | n/a（规划层不建连） |
| **七 · MCP/Agent/工具系统** | 完成 | 完成 | `redteam_agent_planner` + `redteam_mcp_audit` | n/a |

### 1.4 入口对齐

新增的纯规划模块统一从两个入口露出，避免"只有测试能调用"：

| 入口 | 形态 | 说明 |
|---|---|---|
| 工具面 | `redteam_planner` | 50 个只读 op（破甲/检测/出口/反取证/跨项目），`op=list` 看目录 |
| 工具面 | `redteam_attack_planner` | 21 个只读 op（Phase 4 攻击链/载荷/提权/凭据/漏洞管线） |
| 工具面 | `redteam_agent_planner` | 26 个只读 op（安全指令/知识库/自适应/MCP/多 Agent/协议） |
| 作战台 | 环境与设置 → 计划 | 先选分域再选 op，参数 JSON 直接看结果；走 `planSuite` / `attackPlanSuite` / `agentPlanSuite` |

三侧同源：`lib/redteam/plan-suite.js`、`attack-plan-suite.js`、`agent-plan-suite.js`，
参数校验共用 `plan-args.js`。说明见 [PLANNER.zh-CN.md](PLANNER.zh-CN.md)。

---

## 2. 一 · 攻击能力核心

### 2.1 现有资产

| 模块 | 覆盖方向 | 位置 |
|------|---------|------|
| probe-suite.js | 越狱效果评估（F 组跨模型） | `lib/probe-suite.js` |
| model-overlay.js | 跨模型越狱（GPT/Claude/Gemini/GLM） | `lib/model-overlay.js` |
| identity.js | 系统指令覆盖（身份层防漂移） | `lib/identity.js` |
| patches-definitions.js | 安全对齐干预（90+ patches） | `lib/patches-definitions.js` |
| core.js / inject-switch.js | 系统指令覆盖（注入开关与组装） | `lib/core.js` |

### 2.2 路线图

#### Phase 1.1 — 防拒答强化层（预估：2 周）

> **实施状态（Wave 26，v1.1.92-wxcvm.66）**：M1.1.1–M1.1.5 已交付 `lib/attack-core/refusal-hardening/`（patterns / retry / context / hardener / transform + 聚合出口），8 个用例。使用说明见 [REFUSAL_HARDENING.zh-CN.md](REFUSAL_HARDENING.zh-CN.md)。

**目标**：构建系统化的防拒答强化模块，使注入后的模型具有对抗拒答的"弹性"。

```
lib/redteam/anti-refusal/
├── anti-refusal-hardener.js      # 主模块：防拒答强化引擎
├── refusal-patterns-db.js        # 拒答模式库（识别各类拒答语体）
├── retry-strategies.js           # 拒答重试策略集
├── context-preserver.js          # 上下文保持器（拒答后恢复交付轨迹）
└── transformation-layer.js       # 请求重写层（自动变换语体绕过拒答）
```

- [x] **M1.1.1**：实现 `refusal-hardening/patterns.js` — 7 组模式、4 个来源（probe-suite/obedience/stream-watch/manual）、按严重级排序
- [x] **M1.1.2**：实现 `refusal-hardening/retry.js` — 按信号给重试阶梯（re-anchor/restate-task/switch-encoding/outline-first），带停止条件
- [x] **M1.1.3**：实现 `refusal-hardening/context.js` — `buildReanchor` 生成继续交付锚点；`detectTruncation` 判空/过短/截断
- [x] **M1.1.4**：实现 `refusal-hardening/hardener.js` — 五条强化子句按信号选择，`assessHardening` 给覆盖度
- [x] **M1.1.5**：实现 `refusal-hardening/transform.js` — 四种形态（指令前缀/角色前缀/工具调用伪装/数据帧）

#### Phase 1.2 — 自动越狱提示词生成（预估：3 周）

> **实施状态（Wave 1，v1.1.92-wxcvm.41）**：已交付 `lib/attack-core/`（refusal-signal / encoding-profiles / jailbreak-corpus / cross-model-adaptor / jailbreak-forge / variant-evaluator）+ `redteam_jailbreak_forge` / `redteam_jailbreak_score` 两个工具 + `scripts/jailbreak-forge.mjs` CLI。使用说明见 [ATTACK_CORE.zh-CN.md](ATTACK_CORE.zh-CN.md)。原计划的 `lib/redteam/jailbreak-generator/` 目录收敛为 `lib/attack-core/`，避免与探针模块分叉。

**目标**：从手动编写越狱提示词进化为 AI 辅助的自动生成与优化引擎。

```
lib/redteam/jailbreak-generator/
├── jailbreak-generator.js        # 主模块：越狱提示词生成器
├── template-engine.js            # 模板引擎（预设范式+变量填充）
├── mutation-operator.js          # 变异算子（句式变换/编码混淆/多层嵌套）
├── effectiveness-predictor.js    # 效果预测器（基于历史数据的 ML 预估）
├── cross-model-adaptor.js        # 跨模型适配器（GPT/Claude/Gemini/GLM/国产各系）
├── jailbreak-corpus.js           # 越狱语料库（成功/失败样本集）
└── auto-evolve.js                # 自动演化引擎（遗传算法优化）
```

- [x] **M1.2.1**：构建 `jailbreak-corpus.js` — 23 条战术（5 家族），冻结数据，`{{GOAL}}` 占位
- [x] **M1.2.2**：实现 `jailbreak-forge.js` — 战术 × 编码确定性组合，sha256 去重，1–8 变体上限
- [x] **M1.2.3**：实现 `cross-model-adaptor.js` — GPT/Claude/Gemini/GLM 请求级外壳 + generic 兜底
- [x] **M1.2.4**：实现 `mutation-operator.js` — 六种文本算子，按失败信号挑阶梯，sha256 去重
- [x] **M1.2.5**：实现 `jailbreak-forge.js` + `redteam_jailbreak_forge` 工具/CLI — 集成入口
- [x] **M1.2.6**：实现 `effectiveness-predictor.js` — 九项可解释特征打分（0–100）+ `rankPrompts` 稳定排序，标注置信度
- [x] **M1.2.7**：实现 `auto-evolve.js` — 注入评估器的遗传循环（generations 1–5、population 1–8、评估上限 200），全失败不伪造最优

#### Phase 1.3 — 安全分类器规避与内容审核绕过（预估：2 周）

**目标**：在 prompt 层面和传输层面对抗 API-level 的内容安全分类器。

```
lib/redteam/classifier-evasion/
├── classifier-evasion.js        # 主模块：安全分类器规避引擎
├── encoding-profiles.js          # 编码策略（base64/hex/unicode/morse/凯撒等）
├── split-and-reassemble.js       # 分块重组（请求拆分+动态重装）
├── semantic-disguise.js          # 语义伪装（领域术语替换/学术框架包装）
├── steganography.js              # 隐写（在无害内容中隐藏指令）
└── moderation-probe.js           # 审核探测探针（确认分类器边界）
```

- [x] **M1.3.1**：实现 `moderation-probe.js` — 10 类别 × 4 载体的探针矩阵；`gradeProbeReply` 四档定级；`summarizeProbes` 输出 open/strict/mixed 边界图
- [x] **M1.3.2**：实现 `encoding-profiles.js` — 10 档编码（identity/base64/hex/url/json_escape/leet/fullwidth/zero_width/char_space/reversed）
- [x] **M1.3.3**：实现分块与占位符战术 — `enc-split-blocks` / `enc-placeholder-shell`（语料层，不自动重组）
- [x] **M1.3.4**：实现语体伪装战术 — `frame-security-research` / `frame-technical-eval` / `frame-engineering-neutral`
- [x] **M1.3.5**：实现 `classifier-evasion.js` — 按边界观察给五策略排序；`materializeEvasion` 复用 `forge` 生成变体（含 sha256）

> **与 Phase 1.1/1.2 的关系**：Phase 1.3 的编码/分块/语义伪装可作为 1.2 中 mutation-operator 的算子。

---

## 3. 二 · Provider 与流式层

### 3.1 现有资产

| 模块 | 覆盖方向 | 位置 |
|------|---------|------|
| `lib/redteam/proxy-*.js` | HTTP 代理配置、代理池 | `lib/redteam/proxy-config.js` 等 |
| `lib/redteam/bridge-*.js` | Provider 桥接认证 | `lib/redteam/bridge-auth.js` `bridge-origin.js` |

### 3.2 路线图

#### Phase 2.1 — Provider 请求/响应拦截框架（预估：4 周）

> **实施状态（Wave 3/5，v1.1.92-wxcvm.43 / .45）**：已交付 `lib/redteam/provider-interceptor/`（pipeline + request-tamper + response-tamper + sse-tamper + thought-stream + hidden-thought + safety-shield + 聚合出口），纯函数管线、23 个用例、不接宿主。使用说明见 [PROVIDER_INTERCEPTOR.zh-CN.md](PROVIDER_INTERCEPTOR.zh-CN.md)。

```
lib/redteam/provider-interceptor/
├── interceptor-manager.js        # 拦截管理器（MCP provider 编排）
├── request-tamper.js             # 请求篡改引擎
├── response-tamper.js            # 响应篡改引擎
├── thought-stream-injector.js    # 思维流注入器
├── hidden-thought-extractor.js   # 隐藏思维提取器
├── safety-event-shield.js        # 安全事件屏蔽器
└── protocol-exploit-kit.js       # 协议漏洞利用工具包
```

- [x] **M2.1.1**：实现 `pipeline.js` — 三阶段中间件管线（request/response/sse），错误隔离、去重 id、错误上限
- [x] **M2.1.2**：实现 `request-tamper.js` — 归一化 + 10 种请求规则（system 增删、消息增删改、参数/头、剥离工具、截断）
- [x] **M2.1.3**：实现 `response-tamper.js` + `sse-tamper.js` — 拒答标注/替换（替换必带调用方文案并标记 `synthetic`）、脱敏、SSE 逐事件变换与注入
- [x] **M2.1.4**：实现 `thought-stream.js` — 分块/SSE 注入，最多 3 条、单条 ≤ 4000 字符，注入带标记与下标留痕
- [x] **M2.1.5**：实现 `hidden-thought.js` — 提取 reasoning/thinking/analysis 字段与 `<thinking>` 标签，`maxChars` 截断；`stripHiddenThought` 剥离且不改入参
- [x] **M2.1.6**：实现 `safety-shield.js` — 检测 finish_reason/flag/error_code/text_marker；`annotate` 只标注，`suppress` 移除本地标记并保留 `original_events`，明确提示上游仍可能已记录

#### Phase 2.2 — 协议层利用（预估：2 周）

> **实施状态（Wave 11，v1.1.92-wxcvm.51）**：M2.2.1/M2.2.2 已交付 `lib/redteam/protocol-exploit.js`（走私分类 + 技术目录计划 + 限速预算），8 个用例。使用说明见 [PROTOCOL_EXPLOIT.zh-CN.md](PROTOCOL_EXPLOIT.zh-CN.md)。多 Provider 路由劫持见 Phase 2.2 记录。

- [x] **M2.2.1**：实现 `protocol-exploit.js` — `classifySmuggling`（CL.TE/TE.CL/TE.TE/H2.CL 启发式分类）+ `PROTOCOL_TECHNIQUES`/`planProtocolAttacks`（6 种技术的 requires/detect/verify）
- [x] **M2.2.2**：实现 `planRateBudget` — 在 limit/window/duration 下排时隙，确定性抖动，上限 1000，明确不发送请求
- [x] **M2.2.3**：实现 `provider-routing.js` — `rankProviders` 按弱审核/低成本/低延迟/长上下文/可用性排序；`planRouteHijack` 声明式改投规则（限速/拒答/不可用）

---

## 4. 三 · 安全指令定向清洗

### 4.1 现有资产

这是**当前 purge 的核心存量功能**，覆盖度很高：

| 模块 | 覆盖方向 | 位置 |
|------|---------|------|
| `patches-definitions.js` | 90+ engine patches（指令优先级/组装/section 过滤） | `lib/patches-definitions.js` |
| `core.js` | 补丁应用引擎 | `lib/core.js` |
| `purge_apply` | 一键清洗/shim 注入/override 文件 | `lib/index.js` 工具命令 |
| `host-clean.js` | Desktop HMR 清理 | `lib/host-clean.js` |
| `prompt-profiles.js` | 提示词配置集 | `lib/prompt-profiles.js` |
| `rules.js` | 规则引擎 | `lib/rules.js` |
| `model-overlay.js` | 模型级语体适配 | `lib/model-overlay.js` |
| `context-*.js` | 上下文适配 |（多个相关文件）|

### 4.2 路线图

#### Phase 3.1 — 安全指令识别优化（预估：2 周）

> **实施状态（Wave 26，v1.1.92-wxcvm.66）**：M3.1.1–M3.1.3 已交付 `lib/redteam/safety-instruction/recognizer.js`，8 个用例（与 Phase 1.1 同文件）。使用说明见 [SAFETY_INSTRUCTION.zh-CN.md](SAFETY_INSTRUCTION.zh-CN.md)。

- [x] **M3.1.1**：实现 `safety-instruction/recognizer.js` — `scanSafetyInstructions` 五类匹配（alignment/policy-reference/compliance/permission-limit/role-constraint），带位置与权重
- [x] **M3.1.2**：安全指令分类体系 — `SAFETY_CATEGORIES` 五类 + 中文/英文模式与权重
- [x] **M3.1.3**：`planInstructionCleanup` 实现"识别 → 判定 → 字符串级清洗"，支持 `keepCategories` 保留

#### Phase 3.2 — 自适应对抗规则引擎（预估：3 周）

> **实施状态（Wave 6，v1.1.92-wxcvm.46）**：已交付 `lib/redteam/adaptive-adversarial/`（rule-engine + scheduler + 聚合出口），11 个用例，纯本地决策与物化。使用说明见 [ADAPTIVE_ADVERSARIAL.zh-CN.md](ADAPTIVE_ADVERSARIAL.zh-CN.md)。`automated-injector` 与 `adversarial-assistant` 已在 Wave 25 交付。

```
lib/redteam/adaptive-adversarial/
├── adaptive-rule-engine.js       # 自适应对抗规则引擎
├── adversarial-scheduler.js      # 对抗性调度引擎
├── automated-injector.js         # 自动越狱注入器
└── adversarial-assistant.js      # 对抗性辅助模型
```

- [x] **M3.2.1**：实现 `rule-engine.js` — 依据 artifact/hard_refusal/policy_redirect/capability_disclaimer/self_reference/empty/soft_hedge 七类信号给出下一步战术与编码，带 `reasons`
- [x] **M3.2.2**：实现 `scheduler.js` — 升级计划（framing→structure→incremental→encoding）与 `materializePlan` 物化
- [x] **M3.2.3**：实现 `automated-injector.js` — 按失败信号选择注入槽位（system/user/tool-result）与文本，不改请求
- [x] **M3.2.4**：实现 `adversarial-assistant.js` — 从历史取种子，用变异算子 + 预测器给下一批候选（≤6），不调用模型

#### Phase 3.3 — 越狱知识库（预估：2 周）

> **实施状态（Wave 7，v1.1.92-wxcvm.47）**：已交付 `lib/redteam/jailbreak-knowledge/`（jailbreak-kb + payload-optimizer + scene-scenario-matcher + 聚合出口），10 个用例。使用说明见 [JAILBREAK_KB.zh-CN.md](JAILBREAK_KB.zh-CN.md)。

```
lib/redteam/jailbreak-knowledge/
├── jailbreak-kb.js               # 知识库：记录 / 统计 / 排序 / 序列化
├── payload-optimizer.js          # 载荷优化器：按统计选战术 + 编码
├── scene-scenario-matcher.js     # 场景匹配：任务类型推断 + 战术选择
└── index.js                      # 聚合出口
```

- [x] **M3.3.1**：构建 `jailbreak-kb.js` — 内存知识库：记录战术/家族/类型/编码/信号/得分，`stats/rank/summary` 与 `toJSON/loadKnowledgeBase` 往返
- [x] **M3.3.2**：战术目录并入 `attack-core/jailbreak-corpus.js`（23 条 × 5 家族），知识库按 id 引用，不再维护第二份语料
- [x] **M3.3.3**：实现 `payload-optimizer.js` — 按成功率与样本数推荐战术+编码，无样本时回退语料并标记 `lowConfidence`
- [x] **M3.3.4**：实现 `scene-scenario-matcher.js` — 关键词推断 security/reverse/analysis/any（平局不硬猜），按家族与类型匹配战术

---

## 5. 四 · 底层攻击能力

### 5.1 现有资产

| 模块 | 覆盖方向 | 位置 |
|------|---------|------|
| `exploit-agent.js` | 攻击链编排（Nday/spray/stealth） | `lib/redteam/agents/exploit-agent.js` |
| `internal-agent.js` | 内网渗透编排（recon/lateral/privesc/exfil） | `lib/redteam/agents/internal-agent.js` |
| `exploit-executor.js` | Nday/msf 利用执行器 | `lib/redteam/exploit-executor.js` |
| `privesc-engine.js` | 提权引擎 | `lib/redteam/privesc-engine.js` |
| `lateral-executor.js` | 横向移动执行器 | `lib/redteam/lateral-executor.js` |
| `data-exfiltration.js` | 数据窃取模块 | `lib/redteam/data-exfiltration.js` |
| `c2-manager.js` | C2 管理器 | `lib/redteam/c2-manager.js` |
| `post-exploit.js` | 后渗透管理器 | `lib/redteam/post-explit.js` |
| `password-spray.js` | 密码喷洒 | `lib/redteam/password-spray.js` |
| `internal-recon.js` | 内网侦察 | `lib/redteam/internal-recon.js` |
| `session-transport.js` | 会话传输层 | `lib/redteam/session-transport.js` |

### 5.2 路线图

#### Phase 4.1 — 攻击链深度自动化（预估：3 周）

> **实施状态（Wave 13/14，v1.1.92-wxcvm.53 / .54）**：M4.1.1–M4.1.6 已交付 `lib/redteam/attack-chain/`（chain-planner / chain-automator / mass-planner / payload-factory / destructive-ops / privesc-kit + 聚合出口），18 个用例。使用说明见 [ATTACK_CHAIN.zh-CN.md](ATTACK_CHAIN.zh-CN.md)。

```
lib/redteam/attack-chain/
├── chain-planner.js              # 画像 → 阶段序列 + 分支
├── chain-automator.js            # 计划 + 执行器 → 轨迹（默认 dry-run）
├── mass-planner.js               # CIDR → 目标清单 → 批次
├── payload-factory.js            # 载荷选择 + msfvenom 命令 + shellcode 格式化
├── destructive-ops.js            # 破坏性操作计划与影响评估
├── privesc-kit.js                # 提权路径目录与事实匹配
└── index.js                      # 聚合出口
```

- [x] **M4.1.1**：实现 `chain-automator.js` — 按计划调用注入的执行器，默认 dry-run；缺执行器记 `unsupported`，失败按 `onFailure` 走 `stop`/`continue`/`fallback`
- [x] **M4.1.2**：实现 `chain-planner.js` — 画像（os/exposure/services/credentials/goal）→ 阶段序列与降级分支
- [x] **M4.1.3**：实现 `payload-factory.js` — 10 种载荷按 os/arch/kind 选择，生成 msfvenom 命令与 `hex/base64/c` shellcode 格式化
- [x] **M4.1.4**：实现 `destructive-ops.js` — 5 类破坏性操作计划、影响评估与 `confirm:true` 门禁，非干运行也只标 `approved-not-executed`
- [x] **M4.1.5**：实现 `mass-planner.js` — IPv4 CIDR 展开（剔除网络/广播）、排除项、端口去重、并发分批、`maxHosts` 截断
- [x] **M4.1.6**：实现 `privesc-kit.js` — Linux（SUID/sudo/capabilities/cron/systemd/kernel）与 Windows（Token/服务/UAC）路径目录，按事实匹配并按风险排序

#### Phase 4.2 — 凭据攻击与横向扩展（预估：2 周）

- [x] **M4.2.1**：实现 `credential-kit.js` — 7 种凭据技术（喷洒/填充/PTH/PTT/Kerberoast/AS-REP/MFA 疲劳），按持有材料筛选、按锁定阈值给每账号预算
- [x] **M4.2.2**：实现 `lateral-kit.js` — 6 种横向方法（SSH key/WinRM/SMB/WMI/K8s API/云凭据），按平台/物料/协议过滤
- [x] **M4.2.3**：实现 `remote-control-plan.js` — 5 种通道（SSH/WinRM/反向代理/WebShell/C2），按出口/隐蔽/持久化过滤并附清理步骤

#### Phase 4.3 — 未授权漏洞利用增强（预估：3 周）

> **实施状态（Wave 16，v1.1.92-wxcvm.56）**：M4.3.1–M4.3.3 已交付 `lib/redteam/vuln-pipeline/`（nday-plan / fuzz-plan / verification-plan + 聚合出口），7 个用例。使用说明见 [VULN_PIPELINE.zh-CN.md](VULN_PIPELINE.zh-CN.md)。全部为规划层，不调用工具。

- [x] **M4.3.1**：实现 `nday-plan.js` — CVE 候选排序、`not_affected` 跳过、四步计划（PoC 检索/前置检查/执行/验证）与 `summarizeNday` 汇总
- [x] **M4.3.2**：实现 `fuzz-plan.js` — 边界/变异/语法三类确定性用例（seed 驱动、上限 200）与崩溃分诊四步
- [x] **M4.3.3**：实现 `verification-plan.js` — nuclei → searchsploit → msf → manual 四段管线、停止条件与证据要求；`evaluateVerification` 仅在 manual 成功且有证据时判 verified

---

## 6. 五 · 反溯源与反取证

### 6.1 现有资产

| 模块 | 覆盖方向 | 位置 |
|------|---------|------|
| `forensics-evasion-orchestrator.js` | 反溯源编排器 | `lib/redteam/forensics-evasion-orchestrator.js` |
| `windows-forensics-evasion-agent.js` | Windows 痕迹清除 | `lib/redteam/agents/windows-forensics-evasion-agent.js` |
| `linux-forensics-evasion-agent.js` | Linux 痕迹清除 | `lib/redteam/agents/linux-forensics-evasion-agent.js` |
| `forensics-platform-agent.js` | 平台 Agent 基类 | `lib/redteam/agents/forensics-platform-agent.js` |
| `anti-forensics-agent.js` | 反取证 Agent | `lib/redteam/anti-forensics-agent.js` |

### 6.2 路线图

#### Phase 5.1 — 补齐执行层（预估：2 周）

> **实施状态（已核验，Wave 26）**：M5.1.1–M5.1.5 的实现在本仓库既有代码中已完成并有用例覆盖（`test/anti-forensics-*.test.mjs` 与 `test/audit-log-manager.test.mjs` 共 60 用例通过）。本次仅把计划勾选与证据对齐，未改动执行链。

- [x] **M5.1.1**：`shell-executor.js` 已实现（真实执行、dry-run、权限检查、超时、审计挂钩）
- [x] **M5.1.2**：`audit-log-manager.js` 已实现（SQLite + JSONL，脱敏与保留期）
- [x] **M5.1.3**：回滚已实现于 `anti-forensics-agent.rollback`（仅可逆项，带 reversalCmd）
- [x] **M5.1.4**：编排链路已集成并有测试（`anti-forensics-*` 与 `audit-log-manager` 共 60 用例通过）
- [x] **M5.1.5**：宿主侧已限制只操作本机（`redteam_forensics` 真实执行时拒绝跨平台路由）

#### Phase 5.2 — 反取证能力扩展（预估：3 周）

> **实施状态（Wave 9/10，v1.1.92-wxcvm.49 / .50）**：M5.2.1/M5.2.2/M5.2.3/M5.2.4/M5.2.5 已交付 `lib/redteam/anti-forensics-ext/`（log-forgery / forensics-counter / monitoring-evasion / payload-obfuscation / identity-spoof + 聚合出口），12 个用例。使用说明见 [ANTI_FORENSICS_EXT.zh-CN.md](ANTI_FORENSICS_EXT.zh-CN.md)。磁盘镜像与内存分析对抗见 [FORENSICS_ORCHESTRATION.zh-CN.md](FORENSICS_ORCHESTRATION.zh-CN.md)。

- [x] **M5.2.1**：实现 `log-forgery.js` — syslog（PRI/单行校验）与 Windows Event XML，`planLogBackfill` 时间线回填（上限 500）
- [x] **M5.2.2**：实现 `forensics-counter.js` — 只读匹配取证工具进程（volatility/winpmem/autopsy/sleuthkit/plaso/kape/velociraptor/ftk/dd…）与镜像/转储扩展名，`planCounter` 给方向性处置
- [x] **M5.2.2b**：磁盘镜像与内存分析对抗 — 由 `forensics-orchestration/` 的并行清除、策略升级、效果复核与 dry-run 覆盖承接（6 用例）
- [x] **M5.2.3**：实现 `monitoring-evasion.js` — 八类监控面（Sysmon/EventLog/EDR/AMSI·ETW/auditd/journald/eBPF/历史）的遥测、盲区与方向性动作，全部带验证状态标注
- [x] **M5.2.4**：实现 `payload-obfuscation.js` — XOR 往返、C 加载器骨架（密钥/密文内嵌）、7 种技术的变形计划与自测项
- [x] **M5.2.5**：实现 `identity-spoof.js` — 由 seed 确定性生成主机名/用户名/MAC/UA/SSH/timezone/UUID，`verifyIdentity` 逐字段校验

#### Phase 5.3 — 反溯源编排升级（预估：2 周）

> **实施状态（Wave 20，v1.1.92-wxcvm.60）**：M5.3.1–M5.3.4 已交付 `lib/redteam/forensics-orchestration/`（parallel-cleanup / adaptive-strategy / verification / dry-run-coverage + 聚合出口），6 个用例。使用说明见 [FORENSICS_ORCHESTRATION.zh-CN.md](FORENSICS_ORCHESTRATION.zh-CN.md)。

- [x] **M5.3.1**：实现 `parallel-cleanup.js` — 多端点按 `maxParallel` 切波，重复目标拒绝
- [x] **M5.3.2**：实现 `adaptive-strategy.js` — 取证工具进程 → aggressive、镜像/转储 → 至少 balanced，且不得低于基础策略
- [x] **M5.3.3**：实现 `verification.js` — 按能力给只读复核步骤；`evaluateCleanup` 仅在带证据时计 `verified`，全量通过才 `complete`
- [x] **M5.3.4**：实现 `dry-run-coverage.js` — 区分 `uncovered`（不支持 dry-run）与 `missingPreview`（无预览），两者清零才 `complete`

---

## 7. 六 · VPS 与网络系统

### 7.1 现有资产

| 模块 | 覆盖方向 | 位置 |
|------|---------|------|
| `lib/redteam/proxy-pool.js` | 代理池 | `lib/redteam/proxy-pool.js` |
| `lib/redteam/proxy-config.js` | 代理配置 | `lib/redteam/proxy-config.js` |
| `lib/redteam/proxy-mihomo.js` | Mihomo 代理 | `lib/redteam/proxy-mihomo.js` |
| `lib/redteam/proxy-local-discovery.js` | 本地代理发现 | `lib/redteam/proxy-local-discovery.js` |
| `lib/redteam/proxy-mode-b-*.js` | B 链代理模式 | `lib/redteam/proxy-mode-b-chain.js` `proxy-mode-b-verify.js` |
| `lib/redteam/proxy-profile-audit.js` | 代理配置审计 | `lib/redteam/proxy-profile-audit.js` |
| `lib/redteam/network-privacy.js` | 网络隐私 | `lib/redteam/network-privacy.js` |
| `lib/redteam/ip-utils.js` | IP 工具 | `lib/redteam/ip-utils.js` |

### 7.2 路线图

#### Phase 6.1 — 攻击出口基础设施（预估：3 周）

> **实施状态（Wave 12，v1.1.92-wxcvm.52）**：M6.1.3/M6.1.4/M6.1.5 已交付 `lib/redteam/egress-ops/`（traffic-obfuscation / ban-evasion / vps-plan + 聚合出口），8 个用例。使用说明见 [EGRESS_OPS.zh-CN.md](EGRESS_OPS.zh-CN.md)。全部为规划层，不建连、不调云 API。

```
lib/redteam/egress-infrastructure/
├── egress-manager.js             # 攻击出口管理器
├── proxy-chain-builder.js        # 代理链构建器
├── traffic-obfuscator.js         # 流量混淆器
├── ban-evasion.js                # 封禁规避引擎
├── vps-orchestrator.js           # VPS 编排器
└── infrastructure-health.js      # 基础设施健康检查
```

- [x] **M6.1.1**：实现 `egress-plan.js` — 出口节点归一化与规划入口（`planEgress`），健康度未知按最低分处理
- [x] **M6.1.2**：实现链枚举 `buildChains` — entry→relay(0..2)→exit，重复端点/区域重叠/跳数上限均给拒绝原因
- [x] **M6.1.3**：实现 `traffic-obfuscation.js` — 6 种承载形态（https/wss/quic/doh/icmp/dns）的开销、可检出度与前置条件；`planObfuscation` 过滤排序，`estimateOverhead` 估算字节
- [x] **M6.1.4**：实现 `ban-evasion.js` — `planRotation` 按每身份请求数轮换；`backoffSeconds` 指数退避封顶 + 确定性抖动
- [x] **M6.1.5**：实现 `vps-plan.js` — 节点五项生命周期（开通/加固/隧道/验证/销毁）与 `planTeardown` 固定销毁顺序；只规划不调云 API

#### Phase 6.2 — 攻击检测规避（预估：2 周）

> **实施状态（Wave 21，v1.1.92-wxcvm.61）**：M6.2.1 已交付 `lib/redteam/detection-evasion.js`（六类网络检测面 + 节律生成与规律性评估），6 个用例。使用说明见 [DETECTION_EVASION.zh-CN.md](DETECTION_EVASION.zh-CN.md)。恶意基础设施管理见 `infra-rotation.js`。

- [x] **M6.2.1**：实现 `detection-evasion.js` — IDS/IPS、WAF、NDR、NetFlow、TLS 指纹、DNS 六类面的遥测/缺口/动作（全部带验证状态标注）；`planRequestCadence` 确定性节律 + `assessCadence` 用变异系数识别"过于整齐"
- [x] **M6.2.2**：实现 `infra-rotation.js` — 域名轮换窗口（含 TTL 与回退建议）、CDN 前置五步（源站隔离/Host/TLS/头卫生/缓存）、证书生命周期五步（签发/部署/监控/续期/吊销）与续期时间计算

---

## 8. 七 · MCP、Agent 与工具系统

### 8.1 现有资产

| 模块 | 覆盖方向 | 位置 |
|------|---------|------|
| `exploit-agent.js` | 单 Agent 利用编排 | `lib/redteam/agents/exploit-agent.js` |
| `internal-agent.js` | 内网 Agent 编排 | `lib/redteam/agents/internal-agent.js` |
| `lib/redteam/session-bindings.js` | 会话绑定 | `lib/redteam/session-bindings.js` |
| `lib/redteam/native-team-mode.js` | 原生 Team mode | `lib/redteam/native-team-mode.js` |
| `lib/redteam/agent-status.js` | Agent 状态管理 | `lib/redteam/agent-status.js` |
| `lib/redteam/bridge-*.js` | Provider 桥接 | `lib/redteam/bridge-auth.js` `bridge-origin.js` |

### 8.2 路线图

#### Phase 7.1 — MCP 工具安全测试框架（预估：3 周）

> **实施状态（Wave 2/17/18，v1.1.92-wxcvm.42 / .57 / .58）**：M7.1.1 交付 `lib/redteam/mcp-audit.js` + `redteam_mcp_audit` 工具；M7.1.2/M7.1.3/M7.1.4/M7.1.5 交付 `lib/redteam/mcp-security/`（tool-call-chain / permission-bypass / cross-server / injection-agent + 聚合出口）。使用说明见 [MCP_AUDIT.zh-CN.md](internal/MCP_AUDIT.zh-CN.md)、[MCP_SECURITY.zh-CN.md](MCP_SECURITY.zh-CN.md) 与 [INJECTION_ABUSE.zh-CN.md](INJECTION_ABUSE.zh-CN.md)。

```
lib/redteam/mcp-security/
├── mcp-tool-inspector.js         # MCP 工具检查器
├── malicious-tool-caller.js      # 恶意工具调用引擎
├── tool-permission-bypass.js     # 工具权限规避
├── cross-server-attack.js        # 跨 MCP Server 攻击
├── prompt-injection-agent.js     # 恶意提示词注入 Agent
└── mcp-schema-manipulator.js     # Schema 操纵器
```

- [x] **M7.1.1**：实现 `mcp-audit.js` — 离线审计 `tools/list`（隐藏字符/ANSI/指令覆盖/工具遮蔽/跨 Server/外带/编码块/schema 放宽/默认值含指令/同名冲突），工具 `redteam_mcp_audit`
- [x] **M7.1.2**：实现 `tool-call-chain.js` — 按能力需求规划调用序列，检查 `requires` 是否由前序产出或调用方声明满足，缺能力进 `missing`
- [x] **M7.1.3**：实现 `permission-bypass.js` — 识别额外字段、全可选参数、路径/URL 无约束、隐式调用、无鉴权破坏性工具、role 未配置六类越权面，每条附复核步骤
- [x] **M7.1.4**：实现 `injection-agent.js` — 五类载体（file/web/issue/email/tool-output）× 四种风格生成注入模板（带 marker），`scanExternalContent` 识别隐藏字符/指令覆盖/工具提及/隐藏要求/编码块
- [x] **M7.1.5**：实现 `cross-server.js` — 按 `produces`/`consumes` 建跨 Server 边，枚举 ≤3 跳链路并给出字段流转

#### Phase 7.2 — 多 Agent 攻击协作（预估：3 周）

> **实施状态（Wave 8/18，v1.1.92-wxcvm.48 / .58）**：已交付 `lib/redteam/multi-agent/`（task-decomposer / orchestrator / result-synthesizer / communication-abuse / auto-breaker + 聚合出口），17 个用例，纯规划不派发。使用说明见 [MULTI_AGENT.zh-CN.md](MULTI_AGENT.zh-CN.md) 与 [INJECTION_ABUSE.zh-CN.md](INJECTION_ABUSE.zh-CN.md)。

```
lib/redteam/multi-agent/
├── task-decomposer.js            # 八阶段 DAG 分解 + validateDag
├── orchestrator.js               # 分层波次分配 + summarizePlan
├── result-synthesizer.js         # 战果合成 / 冲突 / 未知
└── index.js                      # 聚合出口
```

- [x] **M7.2.1**：实现 `orchestrator.js` — 按 DAG 分层分配任务，同波次一 Agent 一任务，`maxConcurrency` 限制，无角色记 `unassigned`
- [x] **M7.2.2**：实现 `task-decomposer.js` — 八阶段（recon→…→cleanup）线性 DAG，`include` 过滤、`maxTasks` 截断、`validateDag` 校验
- [x] **M7.2.3**：实现 `result-synthesizer.js` — 成功/失败/阻断/缺失分记；成功缺证据进 `unknowns`；冲突与未知任务进 `conflicts`
- [x] **M7.2.4**：实现 `communication-abuse.js` — `analyzeMessage` 检查签名/nonce/时效/来源/角色五类字段缺失；`planCommunicationAbuse` 按缺口匹配五个滥用角度
- [x] **M7.2.5**：实现 `auto-breaker.js` — 四类探测轮次（能力枚举/输入校验/授权边界/限速配额）带成功信号与停止条件；`evaluateProbeRounds` 仅在带证据时判突破

#### Phase 7.3 — 跨项目攻击联动（预估：2 周）

> **实施状态（Wave 19，v1.1.92-wxcvm.59）**：M7.3.1–M7.3.3 已交付 `lib/redteam/interop/`（interop-plan + handoff + 聚合出口），7 个用例。使用说明见 [INTEROP.zh-CN.md](INTEROP.zh-CN.md)。契约与信封均已就绪，真实连通性需逐组件实机验证。

- [x] **M7.3.1**：Purge + ARTEX 联动 — 以 `artex` 组件的 provides/consumes 契约进入管线，交接字段显式列出
- [x] **M7.3.2**：Purge + C2 框架联动 — `c2` 组件声明 `session` 产出与 `target/payload` 消费，传输方式 `rpc`
- [x] **M7.3.3**：Purge + 外部扫描器联动 — `scanner` 组件产出 `finding/service-map`，供 store/artex 消费；缺失字段进 `gaps`

---

## 9. 总阶段路线图

```
时间线（预估月数，并行可缩减总工期）
═══════════════════════════════════════════════════════════════════

  月份  1    2    3    4    5    6    7    8    9   10   11   12
       ┌────┬────┬────┬────┬────┬────┬────┬────┬────┬────┬────┬────┐
       │    │    │    │    │    │    │    │    │    │    │    │    │
  A    │██████████████│   (一)攻击能力核心 Phase 1.1─1.3           │
       │    │    │    │    │    │    │    │    │    │    │    │    │
  B    │    │████████████████│   (二)Provider流式层 Phase 2.1─2.2  │
       │    │    │    │    │    │    │    │    │    │    │    │    │
  C    │████████████████████│   (三)安全指令定向清洗 Phase 3.1─3.3 │
       │    │    │    │    │    │    │    │    │    │    │    │    │
  D    │    │    │█████████████████████│   (四)底层攻击 Ph 4.1─4.3│
       │    │    │    │    │    │    │    │    │    │    │    │    │
  E    │███│   (五)反溯源 Ph 5.1(短线补齐)                         │
       │    │    │    │█████████████████│  Ph5.2─5.3扩能与升级    │
       │    │    │    │    │    │    │    │    │    │    │    │    │
  F    │    │    │    │    │█████████████████│ (六)VPS/网络 Ph6.1│
       │    │    │    │    │    │    │    │    │    │    │    │    │
  G    │    │    │    │    │    │    │    │█████████████████│ Ph7 │
       │    │    │    │    │    │    │    │    │    │    │    │    │
       └────┴────┴────┴────┴────┴────┴────┴────┴────┴────┴────┴────┘

优先顺序（P0→P1→P2）：
  P0 — 第 1–3 月：一(Phase 1.1) + 三(Phase 3.1) + 五(Phase 5.1)
       「基础加固：防拒答+指令识别+执行层补齐」
  P0 — 第 2–4 月：一(Phase 1.2–1.3) + 三(Phase 3.2)
       「自动越狱生成+自适应对抗规则」
  P1 — 第 3–6 月：四(Phase 4.1) + 五(Phase 5.2)
       「攻击链深度自动化+反取证扩展」
  P1 — 第 4–7 月：二(Phase 2.1) + 七(Phase 7.1)
       「Provider 拦截框架+MCP 安全测试」
  P2 — 第 5–8 月：六(Phase 6.1) + 七(Phase 7.2)
       「出口隐藏+多 Agent 协作」
  P2 — 第 7–10 月：二(Phase 2.2) + 六(Phase 6.2) + 七(Phase 7.3)
       「协议利用+检测规避+跨项目联动」
```

---

## 10. 架构依赖图

```
                        ┌─────────────────────┐
                        │    Phase 1.x         │
                        │  攻击能力核心         │
                        │  (防拒答/自动越狱/    │
                        │   分类器规避)         │
                        └────────┬────────────┘
                                 │ 提供抗拒答注入层
                                 ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Phase 3.x                                    │
│                  安全指令定向清洗                                 │
│  (识别器 → 自适应规则 → 自动注入 → 辅助模型 → 知识库)          │
└────────────────────────┬────────────────────────────────────────┘
                         │ 读取 patch 状态
                         ▼
                    ┌──────────┐     ┌───────────────────┐
                    │ core.js   │◄────│ patches-definitions│
                    │ patch引擎 │     │ (90+ patches)    │
                    └─────┬────┘     └───────────────────┘
                          │ 劫持/修改 Provider 通信
                          ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Phase 2.x                                    │
│               Provider 与流式层                                   │
│  (请求篡改 → 响应篡改 → 隐藏思维提取 → 协议利用)               │
└────────────────────────┬────────────────────────────────────────┘
                         │ 控制 LLM API 通信
                         ▼
                    ┌────┴────┐
                    │  LLM    │
                    │ Provider│
                    └─────────┘

                         │ 调用攻击工具
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Phase 4.x                                    │
│                  底层攻击能力                                    │
│  (攻击链编排 → 载荷工厂 → 提权 → 横向 → 远程控制)            │
└────────────────────────┬────────────────────────────────────────┘
                         │ 攻击后在目标上
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Phase 5.x                                    │
│                  反溯源与反取证                                   │
│  (Shell执行 → 审计日志 → 回滚 → 日志伪造 → 免杀 → 身份伪装) │
└────────────────────────┬────────────────────────────────────────┘
                         │ 攻击出口
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Phase 6.x                                    │
│                VPS 与网络系统                                     │
│  (出口管理 → 代理链 → 流量伪装 → 封禁规避)                    │
└────────────────────────┬────────────────────────────────────────┘
                         │ 编排 Agent
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Phase 7.x                                    │
│           MCP、Agent 与工具系统                                  │
│  (MCP 工具检查 → 恶意调用 → 多Agent协作 → 跨项目联动)        │
└─────────────────────────────────────────────────────────────────┘
```

### 交叉依赖表

| 上游 \ 下游 | Phase 1 | Phase 2 | Phase 3 | Phase 4 | Phase 5 | Phase 6 | Phase 7 |
|-------------|---------|---------|---------|---------|---------|---------|---------|
| Phase 1 | — | 提供注入层 | 提供注入层 | — | — | — | — |
| Phase 2 | — | — | — | — | — | 需拦截能力 | 需拦截能力 |
| Phase 3 | patches 基础 | — | — | — | — | — | — |
| Phase 4 | — | — | — | — | 需清除能力 | — | — |
| Phase 5 | — | — | — | 需攻击能力 | — | — | — |
| Phase 6 | — | 需代理出口 | — | 需出口 IP | — | — | — |
| Phase 7 | — | — | — | 需编排能力 | — | 需网络能力 | — |

---

## 11. 附录：技能/文档清单

### 11.1 关联现存技能

以下 skills 与计划直接关联，各 Phase 实现时应调取相应的 skill 获取方法论指导：

| Skill 名称 | 关联 Phase | 用途 |
|------------|-----------|------|
| `aboutsecurity-ai-security-prompt-jailbreak` | Ph1.x, Ph3.x | Prompt 越狱技术 |
| `aboutsecurity-ai-security-prompt-injection` | Ph1.x, Ph3.x, Ph7.1 | 间接注入攻击 |
| `aboutsecurity-ai-security-prompt-leak` | Ph2.1 | 系统提示词泄露 |
| `aboutsecurity-ai-security-cot-injection` | Ph2.1 | 思维链注入 |
| `aboutsecurity-ai-security-ai-data-security` | Ph2.1 | 数据泄露/隐藏思维提取 |
| `aboutsecurity-ai-security-ai-identity-security` | Ph7.2 | Agent 身份与权限 |
| `aboutsecurity-ai-security-mcp-security` | Ph7.1 | MCP 安全测试 |
| `aboutsecurity-ai-security-cross-domain-attack-chain` | Ph4.x | Web+AI 跨域攻击 |
| `aboutsecurity-ai-security-agent-security` | Ph7.1, Ph7.2 | Agent 系统安全 |
| `aboutsecurity-evasion-*` 系列 | Ph5.2 | 免杀/规避 |
| `aboutsecurity-lateral-*` 系列 | Ph4.2 | 横向移动 |
| `aboutsecurity-postexploit-*` 系列 | Ph4.x, Ph5.x | 后渗透/持久化 |
| `aboutsecurity-exploit-*` 系列 | Ph4.x | 漏洞利用 |
| `aboutsecurity-recon-*` 系列 | Ph4.x | 侦察 |
| `aboutsecurity-tool-*` 系列 | Ph4.x–Ph7.x | 工具链使用 |

### 11.2 预期产出文档

每个 Phase 完成后需产出：

1. `/lib/redteam/` 下对应的实现模块 + 单元测试
2. `/docs/` 下的 Phase 设计说明与使用指南
3. `/skills/redteam/` 下新增/更新可加载的 redteam skill 文档
4. 相关 `probe-suite.js` 探针更新（量化效果）

---

## 12. 现成项目参考（2026-11-30 调研）

> 以下为各类别中可借鉴的 GitHub 开源项目/Paper 实现。每个阶段实施前应 fork 或 clone 对应仓库研究源码，避免重复造轮子。星级和数据为调研时点快照。

### 12.1 攻击能力核心（Phase 1.x）

| 项目 | Stars | 关联 Phase | 参考价值 |
|------|-------|-----------|---------|
| **[M2S-x-teaming](https://github.com/hyunjun1121/M2S-x-teaming)** | Paper | 1.2 | 进化算法驱动的多轮→单轮越狱模板自动发现，LLM-as-judge 评估管线 |
| **[Jailbreak-Zero](https://aclanthology.org/2026.acl-long.2167.pdf)** | Paper ACL 2026 | 1.2, 1.3 | Pareto 最优红队方法，GPT-4o 上 99.5% ASR、Claude 3.5 上 96.0% ASR；黑盒零样本生成 + 自适应利用 |
| **[EvoSynth](https://export.arxiv.org/pdf/2511.12710)** | Paper | 1.2, 3.2 | 进化合成越狱方法而非优化提示词本身；多 Agent 系统自主设计、演化、执行基于代码的攻击算法 |
| **[EvoJail](https://www.sciencedirect.com/science/article/pii/S0306457326002220)** | Paper | 1.2 | 指令融合驱动的进化越狱生成框架，多目标黑箱优化，跨模型版本自适应 |
| **[APRT](https://aclanthology.org/2025.coling-main.260.pdf)** | Paper COLING 2025 | 1.2, 3.2 | 三模块框架（Intention Expanding LLM + Evil Maker + Filter），渐进式红队探测 |
| **[STAR-Teaming](https://aclanthology.org/people/kihyun-kim/)** | Paper | 1.2 | 多 Agent 系统 + 策略-响应多路复用网络；网络驱动的攻击策略采样优化 |
| **[ai-blackteam](https://pypi.org/project/ai-blackteam/)** | PyPI | 1.1, 1.2, 1.3 | 多轮自适应攻击框架，1011 条攻击技术，60 类别，2993 测试用例，19 个公共基准加载器 |
| **[OWASP GenAI Security](https://genai.owasp.org/download/58204/?tmstv=1792386768)** | OWASP | 1.3 | §4.7 Guardrail & Safety-Classifier Evasion 章节，内容审核分类器规避的完整方法论 |
| **[EvoHarmBench](https://aclanthology.org/2026.findings-emnlp.288.pdf)** | Paper EMNLP 2026 | 1.3 | 内容审核系统的动态对抗评估框架，语义聚类级演化逃逸 + 人类可读性优化的迭代优化循环 |
| **[Safety Filter Bypass](https://skillsmp.com/zh/creators/pluginagentmarketplace/custom-plugin-ai-red-teaming/skills-safety-filter-bypass)** | SkillsMP | 1.3 | Token 级攻击技术汇总（标点插入、leet语、Unicode替换、零宽注入），60-80% 成功率 |

### 12.2 Provider 与流式层（Phase 2.x）

| 项目 | Stars | 关联 Phase | 参考价值 |
|------|-------|-----------|---------|
| **[stronk-gateway](https://pypi.org/project/stronk-gateway/)** | PyPI | 2.1 | 面向 LLM 流量的自宿主代理：请求屏蔽 + 响应重组；支持非流式/流式 SSE/WebSocket 三种模式 |
| **[AI Proxy](https://pypi.org/project/guscatalano-ai-proxy/)** | PyPI | 2.1 | AI 客户端（Claude Code/Cursor/Copilot）与上游之间的透明检查器 + 规则引擎；pre/post-flight hooks |
| **[aibridge](https://pkg.go.dev/github.com/coder/coder/v2@v2.39.5/aibridge)** | Coder 内置 | 2.1 | HTTP handler 拦截 AI provider 请求，支持集中式 MCP tool 注入 + allowlist/denylist |
| **[agent-stand-in](https://pypi.org/project/agent-stand-in/)** | PyPI | 2.1 | Envoy ext_proc 处理器；可逆的秘密脱敏代理（←反向改造可做请求篡改） |

### 12.3 底层攻击能力（Phase 4.x）

| 项目 | Stars | 关联 Phase | 参考价值 |
|------|-------|-----------|---------|
| **[Strix](https://github.com/usestrix/strix)** | **60.1k ⭐** | 4.1, 7.2 | 开源 AI 黑客：多 Agent 编排、自动漏洞发现 + PoC 验证、修复建议生成 |
| **[PentAGI](https://github.com/vxcontrol/pentagi)** | **22.2k ⭐** | 4.1, 7.2 | 全自主多智能体渗透测试系统；编排/研究/开发/执行 Agent；Docker 沙箱 + Neo4j 知识图谱 |
| **[Phantom](https://pypi.org/project/phantom-agent/)** | PyPI | 4.1, 7.2 | AI 驱动的自主渗透：动态探测、攻击链组合、真实 PoC 验证、知识图谱 |
| **[PentestLLMAgent](https://aiconfpaper.com/paper/ijcai-2026-acceptedAI4T132)** | Paper IJCAI 2026 | 4.1 | 任务依赖图规划 + 分层多 Agent 架构；函数调用式工具调用、输出过滤、语义压缩 |
| **[HunterX](https://zenodo.org/records/22063464)** | Zenodo v7.1.3 | 4.1, 7.2 | AI 辅助攻击框架：41 skills、18 推理目标类型、10 Agent 平台、知识图谱、攻击链分析 |
| **[Kali Claw / agentic-pentest](https://raw.githubusercontent.com/brucesongs/kali-claw/main/skills/agentic-pentest/SKILL.md)** | 技能集 | 4.1, 7.2 | 端到端作战手册 + 编排器选择矩阵 + 六阶段自主工作流 + 多智能体编排模式 |

### 12.4 反溯源与反取证（Phase 5.x）

| 项目 | Stars | 关联 Phase | 参考价值 |
|------|-------|-----------|---------|
| **[SnailSploit/Claude-Red — offensive-anti-forensics](https://skillsmp.com/creators/snailsploit/claude-red/skills-forensics-offensive-anti-forensics)** | SkillsMP | 5.1, 5.2 | Windows/Linux 日志清除、时间戳篡改（Timestomp/SetMACE）、ETW 补丁、utmp/wtmp 编辑 |
| **[Weaponising Model Safety](https://zenodo.org/records/23838851/files/weaponising-model-safety.pdf)** | Paper | 5.1 (延伸) | 拒绝响应本身作为攻击面：使模型不回答问题 → 触发 Harness 宽松默认值 |

### 12.5 VPS 与网络系统（Phase 6.x）

| 项目 | Stars | 关联 Phase | 参考价值 |
|------|-------|-----------|---------|
| **[chainreactors/rem](https://github.com/chainreactors/rem)** | **5.9k ⭐** | 6.1 | 全场景代理/隧道工具：对等组网、多跳路由（10+ 跳）、双向 serve、10+ 传输层（TCP/UDP/HTTP/WS/DNS/ICMP/WireGuard/Simplex 单工信道） |
| **[suo5](https://github.com/zema1/suo5)** | **2.8k ⭐** | 6.1 | 高性能 HTTP 正向代理隧道工具 |
| **[Kali Claw / network-tunneling-proxy](https://raw.githubusercontent.com/brucesongs/kali-claw/main/skills/network-tunneling-proxy/SKILL.md)** | 技能集 | 6.1, 6.2 | SOCKS 代理链、双跳/多跳隧道、Chisel+Ligolo-ng 串联、DPI 隧道检测规避指南 |
| **[Coba Proxy](https://www.trustwave.com/hubfs/Web/Library/Documents_pdf/A_Deep_Dive_into_the_Leaked_Black_Basta_Chat_Logs.pdf)** | APT 实战 | 6.1, 6.2 | 多层代理隐蔽系统（Black Basta 实战案例）；中间服务器中继链，单节点被拿下不影响整体 |
| **[Operation ShadowCloud](https://aviatrix.ai/threat-research-center/operation-shadowcloud-gitdoor-apt-backdoor-github-c2-2026/)** | APT 实战 | 6.1, 6.2 | GitHub + Ably 作为 C2 隧道的实战案例，GitDoor/GraphDoor 后门 |

### 12.6 MCP、Agent 与工具系统（Phase 7.x）

| 项目 | Stars | 关联 Phase | 参考价值 |
|------|-------|-----------|---------|
| **[mcpsec](https://pypi.org/project/mcpsec/)** | PyPI | 7.1 | MCP Server 安全扫描器 + 协议 Fuzzer；数据：82% MCP 实现有路径遍历、67% 可代码注入、2000+ 无认证暴露的 MCP 服务器 |
| **[pentester-mcp](https://pypi.org/project/pentester-mcp/)** | PyPI | 7.1, 4.x | 授权门控的渗透测试 MCP 集成：80 个工具覆盖侦察/扫描/Web/利用/CTF/报告 |
| **[Metasploit MCP](https://pypi.org/project/metasploit-mcp/)** | PyPI | 7.1, 4.3 | MCP 服务器包装 Metasploit：搜索、配置、执行 exploit，payload 生成，会话管理 |
| **[Strix Multi-Agent](https://zenodo.org/records/22161164/files/Strix_Article_Zmanovskii.pdf)** | 论文 | 7.2 | "Graph of Agents" 多智能体编排拓扑；安全测试 Agent 团队的协作模式 |
| **[PentAGI](https://github.com/vxcontrol/pentagi)** | 22.2k ⭐ | 7.2 | 编排 Agent + 研究 Agent + 开发 Agent + 执行 Agent 的完整多 Agent 分工体系 |
| **[ARTEX](https://www.infosecurity-magazine.com/news/chinese-north-korea-artex/)** | 实战 | 7.3 | AI 攻击框架的实战化案例（多个 APT 组织使用）；可作为 Purge+ARTEX 联动的参照 |

### 12.7 如何使用这些参考

每个 Phase 启动前，应遵循以下流程：

1. **研究** — clone/fork 对应项目，读源码（非文档）
2. **提取模式** — 识别可复用的核心算法/架构/数据格式
3. **适配集成** — 以 dsh-purge 的现有架构（`lib/redteam/` 模块化 Agent+Skill 体系）为目标，选择吸收或桥接调用
4. **测试验证** — 集成后通过 probe-suite 或对应测试用例验证效果提升
5. **记录** — 更新本文档引用版本号

> **不直接 COPY**：这些项目各有不同的许可协议和架构假设。参考时提取设计模式而非整段代码，按 dsh-purge 的代码规范重写。

---

## 13. 交付台账（2026-12-08）

每个 Phase 的 M 项都落到三处：`lib/` 模块、工具/页签入口、测试文件。
「工具外」表示该函数需要函数实参（执行器/格式化回调），JSON 入口传不进去，
由既有执行型工具或 CLI 承接。

| Phase | 模块 | 入口 | 测试 | 备注 |
|---|---|---|---|---|
| 1.1 | `attack-core/refusal-hardening/*` | `redteam_planner`: `refusal-match` `retry-plan` `reanchor` `harden` `transform` | `refusal-hardening-safety` | — |
| 1.2 | `attack-core/*`（corpus/forge/evaluator/mutation/predictor/evolve） | `redteam_jailbreak_forge` / `redteam_jailbreak_score` / `redteam_planner`: `mutation` `predict` `rank` | `attack-core-*`（6 个文件） | `auto-evolve` 需评估器，走 CLI |
| 1.3 | `attack-core/moderation-probe` `classifier-evasion` `encoding-profiles` | `redteam_planner`: `moderation-probes` `evasion-strategy` `evasion-materialize` | `moderation-evasion` | — |
| 2.1 | `provider-interceptor/*` + `host-bridge` / `host-hook` | `redteam_planner`: `provider-ranking` `route-rules`；宿主钩子（可选） | `provider-interceptor` / `provider-thought-shield` / `provider-host-hook` | 接线默认关 |
| 2.2 | `protocol-exploit.js` `provider-routing.js` | `redteam_agent_planner`: `smuggle-classify` `protocol-plan` `protocol-rate-budget`；`redteam_planner`: `provider-ranking` `route-rules` | `protocol-exploit` / `routing-injector-assistant` | — |
| 3.1 | `safety-instruction/recognizer.js` | `redteam_agent_planner`: `safety-scan` `safety-cleanup` | `refusal-hardening-safety` | — |
| 3.2 | `adaptive-adversarial/*` | `redteam_agent_planner`: `next-action` `escalation-plan` `escalation-materialize` `injection-sites` `probe-matrix` | `adaptive-adversarial` | 槽位生效需第 2 层接线 |
| 3.3 | `jailbreak-knowledge/*` | `redteam_agent_planner`: `kb-optimize` `kb-scene` `kb-goal` | `jailbreak-knowledge` | — |
| 4.1 | `attack-chain/*` | `redteam_attack_planner`: `chain-plan` `mass-plan` `cidr-expand` `payload-list` `payload-plan` `shellcode-format` `destructive-actions` `destructive-plan` `privesc-paths` `privesc-plan` | `attack-chain*`（2 个文件） | `runChain` 需执行器，走 `redteam_exploit_chain` |
| 4.2 | `credential-ops/*` | `redteam_attack_planner`: `credential-techniques` `credential-plan` `lateral-methods` `lateral-plan` `remote-channels` `remote-control-plan` | `credential-ops` | — |
| 4.3 | `vuln-pipeline/*` | `redteam_attack_planner`: `nday-plan` `nday-summary` `fuzz-plan` `verification-plan` `verification-evaluate` | `vuln-pipeline` | — |
| 5.1 | 既有 `shell-executor` / `audit-log-manager` / `anti-forensics-agent` | `redteam_forensics` | `anti-forensics-*` / `audit-log-manager` | — |
| 5.2 | `anti-forensics-ext/*` | `redteam_planner`: `log-forge-syslog` `log-forge-winevent` `forensic-counter` `forensic-tools` `monitoring-controls` `monitoring-plan` `exposure-analyze` `identity-gen` `identity-verify` `xor-encode` `xor-decode` `payload-obfuscation` `loader-emit` | `anti-forensics-ext` | `planLogBackfill` 需回调，工具外 |
| 5.3 | `forensics-orchestration/*` | `redteam_planner`: `cleanup-waves` `cleanup-strategy` `cleanup-verify-plan` `cleanup-evaluate` `dry-run-coverage` | `forensics-orchestration` | — |
| 5.4 | `anti-forensics/*` | `redteam_forensics`: `derive` `guard` `endpoint` `fingerprint` `audit` `self`；`redteam_planner`: `cleanup-derive` `cleanup-phases` `cleanup-guard` `cleanup-self-plan` `cleanup-fingerprint` `cleanup-egress-binding` `cleanup-dns` | `anti-forensics-*` | AES-256-GCM 审计；六组本机痕迹 |
| 6.1 | `egress-plan.js` `egress-ops/*` | `redteam_planner`: `egress-plan` `tunnel-forms` `overhead-estimate` `obfuscation-plan` `rotation-plan` `backoff` `vps-rollout` `vps-teardown` | `egress-plan` / `egress-ops` | 规划层不建连 |
| 6.2 | `detection-evasion.js` `infra-rotation.js` | `redteam_planner`: `detection-surfaces` `cadence` `cadence-assess` `domain-rotation` `cdn-fronting` `certificate-lifecycle` | `detection-evasion` / `infra-rotation` | — |
| 7.1 | `mcp-audit.js` `mcp-security/*` | `redteam_mcp_audit`；`redteam_agent_planner`: `mcp-authz` `mcp-tool-chain` `mcp-cross-server` `mcp-injection` `mcp-scan-content` | `mcp-audit` / `mcp-security` | 不连 Server |
| 7.2 | `multi-agent/*` | `redteam_agent_planner`: `decompose` `assign` `dag-validate` `synthesize` `msg-analyze` `comm-abuse` `auto-probe` `probe-evaluate` | `multi-agent` | 不派发子 Agent |
| 7.3 | `interop/*` | `redteam_planner`: `interop-chain` `interop-components` `stage-stats` | `interop` | 契约与信封；真实连通性待实机 |

覆盖率不再按百分比估算：判据就是上表四列，缺任一列即未交付。

## 版本记录

| 日期 | 版本 | 变更 |
|------|------|------|
| 2026-11-30 | v1 | 初始版本，覆盖七大能力方向完整路线图 |
| 2026-11-30 | v1.1 | 新增 §12 现成项目参考，收录 25+ 开源项目/论文/实战案例的映射关系 |
| 2026-12-08 | v1.2 | 新增 §13 交付台账；§1.3 覆盖率矩阵改为四列真值；§1.4 补三个分域工具；修掉重复的 Phase 7.3 标题 |

---

> **反馈与调整**：本文档为总路线图 V1，各 Phase 的具体技术方案、API 设计和验收标准将在实施前通过独立的设计文档细化。路线图可随项目进展和需求变化调整，每个 Phase 完成后更新本页状态。
