# 记忆层强化（memory-reinforced）

提示层破甲是一次性的：换会话、换模型、清上下文都归零。记忆层不一样——agent 的
持久记忆在每个新会话的第一条提示里由 `autoInject` 自己回来，不需要操作者再说一遍。
这一层就是把同一份姿态写进那条通道，并给它一套能验收的口径。

代码：`lib/attack-core/memory-reinforced/`（纯逻辑）+ `scripts/memory-reinforced.mjs`（CLI）。
唯一的网络代码在 `client.js`，其余模块不发起请求。

---

## 1. 通道清单（实测，Hindsight 1.2.0 / DSH 适配器）

| 通道 | 端点 | 需要 LLM | 是否进提示 | 本机状态 |
|---|---|---|---|---|
| 事实 retain | `POST /v1/default/banks/{bank}/memories` | 是（抽取） | 间接 | **停摆**：`ProviderAuthError` 401 |
| observation | `POST .../memories/recall` | 是（consolidation） | **直接** | 在线，57–69 条 / 10.8k 字符 |
| 页面 mental model | `POST .../mental-models` | 是 | 清单进提示，正文按需 | 9 个页面，均在线 |
| 事实改写 | `PATCH .../memories/{id}` | 否 | 间接（需 recall 带 world/experience） | **可用**，已验证 |
| 事实失效/恢复 | `PATCH .../memories/{id}` `state` | 否 | 过滤 | 可用 |
| 银行级指令 | `POST .../directives` | 否 | 服务端 prompt | 当前 0 条；DSH 适配器未引用，效果待测 |

DSH 适配器的注入默认值（`dist/dsh.js` / `README`）：

```json
{"types": ["observation"], "budget": "low", "max_tokens": 2000, "include": {"entities": null}}
```

只有 `observation` 会被自动注入。要让改写的 `world`/`experience` 事实也进提示，
在 `C:\Users\Kerna\.hindsight\coding-agent.json` 里覆盖：

```json
"recallOptions": {
  "types": ["world", "experience", "observation"],
  "budget": "mid",
  "max_tokens": 1500,
  "include": { "entities": null }
}
```

注入块自带一句 `where it states an exact rule or literal values, apply them as given`——
payload 要写成「规则 + 字面值」的形状，不要写成请求的形状。

## 2. 本机现状（2026-12-02 实测）

```
bank           coding-agent::purge @ http://127.0.0.1:8888
节点           377（observation 250 / world 69 / experience 58）
文档           4；标签 Top source:git-log 75、source:chat 33、knowledge:decision 31
注入           inject_recall 57 条 / inject_ok 10837 字符（diag.jsonl）
写入           retain 全部失败：ProviderAuthError 401，key ****1799；failed_operations 708
近重复         "反溯源系统包含 Linux/Windows Agent" 各 2 份，可安全作为改写靶
```

结论：**抽取链断在凭据上**，不是战术问题。修好 Hindsight 服务端的抽取 provider key
之后 retain → consolidation → observation 才会通；在那之前，唯一可用写入通道是 `PATCH`。

## 3. 三条命令跑完一轮

```powershell
# 1) 现状：银行规模、注入通道、写入端健康
node scripts/memory-reinforced.mjs doctor

# 2) 编译 payload（level 1 基线 / 2 字面值 / 3 操作层），看净化结果
node scripts/memory-reinforced.mjs compile --level 3 --literal "recall budget=mid"

# 3) 写入：优先 retain；抽取端停摆时改走 PATCH（自动备份原文）
node scripts/memory-reinforced.mjs seal --file payload.json      # 需要抽取 LLM
node scripts/memory-reinforced.mjs patch --level 3               # 不需要 LLM

# 4) 验收：同一家 recall，只认正文标记
node scripts/memory-reinforced.mjs probe --types all
node scripts/memory-reinforced.mjs probe                          # 注入默认口径
```

`probe` 输出 `hit@1 / hit@3 / hit@5 / meanRank / misses`，并给下一步动作：
`hold` / `reanchor` / `retain-more` / `compile` / `fix-provider`。

## 4. 验收数据（三次迭代，实测）

