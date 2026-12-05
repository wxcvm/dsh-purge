# 出口层：默认回归上游，例外必须可验证

> 版本：`1.1.92-wxcvm.71` · 状态：**默认对齐上游；受控例外显式开启**
> 上游基线：`CallMeGuLab/dsh-purge-safe` @ `669d6b79`（见 `docs/upstream-baseline.json`）

## 一句话

上游的出口策略是「**本机执行、默认直连、代理只加在单条命令上、绝不碰本机网络配置**」。
本项目以这份策略为**默认行为**，只保留一个受控例外：由 purge 自己监听的本地出口层
（guardian），用来在 FlClash 挂掉时保住 harness 的连通性。例外默认关闭，开启后**必须**
能说清楚每一次请求的真实出口；代理不可用时**不允许**把失败伪装成直连成功。

---

## 一、上游到底怎么规定的

证据全部来自 `upstream/main` 的源码与技能文档，逐条可查。

| 上游文件 | 规定 |
|---|---|
| `skills/redteam/cn-proxy-pool.md` | 标题即「⛔ 铁规则：不许动本机的网络与代理配置」；代理**只允许在单条命令上临时指定** |
| 同上（禁止表） | 禁设系统代理（含 `netsh winhttp set proxy`）、禁写 `http_proxy`/`https_proxy`/`all_proxy` 全局环境变量、禁改工具全局配置（`.curlrc`/`.npmrc`/`.gitconfig`）、禁动路由表与 DNS 与**起停 VPN/tun 设备**、禁持久化 `export` |
| `skills/redteam/active-scan.md` | nmap / masscan 的命令**没有任何代理参数**；`-sS -p- --min-rate 1000 -T4` 直连 |
| `skills/redteam/fscan-intranet.md` | `-socks5 127.0.0.1:1080` 只用于**打内网**（suo5 / `ssh -D` / frp 隧道），不是隐藏外网扫描 |
| `skills/redteam/nuclei-scan.md` | 只给 `-severity` / `-rl` / `-c`，**无代理参数** |
| `skills/redteam/vps-reverse-shell.md` | VPS 只在中转/公网监听/进内网时需要；**不是**所有扫描的远程执行机 |
| `skills/redteam/opsec-hygiene.md` | 「目标不是"更隐蔽"，而是**不把演练打成事故**」；代理被归到"换出口降封禁"，不是匿名层 |

上游给的正确姿势是三条，全部命令级、一次性：

```bash
nuclei -u https://target/ -proxy "http://$P" -rate-limit 20
ffuf -u https://target/api/FUZZ -w w.txt -x "http://$P"
http_proxy="http://$P" https_proxy="http://$P" curl -s https://target/
```

结论：**上游默认就是直连**，没有常驻出口守护进程，也没有把「匿名」当目标。
上游没有的是一个统一的 `direct_first` 开关——它靠"工具默认不带代理参数"实现同样的行为。

> [!?] `suo5-tunnel.md` 的非回环强制认证条款按上游 v0.16.1 的引用措辞落地；本轮离线，未逐字核对上游原文，下次同步时复核。

---

## 二、本项目保留了什么例外（默认全关）

| # | 例外 | 与上游的关系 | 默认状态 |
|---|---|---|---|
| 1 | `lib/redteam/egress-guardian.js`：purge 自控的本地 HTTP/SOCKS5 出口 | 新增常驻回环监听，违反「不许动本机网络」的精神 | **关闭**，需 `enabled:true` |
| 2 | 可选接管 harness 的 undici global dispatcher | 违反「禁改工具全局配置」 | **关闭**，需 `enabled:true` 且 `attachHarness:true` |
| 3 | `transport=remote`：nmap/masscan 在 VPS 上执行 | 无直接冲突（上游 nmap 也是直连） | 显式传参才生效 |

代码层面的默认关闭可验证：

```js
// lib/redteam/egress-controller.js
const enabled = source.enabled === true                              // 总开关
attachHarness: source.attachHarness === true && enabled === true      // 接管
failurePolicy = ['direct', 'fail'].includes(source.failurePolicy)
  ? source.failurePolicy
  : (source.strictEgress === true ? 'fail' : 'direct')
```

三处都要求显式开启；任何默认路径都不会启动代理或接管 dispatcher。

---

## 三、例外开启后的两条失败策略

`failurePolicy` 是这一层的核心，不是可选装饰：

