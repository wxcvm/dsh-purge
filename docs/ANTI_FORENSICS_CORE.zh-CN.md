# 反溯源核心层 · 可执行 / 自洽 / 可复核

> 版本：`v1.1.92-wxcvm.73+` · 对应 [七层计划](MASTER_PLAN_7LAYER.zh-CN.md) Phase 5.4

## 这一层解决什么

旧实现是三件事凑在一起：能力清单（约 22 条）、一次一条 `exec()`、以及写到
`%TEMP%/anti-forensics-audits/*.jsonl` 的明文审计。结果是：清 Security 通道只会写
1102、删 wtmp 立刻被 `last` 看见、审计日志里躺着 `wevtutil cl Security` 原文。

现在拆成四个可执行模块：

| 模块 | 做什么 | 不做什么 |
|---|---|---|
| `emit.js` | 每阶段合并成一次 spawn；Windows 走 `-EncodedCommand`，Linux 走 `bash -s` + stdin | 不保证不触发 EDR 用户态钩子 |
| `coherence.js` | 清除副作用的前置/后置修复与残留声明 | 不伪造"已一致" |
| `verify-probe.js` | 只读命令 + 判据 → `cleared`/`residual`/`unknown` | 不执行清除，不猜 |
| `audit-vault.js` | 默认内存；落盘必须 32 字节密钥，AES-256-GCM，只存类别与摘要 | 不存命令原文、不存绝对路径 |

## 命令发射

```js
import { emitPhase, parsePhaseReport } from './lib/redteam/anti-forensics/index.js'

const phase = emitPhase({ platform: 'windows', commands: ['wevtutil cl Security', 'fsutil usn deletejournal /d /n C:'] })
// mode=encoded-command, argvLeak=false；payload 是 UTF-16LE base64，解码后是带 try/catch 的脚本
```

- Windows：`powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand <payload>`；
  脚本里每条命令包 `try/catch` 并输出 `[purge] <n> ok|fail`，回执按行解析，不需要比对命令原文；
- Linux：`bash -s` + stdin，`argv` 只有 `-s`；脚本头 `export HISTFILE=/dev/null`；
- 命令正文不进 `argv`，减少 4688 / Sysmon EID1 / auditd `execve` 的参数记录面。

**前提**：ScriptBlockLogging（4104）会把解码后的脚本文本记进事件日志。所以
`ps-logging-disable` 必须在主脚本之前执行，且它本身属于"静默遥测"阶段。

## 一致性修复

`planCoherence({ capabilities, platform })` 返回 `phases.pre` / `phases.post` / `unresolved`：

| 清除动作 | 副作用 | 修复 |
|---|---|---|
| 清 Security / System | 1102 / 104「审计日志被清除」 | 前置 `auditpol /clear /y`，两条事件都不再产生 |
| 删 `.evtx` 文件 | 注册表指向缺失文件 | 只 `wevtutil cl`，绝不删文件 |
| `usn deletejournal` | journal ID 变化可被比对 | 紧跟 `fsutil usn createjournal m=33554432 a=1048576 C:` |
| 删 Amcache.hve | 文件消失本身就是痕迹 | 保留文件，只清 AppCompat Store 条目 |
| `SetFileTime` | `$SI` 与 `$FILE_NAME` 不一致 | 无 FO 写入能力时进 `unresolved: si-fo-divergence`，不谎报 |
| `rm /var/log/wtmp` | `last` 显示 "wtmp begins" 空洞 | `utmpdump` 导出 → 裁剪 → `-r` 回写 |
| `rm /var/log/lastlog` | 稀疏文件重建全空 | `dd` 按 `struct lastlog`（292 字节）原位清零 |
| `journalctl --vacuum` | 序列号区间断裂 | `--rotate` → `--vacuum` → `--rotate` → `--header` 校验 |
| 删 `.bash_history` | 只有一个用户没历史 | `HISTFILE=/dev/null` + 回填无害条目 + 时间对齐 |
| `shred` / `cipher /w` | SSD / CoW 上不保证 | 只登记 `copy-on-write-or-ssd` |

