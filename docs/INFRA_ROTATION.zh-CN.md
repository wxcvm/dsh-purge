# 基础设施轮换 · 域名、CDN 与证书

> 版本：`v1.1.92-wxcvm.62` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 6.2 / M6.2.2

## 这是什么

三件排程/规划模块，覆盖恶意基础设施的运维面：

| API | 作用 |
|---|---|
| `planDomainRotation` | 域名轮换窗口、TTL 建议与回退位 |
| `planCdnFronting` | CDN 前置五步：源站隔离 / Host / TLS / 头卫生 / 缓存 |
| `planCertificateLifecycle` | 证书签发/部署/监控/续期/吊销与续期时间 |

不注册域名、不改 DNS、不申请证书。

## 域名轮换

```js
planDomainRotation({ domains: ['a.example.com','b.example.com'], rotationDays: 14, startDate: '2026-01-01T00:00:00Z', ttlSeconds: 300 })
// windows: a 01-01→01-08（switch-to-next），b 01-08→01-15（retire-or-reissue）
```

- 每域名占用 `rotationDays / 域名数` 天；
- TTL 60–86400 秒，默认 300；
- 指导项：提前解析、短 TTL、保留回退域名。

## CDN 前置

```js
planCdnFronting({ origins: ['10.0.0.1'], cdn: 'edge-cdn', hostHeader: 'front.example.com' })
```

五步各带 `check`：

1. `restrict-origin`：源站只允许 CDN 回源段；
2. `set-host-header`：回源 Host 固定；
3. `tls-mode`：前端/回源分别配证书，回源不跳过校验；
4. `header-hygiene`：不透传内部头；
5. `cache-rules`：敏感路径不缓存。

## 证书生命周期

```js
planCertificateLifecycle({ domains: ['front.example.com'], challenge: 'dns-01', renewBeforeDays: 30, startDate: '2026-01-01T00:00:00Z' })
// nextRenewalAt: 2026-03-02（90 − 30 = 60 天后）
```

- 支持 `letsencrypt` / `zerossl` / `other`，挑战 `dns-01` / `http-01`；
- `renewBeforeDays` 1–89；
- 五步：issue → deploy → monitor → renew → revoke。

## 边界

- 全部为排程/规划：未注册、未改 DNS、未申请证书；
- 源站隔离必须在真实网关上验证；
- 吊销与私钥处置需按实际 CA 流程执行。

## 测试

```sh
node --test test/infra-rotation.test.mjs
```

5 个用例：轮换窗口与校验、CDN 五步、证书续期计算、http-01 与参数校验。
