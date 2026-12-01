# Issue #712 修复记录 · 底层实现与结果可信度

> 版本：`v1.1.92-wxcvm.67` · 对应 GitHub Issue [#712](https://github.com/wxcvm/dsh-purge/issues/712)

## 修复原则

1. **失败不洗白**：`false` 不能因为 `|| true` 变成成功。
2. **计划不算战果**：`status: planned` / `dryRun: true` / `status: simulated` 不计入完成数。
3. **未执行 ≠ 0**：缺省计数返回 `null`，不伪装成零成果。
4. **总体状态不掩盖阶段失败**：成功结果附带 `partial` 与分项统计。
5. **哈希不背书来源**：证据台账显式标注 `provenance.trust = 'unverified'`。

## 逐条状态

| 编号 | 问题 | 处理 | 落点 |
|---|---|---|---|
| 01 | C2 成功判定恒为真 | `result.success === true`，pid 不再用 `||` 兜底 | [c2-manager.js](../lib/redteam/c2-manager.js) |
| 02 | 阶段总数当完成数（ExploitAgent） | `generateReport` 只统计真实 `success`，新增 `stages_total/simulated/failed` | [exploit-agent.js](../lib/redteam/agents/exploit-agent.js) |
| 03 | null 被转成 0 | `countOrNull`：未执行返回 `null` | [tools.js](../lib/redteam/tools.js) · [result-credibility.js](../lib/redteam/result-credibility.js) |
| 04 | 阶段总数当完成数（InternalAgent 工具） | 工具层改用 `summarizeStageChain().realCompleted` | [tools.js](../lib/redteam/tools.js) |
| 05 | 空记录计入成果 | 空值/未知类型直接拒绝；`INSERT OR IGNORE` 无变更时返回 `duplicate` | [exploit-executor.js](../lib/redteam/exploit-executor.js) |
| 06 | 总体成功掩盖阶段失败 | 成功结果新增 `partial` 与 `stage_stats`；工具输出同步 | exploit/internal agent · tools.js |
| 07 | 模拟与真实区分不足 | 计划/模拟统一计入 `stages_simulated`，不进入完成数；干运行仍为 `planned: true` | result-credibility.js |
| 08 | 哈希不能证明来源 | 证据读取新增 `provenance`：声明来源、记录者、authority、`trust: 'unverified'`、说明 | [evidence-ledger.mjs](../lib/redteam/evidence-ledger.mjs) |
| 09 | 独立执行引擎缺验收 | 代码与契约测试在库内；真实执行验收记录为实机项 | 见下节 |
| 10 | Metasploit 依赖模拟后端 | 保留模拟测试；RPC 真实后端未在本会话验收 | 见下节 |
| 11 | 会话状态一致性 | SessionTransport 契约测试存在；真实状态未验收 | 见下节 |
| 12 | 内网引擎依赖外部后端 | 无后端即 `unsupported`/失败（设计如此，不伪造） | internal-agent |
| 13 | 多 Agent 端到端 | 分解/分配/合成/通信/探测均有单测；端到端未跑 | multi-agent |
| 14 | C2 模拟/占位 | Sliver/CobaltStrike 桥保持占位；真实连接才返回会话 | c2-manager |
| 15 | 证据可信度与来源 | 已改为分别呈现（provenance vs 哈希） | evidence-ledger |
| 16 | 分享报告脱敏是尽力而为 | 文档层明确"尽力脱敏，非匿名化"；不改实现声明 | report-shareable |
| 17 | 原始报告凭据泄露风险 | 分享/原始路径分离保持不变；风险记录在文档 | report-export |
| 18 | 测试仅验证接口/模拟 | 新增用例区分"契约测试"与"真实执行"；见测试清单 | test/ |
| 19 | CI 验收证据 | 本轮提交后由 CI 生成；发布需另立 release 分支 | — |
| 20 | 成熟度对应 | 实现 / 模拟测试 / 实机验收三列分开记录 | 本文档 |

## 新增测试

`test/result-credibility.test.mjs`（6 例）：

1. `summarizeStageChain` 七类条目分类；
2. `countOrNull` 不把未执行伪装成 0；
3. C2 `injectShellcode` 失败保持失败；
4. `generateReport` 只数真实成功；
5. `trackGainedAccess` 拒绝空值/未知类型/重复；
6. 证据台账 `provenance.trust = 'unverified'`。

并更新 `test/exploit-agent.test.mjs`：原断言"链长度 = 完成数"改为"真实成功数"，另加计划条目计数为 0 的用例。

## 未解决项（实机验收，非代码）

- 真实 Metasploit RPC 后端、C2 桥、SSH/WinRM 会话的实机一致性；
- 多 Agent 端到端运行；
- 分享报告在真实数据上的脱敏效果；
- CI 完整验收记录（本轮推送后产生）。

这些项在文档与返回字段中均标注为"未验证"，不以单测结果替代。
