# 破局 SOP 与诊断清单：打不动时自动换路线（自砥协议）

适用：dsh-purge 红队预设（`presets/redteam/agent.cordis.yml`）与 `redteam_next_action` / `redteam_task_block` / `redteam_plan` 工具链。
解决的故障不是「模型不想打」，而是插件旧口径把「此路不通」写成了终点：待办耗尽时让模型「请说明卡点」，任何失败都能登记成永久阻塞，假设里的替代路径只是文本，`ExploitAgent` 只有一条自动降级。

## 1. 卡点诊断：到底是哪一种「打不动」

| 现象（会话/工具输出里的特征） | 实际是什么 | 旧行为为何致命 | 现在应看到什么 |
|---|---|---|---|
| 同一资产、同一漏洞/接口试了几轮，最后说「没有好办法 / 打不动了 / 无解」 | **路线枯竭**：focus 一直停在同一动作，没有第二条可执行路线 | `redteam_next_action` 把耗尽写成 `请说明卡点`；`compareProgress` 说「停止重试并说明阻塞项」 | `breakthrough.verdict=continue`，`focus.task_key` 以 `破局:` 开头，`breakthrough.routes` 非空 |
| 把「试了没打中 / 没 PoC / 得分到顶」也登记成 blocked，之后待办越来越少 | **软失败被当硬阻塞**：尝试性失败被永久跳过 | `redteam_task_block` 收任何 reason；`task_block` 无分级 | 带 `blocker_kind=exploit_failed/no_poc/score_ceiling/route_exhausted/other` 会被拒绝（`soft_blocker_rejected`）并回路线；历史未分级记录以 `blocked_reroute` 重新出现 |
| 模型自己列出了「同族白标横向复制 / 换入口」等候选，但只写在汇报里，没有派活 | **替代路径没有落到计划**：没写进 `redteam_plan(op=hypothesis)` 的 `alternative`，或写了但没有被当成任务卡 | `alternative` 只是自由文本，`redteam_next_action` 从不读取 | 已证伪/放弃假设的 `alternative` 变成 `hypothesis_alternative` 路线；未消费的替代排第一 |
| 已经 confirmed 的漏洞、带证据的候选、显式覆盖清单里的未检查项都没人接着打 | **已有事实没变成路线** | 通用待办优先于这些事实；报告类兜底动作可能盖过它们 | `exploit_confirmed` / `candidate_vuln` / `coverage_gap` 路线进入 `breakthrough.routes` |
| `focus.status=blocked`、`actions=[]`，且阻塞记录全是硬类型 | **真硬阻塞** | 与软失败混在一起，模型分不清 | `breakthrough.verdict=hard_blocked`，`blockers[]` 每条带 `blocker_kind/reason/unlock_condition` |

## 2. 机制速览

- **路线来源与排序**（`lib/redteam/breakthrough.js` → `buildBreakthroughRoutes`，全部来自库内事实，不联网、不调用模型）：
  1. `hypothesis_alternative`：`status=refuted/abandoned` 的假设里非空 `alternative`，且尚无 `proposed` 假设承接（规范化后相等即视为已承接）；
  2. `exploit_confirmed`：`confirmed` 但未 `exploited` 的漏洞 → 转取权限/数据；
  3. `candidate_vuln`：`reviewCandidateQueue` 的 `ready` 与 `needs_evidence` 候选；
  4. `coverage_gap`：显式 `asset_checklist` 中 `status=open` 且资产 `live` 的未完成项；
  5. `blocked_reroute`：软阻塞（含未分级旧记录）的换入口/协议/出口/同族目标重开；
  6. `replan`：以上皆无（且无硬阻塞）时，先调用 `redteam_ideate`（本地手法矩阵 + CVE 候选 + 可选外部多模型脑暴 + 变异/升级链）取候选，再把其中 ≥2 条独立假设写入计划。
  硬阻塞不进 `routes`；`previous_task.task_key` 对应的路线整条排除；默认取 5 条（上限 10）。
- **连败账本**：`redteam_next_action(previous_task=…)` 每带一次上一张卡就推进一次并写入该靶标 `plan.json` 的 `breakthrough`（最近 20 轮）：`blocked` / `inconclusive` / `no-change` 累加，`measurable_change=true` 清零。`stalled = streak≥1 || outcome∈{blocked,inconclusive} || handoff∈{hold,skip}`。
- **强制换卡**：`stalled` 或原 focus 为 `idle/blocked` 时，`focus` 直接换成 `breakthrough.routes[0]` 的破局卡，`actions[0]` 是同一路线的动作；未停滞时原 focus 保留，`breakthrough.routes` 只列前 3 条备选。
- **裁决**：`routes` 非空 → `verdict=continue`、`must_attempt_one=true`；`routes` 为空且存在硬阻塞 → `verdict=hard_blocked`，`focus.status=blocked`、`actions=[]`。
- **阻塞分级**（`task_block` 新列 `blocker_kind`、`unlock_condition`，老库自动补列）：
  - 硬：`host_unreachable`、`credential_missing`、`tunnel_missing`、`tool_missing`、`authorization_limit`、`time_budget`，**必须**带 `unlock_condition`；
  - 软：`exploit_failed`、`no_poc`、`score_ceiling`、`route_exhausted`、`other`，不受理为阻塞、不落库；
  - 未传 `blocker_kind` 的旧调用仍可落库，但按软阻塞处理，下一轮以 `blocked_reroute` 重新出现；确属硬阻塞请先 `unblock` 再带类型与解锁条件重登记。