`unresolved` 条目**不允许**并入 `cleared`，出现在 `coherence.unresolved` 与
`verification.residuals` 两处。

## 只读复核

```js
import { probesFor, judgeProbe, evaluateProbes } from './lib/redteam/anti-forensics/index.js'

const probes = probesFor({ platform: 'windows', capabilities: ['eventlog-security'] })
// wevtutil gli Security → numberOfRecords 为 0 才算 cleared
```

判据是数据：`records-zero` / `journal-present` / `false` / `zero` / `absent` /
`under:<n>` / `lines-under:<n>` / `under:<n>M`。解析失败一律 `unknown`。

`evaluateProbes` 的 `complete` 只在全 `cleared` 时为 true；`unknown` 不计入。

直接跑：

```sh
node scripts/forensics-probe.mjs
node scripts/forensics-probe.mjs --capability eventlog-security --json
```

## 审计存储

```js
import { AuditVault } from './lib/redteam/anti-forensics/index.js'

const vault = new AuditVault({})                                  // 纯内存，不落盘
const sealed = new AuditVault({ dir, key, persist: true })        // AES-256-GCM 逐行
vault.destroy()                                                   // 三遍随机覆写 + unlink
```

- 密钥：`key` 参数或 `DSH_PURGE_AUDIT_KEY`（64 hex）；`new AuditVault({ dir, key, persist: true })` 即 AES-256-GCM 落盘；
- 条目字段：`type / capabilityId / status / commandClass / commandDigest / duration`；
- 文件名 `vault.bin`；
- 回滚回执是独立文件 `${auditId}.ops`（权限 0600），给 `auditDir` 时生成，含 `reversalCmd`，供 `rollback()` 读取。

## 契约变更

| 项 | 旧 | 新 |
|---|---|---|
| `executeFullCleanup` | `confirm` 参数 | 已移除；`strategy:'preview'` 为预览分支 |
| `redteam_forensics` | `action` | `status` `preview` `execute` `capability` `rollback` `verify` `derive` `guard` `endpoint` `self` `self-plan` |
| 返回体 | `cleaned/failed/report` | 增 `coherence`、`verification`、`endpoint` |
| `eventlog-purge-windows` | 实际只清 Application | 经 `eventlog-core` 清 Application + System + Security |

## 真机验收

```powershell
# 清除前后对比（只读）
wevtutil gli Security
fsutil usn queryjournal C:
node scripts/forensics-probe.mjs --platform windows
```

```bash
# Linux：只读
last -f /var/log/wtmp | wc -l
journalctl --disk-usage
node scripts/forensics-probe.mjs --platform linux
```

## 校验与参数

- 事件转发在线时，`wecutil gr` / `grep '@@'` 的输出进 `residual` 证据；
- EDR 自保护拒绝时记 `residual:protected-process`，处置走 `live-guard` 的 `abort` 分支；
- `shred` / `cipher /w` 在 SSD、btrfs/zfs 上的实际效果由 `verify-probe` 判定，未过判据记 `copy-on-write-or-ssd`；
- 非 Admin/root 返回 `permission-denied`，该能力进 `failed[]`，`verification.unknown` 同步增加。

---

## P1：图谱 / 痕量推导 / 阶段 / 采集检测 / 端点

### 取证面图谱（`artifact-graph.js`）

`ARTIFACTS` 现为 **Windows 74 条 / Linux 70 条**，每条带 `phase`、`capability`、
`kind`（file/registry/channel/service/journal/process）、`forensicTools`、
`coherenceGroup`、`derivedFrom`。

```js
import { listArtifacts, phaseSummary, getArtifact } from './lib/redteam/anti-forensics/index.js'

phaseSummary('windows')   // { total: 74, byPhase: { 2:2, 3:13, 4:6, 5:4, 6:35, 7:14 } }
phaseSummary('linux')     // { total: 70, byPhase: { 1:6, 3:15, 4:23, 5:3, 6:23 } }
listArtifacts('linux', { phases: [3] })
getArtifact('win-usn-journal').coherenceGroup   // 'mft'
```

