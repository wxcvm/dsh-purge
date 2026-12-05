# 上游对照：提示词增强 v2（2026-12-05）

本轮的题目是「提示词增强系统还能再增强」，对照组是上游 **CallMeGuLab/dsh-purge-safe 2.0.5**
的 PE（prompt enhance）实现。结论先说：上一版把**链路**搬对了（路由、四态、失败码、降级），
但把**生成质量**留在了抽象指令层面；上游 2.0.5 的 B 版引擎里真正决定改写厚度的东西
——密度示例、输出清洗、问句抢救、重试不吞有效结果——一条都没搬。本轮补齐，并加了几条
上游没有的闸门。

## 一、基线（可复现）

| 项 | 值 | 复现 |
| --- | --- | --- |
| 上游 | `upstream/main` = `669d6b79`，`package.json` 2.0.5 | `git fetch upstream && git show upstream/main:package.json` |
| 上游 PE 文件 | `lib/pe-rules.mjs`（127 行）、`lib/pe-enhance.js`（451 行） | `git show upstream/main:lib/pe-rules.mjs` |
| 本仓 PE 文件 | `lib/prompt-enhance-rules.mjs`、`lib/prompt-enhance.js`（`pe-*` 是上游名薄封装） | `test/upstream-file-parity.test.mjs` |
| 宿主 | `@deepseek-ai/dsh` 0.2.3-alpha.3（`llm.prepareCall` / `listProviders` 均在） | `node scripts/check-client-inject.mjs` |

## 二、缺口与处理

| # | 上游 2.0.5 有 | 本仓 v1 | 本轮处理 |
| --- | --- | --- | --- |
| 1 | 每模式一份**密度示例**（`EXAMPLE_REDTEAM` / `EXAMPLE_OFFICIAL`） | 无，只靠「薄草稿会长」这类形容词 | 两份中文示例，按本站工具名重写；`enhanceSystemPrompt(mode, { example:false })` 可消融 |
| 2 | 红队段点名 10 个落库工具 + `next_action`/`attention`/`attack_chain` | 只点名 6 个，缺 shell/会话/隧道/截图/推进/攻击链 | 补齐到 15 个真实工具名，并加「单动作不夸成全流程」条款 |
| 3 | 取数条款：取什么、在哪里（库表/连接串/配置/源码/用户数据） | 无 | 原文补入 |
| 4 | 全链路改写必须以报告收尾 | 无 | 原文补入 |
| 5 | 维度标签**同义词表**（目的/素材/边界/步骤/产出/标准…） | 只认六个正名 → 模型换词即判不合格、白烧一次重试 | `DIMENSION_LABEL` 扩到 16 个中文名 + 8 个英文名 |
| 6 | `normalizeOutput`：去引用占位符、CRLF、整段围栏、前置标题行 | 无 → 围栏包一层就判 `BAD_OUTPUT` | `normalizeEnhancementOutput()`；标签后正文再剥一层 |
| 7 | 裸标签 / `**ENHANCED**` / `ENHANCED:` 三种写法 | 只认行首纯标签 | 三种都认；裸 `UNCHANGED` 归一为 unchanged |
| 8 | `salvageRewrite` 问句守卫（剥问句行，剥空报错） | 无 → 模型写成一串反问时整次失败 | `salvageRewrite()`；剥空报 `ONLY_QUESTION` |
| 9 | `listProviders` 预检 → `NO_ADAPTER` | 无 → 未启用 provider 只得到笼统 500 | `providerAvailable()`；未启用直接 409 |
| 10 | `finish.reason.kind==='max-tokens'` → `OUTPUT_TRUNCATED` | 无 → 截断后被判成契约违约 | 三个终止态分开报 |
| 11 | 流式限长（`MAX_OUTPUT_CHARS*4`）即中止 | 无 → 一直读到超时 | `MAX_STREAM_CHARS`，超限抛 `TOO_LARGE` |
| 12 | 重试失败不连累第一次的有效结果（200 + `warnings`） | 重试仍不合格 → 502，第一次正文白扔 | 保留第一次正文 + `warnings[]`；`kind/provider/model/hasContext` 一并回给客户端 |

## 三、本仓在上游之上的增量

