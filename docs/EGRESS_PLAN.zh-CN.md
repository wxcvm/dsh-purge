# 出口链规划 · 只规划不建连

> 版本：`v1.1.92-wxcvm.44` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 6.1 / M6.1.1–M6.1.2

## 这是什么

把一组出口节点排成 `entry → relay… → exit` 的多跳链，给出可解释评分与拒绝原因。
**纯计算**：不建连接、不探测、不读代理运行时、不写配置。

## 用法

```js
import { planEgress, nodesFromProxyPool, normalizeNode } from './lib/redteam/egress-plan.js'

const report = planEgress([
  { id: 'entry-jp', protocol: 'socks5', host: '10.0.0.1', port: 1080, region: 'jp', role: 'entry', healthy: true },
  { id: 'relay-hk', protocol: 'http',   host: '10.0.0.3', port: 8080, region: 'hk', role: 'relay', healthy: true },
  { id: 'exit-sg',  protocol: 'socks5', host: '10.0.0.2', port: 1080, region: 'sg', role: 'exit',  healthy: true },
], { maxHops: 3, maxPlans: 10 })
```

输出：

```jsonc
{
  "schemaVersion": 1,
  "nodeCount": 3,
  "plans": [
    { "rank": 1, "id": "chain-1a2b3c4d", "nodes": ["entry-jp","relay-hk","exit-sg"],
      "hops": 3, "score": 95, "distinctRegions": 3,
      "reasons": ["hop-penalty:-10","distinct-regions:+15","weight:+20"] }
  ],
  "rejections": [],
  "truncated": false,
  "summary": { "plans": 1, "bestScore": 95, "rejected": 0, "verifiedHealth": 3, "unknownHealth": 0 }
}
```

## 节点形状

| 字段 | 必填 | 说明 |
|---|---|---|
| `protocol` | 是 | `http` / `https` / `socks5` |
| `host` | 是 | 不含空格、`@`、`/`；长度 ≤ 255 |
| `port` | 是 | 1–65535 |
| `id` | 否 | 默认 `protocol://host:port`，长度 ≤ 128 |
| `role` | 否 | `entry` / `relay` / `exit` / `any`（默认 `any`） |
| `region` | 否 | 用于区域多样性评分与 `requireDistinctRegions` |
| `weight` | 否 | 0–1，默认 1 |
| `healthy` | 否 | 只接受显式 `true`/`false`；缺省为「未验证」 |

## 评分口径

```
基础分 70
− (hops − 2) × 10
+ 15  全链路区域互不相同
+ round(平均 weight × 20)
− 20  任一节点健康度未验证
clamp 0..100
```

评分是**结构启发式**，不代表链路真实可达、匿名强度或出口 IP 纯净度。

## 拒绝原因

| reason | 触发条件 |
|---|---|
| `no-entry` / `no-exit` | 没有可用（非 `healthy:false`）的入口/出口 |
| `entry-equals-exit` | 同一节点同时当入口与出口 |
| `duplicate-endpoint` | 链内出现相同 `host:port` |
| `duplicate-node` | 链内出现相同 node id（构造期过滤） |
| `region-collision` | `requireDistinctRegions` 下区域缺失或重复 |
| `mihomo-profile-not-direct` | 代理池 profile 是 mihomo 链式，不能当直连节点 |
| `incomplete-profile` / `invalid-profile` | 代理池条目缺 host/port/protocol 或不是对象 |

## 与现有代理池的关系

`nodesFromProxyPool(profiles)` 只做**形状映射**：接受 `{name, protocol, host, port}` 这类直连 profile，
跳过 `kind: 'mihomo' | 'mihomo-chain'` 与不完整条目。它不读取 `proxy-pool.json`、不启动引擎、不改配置；
真正的连接仍由现有 `proxy-pool` / `proxy-network` 负责。

## 测试

```sh
node --test test/egress-plan.test.mjs
```

8 个用例：节点校验、评分对健康度/区域/跳数敏感、确定性计划、入口=出口与重复端点拒绝、
区域约束、不健康排除与截断标记、`buildChains` 契约、代理池映射与跳过原因。

## 下一步（未实施）

- M6.1.3 `traffic-obfuscator`：隧道形态与流量特征随机化
- M6.1.4 `ban-evasion`：IP/UA 轮换与节奏控制
- M6.1.5 `vps-orchestrator`：节点部署/销毁编排
