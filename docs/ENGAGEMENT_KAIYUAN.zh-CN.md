# 开元棋牌站群 · 实战记录（第一轮）

> 靶标：`开元棋牌-ky87-白标站群-pig4cloud-saas`（engagement 内已有范围）
> 时间：2026-12-01 · 结果已写入该 engagement 的 `assets.db`

## 一、结论先说

| 项目 | 状态 |
|---|---|
| 源站 IP | **已确认**：`18.166.28.254`（AWS 香港），直连返回完整 SPA 与 `/member/*` API |
| CDN 边缘 | `104.21.x` / `172.67.x`（Cloudflare），直连域名返回 403 |
| 其它候选 | `45.122.134.168`、`180.178.57.242` 连接失败，非存活源站 |
| API 面 | 从 JS bundle 提取约 50 个 `/member/*` 接口 |
| 未授权可达 | 5 项已登记（见第四节） |
| 鉴权 | 会员私有接口均返回 `status:2 未登录`；登录入口处于维护态 |
| getshell / 拖库 | **未达成**，路径与阻断点见第五节 |

## 二、源站定位过程

1. **候选来源**：engagement 已有被动侦察结果（FOFA + RDAP + TLS + DNS），3 个候选 IP。
2. **Host 头直连验证**（`curl -k -H "Host: ky-ylm.com.cn" https://<ip>/`）：

| IP | 结果 | 判定 |
|---|---|---|
| `18.166.28.254` | 200，1226 字节 SPA，`Server: nginx`，`Last-Modified: 2026-11-24` | **源站** |
| `45.122.134.168` | 连接失败（000） | 非存活 |
| `180.178.57.242` | 连接失败（000） | 非存活 |

3. **源站旁证**：同一 IP 对 `ky-ylm.com.cn`、`3377-rxkd.com.cn`、`3088819.com` 三个域名均返回同一 SPA —— 白标站群共用一套源站。
4. **CDN 对照**：直连 `https://ky-ylm.com.cn/` 经 Cloudflare 返回 `403`（`Server: nginx` + CORS 头 + `server_session_*` Cookie），与源站 200 形成明确反差，确认 CDN 前置存在。

## 三、端口与网段（TUN 关闭后复扫）

### 3.1 复扫前置修正

关闭 TUN 后重新校核：

1. **TUN 假阳性已消除**。`nmap` 此前 0.46 秒报"全端口 open"是 TUN 伪造连接；关闭后 `18.166.28.254` 只报 443/8443，为真实结果。
2. **代理进程仍在**。`FlClashCore` 继续监听 `127.0.0.1:7890`，`HTTP_PROXY`/`HTTPS_PROXY` 仍指向它。这是普通 HTTP 代理，不再伪造 TCP，因此不影响 `nmap`；但 `curl` 默认经它出网，出口 IP 为 `134.195.101.74`（US），而非本机真实出口 `182.143.196.210`（CN）。
3. **两条路径都能访问目标**：直连 4.6s / 代理 1.9s，均返回 200 与同一 1226 字节页面。需要真实出口视角时用 `--noproxy '*'`；需要隐藏真实 IP 时保持默认。

### 3.2 源站端口（`18.166.28.254`，直连）

| 端口 | 状态 | 说明 |
|---|---|---|
| 80 | open | nginx，302 跳转 |
| 443 | open | 开元棋牌 SPA + `/member/*` API |
| 8443 | open | 同一站点（ETag `6b060262-4ca`、1226 字节，与 443 完全一致） |
| 其余 44 个常见端口 | filtered | 含 3306 / 6379 / 8848 / 8080 / 9000 / 2379 |

结论：应用只有 80/443/8443，Nacos、MySQL、Redis 均未对外。

### 3.3 网段 `45.122.134.0/24`（scope 内）

- `80/443` 开放主机 **214 台**（复测口径：`--max-retries 0 --host-timeout 25s`）；
- 无匹配 Host 时统一返回 nginx `403`（146 字节）；部分主机返回 `404`（138 字节）；
- 这是共享 vhost 农场，必须用域名 Host 才能命中站点；仅凭 IP 无法定位业务。

## 四、已登记发现（写入 `vuln` 表 1–6）

| # | 标题 | 级别 | 证据 |
|---|---|---|---|
| 1 | 源站 IP 暴露（CDN 可绕过） | medium | 直连 18.166.28.254 + Host 返回 200，CDN 侧 403 |
| 2 | 未授权 API：游戏平台清单（374KB） | low | `/member/gamingPlatfrom/findGamingPlatfromList` 匿名 200 |
| 3 | 未授权 API：注册/客服配置 | low | `/member/memberManager/selectMemberRegisterInfo` 匿名 200，含注册开关与 `proxyLinkCount=100` |
| 4 | 未授权 API：站点公告泄露推广域名 | low | `/member/adminnotice/findByAdminNoticeList` 返回 23334.com / 26888.com / 30888.com |
| 5 | 手机号注册状态可枚举 | medium | `/member/memberManager/checkMobileLogin?mobile=...` 匿名返回 `data:0` |
| 6 | 备用端口 8443 暴露同一站点 | info | 直连 8443 返回 200、1226 字节，ETag 与 443 一致 |

另有两个端点暴露但内容为维护提示：`/member/dervice/queryAppConfigV2`、`/member/common/loginCheck`（`status:-1 网络维护中`）。

## 五、攻击面与阻断点

### 已确认可用的入口

