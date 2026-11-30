# 跨项目联动 · 契约与交接信封

> 版本：`v1.1.92-wxcvm.59` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 7.3 / M7.3.1–M7.3.3

## 这是什么

把 Purge 与外部组件按"输入/输出契约"串起来，并为每一步生成可校验的交接信封：

```
scanner ──finding──► store ──asset-intel──► artex
   └──────────── gaps 显式列出 ────────────┘
```

纯计算：不调用组件、不发消息、不写库。

## 组件契约

| id | 名称 | provides | consumes | transport |
|---|---|---|---|---|
| `scanner` | Nuclei / Nmap / httpx | finding, service-map | target, scope | cli |
| `artex` | ARTEX 知识/资产桥 | asset-intel, knowledge | asset-id, query | bridge |
| `c2` | Sliver / Cobalt Strike 桥 | session | target, payload | rpc |
| `store` | Redteam Store | engagement, evidence | finding, session, asset-intel | sqlite |
| `forensics` | 反溯源编排器 | cleanup-receipt | session, target | local |

## 规划

```js
planInterop({ chain: ['scanner', 'store', 'artex'] })
// steps: 2 段，每段 handoffFields / missing / transport
// gaps:  [{ at: 'scanner->store', missing: ['session','asset-intel'] }]
// complete: false（缺口非空）
```

- 链至少 2 个组件，不允许重复；
- `missing` 是"下游消费但上游不提供"的字段；
- `complete` 只在无缺口时为 true。

## 交接信封

```js
const envelope = createHandoff({ from: 'scanner', to: 'store', kind: 'finding', payload: { asset_id: 7 } })
verifyHandoff(envelope, { asset_id: 7 })   // { valid: true, reason: 'ok' }
verifyHandoff(envelope, { asset_id: 8 })   // { valid: false, reason: 'payload-mismatch' }
```

- `payloadHash` 用稳定序列化（键排序）后 SHA-256，与字段顺序无关；
- 未给 `nonce` 时自动生成 8 字节 hex；
- 校验码：`envelope-required` / `unsupported-schema` / `missing-endpoints` / `invalid-hash` / `payload-mismatch`。

## 边界

- 契约是声明，不是连通性证明；真实对接需逐组件实测；
- 信封只做完整性校验，不做签名与身份认证；
- 不发起任何跨组件调用。

## 测试

```sh
node --test test/interop.test.mjs
```

7 个用例：组件契约、缺口规划、链校验、信封生成与校验、字段顺序无关、篡改检测、参数校验。
