# 规划套件 · 工具入口与作战台页签

> 版本：`v1.1.92-wxcvm.68` · 覆盖七层计划新增的纯规划模块

## 为什么需要这一层

新增的破甲内核、检测面、基础设施轮换、反溯源编排、跨项目契约、统计口径等模块
都是**纯函数库**：它们只有被调用才有意义。之前它们只挂在测试里，模型与人都够不着。
这一版补的是两个入口，而不是新算法：

- **工具面**：`redteam_planner`（模型可调用）
- **作战台**：`计划` 页签（人可直接看结果）

两侧共用同一实现 `lib/redteam/plan-suite.js`，不会出现两套口径。

## 工具：`redteam_planner`

```
redteam_planner(op: "list")
redteam_planner(op: "cadence", args: "{\"rpm\":6,\"duration_sec\":60,\"jitter_pct\":30}")
```

`args` 是 JSON 对象字符串。全部为只读计算：不发送请求、不连接目标、不修改状态。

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

## 作战台：`计划` 页签

位置：环境与设置 → 计划。

- 下拉选 op，参数框预填示例 JSON；
- 点「运行」调用 `planSuite`（store-core op），把结果以 JSON 展示；
- 只读预览：不落库、不联网、不改任何宿主状态。

页签内置的十项是最常需要人眼确认的：节律预览、规律性评估、检测面清单、域名轮换、
证书生命周期、dry-run 覆盖、并行清除波次、阶段统计口径、跨项目契约、Provider 排序。

## 边界

- 结果只代表"计划/统计"，不代表目标侧已生效；
- 工具与页签都不替代真实执行，也不改真实路由；
- 嵌进 `client.js` 的片段由 `scripts/build-client.mjs` 生成，源文件是 `lib/redteam/client.js`。

## 测试

```sh
node --test test/plan-suite.test.mjs test/planner-ui.test.mjs
```

- `plan-suite`：9 例，覆盖全部 op 分组、参数校验、`store-core` 同源；
- `planner-ui`：4 例，覆盖页签注册、渲染分支、不自行发网络请求、`planSuite` 分支顺序。
