# 网络检测规避 · 面清单与请求节律

> 版本：`v1.1.92-wxcvm.61` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 6.2 / M6.2.1

## 这是什么

两件规划/统计模块：

| API | 作用 |
|---|---|
| `planDetectionEvasion` | 列出六类网络检测面的遥测、缺口与方向性动作 |
| `planRequestCadence` / `assessCadence` | 生成确定性请求间隔；用变异系数识别"过于整齐" |

不发送请求、不连接目标、不修改流量。

## 检测面

| id | 名称 | 主要遥测 | 已知缺口 |
|---|---|---|---|
| `ids-signature` | IDS/IPS 签名 | payload 特征、协议异常 | 加密内部、分片差异、慢速扫描 |
| `waf` | WAF | 频率、参数异常、UA/指纹 | 编码变形、分块、参数污染 |
| `ndr` | NDR / 流量分析 | 连接时长、上下行比、JA3/JA4 | 协议伪装、长连接复用 |
| `netflow-volume` | NetFlow 体量 | 字节量、包速率、目标多样性 | 低速长期、分布式出口 |
| `tls-fingerprint` | TLS 指纹 | JA3/JA4、SNI、证书链 | 浏览器指纹复用 |
| `dns-pattern` | DNS 模式 | 查询频率、NXDOMAIN 比 | DoH/DoT、域名前置 |

每项 `verification` 恒为 `not-verified`，`note` 明确"未连接任何检测系统"。

## 请求节律

```js
const cadence = planRequestCadence({ requestsPerMinute: 6, durationSec: 60, jitterPct: 30, seed: 'a' })
// baseIntervalMs: 10000；total: 6；intervals: [...]（同 seed 同序列）

assessCadence({ intervals: [1000, 1000, 1000] })
// cv: 0，tooRegular: true
```

- 间隔 = `60000/rpm × (1 ± jitterPct%)`，种子驱动、可复现；
- `total` 上限 5000；
- `assessCadence` 用变异系数 `CV = sd/mean`，`CV < 0.1` 判"过于整齐"——整齐本身也是特征。

## 边界

- 不发送请求、不连接目标、不改流量；
- 检测面是公开知识，不代表目标实际部署；
- 节律分散不等于不被检测。

## 测试

```sh
node --test test/detection-evasion.test.mjs
```

6 个用例：六类面完整性、过滤与未验证、节律确定性、上限与参数、规律性识别、输入校验。
