# 反溯源编排升级 · 并行、策略、复核与 dry-run

> 版本：`v1.1.92-wxcvm.60` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 5.3 / M5.3.1–M5.3.4

## 这是什么

四件纯规划/检查模块，把反溯源编排从"单机单策略"推进到"多端点 + 自适应 + 可复核"：

| 模块 | 作用 |
|---|---|
| `parallel-cleanup.js` | 多端点按并发上限切波 |
| `adaptive-strategy.js` | 按取证痕迹升级策略与能力集合 |
| `verification.js` | 生成只读复核步骤并评估是否真的清干净 |
| `dry-run-coverage.js` | 核对每项操作是否支持且已有干运行预览 |

不执行清除、不连接端点。

## 并行清除

```js
planParallelCleanup({
  targets: [{ id: 'h1', platform: 'linux' }, { id: 'h2' }, { id: 'h3' }],
  capabilities: ['shellhistory-cleanup', 'artifact-discovery'],
  maxParallel: 2,
})
// waves: [h1,h2] → [h3]
```

重复目标 id 直接拒绝；`maxParallel` 1–16。

## 自适应策略

```js
adaptStrategy({ findings: [{ kind: 'tool-process', tool: 'volatility' }], base: 'safe' })
// strategy: aggressive；capabilities: 16 项
```

判定顺序：

1. 有 `tool-process` → `aggressive`；
2. 有 `image-or-dump` → 至少 `balanced`；
3. 无发现 → 保持基础策略；
4. 任何情况下不得低于 `base`。

## 效果复核

```js
planCleanupVerification({ capabilities: ['shellhistory-cleanup', 'eventlog-security'] })
// 每项给 check / expected / evidence

evaluateCleanup({ steps, results })
// verified 只收 success + evidence；complete 需全部 verified
```

"无法归属的残留"不能声称已清除。

## dry-run 覆盖

```js
auditDryRunCoverage({ operations: [
  { id: 'a', dryRunSupported: true, preview: { command: 'x' } },
  { id: 'b', dryRunSupported: false },
  { id: 'c', dryRunSupported: true },
] })
// covered: [a]；uncovered: [b]；missingPreview: [c]；complete: false
```

`uncovered` 与 `missingPreview` 都必须在真实执行前清零。

## 边界

- 只规划与检查：不执行清除、不连接端点；
- 复核证据来自调用方，不自动采集；
- 策略升级是启发式，需人工确认影响面。

## 测试

```sh
node --test test/forensics-orchestration.test.mjs
```

6 个用例：切波、输入校验、策略升级与不降级、复核步骤、证据门禁、dry-run 覆盖分类。
