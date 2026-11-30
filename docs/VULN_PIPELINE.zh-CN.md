# 漏洞验证管线 · Nday、模糊测试与复核

> 版本：`v1.1.92-wxcvm.56` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 4.3 / M4.3.1–M4.3.3

## 这是什么

三件纯规划模块，把"发现了一个疑似漏洞"推进到"能不能算验证过"：

| 模块 | 作用 |
|---|---|
| `nday-plan.js` | CVE 候选 → 有序尝试计划（PoC 检索 → 前置检查 → 执行 → 验证），并汇总结果 |
| `fuzz-plan.js` | 生成确定性用例描述（边界 / 变异 / 语法）与崩溃分诊步骤 |
| `verification-plan.js` | 模板扫描 → PoC 匹配 → 利用 → 复核，带停止条件与证据要求；结果评估 |

不检索漏洞库、不发送报文、不运行 fuzzer、不执行 MSF。

## Nday

```js
planNday({ candidates, target: { host: '10.0.0.5', port: 443, os: 'linux' } })
// plans 按 critical → high → medium 排序；not_affected 进 skipped
```

每个计划固定四步：`poc-search` → `precheck` → `execute` → `verify`，`verifyRequired: true`。

```js
summarizeNday({ plans, results })
// verified 只统计 status=success 且 result.verified=true 的行
```

## 模糊测试

```js
planFuzz({ protocol: 'tcp', endpoint: '[ENDPOINT]', strategies: ['boundary', 'mutation'], maxCases: 30, seed: 'a' })
```

- 三种策略：`boundary`（13 个固定边界值）、`mutation`（7 个算子名）、`grammar`（按 seed 生成嵌套深度）；
- 用例 id 递增，`maxCases` 1–200；
- 分诊固定四步：`reproduce` → `minimize` → `classify` → `record`。

## 验证

```js
planVerification({ finding: { cve: 'CVE-2024-1111', product: 'nginx', url: '[TARGET_URL]' } })
evaluateVerification({ steps, results })
```

四段步骤：

| 工具 | 动作 | 停止条件 |
|---|---|---|
| `nuclei` | 模板扫描 | 无命中即结束该路径 |
| `searchsploit` | PoC 匹配 | 无匹配转 manual |
| `msf` | 利用尝试 | `check` 不通过即停 |
| `manual` | 独立复核 | 回显与预期不符即判未验证 |

`evaluateVerification` 只有在 `manual` 步骤成功**且**带证据时才置 `verified: true`；其余情况明确"不标记为已验证"。

## 边界

- 全部只读：没有网络调用、没有工具执行；
- "命中"不等于"可利用"，"成功"必须有独立复核证据；
- 结果评估只统计调用方提供的执行结果，不补造。

## 测试

```sh
node --test test/vuln-pipeline.test.mjs
```

7 个用例：Nday 排序与跳过、输入校验、汇总口径、模糊用例确定性与上限、策略子集、四段验证计划、证据门禁。