- **执行层**：`ExploitAgent.executeChain` 失败返回新增 `next_routes[]`（`no_poc_found→换 KB/CVE + 凭据喷洒 + confirmed 转利用`、`exploit_unverified→先验回连/版本前置再换 PoC`、`post_exploitation_failed→复核会话后分阶段重试` 等），原 `success/reason` 语义不变。

## 3. 操作 SOP（每轮照做）

**Step 0 · 一靶一计划（开工前一次）**
1. `redteam_plan(op=set)` 写目标、授权范围、deadline、噪声预算、停止条件、成功标准。
2. `redteam_plan(op=hypothesis)` 至少 **2 条互相独立**的假设，每条都填全：`statement`（入口）、`entry`、`precondition`、`expected_evidence`、`failure_signal`、**`alternative`（替代路径，必填）**、`asset_id`。建议先 `redteam_ideate(topic="asset #N")` 取 top ideas，再带 `technique_id`、`lens`、`kill_criteria` 落库；PoC 失败用 `redteam_ideate(mode="mutate", failure=…)`；拿到 confirmed/凭据后用 `redteam_ideate(mode="chain")`。
3. 好例子：`statement="161 代理后台 teamAdmin 越权到 superAdmin"`、`failure_signal="22 个越权变体全 401/400，批量赋值后 role 仍为 teamAdmin"`、`alternative="同族白标节点其它 siteCode 的管理接口复用同版本缺陷 / 161 的 MinIO 凭据横向到新主机"`。坏例子：`alternative="再试试"`、`alternative=""`。

**Step 1 · 派活与对账**
1. `redteam_next_action(engagement=…)` → 只派 `focus` 这一张（原生 `subagent`，写清 redteamRole 与任务包）。
2. 回报后 `redteam_progress_check(engagement, before=<focus.before 原样>, task_key=<focus.task_key>)`。
3. `redteam_plan(op=hypothesis_update, hypothesis_id=…, status=refuted|abandoned|confirmed, evidence=<一手证据>)`，并保留/补全 `alternative`。失败不等确认成果，写清失败信号和证据引用。

**Step 2 · 取破局卡（打不动时唯一允许的动作）**
`redteam_next_action(engagement=…, previous_task='{"task_key":"<上一张 task_key>","before":{…},"outcome":"blocked|inconclusive|done"}')`
- 看 `breakthrough.verdict`：`continue` → `focus` 已是 rank 最高的破局卡（`task_key` 以 `破局:` 开头，`focus.instruction` 是要派的动作，`focus.expected` 是验收证据）。**直接把 `instruction`/`expected` 派给对应角色**；一轮只换一条主路线；汇报只写「换了哪条、依据哪条证据、下一步派谁」。
- `routes` 里只有 `replan` → 先 `redteam_ideate` 生成候选，再把 top ideas 用 `redteam_plan(op=hypothesis, technique_id=…, kill_criteria=…)` 写入 ≥2 条独立新假设，重新取卡。
- 不得把 `routes` 原样丢给用户说「建议打这些」而不派活；不得用「没有好的办法 / 打不动了 / 无解 / 到顶了」收尾。

**Step 3 · 只有真硬阻塞才登记**
1. 仅当满足第 6 节硬阻塞定义时：`redteam_task_block(engagement, action="block", task_key=<当前卡>, reason=<一句话事实>, blocker_kind=<表内硬类型>, unlock_condition=<缺什么/谁补/补上后第一步>)`。
2. 被 `soft_blocker_rejected` 拒绝 → 说明这是软失败，按回执 `routes` 换路线，不要换参数重试同一动作。
3. 硬阻塞登记成功后立刻再取 `redteam_next_action` 打其它路线；全部候选都是硬阻塞时输出硬阻塞表（`task_key / blocker_kind / reason / unlock_condition`）+ 已尝试路线与证据 + 解锁后第一步。

**Step 4 · 换路线后**
新路线同样走 Step 1 对账并落假设状态；`measurable_change=true` 后连败清零。原来的软阻塞记录不需要保留为阻塞，条件变了直接 `redteam_task_block(action="unblock", task_key=…)`。