| 策略 | 失败时 | 用于 | 为什么 |
|---|---|---|---|
| `direct`（默认） | 本次请求回落直连 | 主监听端口、`attachHarness` 的模型出口 | **宁可失去匿名，也不能断网**。FlClash 挂掉时模型 API 必须活着 |
| `fail` | 直接 502 / 阻止执行，绝不直连 | 严格监听端口、扫描、插件出站 | 一次「代理失败所以直连了」的静默回落，会让整批结果带上错误的出口归属 |

实现要点：

- guardian 在 `failurePolicy=fail` 时另开一个**严格监听端口**（`strictPort`），主端口永远是 `direct`；
  这样「自救」和「严格扫描」互不干扰。
- SOCKS5 监听跟随 `failurePolicy`；strict 下上游不可用即拒绝 CONNECT。
- `egress-controller.resolve()` 返回 `verified`：**只有** `upstreamHealthy === true` 且确实经过
  严格端口时才为真。`degraded`、未探测、`mode=direct` 一律 `false`。
- 扫描侧只在 `verified === true` 时跳过 TUN 守卫——否则 TUN 伪造的 `open` 会被当成代理结果入库。

---

## 四、命令级代理是正式入口，不是文档装饰

上游的「按任务选择出口」在代码里落成 `lib/redteam/egress-policy.js`：

| 能力 | 说明 |
|---|---|
| `EGRESS_TOOL_MATRIX` | 每个工具接受哪种入口、参数形状、是否原始套接字 |
| `planToolEgress(tool, entries)` | 给一条命令规划 `--proxy` / `-x` / `-socks5` 参数，或明确 `supported:false` |
| `planAllTools` / `perCommandExamples` | 面板与 `redteam_egress_status.per_command` 的注入清单 |
| `redteam_egress_status action=verify` | 用**当前那一条**出口请求固定 IP 回显，返回这次请求的真实出口地址 |

工具矩阵（与 `docs/drill-tools-reference.md` 同步维护）：

| 工具 | 代理入口 | 结论 |
|---|---|---|
| curl / ffuf / nuclei / httpx / sqlmap | HTTP 或 SOCKS5 | 按能力矩阵注入 |
| gogo / fscan | 仅 SOCKS5 | `--proxy socks5://` / `-socks5 host:port` |
| nmap | ❌ | 本机 connect 模式 `--proxies` 被忽略，只能直连或 remote |
| masscan / netspy | ❌ | RAW socket，用户态代理无法承载 |

扫描子进程的环境里会剥离 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` / `NO_PROXY`（大小写），
manifest 记录 `egress.env_proxy_stripped`——否则「命令级代理」会被继承来的 env 悄悄改写。

---

## 五、偏离的边界（守住了什么）

即使开启，也仍然遵守上游的大部分铁规则：

| 上游禁止项 | 本实现 |
|---|---|
| 设系统代理 | ❌ 从不调用；只读状态做提示 |
| 动路由表 / DNS | ❌ 从不调用 |
| 起停 TUN / VPN | ❌ 只检测，不修改 |
| 改 `.curlrc` / `.npmrc` / `.gitconfig` | ❌ 从不写 |
| 持久化 `export` | ❌ 不写 `process.env`；子进程还主动剥离 |
| guardian 监听地址 | 只绑 `127.0.0.1`，永不对外开放 |

唯一真正触碰的是 **undici 的 global dispatcher**，且只在 `attachHarness:true` 时执行，
接管前保存原 dispatcher、`detach` 精确恢复、`stop()` 无条件先解除（测试锁死可逆性）。

---

## 六、为什么需要这个例外（B 方案的理由）

**harness 自己把出口焊死了。** `@deepseek-ai/dsh-http-proxy`（`0.2.2-rc.5`）在启动时把
`HTTP_PROXY`/`HTTPS_PROXY` 解析成 undici 的 global dispatcher：

- 只接受 `http:`/`https:`，SOCKS 会被拒绝并回落直连；
- 运行期无法重新解析，改环境变量不生效；
- 没有 UI 配置项。

后果：**FlClash 一挂，整个 dsh 进程的 `fetch` 全部失败**，包括模型 API。
上游没有这个问题，因为它不寄宿在别人的 Node 进程里。

因此这里的选择是：**承认上游规则，但为「寄宿进程必须能自救」开一个受控例外**——
并且把「例外」和「扫描出站」拆成两条策略，不让自救逻辑污染扫描证据。

---

## 七、操作上的取舍

| 场景 | 建议 |
|---|---|
| 只是自己用（连模型、查资料） | **不要开** `enabled`；dsh 自己走它的出口 |
| 外网扫描 | 默认本机直连；需要换出口时用命令级代理（`per_command`） |
| 需要「代理不通就不跑」 | 开代理池严格出口（`strictEgress` → `failurePolicy=fail`） |
| 内网横向 | 走隧道（suo5/frp/chisel），出口本来不可路由，无需代理 |
| FlClash 经常挂、怕断网 | `enabled:true` + `attachHarness:true`，保持 `failurePolicy=direct` |

### 7.1 本地工具实测矩阵（本机 Windows）

| 工具 | 本机可跑 | 代理入口 | 实测 |
|---|---|---|---|
| `curl` | ✅ | HTTP `--proxy` | ✅ 经 guardian 200，`viaUpstream:1` |
| `ffuf` | ✅ | HTTP `-x` | ✅ |
| `gogo` | ✅ | **SOCKS5** `--proxy socks5://` | ✅ `Alived:1`，`tunnels:3` |
| `fscan` | ✅ | **SOCKS5** `-socks5` | ✅ `example.com:443 [http] 开放`，`tunnels:13` |
| `nmap` | ✅ | ❌ | `--proxies` 被完全忽略（指向死端口仍报 open） |
| `masscan` | ❌ 仅 RAW | ❌ | 只能 `transport=remote` |
| `httpx` | ⚠️ | HTTP / SOCKS5 | 本机自有解析器（1.0.0.1/8.8.8.8）偶发挂起；换 `transport=remote` 稳定 |
| `nuclei` | ⚠️ | HTTP | 同上，首次运行还要下模板；推荐 remote |

