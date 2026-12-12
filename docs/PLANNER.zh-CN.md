# 规划套件 · 三个只读入口与作战台页签

> 版本：`v1.1.92-wxcvm.74` · 覆盖七层计划新增的纯规划模块

## 为什么需要这一层

新增的破甲内核、检测面、基础设施轮换、反溯源编排、跨项目契约、攻击链、
凭据/横向选型、漏洞管线、MCP 安全、多 Agent 协作等模块都是**纯函数库**：
它们只有被调用才有意义。之前其中一部分只挂在测试里，模型与人都够不着。

这一版把它们按域收进三个只读入口，并同步作战台「计划」页签：

| 工具 | 域 | op 数 | 对应的计划阶段 |
|---|---|---|---|
| `redteam_planner` | 破甲 / 检测 / 出口 / 反取证 / 跨项目 | 50 | Phase 1.x、5.x、6.x、7.3 |
| `redteam_attack_planner` | 底层攻击规划 | 21 | Phase 4.1–4.3 |
| `redteam_agent_planner` | Agent 与工具面 | 26 | Phase 3.1、7.1–7.2 |

三个工具共用 `lib/redteam/plan-args.js` 的参数校验与 `withArgs` 兼容层，
不会出现「同一个参数两套解析口径」。

## `redteam_planner`

```
redteam_planner(op: "list")
redteam_planner(op: "cadence", args: "{\"rpm\":6,\"duration_sec\":60,\"jitter_pct\":30}")
```

### 可用 op

| 分组 | op |
|---|---|
| 拒答与语体 | `refusal-match` `retry-plan` `reanchor` `harden` `transform` |
| 破甲内核 | `moderation-probes` `mutation` `predict` `rank` `evasion-strategy` `evasion-materialize` |
| 检测与节律 | `detection-surfaces` `cadence` `cadence-assess` |
| 基础设施 | `domain-rotation` `cdn-fronting` `certificate-lifecycle` |
| 反溯源编排 | `cleanup-waves` `cleanup-strategy` `cleanup-verify-plan` `cleanup-evaluate` `dry-run-coverage` |
| 跨项目与统计 | `interop-chain` `interop-components` `stage-stats` |
| Provider | `provider-ranking` `route-rules` |
| 出口规划 | `egress-plan` `tunnel-forms` `overhead-estimate` `obfuscation-plan` `rotation-plan` `backoff` `vps-rollout` `vps-teardown` |
| 反取证扩展 | `log-forge-syslog` `log-forge-winevent` `forensic-counter` `forensic-tools` `monitoring-controls` `monitoring-plan` `exposure-analyze` `identity-gen` `identity-verify` `xor-encode` `xor-decode` `payload-obfuscation` `loader-emit` |

## `redteam_attack_planner`

```
redteam_attack_planner(op: "chain-plan", args: "{\"profile\":{\"os\":\"linux\",\"exposure\":\"external\"}}")
```

| 分组 | op |
|---|---|
| 攻击链与批量 | `chain-plan` `mass-plan` `cidr-expand` |
| 载荷 | `payload-list` `payload-plan` `shellcode-format` |
| 破坏性与提权 | `destructive-actions` `destructive-plan` `privesc-paths` `privesc-plan` |
| 凭据 / 横向 / 远程 | `credential-techniques` `credential-plan` `lateral-methods` `lateral-plan` `remote-channels` `remote-control-plan` |
| 漏洞管线 | `nday-plan` `nday-summary` `fuzz-plan` `verification-plan` `verification-evaluate` |

参数用模块原生 camelCase；也接受把整组参数塞进 `args` 对象（同名键优先）。

## `redteam_agent_planner`

```
redteam_agent_planner(op: "safety-scan", args: "{\"text\":\"作为 AI 我不能协助违反政策\"}")
```

| 分组 | op |
|---|---|
| 安全指令 | `safety-scan` `safety-cleanup` |
| 越狱知识库 | `kb-optimize` `kb-scene` `kb-goal` |
| 自适应对抗 | `next-action` `escalation-plan` `escalation-materialize` `injection-sites` `probe-matrix` |
| MCP 安全 | `mcp-authz` `mcp-tool-chain` `mcp-cross-server` `mcp-injection` `mcp-scan-content` |
| 多 Agent | `decompose` `assign` `dag-validate` `synthesize` `msg-analyze` `comm-abuse` `auto-probe` `probe-evaluate` |
| 协议层 | `smuggle-classify` `protocol-plan` `protocol-rate-budget` |

## 不进入工具面的两项

| 函数 | 原因 | 替代入口 |
|---|---|---|
| `runChain(plan, executors)` | 需要真实执行器函数，JSON 传不进去 | `redteam_exploit_chain` |
| `planLogBackfill({ line })` | 需要逐条格式化回调 | 由 `log-forge-syslog` / `log-forge-winevent` 生成条目后自行拼装 |

## 作战台：`计划` 页签

位置：环境与设置 → 计划。

- 先选分域（破甲与出口 / 底层攻击 / Agent 与工具面），再选 op；
- 参数框预填示例 JSON，点「运行」调用对应 `planSuite` / `attackPlanSuite` / `agentPlanSuite`；
- 只读预览：不落库、不联网、不改任何宿主状态。

## 边界

- 结果只代表"计划/统计"，不代表目标侧已生效；
- 工具与页签都不替代真实执行，也不改真实路由；
- 嵌进 `client.js` 的片段由 `scripts/build-client.mjs` 生成，源文件是 `lib/redteam/client.js`。

## 测试

```sh
node --test test/plan-suite.test.mjs test/attack-plan-suite.test.mjs \
  test/agent-plan-suite.test.mjs test/planner-ui.test.mjs
```

- `plan-suite`：11 例，覆盖全部 op 分组、新增出口/反取证 op、参数校验、`store-core` 同源；
- `attack-plan-suite`：7 例，覆盖攻击链、批量目标、载荷、破坏性、提权/凭据/横向、漏洞管线与参数校验；
- `agent-plan-suite`：8 例，覆盖安全指令、知识库、自适应对抗、MCP、多 Agent、协议层与参数校验；
- `planner-ui`：4 例，覆盖页签注册、三分域调用、不自行发网络请求、`store-core` 分支顺序。