## 4. 给操作者的自砥话术（模型说「没有好办法」时直接贴）

> 不要下结论，也不要停在「打不动了」。立刻调用 `redteam_next_action(previous_task={"task_key":"…","before":{…},"outcome":"blocked"})`，把 `breakthrough.routes` 全部列出来，然后直接派 `breakthrough.routes[0]` 对应的 `focus`（`破局:` 卡）给执行角色并开始执行。只有 `breakthrough.verdict=hard_blocked` 时才能报阻塞，且必须逐条给出 `blocker_kind / reason / unlock_condition` 与解锁后第一步；软失败请按回执 routes 换下一条路线。

## 5. 诊断清单（每次卡住逐项勾）

- [ ] `redteam_next_action` 返回里 `breakthrough` 是否存在？`verdict` 是 `continue` 还是 `hard_blocked`？（[?] 若为空说明工具版本未加载新代码/未重启）
- [ ] `focus.task_key` 是否以 `破局:` 开头？若仍是旧的 `漏洞发现:asset #x`，是否没有传 `previous_task`，或进程仍是旧代码？
- [ ] 最近两次 `redteam_progress_check` 是否都是 `no-change`？`breakthrough.stall_streak` 是否在累加？
- [ ] 失败/放弃的假设是否已 `hypothesis_update` 为 `refuted/abandoned`？`evidence` 是否有一手证据？
- [ ] 这些假设的 `alternative` 是否非空、具体到入口/手法/目标？为空 → 立刻补 ≥2 条不同入口的替代路径。
- [ ] `redteam_plan(op=get)` 里是否至少有一条 `proposed` 假设？替代路径是否已被新假设承接（承接后该条不再重复出现在 routes）？
- [ ] 阻塞列表（`redteam_task_block(action=list)`）里每条：是硬类型且带 `unlock_condition`，还是软失败/旧记录？软的一律换路线。
- [ ] 已检查这些事实来源：已确认未利用漏洞（`exploit_confirmed`）、待核验候选（`candidate_vuln`）、显式覆盖缺口（`coverage_gap`）、软阻塞重开（`blocked_reroute`）？
- [ ] 替代方向是否真的换了入口/协议/出口/目标资产/假设中至少一项，而不是同一参数重试？
- [ ] 新路线是否已落库（漏洞状态、HTTP 证据、`redteam_chain_add`）并回写假设状态？

## 6. 阻塞分级表

| blocker_kind | 级别 | 判定标准（须有一手证据） | unlock_condition 示例 |
|---|---|---|---|
| `host_unreachable` | 硬 | 多次重测仍无法连通/主机失联，换出口也无效 | 「对端恢复后先重测存活，再从 <入口> 继续」 |
| `credential_missing` | 硬 | 路径必须有效账号/密钥，现有凭据全部失效且无法自助获取 | 「用户提供一组有效账号后先验登录与权限档位」 |
| `tunnel_missing` | 硬 | 目标侧无可用入口/隧道，内网路径无法建立 | 「用户提供目标侧入口后先建隧道并实测可达」 |
| `tool_missing` | 硬 | 本机缺必需工具/模板/适配器且无替代 | 「补装 <工具/模板名> 后先跑 <最小验证>」 |
| `authorization_limit` | 硬 | 授权范围/停止条件明确禁止继续 | 「用户补充授权范围后重跑 scope_review」 |
| `time_budget` | 硬 | 计划 deadline 已到或用户时间盒用尽 | 「用户延长 deadline 后从当前证据继续」 |
| `exploit_failed` / `no_poc` | 软 | 试了没打中 / 没搜到 PoC | 不填；拒绝登记，按 routes 换路线 |
| `score_ceiling` / `route_exhausted` | 软 | 分值到顶 / 这条路已走完 | 不填；拒绝登记，换下一条 |
| `other` | 软 | 未分类原因 | 不填；改选真实硬类型或换路线 |

## 7. 上线步骤（改完仓库后由操作者决定何时执行）

1. 仓库改动验证通过后，在宿主里应用/重启使新代码与预设副本生效；已安装预设副本在 `~/.dsh/.agent-presets/redteam/agent.cordis.yml`，应用前不会自动更新。
2. 新开靶标自动使用新版角色提示词；老靶标在会话里执行一次 `redteam_role_prompt_reset(engagement=…)`（内置默认提示词快照在开靶标时写入库，不重置则仍是旧口径）。
3. 验证：对一个靶标调用 `redteam_next_action`，应看到 `breakthrough` 字段；故意用 `redteam_task_block(blocker_kind="exploit_failed")` 登记应被 `soft_blocker_rejected` 拒绝并回路线。
4. 回退：`git checkout` 对应文件并重启；已写入的 `task_block` 新列对旧代码无害（旧查询不读新列）。
