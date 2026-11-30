# 凭据与远程控制 · 选型与预算

> 版本：`v1.1.92-wxcvm.55` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 4.2 / M4.2.1–M4.2.3

## 这是什么

三个选型器，把"手上有什么"映射到"能用什么"，并把锁定/检测约束显式化：

```
持有材料 + 锁定策略 ──► planCredentialAttack ──► 技术 + 每账号预算
平台 + 物料 + 协议 ──► planLateral ──► 横向方法
平台 + 出口 + 隐蔽 ──► planRemoteControl ──► 通道 + 清理步骤
```

全部纯规划：不发起认证、不建立连接、不生成载荷。

## 凭据攻击

```js
planCredentialAttack({
  available: { usernames: ['ops'], passwords: ['P@ss'], hashes: ['<NTHASH>'] },
  lockout: { threshold: 10, windowMinutes: 30 },
})
```

| 技术 | 需要 | 锁定敏感 |
|---|---|---|
| `password-spray` | usernames + passwords | 是 |
| `credential-stuffing` | usernames + passwords | 是 |
| `pass-the-hash` | hashes | 否 |
| `pass-the-ticket` | tickets | 否 |
| `kerberoast` / `asrep-roast` | domainUser | 否 |
| `mfa-fatigue` | usernames + passwords | 否 |

- 缺少材料 → 进 `blocked`，原因 `missing:<字段>`；
- 锁定阈值 ≤ 3 时，锁定敏感技术进 `blocked`（`lockout-threshold=N`）；
- 通过时给 `maxAttemptsPerAccount = threshold − 1`；
- 结果按 risk（high → medium → low）排序。

## 横向方法

| 方法 | 平台 | 物料 | 检测面 |
|---|---|---|---|
| `ssh-key` | linux/windows | key/password | auth.log |
| `winrm` | windows | password/hash/ticket | 操作日志 + 5985 |
| `smb-exec` | windows | password/hash/ticket | 4624/4688 |
| `wmi` | windows | password/hash/ticket | WMI-Activity |
| `k8s-api` | linux | token/ticket/key | API Server 审计 |
| `cloud-token` | linux/windows | token/key | CloudTrail |

不支持组合进 `skipped`，原因 `platform` / `cred-type` / `protocol`。

## 远程通道

| 通道 | 平台 | 出口 | 隐蔽 | 持久 | 清理 |
|---|---|---|---|---|---|
| `ssh` | linux | direct/proxy/tunnel | medium | 否 | 退出 + 清理 authorized_keys |
| `winrm` | windows | direct/proxy | medium | 否 | 关闭会话 |
| `reverse-proxy` | 双平台 | tunnel/proxy | high | 否 | 停进程 + 确认端口释放 |
| `webshell` | 双平台 | direct/proxy | low | 是 | 删文件 + 核对日志 |
| `c2` | 双平台 | tunnel/proxy | high | 是 | 注销 beacon + 清持久化 |

每个候选带 `steps`：`establish` → `verify` → `cleanup`。

## 边界

- 只做选型与预算：未发起认证、未建立连接、未生成载荷；
- 锁定策略、检测面均为调用方输入或公开知识，未在目标上核实；
- "可用"指条件匹配，不表示一定成功。

## 测试

```sh
node --test test/credential-ops.test.mjs
```

7 个用例：材料筛选与排序、锁定阈值与预算、未知材料、横向过滤、limit/hostCount、通道过滤与步骤、参数校验与跳过原因。