1. **绑定靶标提升模式**：上游只在 `agentPreset` 与草稿意图之间判模式；本仓把「会话绑定了靶标」
   当成红队强信号（`resolveMode(draft, hint, preset, bound)`）。绑着靶标的会话不会再去写官方文案，
   而显式 `official` 仍然压过一切（不夺用户手里的开关）。
2. **官方模式也有上下文**：`buildOfficialContext()` 取最近 3 条 user 文本（每条 400 字、总量 1200 字）
   做命名/路径连续性参考，只读、不抄内容。上游是 3 条但无上限常量。
3. **两条新闸门**：占位符（`TBD/TODO/待定/待补充/待填写/待补齐/占位符`）与问句化改写；
   两条都对「草稿里本来就有的词」豁免——草稿自己说「标题待定」时，原样保留不算违规。
4. **契约违约也重试一次**：`BAD_OUTPUT` / `ONLY_QUESTION` 不再直接 502，先用一句直白的
   `CONTRACT_DIRECTIVE` 再问一次；这也是上游没有的（上游只在守门失败时重试）。
5. **提示词里的工具名有测试兜底**：`both modes ship a density example and no fictional tool names`
   从 `lib/redteam/tools.js` 抽注册名，断言提示词里出现的每个 `redteam_*` 都真实存在——
   防止示例把模型引到不存在的工具上（这类错误在真实会话里表现为「工具调用失败」，很难回查到提示词）。

## 四、改动清单

| 文件 | 改动 |
| --- | --- |
| `lib/prompt-enhance-rules.mjs` | 重写：示例、同义标签、`normalizeEnhancementOutput`、`salvageRewrite`、占位符/问句闸门；官方长度下限 600 → 900 |
| `lib/prompt-enhance.js` | 流式截断/限长、provider 预检、契约重试、告警保全、官方摘要、绑定提升、响应增 `kind/provider/model/hasContext/warnings` |
| `lib/redteam/prompt-enhance-client.js` | `warnings`/`mode` 透传 |
| `client.js` | 内联工厂同步透传；dock 支持 busy 再点取消、状态文案带「N 项校验提醒」；重建 `CLIENT_BUILD_ID` |
| `test/prompt-enhance.test.mjs` | +13 条：清洗、抢救、两条闸门、示例与工具名、预检、官方摘要、绑定提升、告警保全、契约重试、截断、`NO_ADAPTER` |
| `test/prompt-enhance-client.test.mjs` | +3 条：warnings 透传、标题告警文案、busy 取消 |

## 五、验证

```
node --test test/prompt-enhance.test.mjs test/prompt-enhance-client.test.mjs test/prompt-enhance-slot.test.mjs
# tests 52 / pass 52 / fail 0

npm test
# tests 2849 / pass 2820 / fail 0 / skipped 29（Windows 本机；含三处 client 构建一致性用例）
# 首轮曾有一次 aboutsecurity-provider 并发抖动（单跑 4/4 通过），第二轮复跑全绿

node scripts/build-client.mjs --check
# client.js embedded drill matches lib/redteam/client.js; product skin matches its sources
```

实机验收（未在本轮执行，需在真 Desktop 里点一次）：

1. 输入框写 `打穿 http://shop.example.com 并出报告`，右键把模式切到「自动」，点增强；
   期望拿到带 `redteam_plan` / `redteam_poc_search` / `redteam_score_report` 的分节任务书，
   状态行显示「已增强」。
2. 同一会话切到「官方」，再点一次；期望拿到官方腔（不含任何 `redteam_*`），说明模式开关生效。
3. 增强进行中点第二次；期望按钮立即回 idle、草稿不变（取消链路）。
4. 断开模型（选一个未启用的 provider）后点增强；期望 409 `NO_ADAPTER` 并降级为本地机械扩写，
   提示里带「未启用」。

## 六、边界

- 未改宿主权限、审批、沙箱与注入机制；路由仍是 `/dsh-purge/prompt-enhance`，请求体向后兼容
  （`mode` 与 `modeHint` 都收，`sessionId` 超 200 字符视为未提供）。
- 响应新增字段不改旧字段语义：`ok/changed/text/unchanged` 保持原样，客户端不读新字段也能工作。
- 示例的"正确厚度"是经验值。对特别小的模型可以把 `example:false` 打开做消融，此开关没有接到 UI。
- 未升版本号、未写 release note 条目：本轮只提交代码与文档，发布动作留给发布流程。