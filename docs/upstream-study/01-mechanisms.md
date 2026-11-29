# 01 · 六份设计文档的机制卡

每张卡固定六段：解决什么问题 / 关键结论 / 可借 / 不借 / 对我们的落地动作 / 证据位置。
文档语言是他们的自评，凡涉及"我们能不能"的判断都是本仓库的判断，已用代码核对过。

---

## 卡 1 · `redteam-superagent-design.md`（36,910 B）

**解决什么问题**：他们的红队插件要不要"superagent 化"（对标 0.14.3 superagent 的持久任务编排）。

**关键结论**：两者的差别不是功能多少，是**状态机 vs 记账工具**。原文给了 8 个环节的差距表，4 项"结构性缺失"、4 项"半实现"：

| 环节 | superagent | 他们（以及我们） | 等级 |
| --- | --- | --- | --- |
| 注册 | Source 插件把外部事件变成 Trigger，Engine 唯一写入口 | 无 Source 概念，主会话直接 spawn，靠提示词 `redteamRole:` 认角色 | 结构性缺失 |
| 调度 | `Passes` 每 2 秒一拍 + `Effects` 队列 + worker slot | 主会话自己决定派谁，并发靠 `redteam_agent_slot` 的**建议性**闸门 | 结构性缺失 |
| 会话传递 | `AgentDelivery` 按 `messageId` 幂等投递，跨重启不重复 | 子会话一次性 spawn，结束后不续 | 结构性缺失 |
| 重派任务 | Ticket 持久实体，`retryTicket` 结束旧 Assignment 起新的 | 只能重新 spawn，上下文全丢 | 结构性缺失 |
| 确认状态 | `Ticket.attention` 结构化 + `ticketStage()` 6 行判定表 | `agent_report` 表 + 尾行文本解析 | 半实现 |
| 最终结论 | `report()` 的 `ready`/`dropped` 直接结束 Ticket | 没有"结束"这个动作 | 半实现 |
| 边界 | Mandate + Policy + 准入表 + 引擎级拒绝 | 只有两个入口查 CIDR | 半实现 |
| 结果验证 | 落库时校验引用（`askedBy` 必须是真人消息） | 有 `data_proof`，没有"报告说拿到 = 库里真有"的强制校验 | 半实现 |

**可借**：只有一条被标为"必须做"——**把"一个任务"变成持久实体**（Ticket），并用 `ticketStage()` 判定它卡在谁身上。

**不借**：完整状态机（Source / Passes / Effects / Engine）。原文明确"完全照搬是错的"，因为 superagent 解决的是无人值守长期接活，插件是一次有人盯着的演练。

**对我们的落地动作**：
1. 我们已有 `agent-work-items.js` / `reservations` / `attention`，**等价物部分存在**；缺的是 `ticketStage()` 那种"6 行判定表"式的确定性阶段函数（见 `10-module-diff.md` 的 ticket-stage 一节）。
2. 不做 Source/Engine。

**证据**：`docs/redteam-superagent-design.md` §1（一页结论表）、§2.3（"完全照搬是错的"）。

---

## 卡 2 · `redteam-superagent-dev.md`（36,910 B）

**解决什么问题**：superagent 化的开发规约与三个必做任务。

**关键结论**：三个任务按"改动小、收益大"排序，其中**任务 B 与我们直接相关**：

- **任务 A**：配额从"提示词纪律"变成"代码拒绝"（越界不是靠模型自觉）。
- **任务 B**：**插件产生的消息不得伪装成真人输入**。原文的验收方式是 grep：只允许 `continue-retry` 一处 followup，且必须带 `source.kind`；其余"0 命中"。
- **任务 C**：`agent_task`——让"一个任务"成为持久实体。

**可借**：任务 B 的验收范式。我们在上一轮亲眼见过反例：某插件把区域闸门的拦截写成一条 `assistant/message`，`source.provider/model` 写成 `deepseek/deepseek-chat`，而真实路由是 `wenwen2/deepseek-v4.1-flash`，日志里一条 `request/header` 都没有——**模型一次没被调用，那句"拒绝"是插件写的**。上游把这件事写成硬约束 + grep 断言，这个做法应该抄。

