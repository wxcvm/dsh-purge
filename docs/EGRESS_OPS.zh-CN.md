# 出口运维规划 · 形态、轮换与节点生命周期

> 版本：`v1.1.92-wxcvm.52` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 6.1 / M6.1.3–M6.1.5

## 这是什么

三个规划模块，与 [EGRESS_PLAN](EGRESS_PLAN.zh-CN.md)（链路枚举）互补：

| 模块 | 回答什么 | 不做什么 |
|---|---|---|
| `traffic-obfuscation.js` | 用哪种承载形态、开销多少、前置条件是什么 | 不建连、不生成配置 |
| `ban-evasion.js` | 请求如何按身份轮换、失败后如何退避 | 不切代理、不发请求 |
| `vps-plan.js` | 节点开通到销毁要做哪些检查 | 不调云 API、不装服务 |

## 承载形态

| id | 承载 | 开销 | 可检出度 | 前置 |
|---|---|---|---|---|
| `https` | tcp/443 TLS | 8% | low | domain + certificate |
| `quic` | udp/443 | 10% | low | udp reachable |
| `wss` | tcp/443 WebSocket | 12% | low | domain + certificate + ws endpoint |
| `doh` | tcp/443 HTTP/2 DNS | 60% | medium | doh resolver |
| `icmp` | icmp echo | 150% | high | raw socket privilege |
| `dns` | udp/53 | 200% | high | authoritative ns |

```js
planObfuscation({ maxOverheadPct: 20, minStealth: 'low' })
// forms: https, quic, wss（按开销升序）；其余进 rejected 并给原因

estimateOverhead({ form: 'https', payloadBytes: 1000 })
// { overheadBytes: 80, totalBytes: 1080 }
```

## 轮换与退避

```js
planRotation({ identities: [{ id: 'ip-a' }, { id: 'ip-b' }], totalRequests: 5, requestsPerIdentity: 2 })
// assignments: a,a,b,b,a

backoffSeconds({ failures: 3 })            // 16
backoffSeconds({ failures: 99 })           // 60（封顶）
backoffSeconds({ failures: 2, jitterPct: 50, seed: 'x' })  // 8..12，同 seed 同值
```

判定口径：`min(max, base × 2^failures)`，指数最多算到 16 次；抖动上限不超过 `max`。

## 节点生命周期

```js
planNodeRollout({ provider: 'acme', region: 'sg', count: 2, roles: ['egress', 'relay'] })
// 每个节点五步：provision → harden → tunnel → verify → teardown
// 每步 3 条检查项，status 恒为 planned

planTeardown({ nodes: [{ id: 'node-1' }] })
// stop-tunnel → revoke-keys → delete-resources → verify-billing
```

## 边界

- 三个模块都不联网、不落盘、不调云 API；
- 规划与检查项是清单，不是"已完成"；
- 开销是估算，真实带宽与可检出性以目标网络实测为准；
- `note` 在每次返回中重复边界，避免下游误读。

## 测试

```sh
node --test test/egress-ops.test.mjs
```

8 个用例：形态过滤/排序/显式选择、开销估算、轮换分配与输入校验、退避指数与封顶与抖动确定性、节点 rollout、销毁顺序。