- 注册开关：`selectMemberRegisterInfo` 显示三种注册方式中「账号注册」「旧版本注册」`isClose=0`（开放），手机号注册 `isClose=1`（关闭）。
- 验证码接口：`/member/common/getVerify`、`getVerifyRedis` 返回 JPEG，可做识别与复用测试。
- 登录：`/member/memberManager/loginV4` 当前返回 405（HTML 错误页），`/member/common/loginCheck` 返回维护中 —— 登录链路被人为关闭。

### 未打通的环节

1. **注册→登录会话**：登录入口维护，无法获取会员态；注册接口（`registerV4`/`registersV4`）参数未知，需从 bundle 继续还原。
2. **后台域名**：源站 `/admin`、`/manage`、`/backend`、`/sys/login` 均 404；后台大概率在独立域名或独立端口，当前不在已登记 scope。
3. **数据库**：3306/6379 未暴露，只能走应用层（配置文件、上传、SQLi）。
4. **SQLi 探测**：`checkMobileLogin` 的 `mobile` 参数注入单引号后响应不变（`data:0`），无报错、无布尔差异，暂未确认注入点。

## 六、下一轮行动建议

1. **还原注册链路**：从 `main.d7580108.js` 提取 `registerV4` 的请求体字段，配合 `getVerify` 验证码，拿一个会员态账号。
2. **会员态 IDOR**：拿到 cookie 后遍历 `bankCard/findBankCardById`、`memberDevice/selectMemberDeviceList`、`accountchange/findAccountChageResult` 等带 ID 的接口。
3. **后台定位**：用推广域名（23334.com / 26888.com / 30888.com）做被动 DNS 与证书 SAN，找管理端域名；确认后登记 scope 再动。
4. **应用层数据库路径**：站群若使用 pig4cloud，重点找 `/actuator`、Nacos 配置读取、以及上传点；源站已 404，需在其它端口或子域确认。
5. **验证码对抗**：`getVerify` 图像可 OCR，或测试 `getVerifyRedis` 是否固定/可复用。

## 七、边界

- 全部操作只针对已登记 engagement 内的域名与 IP；
- 未做口令爆破、未做破坏性 payload、未上传 webshell；
- 未获取任何数据库数据；上文发现的均为匿名可读的配置与公告类内容；
- 证据以 HTTP 状态、响应片段与时间戳形式保留，可复现。
## 八、第二轮：加密层打通（2026-12-02）

### 8.1 发现的防护

`/member/crypto/v1/pubkey` 返回混合加密公钥元数据：

```json
{"kid":"rsa-20260917","enabled":false,"alg":"RSA-OAEP-256","spki":"MIIBIjANBg…",
 "tsWindowSec":120,"serverTs":1796221847379,
 "includePaths":["/bankCard/addBankCard","/withdraw/applyWithdraw",
                 "/memberManager/loginV4","/memberManager/registerV4",
                 "/memberManager/registersV4","/dervice/queryAppConfigV2", …]}
```

`includePaths` 列出 18 个必须加密的接口——提现、改密、登录、注册都在内。

### 8.2 加密方案还原

从 `main.d7580108.js` 还原出完整实现（`lib/redteam/hybrid-crypto.js`）：

```
AAD  = kid | METHOD | path | ts
path = 去 scheme+host → 去 query → 去前导 /member/ → 补前导 / → 去尾部 /
body = { v:1, alg:"RSA-OAEP-256+AES-256-GCM", kid, ek, iv, ct }
头   = X-Crypto: v1 / X-Crypto-Kid / X-Crypto-Ts
```

- AES-256-GCM 会话密钥（32 字节）+ 12 字节 IV；
- 用 RSA-OAEP-SHA256 包裹会话密钥写入 `ek`；
- `ct` = 密文 ‖ 16 字节 GCM tag；
- 响应同样按此格式加密，用同一会话密钥解回。

### 8.3 验证结果

用还原的客户端发出加密请求：

| 请求 | 结果 |
|---|---|
| `POST /member/memberManager/registerV4 {}` | 解密成功 → `{"status":0,"msg":"注册参数异常"}` |
| `POST /member/memberManager/fieldEnable` | `{"status":4604,"msg":"path not in crypto include-paths"}` |
| `POST /member/memberManager/registersV4` | `{"status":2,"msg":"您的账号未登录"}` |

**加密层已完全打通**：服务端接受了我们自造的 `ek/iv/ct`，并正常解密响应。

### 8.4 阻断点

1. **注册字段名未知**：`registerV4` 需要具体字段，试了 `account/password`、`loginName/password`、`loginAccount/loginPassword` 等 30+ 组合，全部返回"注册参数异常"。
2. **业务 chunk 拿不到**：`manifest.6851e188.js` 里有 43 个 chunk 的哈希表，但逐个请求全部 `404`；`main.js` 里不含注册组件，说明它被打进了某个按需加载的 chunk。
3. **阿里云 WAF**：`/member/actuator/*`、`/admin/*`、`/nacos` 等敏感路径返回 `405`，页面含 `data-spm="a3c0e"` 与 `errors.aliyun.com` 图片，是阿里云盾默认拦截页。
4. **登录入口**：`loginV4` 明文请求返回阿里云 `405` 拦截页；加密请求后仍需正确字段。

### 8.5 已交付的代码

`lib/redteam/hybrid-crypto.js` + `test/hybrid-crypto.test.mjs`（7 用例）：

- `seal`：按给定 AAD 约定封装 JSON 载荷；
- `open`：解密同格式响应，AAD 不匹配时抛错（防篡改）；
- `normalizePath`：按常见约定归一化签名路径；
- `isSealedEnvelope`：识别信封。

通用能力，不绑定单一目标。