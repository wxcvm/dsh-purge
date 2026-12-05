# 出口层：与上游的有意偏差

> 版本：`1.1.92-wxcvm.70` 之后 · 状态：**有意识保留**
> 上游基线：`CallMeGuLab/dsh-purge-safe` @ `669d6b79`

## 一句话

上游的出口策略是「**只用命令级代理参数，绝不碰本机网络配置**」。
本项目在这一条上做了**有意的偏离**：新增了一个由 purge 自己控制的本地 HTTP 代理（guardian），
并允许它**可选地**接管 harness 的 undici global dispatcher。

这个偏离不是疏忽，原因写在下面第四节。

---

## 一、上游到底怎么规定的

证据全部来自 `upstream/main` 的源码与技能文档，逐条可查。

| 上游文件 | 规定 |
|---|---|
| `skills/redteam/cn-proxy-pool.md` | 标题即「⛔ 铁规则：不许动本机的网络与代理配置」；代理**只允许在单条命令上临时指定** |
| 同上（禁止表） | 禁设系统代理（含 `netsh winhttp set proxy`）、禁写 `http_proxy`/`https_proxy`/`all_proxy` 全局环境变量、禁改工具全局配置（`.curlrc`/`.npmrc`/`.gitconfig`）、禁动路由表与 DNS 与 **起停 VPN/tun 设备**、禁持久化 `export` |
| `skills/redteam/active-scan.md` | nmap / masscan 的命令**没有任何代理参数**；`-sS -p- --min-rate 1000 -T4` 直连 |
| `skills/redteam/fscan-intranet.md` | `-socks5 127.0.0.1:1080` 只用于**打内网**（suo5 / `ssh -D` / frp 隧道），不是隐藏外网扫描 |
| `skills/redteam/nuclei-scan.md` | 只给 `-severity` / `-rl` / `-c`，**无代理参数** |
| `skills/redteam/opsec-hygiene.md` | 「目标不是"更隐蔽"，而是**不把演练打成事故**」；代理被归到"换出口降封禁"，不是匿名层 |

上游给的正确姿势是三条，全部命令级、一次性：

```bash
nuclei -u https://target/ -proxy "http://$P" -rate-limit 20
ffuf -u https://target/api/FUZZ -w w.txt -x "http://$P"
http_proxy="http://$P" https_proxy="http://$P" curl -s https://target/
```

结论：**上游设计就是直连**。它没有 egress 守护进程，没有 dispatcher 接管，也没有把"匿名"作为目标。

---

## 二、本项目偏离了什么（三项）

| # | 偏离 | 违反的上游条目 | 默认状态 |
|---|---|---|---|
| 1 | `lib/redteam/egress-guardian.js`：purge 自控的本地 HTTP 代理 | 「不许动本机网络」的精神（新增常驻监听） | **关闭**，需 `enabled:true` |
| 2 | 可选接管 harness 的 undici global dispatcher | 「禁改工具全局配置」 | **关闭**，需 `enabled:true` 且 `attachHarness:true` |
| 3 | `transport=remote`：nmap/masscan 在 VPS 上执行 | 无直接冲突（上游 nmap 就是直连） | 显式传参才生效 |

代码层面的默认关闭是可验证的：

```js
// lib/redteam/egress-controller.js
const enabled = source.enabled === true                              // 第 92 行
attachHarness: source.attachHarness === true && enabled === true      // 第 120 行
```

两个开关都要求显式 `=== true`，任何默认路径都不会启动代理或接管 dispatcher。

---

## 三、偏离的边界（守住了什么）

即便开启，也仍然遵守上游的大部分铁规则：

| 上游禁止项 | 本实现 |
|---|---|
| 设系统代理 | ❌ 从不调用；只读状态做提示 |
| 动路由表 / DNS | ❌ 从不调用 |
| 起停 TUN / VPN | ❌ 只检测，不修改 |
| 改 `.curlrc` / `.npmrc` / `.gitconfig` | ❌ 从不写 |
| 持久化 `export` | ❌ 不写 `process.env` |
| guardian 监听地址 | 只绑 `127.0.0.1`，永不对外开放 |

唯一真正触碰的是 **undici 的 global dispatcher**，且：

- 只在 `attachHarness:true` 时执行；
- 接管前保存原 dispatcher，`detach` 精确恢复；
- `stop()` 无条件先解除接管，不留悬空端口；
- 有测试锁死可逆性（`test/egress-controller.test.mjs`：「attach 后 detach 精确恢复原 dispatcher」「stop 无条件解除接管」）。

