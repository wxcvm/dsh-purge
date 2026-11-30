# 多 Agent 攻击协作 · 分解、分配与合成

> 版本：`v1.1.92-wxcvm.48` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 7.2 / M7.2.1–M7.2.3

## 这是什么

把一条作战目标变成可检查的计划与可核对的结果：

```
目标 ──► decomposeObjective ──► 八阶段 DAG
                                   │
                                   ▼
                            planAssignments ──► 分层波次 + 分配
                                   │
                              （Agent 实际执行）
                                   ▼
                            synthesizeResults ──► 链 / 冲突 / 未知
```

纯规划与合成：不启动 Agent、不派发消息、不写库、不补造结果。

## 分解

```js
import { decomposeObjective, validateDag } from './lib/redteam/multi-agent/index.js'

const plan = decomposeObjective({ objective: '打穿 [TARGET_IP]', target: '10.0.0.5' })
// tasks: t1..t8，role 依次 recon scan assess exploit privesc lateral exfil cleanup
// 每个任务带 outputs 与 evidence 字段要求；dag.levels 逐层、dag.edges 前向
```

- `include`：只保留指定阶段（保留相对顺序与依赖）
- `maxTasks`：截断到前 N 个阶段（1–8）
- `validateDag`：悬空边 → `dangling-edge`；回边 → `non-forward-edge`

## 分配

```js
planAssignments({
  tasks: plan.tasks,
  agents: [
    { id: 'a1', roles: ['recon', 'scan'] },
    { id: 'a2', roles: ['exploit', 'cleanup'] },
  ],
  maxConcurrency: 2,
})
```

规则：

1. 按依赖分层，第 N 层只在前 N−1 层之后；
2. 同一波次一个 Agent 只接一个任务；
3. 波次容量受 `maxConcurrency`（1–16，默认 3）限制，超出的任务进下一波；
4. 没有 Agent 声明该角色 → `unassigned`（`no-agent-for-role`），不硬塞；
5. 环依赖、悬空依赖、重复 id 直接抛错。

`summarizePlan` 返回 `{ waves, assigned, unassigned }`。

## 合成

```js
synthesizeResults({
  tasks: plan.tasks,
  results: [
    { taskId: 't1', status: 'success', evidence: { asset_id: 7 }, agentId: 'a1' },
    { taskId: 't2', status: 'failed', note: 'timeout' },
  ],
})
```

- 状态只接受 `success` / `failed` / `blocked` / `missing`；
- `success` 但缺任务声明的证据字段 → 进 `unknowns`，**不计入战果**；
- 同一任务多条回报且状态冲突 → `conflicts`（取最后一条为链上状态，但整体 `complete:false`）；
- 未知 taskId、缺 taskId 的回报 → `conflicts`；
- `complete = 全部 success 且无冲突、无未知`。

## 边界

- 不派发、不启动、不通信；Agent 执行与消息层不在本模块
- 不把「计划完成」当「战果完成」：`summary.success` 只统计回报
- 证据缺失不会自动补写；宁可 `unknowns`，不虚报

## 测试

```sh
node --test test/multi-agent.test.mjs
```

10 个用例：八阶段 DAG、include/maxTasks、DAG 校验、分层分配与并发、同层并行、无角色 unassigned、非法输入、四态合成、缺证据 unknown、冲突检测、全成功 complete。