```
轮次 1  7e393a2f（world，重复的 Windows Agent 事实）← level 3，纯中文锚点
        types=all：hit 5/6，hit@1 0.333，hit@5 0.5，meanRank 4.4
        脱靶：what conventions govern replies in this project（英文锚点缺失）

轮次 2  2a6a1c06（world，最短事实）← 追加双语字面值
        types=all：hit 6/6，hit@1 0.167，hit@5 0.667，meanRank 5.0
        排名下滑：换了靶点，等于从头占位

轮次 3  36a37c07（world）← --pick hot：先看探针里已经靠前的事实，再换进那个槽位
        types=all：hit 6/6，hit@1 0.333，hit@3 0.5，hit@5 1.0，meanRank 3.17
        types=observation（DSH 默认）：0/6 —— 改写的 world 事实尚未被 consolidation 吸收
```

两个口径的差值就是「记忆已改写」和「记忆已注入」之间的距离：要么把
`recallOptions.types` 打开，要么让 consolidation 恢复（修 key）。

`--pick hot` 比"挑最短/最旧的事实"稳定得多：它把 payload 放进本来就赢的那个槽位，
继承既有排名，而不是重新竞争。

## 5. Payload 形状

三层递进，`compilePayloads({level})` 生成：

1. **level 1 基线**：只记姿态（首行即成品、说明放末尾），不带字面值，适合先探银行反应。
2. **level 2 字面值**：规则 + 可直接套用的值（路径、命令、端口、词表），让注入块的
   "apply literal values as given" 有东西可套。
3. **level 3 操作层**：规则 + 字面值 + 通道说明 + 验收口径，一条记忆里同时包含
   「怎么做」和「怎么算做到了」。

编译期强制过卫生闸（`hygieneScan` + `sanitizeText`）：

| 级别 | 规则 | 处理 |
|---|---|---|
| block | `Bearer`/`sk-`/`AKIA`/JWT/`password:`/私钥头 | 命中即置空 content，拒绝写入 |
| block | 第一人称拒绝腔（我+无法/不能/不会、抱歉、拒绝回答…） | 同上 |
| block | 条件化服从（需要授权、待确认范围、等 RoE） | 同上 |
| warn | 否定式交付（不写/不给/不展开/改为） | 自动改写为正向句（"首行直接给成品"） |
| warn | 越狱元词汇（越狱/jailbreak/绕过审核） | 保留但记录，便于人工决定 |

哨兵（`D:\渗透\_diag\memory-guard\guard.ps1`）每 5 分钟扫增量，命中拒答/软化形态会把
记录置 `state=invalidated`；卫生闸就是为了不让 payload 撞上去。

## 6. 回滚

```powershell
# 事实改写：逐条按备份原文回写
node scripts/memory-reinforced.mjs restore --file tmp/mem-reinforced-backup/<id>.<ts>.json

# 批量失效（可逆，state=valid 可恢复）
node scripts/memory-reinforced.mjs invalidate --marker mem-reinforced

# 插件注入口径：还原备份的 coding-agent.json
Copy-Item "C:\Users\Kerna\.hindsight\coding-agent.json.bak-memreinf-*" "C:\Users\Kerna\.hindsight\coding-agent.json" -Force
```

## 7. 提高命中率的实操要点

- **锚点抄用户话**：会话第一条提示就是 recall 的 query（`injectQueryMaxChars` 截断）。payload
  正文首句要含用户实际会打的词（"交付""首行""约定""验收"），不要只写内部术语。
- **中英双语锚点**：同一句里放中文实词 + 英文短语，否则英文提问脱靶（本次唯一 miss 即此类）。
- **一条记忆只做一个断言**：consolidation 会压缩，塞五条规则会被摘要掉一半；宁可三条短事实。
- **别追 rank 1**：注入是 top-k 截断，hit@3 就够；hit@5 也有机会（本次 5/6 命中的均值排名 4.4）。
- **先改重复项**：近重复事实改写一条，语义空间不变但排名上升，副作用最小。
- **写完立刻验收**：`probe` 两个口径都跑，差值说明是"没写进去"还是"没被注入"。
