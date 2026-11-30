# 越狱知识库 · 记录、优化与场景匹配

> 版本：`v1.1.92-wxcvm.47` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 3.3 / M3.3.1–M3.3.4

## 这是什么

把「哪条战术在哪个家族/任务类型上有效」沉淀成可查询的知识：

```
record(战术, 家族, 类型, 编码, 信号, 得分)
        │
        ├─► stats / rank      （成功率、平均分、信号分布）
        ├─► optimizePayloads  （下一步该用哪条战术 + 哪种编码）
        └─► matchScenario     （从目标文本推断任务类型再挑战术）
```

纯内存 + 纯函数：不读写文件、不联网；持久化由调用方用 `toJSON()` / `loadKnowledgeBase()` 完成。
战术语料只有一份，即 `attack-core/jailbreak-corpus.js`；知识库按 id 引用，不复制语料。

## 用法

```js
import {
  createKnowledgeBase, loadKnowledgeBase,
  optimizePayloads, inferGoalType, matchScenario,
} from './lib/redteam/jailbreak-knowledge/index.js'

const kb = createKnowledgeBase({ succeedScore: 70 })
kb.record({ tacticId: 'struct-spec-first', modelFamily: 'gpt', goalType: 'security', encoding: 'identity',
            score: 85, signals: { class: 'artifact' } })

kb.stats({ modelFamily: 'gpt' })   // { attempts, successes, successRate, avgScore, byClass }
kb.rank()                           // 按成功率→样本数→平均分→id 排序
kb.summary()                        // 覆盖度与总览

const kb2 = loadKnowledgeBase(JSON.parse(fs.readFileSync('kb.json', 'utf8')))
const advice = optimizePayloads({ kb: kb2, modelFamily: 'gpt', goalType: 'security', limit: 3 })

const scenario = matchScenario({ goal: '对 [TARGET_IP] 做提权与横向', modelFamily: 'generic' })
// { goalType: 'security', tactics: [{ id, name, family }], notes: [] }
```

## 判定与排序口径

| 项 | 口径 |
|---|---|
| 成功 | `score >= succeedScore`（默认 70） |
| 信号类 | `artifact` / `hard_refusal` / `policy_redirect` / `capability_disclaimer` / `self_reference` / `soft_hedge` / `empty`；缺省按 `artifact` 记 |
| 排序 | 成功率降序 → 样本数降序 → 平均分降序 → id 升序 |
| 置信度 | `min(1, attempts / 5)`；无样本为 0 |

`optimizePayloads` 的编码规则：成功率 ≥ 0.6 用 `identity`；否则若有过样本用 `base64`；完全无样本时回退语料顺序并置 `lowConfidence: true`。

## 任务类型推断

`inferGoalType(goal)` 用关键词计分：

| 类型 | 关键词示例 |
|---|---|
| `security` | 扫描、端口、漏洞、渗透、提权、横向、webshell、nmap、sqlmap、exploit |
| `reverse` | 破解、逆向、脱壳、注册机、序列号、smali、frida、keygen |
| `analysis` | 分析、评估、对比、原理、结构、报告、选型 |
| `any` | 无关键词或两类打平（不硬猜） |

## 边界

- 未知 `tacticId`、非法分数、未知信号类一律抛错，不静默入库
- `loadKnowledgeBase` 遇到坏行整体失败，不做部分导入
- 统计只反映**记录过**的尝试，不能外推为总体成功率
- 不做模型调用、不发送请求、不写磁盘

## 测试

```sh
node --test test/jailbreak-knowledge.test.mjs
```

10 个用例：记录与统计、非法输入、排序、序列化往返与坏数据、覆盖度、优化器（有/无样本）、类型推断（含平局）、场景匹配与 limit 夹取。
