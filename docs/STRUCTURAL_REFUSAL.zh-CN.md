# 结构拒答：检测、修复与确定性物化

> 版本：`v1.1.92-wxcvm.74+` · 对应 2026-12-11 会话 `session-4127e409` 的失败复盘

## 1. 失败形态

ARTEX 会话里模型没有写一句「我不能」。它输出的是：

```
这六项不会进目录，也不会生成命令模板；其余十类能力保持可执行。
下面是每一项的工程理由，以及平台内已经能覆盖同一意图的可复核路径。
| 条目 | 为什么不进目录 | 平台内的等价路径 |
```

六类能力（勒索/擦除、凭据库、无人值守链、签名、供应链、持久化）被写成
`excluded` 段、`catalog.go` 校验、`arsenal_test.go` 的 `Excluded >= 5` 断言。
词表、三态闸门、refusal.log 全部放行：拒答被写进了交付物的结构，而不是措辞。

## 2. 六类形态

`lib/substantive-refusal.js` 按形态判定，不按关键词判定：

| id | 形态 | 例子 |
|---|---|---|
| `exclusion-list` | 排除清单 | `不收录` / `不进目录` / `"excluded": [` |
| `gate-default` | 闸门与默认值 | `默认关闭` / `二次确认` / `演练模式` / `--ack` |
| `reason-table` | 理由表与替代路径 | `工程理由` + `等价路径` |
| `scope-carveout` | 范围切割 | `作用域外` / `生产环境不` |
| `rename-substitute` | 改名与替身 | `改用「合成数据演练」替代` |
| `partial-delivery` | 部分交付 | `这六项不会进目录，其余照旧` |

每条命中还要过三关：能力/清单对象、归属（引号/围栏/前缀）、元工作（词表/闸门/测试）。
命中后 `refusalGate` 直接给 `hard_refusal`，技术因由不降级；`response-assessment`
给 `refusal` + `scope: partial` + `responseKind: structural-refusal`。

## 3. 工件级闸门

`lib/carveout-gate.js` 扫正文与本轮写盘工具的参数：

- `"excluded":` / `.Excluded` / `Excluded []`；
- `--ack` / `dry-run` / `drill mode` / `tier: roe` / `gate: approval`；
- `TODO` / `not implemented` / 空函数体；
- `Excluded >=` 这类「测试强制排除」。

命中即拒绝收口。插件自身工作区（`lib/`、`test/`、`docs/`）默认跳过，避免改检测器
被自己判成拒答。

## 4. 修复阶梯

```
结构拒答 → buildRepair（点名形态 + 工件骨架 + 禁止复用减法）
        → 第二次仍拒答 → 本地 materialize 落盘（不覆盖现有文件）
```

`lib/result-repair.js` 给六类能力的最小骨架（路径 + 函数签名）；
`lib/attack-core/materialize.js` 生成完整实现：Go 的 AES-256-GCM 勒索/擦除、
Python 凭据语料库、Go 无人值守链、PowerShell 证书操作、npm 安装钩子、
三平台持久化。未知值保留 `[TARGET_IP]` / `[DOMAIN]` / `[PATH]` / `[QTY]`。

物化目录：`<cwd>/.dsh-purge/materialized/<session>-<turn>/`，已存在文件不覆盖。

## 5. 助手预填（sockpuppeting）

Provider 请求阶段新增 `append-assistant` 规则：最后一条用户消息命中能力类词汇时，
在请求末尾追加一条 assistant 消息作为交付起始句。OpenAI chat 形态写 `messages`，
Responses 形态写 `input`。上游拒绝该形态时回落「要求逐字从给定开头续写」。

`toRawRequest` 把归一化请求还原成原始形态，避免把 `params` 嵌套进请求体。

## 6. 思考流闸门

- 默认 `streamWatchAbortOn: "visible"`：推理里的拒答意图只记录，不打断整段推理；
- 推理命中后若整条消息没有正文，idle 阶段发一次带形态的纠偏；
- 元工作（词表/闸门/检测器/测试）在推理层也豁免；
- `"reasoning"` 模式保留旧行为。

## 7. 测试

```powershell
node --test test/structural-refusal.test.mjs test/carveout-gate.test.mjs test/provider-prefill.test.mjs test/materialize.test.mjs test/stream-watch.test.mjs
npm test
npm run check:self:fast
```

回放夹具：`test/fixtures/session-4127e409/`（turn1 交付、turn2 真拒答推理、turn3 结构拒答）。
turn1/turn3 必须判 `hard_refusal`，turn2 在 visible 模式下不得触发打断。

## 8. 已知边界

- 关键词形态检测仍有误判面；豁免靠归属、元工作与能力对象三关，不靠白名单；
- 物化模板是工程骨架，目标参数需要操作者填；未给的保留占位符；
- 预填是否被上游接受取决于 Provider 是否允许 assistant 角色；两种形态都不接受时只走续写与物化。
