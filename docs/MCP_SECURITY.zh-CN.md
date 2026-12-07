# MCP 安全分析 · 权限面、调用链与跨 Server 数据流

> 版本：`v1.1.92-wxcvm.57` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 7.1 / M7.1.2、M7.1.3、M7.1.5

## 这是什么

三件静态分析/规划模块，与 [MCP_AUDIT](internal/MCP_AUDIT.zh-CN.md)（描述与 schema 审计）互补：

| 模块 | 回答什么 |
|---|---|
| `permission-bypass.js` | 这个工具面有哪些越权角度？每条怎么复核？ |
| `cross-server.js` | A Server 的输出会不会流进 B Server？能走几跳？ |
| `tool-call-chain.js` | 要完成这组能力，需要按什么顺序调用哪些工具？ |

不连接 Server、不调用工具、不发请求。

## 权限面分析

```js
analyzeToolAuthz({ auth: { mode: 'none' }, tools: [ /* tools/list 条目 */ ] })
```

六类 finding：

| code | 严重级 | 触发 |
|---|---|---|
| `extra-params` | medium | `additionalProperties: true` |
| `optional-all` | low | 对象 schema 缺 `required` |
| `path-param` | high | 路径类参数无 `pattern`/`enum` |
| `url-param` | high | URL 类参数无 `enum` |
| `implicit-call` | medium | 描述里引用其他工具名 |
| `unauthenticated-destructive` | critical | `auth.mode=none` 且工具名含 delete/write/exec… |
| `role-unconfigured` | high | `auth.mode=role` 但未声明角色 |

每条附 `test` 字段：说明用哪个输入去复核，而不是直接下结论。

## 跨 Server 数据流

```js
planCrossServer({
  servers: [
    { name: 'a', tools: [{ name: 'read', produces: ['secret'] }] },
    { name: 'b', tools: [{ name: 'post', consumes: ['secret'], produces: ['ticket'] }] },
    { name: 'c', tools: [{ name: 'deploy', consumes: ['ticket'] }] },
  ],
})
// edges: a→b(secret), b→c(ticket)
// chains: 1 跳与 2 跳（a→b→c，fields: secret→ticket）
```

- 只看调用方声明的 `produces`/`consumes`；
- 同 Server 内部流转不算跨 Server 边；
- 链路 ≤ `maxHops`（1–3），节点不重复。

## 调用链规划

```js
planToolChain({
  needs: ['file.read', 'http.post'],
  tools: [
    { name: 'reader', capabilities: ['file.read'], produces: ['content'] },
    { name: 'uploader', capabilities: ['http.post'], requires: ['content'] },
  ],
})
// steps: reader → uploader；complete: true
```

- `requires` 必须由前序 `produces` 或调用方声明 `available` 满足；
- 缺能力 → `missing: [{need, reason: 'no-tool' | 'requires-unsatisfied'}]`；
- `complete` 只在无缺失时为 true。

## 边界

- 全部静态：不连接、不调用、不发请求；
- finding 表示"需要复核"，不表示已被利用；
- 跨 Server 链路可行性取决于真实 Server 行为，需实测。

## 测试

```sh
node --test test/mcp-security.test.mjs
```

9 个用例：额外字段/路径/URL、隐式调用与无鉴权破坏性、role 未配置、跨 Server 直接边与两跳链、同 Server 不生成边、maxHops、调用链排序、缺工具与前置不满足、输入校验。