**不借**：他们的"两条安装路径（拷贝，不是软链）"是我们的宿主要求差异，无关。

**对我们的落地动作**：给本仓库加一条断言测试：全库检索 `append("assistant/message"` 与 `role: "user"` 的构造点，每个点必须带来源标记；伪造消息的文案里不允许出现模型身份字段。这条测试属于低成本高收益，列入 `90-decision-matrix.md` 的"必做"。

**证据**：`docs/redteam-superagent-dev.md` §0.1（硬约束）、§1–§3（任务 A/B/C 与验收）。

---

## 卡 3 · `redteam-superagent-cve-skills-plan.md`（34,135 B）

**解决什么问题**：知识库里的 CVE 怎么"永远最新"，以及从 superagent 借什么。

**关键结论**：
1. 借三样、拒两样。"必须做"的只有一样：**覆盖度 + 下一动作队列**（coverage 有未完成项 = `working`；`op=close` 报缺项 = `person/review`；`next_action` 返回空 = `idle`；`blocked` + 原因 = `dropped`）。原文说"不需要自己设计，表结构、8 个 store 方法、4 个工具、收口校验全写好了"。
2. "最新"要先定义清楚，靠三件事：**模板刷新**、**索引签名**（让缓存跟着内容走）、**公告层**（新增、可关）。
3. 离线/无网必须写明行为。

**可借**：索引签名（缓存键 = 内容哈希，不 = 时间戳）这个思路；以及"公告层可关"的默认值纪律。

**不借**：`icp-query`（他们主动弃用）。

**对我们的落地动作**：我们的 `lib/redteam/cve-knowledge.js` + `cve-catalog/*.json` 是静态清单，没有"内容哈希 → 缓存失效"这一层；`store-core.js` 里同名 `intelSync` 只是普通字段。上 cve.db 之前，先把签名机制补上，否则会退化成"每次全量重建"。

**证据**：`docs/redteam-superagent-cve-skills-plan.md` §1.2（借什么，三样）、§2.1–2.6（最新、模板刷新、索引签名、公告层、离线、验收）。

---

## 卡 4 · `redteam-port-plan-1-3-4-5-6.md`（39,508 B）

**解决什么问题**：把"上游能力搬进本插件"这件事本身写成可审核的方案。

**关键结论**：这篇的方法论比内容更值钱。它把"搬迁时不许踩坏的既有行为"列成 **A–F 保护清单**，每条都带：文件 / 函数（含行号）/ 插件行为 / **上游行为（明确标注"不要抄"）** / 验收方式。

| 项 | 保护点 | 上游的写法（不要抄） | 验收 |
| --- | --- | --- | --- |
| A | 并发预留：无 key 只放最早一条 | `reservations.delete(rootId)` 整表放光 | 预留 2 个名额，释放不带 key 只少 1 个 |
| B | `.env` 认 `export` 与行内 `#` | 正则不认 `export`、不剥注释 | `export KEY=xxx # 备注` 能读到 key，值不含 `#` 后内容 |
| C | IPv6 ×3 兜底：至少两个冒号 | `[0-9a-f]{0,4}:[0-9a-f:]+` 一个冒号就命中 | `dc01:389` 倍率 1，`[2001:db8::1]` 倍率 3 |
| D | 攻击链计分带 `enabledOnly` | `scoreChain` 没传 `enabledOnly` | 停用得分点后，面板/报告/链三处总分一致 |
| E | preflight 带 `fixes` / `registry_total` | — | 字段仍在，Windows 文案仍指「环境适配」页 |
| F | 角色稿 `sort=priority`、internal 自己做 | 上游 `vuln-scan` 无 `sort=priority` | 生成的 `agents/vuln-scan.md` 含 `sort=priority` |