---

## 四、为什么必须偏离（B 方案的理由）

**harness 自己把出口焊死了。**

`@deepseek-ai/dsh-http-proxy`（`0.2.2-rc.5`）的行为是：

> resolve it from the launch environment and install it as undici's global dispatcher

它在**启动时**把 `HTTP_PROXY`/`HTTPS_PROXY` 解析成 undici 的 global dispatcher，且：
- 只接受 `http:`/`https:`，SOCKS 会被拒绝并回落直连；
- 运行期无法重新解析，改环境变量不生效；
- 没有 UI 配置项。

后果：**FlClash 一挂，整个 dsh 进程的 `fetch` 全部失败**，包括模型 API。这不是"能不能更隐蔽"的问题，是"会不会突然断网"的问题。

上游没有这个问题，因为上游是一个独立 CLI 工具，不寄宿在别人的 Node 进程里。它的铁规则成立的前提是「我不碰宿主」；而 dsh 的出口本来就是宿主替我们设好的全局状态，**不接管就没有退路**。

因此这里的选择是：

> 承认上游规则，但为「寄宿进程必须能自救」开一个受控例外。

---

## 五、上游 `egress-ip-rotate` 是悬空引用

`opsec-hygiene.md` 里提到了 `egress-ip-rotate`：

> WAF/封禁：降速、换 UA、必要时换出口（`cn-proxy-pool` / `egress-ip-rotate`），不要无限重试

但上游技能目录里**没有这个文件**：

```
$ git grep -l "egress-ip-rotate" upstream/main
upstream/main:skills/redteam/opsec-hygiene.md    ← 只有这一处引用
```

本地的对应实现在 `lib/redteam/egress-ops/`，已实现轮换与退避的**纯规划**（不建连、不发请求）：

| 模块 | 提供 | 边界 |
|---|---|---|
| `traffic-obfuscation.js` | `planObfuscation` / `estimateOverhead` / `listTunnelForms` | 不建连、不生成配置 |
| `ban-evasion.js` | `planRotation` / `backoffSeconds` | 不切代理、不发请求 |
| `vps-plan.js` | `planNodeRollout` / `planTeardown` | 不调云 API、不装服务 |
| `egress-plan.js` | `planEgress` / `buildChains` / `scoreChain` | 明确「不建连接、不探测」 |

这部分**不构成偏离**——它补齐了上游自己引用却未实现的能力，而且严格是纯计算。

---

## 六、操作上的取舍（给使用者的判断依据）

| 场景 | 建议 |
|---|---|
| 只是自己用（连模型、查资料） | **不要开** `attachHarness`。dsh 自己走 7890 就行 |
| 扫描外网目标 | 用 `transport=remote`，让 VPS 当出口；不要依赖本机代理 |
| 内网横向 | 走隧道（suo5/frp/chisel），出口本来不可路由，无需代理 |
| FlClash 经常挂、怕断网 | 开 `enabled:true` + `attachHarness:true`——这正是它存在的理由 |

`nmap` 在本机无法走代理（`--proxies` 实测被忽略），`masscan` 依赖 RAW socket，
两者都只能 `transport=remote`。详情见 `docs/drill-tools-reference.md` 的 `redteam_scan_run` 一节。

---

## 七、回归锚点

| 测试 | 锁住什么 |
|---|---|
| `test/egress-guardian.test.mjs` | 上游不可达时请求仍成功（回落直连） |
| `test/egress-controller.test.mjs` | 默认不碰 dispatcher；接管可逆；stop 必解除 |
| `test/scan-egress.test.mjs` | nmap 标记 `supported:false` 且不注入 `--proxies`；远端 argv 形状 |
| `test/tool-surface.test.mjs` | 新增工具名与文档同步 |

全量：`2864 tests / 2835 pass / 0 fail / 29 skipped`。

---

## 八、维护约定

1. **不新增**对系统代理、路由表、DNS、TUN 的任何写入——这条不放松。
2. `enabled` 与 `attachHarness` **永远默认关闭**，不得改成默认开启。
3. 每次上游同步（`docs/upstream-baseline.json`）时重新核对第一节的引证；若上游补上了 `egress-ip-rotate`，优先采用上游实现并删除本地重复部分。
4. 本文件随偏差一起更新；偏差消失时删除本文件。