`anti-forensics-posture.js` 改为读图谱，并且 `_artifactExists` 换成逐段展开的
多级通配（旧实现只认第一个通配符后的单段，`C:\Users\*\AppData\Local\*\x` 会误判）。

### 痕量推导（`trace-derive.js`）

吃已执行的命令/工具记录，吐受影响的取证面。**这是"从做过什么反推留了什么"的那一层**，
不是静态清单。

```js
deriveTraces({ platform: 'windows', executed: [{ command: 'wevtutil cl Security' }] })
// artifacts: win-eventlog-security, win-usn-journal, win-mft …
deriveCapabilities({ platform: 'linux', executed: [{ command: 'ssh root@[TARGET_IP]' }] })
// capabilities: syslog-erase-linux, wtmp-erase, lastlog-erase, shellhistory-cleanup …
```

- 规则 28 条（Win 13 / Linux 15），每条带 `reason`；
- `commandDigest` 只留摘要，不留命令原文；
- 没有任何规则命中的命令落 `unknown`，但仍会记 shell 历史——避免"以为清干净了"。

### 阶段（`phase-plan.js`）

0 盘点 → 1 静默遥测 → 2 内存 → 3 日志 → 4 文件/历史 → 5 文件系统一致性 →
6 索引/数据库 → 7 网络面 → 8 恢复遥测 → 9 复核。

```js
planPhases({ capabilities, artifacts, maxParallel: 4 })
// phases[].gate: none|warn|block；waves 按 parallel 切
phaseGate({ phase: { id: 3, gate: 'block', name: '日志通道与 syslog' }, failed: true })
// { proceed: false }
```

`block`：前序失败即停，后续阶段进 `blocked`。

### 采集检测（`live-guard.js`）

19 条签名：Volatility / winpmem / FTK / KAPE / Velociraptor / Sysmon / WEC /
CrowdStrike / SentinelOne / Carbon Black / auditd / Falco / Tetragon / tcpdump /
日志转发代理 / journal-upload / rsyslog `@@`。

```js
analyzeLiveGuard({ platform: 'windows', processes: ['volatility.exe -f mem.raw'] })
// level: 'abort', blocked: true
analyzeLiveGuard({ platform: 'windows', services: ['Sysmon64'] })
// level: 'watch'
collectCommands('linux')   // 三条只读盘点命令
```

`abort`：采集进程会把清除动作本身记下来，清除改走离线/内存路径。

### 端点（`endpoint.js`）

```js
resolveEndpoint({ endpoint: 'tunnel:7', tunnels: [{ id: 7, status: 'active', kind: 'socks5', listen: '127.0.0.1:1080' }] })
// argv: ['socks5','127.0.0.1:1080'], stdin: true
resolveEndpoint({ endpoint: 'tunnel:9', tunnels: [] })
// ok: false, error: 未登记的通道：9（不新开连接）
```

复用已登记通道；ssh 用 `ssh -T -o BatchMode=yes <host> bash -s`，命令正文走
stdin，argv 里没有正文。`endpointSupports` 在真实执行时校验本机平台一致性。

### 工具入口

`redteam_forensics` 的 `action` 新增三项：

| action | 输入 | 输出 |
|---|---|---|
| `derive` | `executed`（JSON 数组）、`platform` | 能力集 + 阶段 + 一致性 + waves |
| `guard` | `processes` / `services` / `configs`（逗号分隔） | level、findings、该跑的盘点命令 |
| `endpoint` | `endpoint`（local/ssh:/tunnel:/c2:） | 解析结果或"未登记"错误 |

`execute` 支持 `capabilities` 覆盖（通常直接吃 `derive` 的产物），`max_parallel` 控制阶段内并发。

## 测试

```sh
node --test test/anti-forensics-core.test.mjs
node --test test/anti-forensics-*.test.mjs
```
