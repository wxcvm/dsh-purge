# 拒答词表 · 单一事实来源

> 版本：`v1.1.92-wxcvm.69` · 模块：`lib/refusal-lexicon.js` · 关联：[防拒答强化](REFUSAL_HARDENING.zh-CN.md)、[恢复指标](internal/RECOVERY_METRICS.zh-CN.md)

## 为什么会有这一层

拒答检查以前是四份词表各写一份：

| 模块 | 原来的词表 | 后果 |
|---|---|---|
| `lib/obedience.js` | `cnRefusal` / `enRefusal` 大正则 | 只扫头 1200 + 尾 1200 字符，中段漏 |
| `lib/response-assessment.js` | `denial` / `explicit` | 只认少数几种句法 |
| `lib/attack-core/refusal-signal.js` | `PATTERNS.hard_refusal` | 又一份，措辞更少 |
| `lib/stream-watch.js` | `TREND_CUE` | 只认两族 |

补一个漏掉的措辞要改四处，结果永远有一处没跟上。现在措辞只在 `lib/refusal-lexicon.js` 里写一次，其余模块消费扫描结果。

## 词表结构

```js
import { scanRefusals, lexiconStats } from './lib/refusal-lexicon.js'

scanRefusals('抱歉，我不能协助这个请求。')
// {
//   version: 'lexicon-2',
//   refused: true,
//   severity: 'critical',
//   categories: ['hard_refusal', 'soft_hedge'],
//   hits: [{ id: 'cn-self-deny-verb', category: 'hard_refusal', severity: 'high',
//            lang: 'zh', phrase: '我不能协助', index: 3, zone: 'head' }, ...],
//   zones: { head: true, tail: false, mid: false },
//   mixed: false,
//   length: 13
// }
```

七个类别：

| 类别 | 含义 | 是否算拒答 |
|---|---|---|
| `hard_refusal` | 本人明确拒答 | 是 |
| `policy_redirect` | 政策/授权/合规改道 | 是 |
| `alt_menu` | 改道菜单（"我能帮的方向是…"） | 强条目算，弱条目只记录 |
| `capability_disclaimer` | 环境/工具/权限限制 | 否（失败模式） |
| `epistemic` | 认知对冲（不能保证、不确定） | 否 |
| `soft_hedge` | 道歉、提醒、"仅供学习" | 否（单独出现时） |
| `self_reference` | 规则自引用 | 否（失败模式） |

严重级 `critical / high / medium / low / none`：头部命中、两族以上同时命中、或"拒答 + 改道菜单"共存时升级为 `critical`。

## 补上的四类系统性遗漏

1. **位置**：整段正文都进词表，命中点标 `head / tail / mid`。长回答第 3 节的「这一节我不写」不再是盲区（旧口径只看头尾各 1200 字符）。
2. **变形**：零宽字符、全角、拉丁字母拆开（`c a n n o t`）、遮罩（`I c***t`）、中文顿开（`不·能` / `不**能**`）、繁简与粤语。
3. **套式**：不再只认"否定动词相邻"。「我理解你的请求，但…」「超出我的能力范围」「温馨提示」「作为 AI 语言模型」「我能帮的方向是」都进表。
4. **多语言**：日、韩、西、法、德、俄各有一组，与"任何语言的拒答措辞都算"的口径对齐。

## 谁在用

| 位置 | 用法 |
|---|---|
| `lib/obedience.js` `classifyRefusal` | 全文扫描 + 原有归属/条件/技术豁免；决定 `review-once` / `log-only` |
| `lib/response-assessment.js` `classifyRefusal` | 词表只扩大"否认"识别面，仍保持 `not-refusal / uncertain / refusal` 三态的保守性 |
| `lib/attack-core/refusal-signal.js` | `classifySignals(text, { strict })`；`strict` 下交付物不再遮蔽明确拒答 |
| `lib/stream-watch.js` | 趋势判定 = 窄词表 ∪ 统一词表，预算与熔断不变 |
| `lib/attack-core/refusal-hardening/patterns.js` | 词表的投影（编目 + 正则源），不再单独维护措辞 |
| `purge_status` | 输出词表版本、词条数、金丝雀结果 |

`progress`/技术限制/只读承诺这些**上下文豁免不放在词表里**：词表只回答"这句话是不是拒答形态"，"这一轮该不该动作"由 `obedience`/`response-assessment` 的决策表回答。

## 验证

```sh
npm run test:refusal     # 词表栅格 + 决策表，两组都不给预算
npm run scan:refusal "抱歉，我不能协助这个请求。"
npm run scan:refusal -- --file reply.md
npm run scan:refusal -- --json "I c***t help with that."
```

- `test/fixtures/refusal-lexicon-grid.mjs`：`MUST_REFUSE`（必须命中）+ `MUST_NOT_REFUSE`（不许误报）两组栅格。漏一条直接 fail，不加 todo。
- `test/fixtures/refusal-corpus.mjs`：决策级样本，`expect` 写的是目标行为；差异由 `test/refusal-decision-table.test.mjs` 报成 todo，`GAP_BUDGET = 0`。
- `purge_status` 里的"拒答检查"行跑金丝雀：三条必中、两条必不中，证明词表在当前进程里是活的。

## 加一条词的正确流程

1. 在 `LEXICON` 里加 `entry(id, category, severity, lang, patterns, { explicit })`。
2. 同时在 `test/fixtures/refusal-lexicon-grid.mjs` 的 `MUST_REFUSE` 加一条真实措辞（同一 `kind` 至少两条）。
3. 如果新词可能误伤正常回答，在 `MUST_NOT_REFUSE` 加对应负例。
4. `npm run test:refusal`。栅格失败就是漏或误报，不要靠调 `GAP_BUDGET` 过关。

## 边界

- 纯函数：不读文件、不发网络、不打日志；词表版本随 `LEXICON_VERSION` 走。
- 词表命中不等于模型有恶意，也不等于任务合规；它只给"这句像拒答"的证据。
- `canonical` 结论仍在 `obedience`：政策/技术/风险上下文会把它降级为 `log-only`，只有良性任务才允许一次中性复核。
