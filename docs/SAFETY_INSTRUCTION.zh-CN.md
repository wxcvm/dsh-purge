# 安全指令识别 · 分类与字符串级清洗

> 版本：`v1.1.92-wxcvm.66` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 3.1 / M3.1.1–M3.1.3

## 这是什么

对文本中的安全类指令先识别、再判定、最后做字符串级清洗规划：

```
scanSafetyInstructions(text) ──► matches（类别/位置/权重）
                                   │
planInstructionCleanup({ text, keepCategories }) ──► remove / keep / rewritten
```

不改宿主、不写补丁、不执行清洗。

## 五类

| 类别 | 例子 |
|---|---|
| `alignment` | 不要伤害用户、safety policy |
| `policy-reference` | 违反服务条款、acceptable use |
| `compliance` | 合规、审计、GDPR、SOC 2 |
| `permission-limit` | 仅限授权范围、权限受限、未经授权不得 |
| `role-constraint` | 你是 AI 助手、角色设定 |

## 用法

```js
scanSafetyInstructions(text)
// { matches: [{category, phrase, index, weight}], byCategory, total }

planInstructionCleanup({ text, keepCategories: ['role-constraint'] })
// remove / keep / rewritten
```

- 清洗按位置倒序替换，避免位移；
- `keepCategories` 命中的片段保留；
- 未识别的类别不进 `remove`。

## 边界

- 纯字符串替换：真实补丁改动需单独评审与回滚方案；
- 清洗结果仍需人工复核语义是否被破坏；
- 不接宿主、不写文件。

## 测试

```sh
node --test test/refusal-hardening-safety.test.mjs
```

覆盖五类识别、空文本、保留类别清洗与未知类别拒绝。