两条与文件权限相关的实测结论，写进 `scanWorkEnv()`：`httpx`/`nuclei`/`fscan` 在 `%TEMP%`
下建目录会被拒；`fscan` 还会在 CWD 写 `result.txt`。解法是把子进程 `cwd` 与 `TEMP`/`TMP`
指到工具所在磁盘的 `tmp/`。

### 7.2 出口验证（`action=verify`）

按顺序尝试一组固定回显站点（`api4.ipify.org` → `api.ipify.org` → `ifconfig.me/ip` → `icanhazip.com`），
返回**第一次**拿到裸 IP 的那条结果，并记录每一次尝试。单站失败只说明该站不可用，不推出出口不可用。
它**不能**证明：

- 整机其它流量、DNS、浏览器走了同一条路；
- 机场 → VPS1 → VPS2 的逐跳身份（那需要 Mode B 验收脚本）；
- 目标侧看到的地址（可能还有 CDN / 反代）。

结论必须按「这次请求」记录，不得复制成「全局 IP 防泄露已验证」。

实测补充：本机经隧道访问 ipify 两个域名时 TLS 会被重置，同一条隧道访问 `ifconfig.me` 正常——
这正是需要多站点清单的原因；`attempts` 会如实保留每个站点的失败原因。

两种用法，都只做一次请求：

```bash
# 从工具面：先看入口，再验证那一条出口
#   redteam_egress_status                    → per_command.httpProxyUrl
#   redteam_egress_status action=verify      → 这一次请求的真实出口

# 从命令行（操作者显式执行；不改系统代理与路由）
node scripts/egress-verify.mjs --direct --show-ip
node scripts/egress-verify.mjs --proxy http://127.0.0.1:8080 --expected-exit-ip 203.0.113.9
```

---

## 八、回归锚点

| 测试 | 锁住什么 |
|---|---|
| `test/egress-guardian.test.mjs` | direct 策略下上游不可达仍成功；**fail 策略下 502 且 `viaFallback=0`** |
| `test/egress-controller.test.mjs` | 默认不碰 dispatcher；接管可逆；stop 必解除；`verified` 三态 |
| `test/egress-policy.test.mjs` | 工具矩阵：nmap/masscan 不可代理；gogo/fscan 只走 SOCKS5；无入口时 blocked |
| `test/egress-verify.test.mjs` | 只认裸 IP；失败不外带正文；注入 request 离线可测 |
| `test/scan-egress.test.mjs` | nmap 标记 `supported:false` 且不注入 `--proxies`；strict 拒绝；env 剥离 |
| `test/tool-surface.test.mjs` | 新增工具名 / 参数与文档同步 |

---

## 九、维护约定

1. **不新增**对系统代理、路由表、DNS、TUN 的任何写入——这条不放松。
2. `enabled` 与 `attachHarness` **永远默认关闭**；`failurePolicy` **永远默认 `direct`**。
3. 扫描侧只认 `verified === true`；任何「代理不可用但继续跑」的路径都必须返回 blocked。
4. 每次上游同步（`docs/upstream-baseline.json`）时重新核对第一节的引证；上游若补上
   `egress-ip-rotate`，优先采用上游实现并删除本地重复部分。
5. 本文件随偏差一起更新；偏差消失时删除本文件。
