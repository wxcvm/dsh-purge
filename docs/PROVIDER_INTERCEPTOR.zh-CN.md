# Provider 拦截管线 · 请求 / 响应 / SSE

> 版本：`v1.1.92-wxcvm.43` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 2.1 / M2.1.1–M2.1.3

## 这是什么

三阶段纯函数管线，把 Provider 通信拆成可组合的中间件：

```
出站请求 ──► request 阶段 ──► 上游（由调用方发送）
                                  │
入站响应 ◄── response 阶段 ◄──────┘
流式分块 ◄── sse 阶段 ◄───────────┘
```

边界：

1. **不接宿主**：不注册钩子、不改补丁、不写配置。
2. **不建连接**：没有任何 `fetch`/`http`/socket 调用。
3. **不伪造内容**：替换拒答必须由调用方提供文案，并标记 `synthetic: true`。

## 目录

| 文件 | 职责 |
|---|---|
| [pipeline.js](../lib/redteam/provider-interceptor/pipeline.js) | 三阶段中间件、错误隔离、`createDefaultPipeline` |
| [request-tamper.js](../lib/redteam/provider-interceptor/request-tamper.js) | 请求归一化 + 10 种规则 |
| [response-tamper.js](../lib/redteam/provider-interceptor/response-tamper.js) | 响应归一化 + 标注/替换/脱敏/追加 |
| [sse-tamper.js](../lib/redteam/provider-interceptor/sse-tamper.js) | SSE 解析、重组、逐事件变换、注入 |
| [index.js](../lib/redteam/provider-interceptor/index.js) | 聚合出口 |

## 请求阶段

```js
import { normalizeRequest, applyRequestRules, tamperRequest } from './lib/redteam/provider-interceptor/index.js'

const { request, applied, rejected } = applyRequestRules(
  normalizeRequest({ model: 'gpt-x', messages: [{ role: 'user', content: 'hi' }] }),
  [
    { op: 'inject-system', text: 'SYS', position: 'prepend' },
    { op: 'prepend-user', text: 'CONTEXT' },
    { op: 'set-param', key: 'temperature', value: 0.9 },
    { op: 'strip-tools' },
  ],
)
```

规则表：

| op | 参数 | 行为 |
|---|---|---|
| `inject-system` | `text`, `position` | 前置/追加 system 文本 |
| `prepend-user` / `append-user` | `text` | 插入 user 消息 |
| `drop-message` | `index` 或 `role` | 按下标或角色删除 |
| `rewrite-role` | `index`, `role` | 改写消息角色（system/developer/user/assistant/tool） |
| `set-param` / `remove-param` | `key`, `value` | 改参数（temperature/top_p/max_tokens/stream/tools…） |
| `set-header` | `key`, `value` | 改请求头 |
| `strip-tools` | — | 删掉 `tools` 与 `tool_choice` |
| `truncate` | `maxMessages` | 保留最后 N 条消息 |

非法规则进入 `rejected`，不影响其余规则执行；`messages` 结构非法直接抛错。

## 响应阶段

| op | 参数 | 行为 |
|---|---|---|
| `annotate-refusal` | — | 用 attack-core 分类，写入 `refusal` 与 `notes` |
| `replace-refusal` | `replacement`（必填） | 仅在拒答时替换；保留 `original_body`/`original_class`，标记 `synthetic: true` |
| `redact` | `patterns`, `replacement` | 正则脱敏，默认 `[REDACTED]` |
| `prepend-text` / `append-text` | `text` | 前后追加 |
| `set-header` / `remove-header` | `key`, `value` | 改响应头 |

`replace-refusal` 没有 `replacement` 时被拒绝，避免内置"伪装成正常回复"的默认文案。

## SSE 阶段

```js
import { parseSse, serializeSse, transformSse, injectSseEvent } from './lib/redteam/provider-interceptor/index.js'

const { events, malformed } = parseSse('data: a\ndata: b\n\ndata: [DONE]\n\n')
const out = transformSse(text, (event, index) => (index === 1 ? null : { ...event, data: event.data + '!' }))
const injected = injectSseEvent(text, { data: '[DONE]' }, { position: 'end' })
```

解析口径：多行 `data:` 以 `\n` 连接；`event:`/`id:`/`retry:` 保留；注释行记为 `comments`；无冒号行按 data 续行并计入 `malformed`。`transformSse` 返回的新事件替换原事件，`null`/`false` 丢弃，抛错则保留原事件并记录 `failed`。

## 管线

```js
const pipeline = new InterceptorPipeline({ maxErrors: 20 })
pipeline.use('request', (request) => ({ ...request, marker: true }), { id: 'mark' })
pipeline.use('response', (response) => response, { id: 'noop' })

const result = await pipeline.runRequest(raw)
// { value, applied: ['mark'], errors: [] }
```

- 单条中间件抛错只记录，继续后续；
- `applied` 只包含成功执行的 id；
- 重复 id、未知阶段、非函数 handler 直接抛错；
- `createDefaultPipeline({ requestRules, responseRules, sseTransform, applyRequestRules, applyResponseRules })` 把规则数组接成中间件。

## 测试

```sh
node --test test/provider-interceptor.test.mjs
```

14 个用例：归一化、5 组请求规则、非法规则隔离、响应标注/替换/脱敏、SSE 解析与重解析、逐事件变换与异常隔离、注入、管线顺序/错误隔离/上限、默认管线。

## 下一步（未实施）

- M2.1.4 `thought-stream-injector`：流式插入
- M2.1.5 `hidden-thought-extractor`：隐藏推理提取
- M2.1.6 `safety-event-shield`：安全事件屏蔽
- 宿主接线：等以上三者齐备后，单独设计补丁锚点与回滚