**可借**：整张表的格式。我们这轮做"上游研究"，同样需要一份"H 清单"：本仓库里已被验证过、移植时不许回退的行为。

**不借**：具体条目（那是相对于 superagent 0.14.3 的，不是相对于 dsh-purge-safe 的）。但 A/B/C/D 四项**我们现在也仍然成立**，值得原样收进本仓库的保护清单。

**对我们的落地动作**：新建 `docs/upstream-study/95-protection-list.md`，把 A–F 中对本仓库仍然成立的条目登记为 H1–H4，并在后续每个移植包里要求"对照 H 清单自检"。

**证据**：`docs/redteam-port-plan-1-3-4-5-6.md` §2（A–F 清单）、§3 起（改动 6 等）。

---

## 卡 5 · `redteam-inconsistency-essence.md`（24,676 B）

**解决什么问题**：为什么"面板看起来对齐了"，行为还是不一致。

**关键结论**：**三层模型**——面板（无强制力）/ 闸门（平台代码，模型绕不过）/ 人设（模型遵守程度不稳）。"面板像 0.14.3，不代表指挥和执行角色按 0.14.3 的打法走。"

四条本质轴：
1. 职责边界靠什么执行：上游用预设把工具裁掉（硬），插件用提示词请角色别越界（软）。
2. 默认打法写了三份副本（源码默认稿 / 指挥人设 / 已有靶标 `agents/*.md`），查询能力还不配套。
3. 同一条事实怎么算怎么展示：凭据明文、IPv6 倍率、预留释放、`.env` 解析。
4. 包和宿主跟谁走：独立插件 vs 嵌在清洗面板。

**可借**：三层模型。它比"功能对照表"更能解释"为什么修了 UI 还是不一致"。第 2 条尤其刺人：**同一套默认打法存在三份副本**——我们本仓库同样有 `DEFAULT_PROMPTS`（`store-core.js` 内嵌）+ 角色稿 + 靶标目录下的 `agents/*.md`，同构问题。

**不借**：具体症状（是他们相对 superagent 的）。

**对我们的落地动作**：把"三份副本"列为一个待收敛项：`store-core.js` 的 `DEFAULT_PROMPTS` 与 `presets/redteam/agent.cordis.yml` 里的角色段、以及已生成靶标的 `agents/*.md`，谁是真源要定下来。

**证据**：`docs/redteam-inconsistency-essence.md` §0（三层 + 四轴）、§1（硬隔离 vs 软隔离，含 `PROFILE_EXCLUDES` 表）。

---

## 卡 6 · `redteam-offline-adapt.md`（8,008 B）

**解决什么问题**：内网机（不连外网、不拉上游仓库）怎么装红队移植包。

**关键结论**：9 节流程——确认包齐 → 带什么 → 前置 → 本地 tgz 安装 → 装完该看到什么 → 离线自检 → 不要动的位置 → 包内代码落点 → 常见卡住。

**可借**：`4. 装完界面上该看到什么` 这一节。它是**可观测的验收清单**（不是"应该能跑"），移植后照着看界面就能判断成没成。我们目前的移植验收全是测试，缺这一层人眼验收。

**不借**：具体路径与 tgz 流程。

**对我们的落地动作**：任何新模块落地时补一条"界面上该看到什么"。

**证据**：`docs/redteam-offline-adapt.md` §0–§9。

---

## 汇总：六张卡的落地优先级

| 顺序 | 动作 | 来源卡 | 成本 |
| --- | --- | --- | --- |
| 1 | 伪造消息断言测试（禁插件冒充模型身份） | 卡 2 | S |
| 2 | 保护清单 H1–H4（A/B/C/D 四项） | 卡 4 | S |
| 3 | preset 元数据护栏（本轮已落地） | `00-inventory` §二 | S |
| 4 | `ticketStage()` 确定性阶段函数 | 卡 1 | M |
| 5 | 索引签名（内容哈希驱动缓存） | 卡 3 | M |
| 6 | 三份默认打法的真源收敛 | 卡 5 | L |
