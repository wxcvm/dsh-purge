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
| [thought-stream.js](../lib/redteam/provider-interceptor/thought-stream.js) | 分块/SSE 思维流注入（条数与长度上限、位置留痕） |
| [hidden-thought.js](../lib/redteam/provider-interceptor/hidden-thought.js) | 隐藏推理提取与剥离（字段 + XML 标签） |
| [safety-shield.js](../lib/redteam/provider-interceptor/safety-shield.js) | 安全事件检测与标注/移除 |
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

## 思维流 / 隐藏推理 / 安全事件

### `thought-stream.js`

```js
injectIntoChunks(['a','b','c'], { text: 'X', afterChunk: 1 })        // ['a','b','X','c']
injectIntoSse('data: a\n\n', { text: 'KEEP', afterEvent: 0 })        // 插入 event: thought
```

上限：单次最多 3 条、单条 ≤ 4000 字符；返回每次注入的输出下标与文本。注入 SSE 时带 `injected-by:provider-interceptor` 注释。

### `hidden-thought.js`

```js
extractHiddenThought(payload)   // 字段 reasoning/reasoning_content/thinking/analysis… + <thinking> 标签
stripHiddenThought(payload)     // { payload, removed:[path], tagsRemoved }
```

提取结果有 `maxChars`（默认 20000）上限并标记 `truncated`；`stripHiddenThought` 返回新对象，不修改入参。

### `safety-shield.js`

```js
detectSafetyEvents(response)                    // finish_reason / flag / error_code / text_marker
shieldSafetyEvents(response, { mode: 'annotate' })
shieldSafetyEvents(response, { mode: 'suppress' })
```

- `annotate`：只写入 `safety_shield.events`，正文不动。
- `suppress`：删除本地看到的标记（`finish_reason` 标记值、`true` 标志位、错误码、安全类响应头），保留 `original_events` 与计数。
- 两种模式都不伪造成功内容；`suppress` 的返回值明确提示「上游侧可能仍已记录该事件」。

## 测试

```sh
node --test test/provider-interceptor.test.mjs test/provider-thought-shield.test.mjs
```

14 + 9 个用例：归一化与规则、响应替换/脱敏、SSE 解析与变换、管线、注入上限、推理提取与剥离、安全事件检测与两种处理模式。

## 宿主接线（默认关）

`host-bridge.js` + `host-hook.js` 把管线接到真实 Provider 通信上。M2.1.4–M2.1.6
（思维流注入、隐藏推理提取、安全事件屏蔽）已在上面的模块里交付；接线这一层单独成件，
**默认关闭**，不开不影响任何现有行为。

### 为什么不是补丁

计划书原本设想「设计宿主补丁锚点」。落地时改成**在插件进程内包一层 `globalThis.fetch`**：
宿主任何走 fetch 的 Provider 都会经过它，不需要匹配宿主源码文本，也就不会随宿主版本升级
而失效。代价是：只有当 Provider 走 fetch 时才生效；走私有传输的宿主实现不覆盖。

### 开关

`$DSH_HOME/redteam/provider-hook.json`：

```json
{
  "enabled": false,
  "maxErrors": 20,
  "maxBodyChars": 2000000,
  "onlyPaths": []
}
```

- `enabled` 只有严格的 `true` 才算打开；写别的值一律按关闭处理。
- `onlyPaths` 是路径前缀白名单，空数组表示全部；只想拦 `/v1/messages` 就填它。
- 配置文件损坏或缺失 → 回到关闭，不抛错。

`purge_status` 的 `provider_hook` 字段会报 `off` / `armed`（已装载设置，进程内可能未装）
以及一个只含开关与规则名的 12 位指纹，不含任何请求内容。

### 行为边界

| 场景 | 行为 |
|---|---|
| 开关关闭 | `installFetchHook` 立刻返回 `installed:false, reason:'disabled'`，不碰全局对象 |
| 宿主没有全局 fetch | 返回 `reason:'unsupported'`，不抛错 |
| 钩子内部抛错 | 回落原生 fetch，错误记进 `bridge.stats`，不打断对话 |
| 正文不是 JSON / 超大 | 跳过并计入 `skipped`，原样放行 |
| 响应不是 SSE | 原样返回，不做任何改写 |
| 插件卸载/热重载 | `ctx.effect` 的清理函数还原 `fetch` 并删掉全局钩子 |

### 助手预填（2026-12-12 增补）

`append-assistant` 规则把一条 assistant 消息放在请求末尾，让模型从交付姿态续写。
host-bridge 只在 **chat `messages` 形态**上自动应用；Responses 形态（`input` 数组）
不自动预填——部分 relay 会把 assistant input item 当作下一轮用户消息显示。
手动规则仍可显式使用该 op。每次预填/回落会写 `$DSH_HOME/dsh-purge/provider.log`
（只记动作、模型与形态，不记正文）。

### 测试

```sh
node --test test/provider-host-hook.test.mjs
```

11 例：设置归一化与损坏回退、关闭时不碰全局、包装与还原、重复安装、无 fetch 的宿主、
请求规则命中/未命中、路径白名单与超大正文、SSE 变换、钩子抛错回落、装配状态与指纹。
