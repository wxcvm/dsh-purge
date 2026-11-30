# 反取证扩展 · 日志伪造 / 监控规避 / 身份档案

> 版本：`v1.1.92-wxcvm.49` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 5.2 / M5.2.1、M5.2.3、M5.2.5

## 这是什么

三个纯本地模块，补齐反取证从"删痕迹"到"造痕迹 / 看监控 / 换身份"的三角：

| 模块 | 做什么 | 不做什么 |
|---|---|---|
| `log-forgery.js` | 生成 syslog / Windows Event XML 文本；生成时间线回填计划 | 不写文件、不改系统日志、不调用系统 API |
| `monitoring-evasion.js` | 列出 Sysmon/EventLog/EDR/AMSI/auditd/journald/eBPF/历史 的遥测与已知缺口 | 不连监控系统、不执行命令、不声称验证过 |
| `identity-spoof.js` | 由 seed 确定性生成主机名/用户名/MAC/UA/SSH 标识/时区/UUID | 不改网卡、不改主机名、不写配置 |

## 日志伪造

```js
import { forgeSyslogEntry, forgeWindowsEventXml, planLogBackfill } from './lib/redteam/anti-forensics-ext/index.js'

forgeSyslogEntry({
  timestamp: '2026-01-02T03:04:05Z', host: 'host-01', app: 'sshd', pid: 4242,
  message: 'Accepted publickey for ops', facility: 'auth', severity: 'info',
})
// <38>Jan  2 03:04:05 host-01 sshd[4242]: Accepted publickey for ops

forgeWindowsEventXml({ eventId: 4688, provider: 'Microsoft-Windows-Security-Auditing',
  timestamp: '2026-01-02T03:04:05Z', computer: 'WIN-01', data: { NewProcessName: 'C:\\...' } })

planLogBackfill({ entries: [{ msg: 'a' }], start: '2026-01-01T00:00:00Z', intervalSeconds: 30,
  line: (entry, ts) => ts + ' ' + entry.msg })
```

口径：

- host / app / message 必须单行（含换行直接拒绝），避免意外注入多行位置；
- PRI 由 `facility*8 + severity` 计算，未知名抛错；
- Event XML 的 `TimeCreated` 统一 UTC；
- 回填上限 500 条，`line` 回调返回空串即报错。

## 监控规避规划

```js
planEvasion({ platform: 'linux' })
// items: [{ id, name, telemetry, gaps, actions, risk, verification: 'not-verified' }]
```

八类监控面：`windows-sysmon`、`windows-eventlog`、`windows-edr-hooks`、`windows-amSI-etw`、`linux-auditd`、`linux-journald`、`linux-ebpf`、`linux-history`。
每个条目给出遥测项、已知缺口、方向性动作与风险级；**全部标 `not-verified`**，`note` 明确"未连接任何监控系统"。

## 身份档案

```js
const id = generateIdentity({ seed: 'engage-01', platform: 'linux' })
verifyIdentity(id)   // { valid: true, errors: [] }
```

- 同 seed 同输出（FNV-1a 哈希 → mulberry32）；
- 主机名 ≤ 15 字符（NetBIOS 长度）；
- MAC 首字节置本地管理位、清组播位；
- UUID 为 v4 形态（version=4、variant=10xx）；
- `verifyIdentity` 逐字段报告错误码：`hostname` / `username` / `mac` / `mac-multicast` / `mac-not-local` / `userAgent` / `sshClient` / `timezone` / `uuid`。

## 边界

- 三个模块都不写盘、不改系统、不联网；
- 日志伪造产出的是**文本**，落盘与时间线一致性由调用方在实际演练环境中自行负责；
- 监控规避是知识库，不构成"已绕过"的结论；
- 身份档案只保证格式合法与确定性，不代表目标环境会接受。

## 测试

```sh
node --test test/anti-forensics-ext.test.mjs
```

6 个用例：syslog PRI/时间/单行校验、Event XML 结构与空 EventData、回填间隔与上限、监控面过滤与未验证标注、身份确定性与格式、逐字段错误码。
