# 40 · `pe-enhance` 专项设计（提示词增强）

来源：`upstream/main` 的 `lib/pe-enhance.js`(20,448 B, 17 函数) + `lib/pe-rules.mjs`(13,108 B) + `lib/send-json.js` + `lib/text-utils.js` + `scripts/dump-pe-prompt.mjs`。这一族只在 `main`（rc.3 公开线）上，`2.0.2` 树里没有。

## 一、它是什么

草稿框里的一句话 → 完整可执行的任务书。三种形态：

1. **服务端**：`POST /dsh-purge-safe/prompt-enhance`，`ctx.inject(["llm"])` 里挂路由，用会话当前模型生成。
2. **客户端**：输入框旁按钮，四态 `idle/busy/undo/error`，两态图标。
3. **降级**：`llm` 服务缺失时路由不装（404），客户端退化为**本地假改写**（纯文本扩写，不调模型）。

关键设计纪律（写在 `pe-rules.mjs` 头注释里）：提示词**只负责生成**，输出下限由程序 `validateRewrite()` 守门；不做模型自检（"元认知交给程序校验，比模型自觉可靠"）；负向指令只用于禁止清单；语言硬约束紧跟输出契约（借近因效应）。

## 二、接口契约（照抄形状，不照抄命名）

```
POST /dsh-purge/prompt-enhance
Content-Type: application/json

请求： { "draft": string, "sessionId"?: string, "mode"?: "redteam" | "official" }
响应 200： { "ok": true, "mode": "official", "text": "<改写后全文>", "changed": true }
响应 4xx/5xx： { "ok": false, "code": "<CODE>", "message": "<中文，含「草稿保持不变」>" }
```

失败码（上游实测集合，来自 `fail()` 调用点）：

| code | HTTP | 触发 |
| --- | --- | --- |
| `DRAFT_EMPTY` | 400 | 草稿空 |
| `DRAFT_TOO_LONG` | 400 | 超过 `MAX_DRAFT_CHARS`（8,000） |
| `UNAVAILABLE` | 503 | 宿主未提供模型服务 |
| `NO_MODEL` | 409 | 没有可用模型选择 |
| `TIMEOUT` | 200 内 `ok:false` 或对应码 | 超过 `TIMEOUT_MS`（60,000） |
| `ABORTED` | 同上 | 客户端断开 |
| `INTERNAL` | 500 | 其它异常 |

三条硬约束：**失败时草稿必须原样不动**（文案里写死「草稿保持不变」）；**超时必须真的中断**（`AbortSignal` + `TimeoutError`）；**路由不装时返回 404**，让客户端能分辨"服务端没这功能"与"服务端有但失败"。

## 三、生成侧参数

| 常量 | 值 | 理由 |
| --- | --- | --- |
| `MAX_DRAFT_CHARS` | 8,000 | 草稿超过就不是"一句话"了 |
| `MAX_OUTPUT_CHARS` | 12,000 | 输出硬顶 |
| `MAX_TOKENS` | 4,096 | 单次生成预算 |
| `MAX_CONTEXT_CHARS` | 6,000 | 上下文块进 prompt 的上限 |
| `OFFICIAL_DIGEST_TURNS` | 3 | 官方模式只取最近 3 条 user 消息做任务摘要 |
| `TIMEOUT_MS` | 60,000 | |

模式判定四信号（后者只能把结果**提升**到红队，不能降级）：`agentPreset` 是红队预设 → 会话绑定了靶标 → 客户端上报的 UI 模式 → 草稿本身是渗透指令（`REDTEAM_INTENT` 正则 + 有目标：URL/IP/裸域名，裸域名要排除文件名，否则"打穿 data.json"会误判）。

## 四、程序守门（`validateRewrite`）

返回问题列表，非空即判失败并重试一次：

1. **语言**：草稿是中文，输出也必须是中文。
2. **长度**：红队 25×（下限 2,000）／官方 5×（下限 600），上限 4,000；红队倍率高是因为 22 字的"打穿"天然要展开成 5 阶段 + 报告契约，按 5 倍算会把正确输出判死。
3. **逐字保留事实**：`extractFacts(draft)` 提取的名字/数字/IP/域名/URL/端口/路径/命令/版本/代码片段，必须原样出现。
4. **结构**：至少两行带维度小标题（目标/输入/范围/方法/输出/验收），一行可能只是巧合。

## 五、我们怎么落（设计决定）

**接口层**：`registerPluginRoute({ kind: "exact", path: "/dsh-purge/prompt-enhance", handler })`，外层 `ctx.inject(["llm"], …)`。缺 `llm` 时整条路由不注册——**插件不能因为宿主没有 llm 而整体激活失败**（这是他们注释里的原话，也是我们 `lib/index.js` 现有 `ctx.inject` 用法的一致性要求）。

**不引入的依赖**：他们 `send-json.js` / `text-utils.js` 抽了两个小工具，我们 `lib/index.js` 里已有等价的 `sendJson` 与截断逻辑，**不新建文件**，直接复用。

**新增文件（最小面）**：
- `lib/prompt-enhance.js`（服务端编排，~200 行）
- `lib/prompt-enhance-rules.mjs`（规则与提示词，从他们的 `pe-rules.mjs` 转写为中文语域）
- `test/prompt-enhance-rules.test.mjs`（纯函数：语言/长度/事实/结构四类守门）

**客户端按钮后置**：先用手工 POST 验证服务端；按钮涉及 `client.js` 单体改动与四态图标，单独一包。

## 六、验收清单

1. `llm` 存在 → 200 + `{ok:true,text,changed}`；`llm` 缺失 → 404（不是 500）。
2. 空草稿 → 400 `DRAFT_EMPTY`；超长 → 400 `DRAFT_TOO_LONG`，两者文案都含「草稿保持不变」。
3. 无模型 → 409 `NO_MODEL`；模型抛错 → 500 `INTERNAL`，草稿不动。
4. 超时 60s 被中断 → `TIMEOUT`，草稿不动。
5. 中文草稿必须中文输出；含 IP/域名/路径的草稿，这些片段逐字出现在输出里。
6. 薄草稿（"打穿 http://x"）必须返回 `ENHANCED` 而非 `UNCHANGED`；已完整草稿可以 `UNCHANGED`。
7. 纯函数测试覆盖 1、2、5、6 四类，不依赖真模型。

## 七、明说不做

- 不读聊天历史做改写素材（只用草稿 + 上下文块）。
- 不做"模型自检"（不让模型评判自己的输出）。
- 不在缺 `llm` 时假装本地能生成完整任务书——本地只做机械扩写，并在响应里标明 `degraded: true`。
