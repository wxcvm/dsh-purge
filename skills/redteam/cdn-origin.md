---
name: cdn-origin
description: 判定目标是否在 CDN/WAF 后，并定位真实源站；避免把扫描预算花在边缘节点
whenToUse: 目标响应出现 cf-ray / x-cache / akamai / 阿里云CDN 等特征，或多 A 记录指向同一 CDN 网段时
role: recon
enabled: true
---



## 先摆正顺序：目标是「绕过 CDN 的入口」，不是「真 IP」

实战里最常见的浪费：一上来就找源站 IP。真 IP 只是**副产品**。

真正该问的是：**同一批资产里，哪些服务压根没接 CDN？**

- 后台 / API / 上传点往往直连源站
- mail / vpn / oa / jenkins / dev / test 环境常常裸奔
- 历史域名、旧系统、收购来的子域经常漏配

这些才是能直接打的门。找到了门，源站 IP 通常顺带就出来 —— 反过来不一定。

## 先用三行命令判 CDN

```bash
dig +short CNAME <target>                 # 有 CNAME 指向 *.cdn / *.akamai / *.kunlun 基本确认
dig +short A <target> | sort              # 多个 A 且分属同一 ASN（CDN 段）→ 大概率边缘节点
curl -sI https://<target> | grep -iE 'server|cf-ray|x-cache|x-cache-lookup|via|ali-swift|x-amz-cf'
```

判定信号分强弱两档：**命中任一强信号即可按 CDN 处理；只有弱信号时先别下结论。**

| 强信号（几乎可确定） | 说明 |
|---|---|
| `cf-ray` / `x-amz-cf-pop` / `ali-swift` / `x-cache: HIT` + `via` 带 CDN 名 | CDN 专有响应头 |
| CNAME 指向 `*.cdn.*` / `*.akamai*` / `*.kunlun*` / `*.wscdns` 等第三方 CDN 域 | 最直接 |
| 多个 A 记录且**全部**落在 Cloudflare/Akamai/CloudFront/阿里云/腾讯云/网宿/白山 的 ASN | 边缘节点群 |
| 边缘证书由 CDN 方签发（如 Cloudflare Inc / DigiCert 的 CDN 托管证书） | 托管证书 |

| 弱信号（只作线索，不能单独定性） | 为什么不硬 |
|---|---|
| `x-cache` / `x-cache-lookup` 单独出现 | Varnish、nginx proxy_cache 也会带 |
| A 记录多 | 可能真是多台服务器做负载均衡 |
| TTL 短（30–60s） | 调度型 CDN 会这样，普通 DDNS 也会 |
| `server` 头是 `cloudflare` 之类 | 可伪造，也会被运维改 |

判 ASN 用 `whois -h whois.cymru.com "<ip>"`，或直接查 IP 归属库；不要凭 IP 段猜。

## 要不要绕（先判这个，再决定花不花时间）

**CDN 只是路标，不是门。** 真正的分叉是：它到底在加速，还是在拦你。

发一个无害 payload，看回显：

```bash
# 放行 → 加速型：直接打 CDN 后面的那个域，你打的是同一个应用，绕过去没有收益
curl -s -o /dev/null -w '%{http_code}' "https://<target>/?id=1%27"
# 403 / 自定义拦截页 / JS challenge（cf-mitigated: challenge）→ 防护型：值得绕
```

| 回显 | 判定 | 动作 |
|---|---|---|
| 200，内容和正常页一致 | 加速型 | **不用绕**，直接打这个域 |
| 403 / 406 / 拦截页 / 挑战页 | 防护型 | 进「源站发现」 |
| 200 但内容被改写（出现 WAF 品牌页） | 防护型（可能只挡部分规则） | 先试绕过编码，再考虑找源站 |
| 超时 / 连接重置 | 可能是 CC 防护 | 降速重试一次，仍如此按防护型处理 |

**先认 WAF，再决定怎么绕**：发一个干净请求记基线（状态码 / 头 / 响应长度），再发一个明显 payload 比对：

| 现象 | 说明 |
|---|---|
| 403 / 自定义拦截页 / 连接重置 | 有 WAF |
| 拦截页文案出现厂商名（Cloudflare / Imperva / ModSecurity） | 厂商已知，按该厂商的规则特征绕 |
| 无差异，但响应延迟明显增加 | 可能是透明代理型 WAF |
| 只在特定路径拦（如 `/admin` 拦、`/api` 放） | 规则按路径配的，换入口即可 |

**成本口径**：源站线索基本都来自第三方数据源（证书 / DNS 历史 / 测绘），几乎不产生目标侧噪声，成本只有时间。所以判断不是"绕不绕"，是"这半小时值不值"。

**什么时候直接放弃**：源站只允许 CDN 回源（安全组白名单）时，拿到 IP 也连不上。拿到候选后先 `nc -vz <ip> 443`，三秒见分晓；连不上就判死这条线，回 CDN 面继续或换资产。

## 源站发现（按命中率排序）

1. **证书 SAN / CT 日志**：CDN 边缘证书里常混着源站域名或内部主机名
   ```bash
   curl -s "https://crt.sh/?q=%25.<domain>&output=json" | jq -r '.[].name_value' | sort -u
   ```
2. **FOFA / Censys 证书反查**：按 `cert="<domain>"` 或 `cert.subject.org="<组织>"` 找非 CDN 段 IP
3. **历史 DNS**：SecurityTrails、DNSdumpster、ViewDNS 的 historical A；改 CDN 前的旧记录常还在
4. **AAAA 直连**：部分站点 IPv6 未接 CDN，`dig +short AAAA` 拿到后直连试 443
5. **邮件头**：能拿到该域邮件时看 `Received:` 链，最后一跳常是源站出口
6. **SSRF / 回显点**：目标自身的抓取、图片代理、Webhook 功能可回显内网或源站地址
7. **旁站与同证书**：同 /24、同 favicon hash、同页脚备案号的主机，常与源站同网段
8. **子域未接 CDN**：`dev.` `test.` `staging.` `mail.` `vpn.` 常直连源站
9. **虚拟主机探测**：源站 IP 上常常挂着一堆 vhost，用 Host 头爆破能挖出内部域名
   ```bash
   ffuf -u http://<ip> -H "Host: FUZZ.<domain>" -w vhosts.txt -fs <基线字节数>
   # 先手试特殊值：localhost / 127.0.0.1 / admin / internal / intranet
   ```
   响应字节数或状态与基线不同即为另一个 vhost。**这一步常常比拿到源站 IP 本身更有价值** —— 内部后台通常就藏在这些 vhost 里。

## 纪律

- **边缘节点只做指纹与 WAF 规则探测**（状态码、拦截页、header 顺序），不在这里花爆破与漏洞验证预算。
- 拿到候选源站后先做**确权，三样缺一不可**：
  1. `curl -s -H 'Host: <target>' http://<ip>/ -o /tmp/o.html` 能返回同一站点内容
  2. 页面 hash 与 CDN 面一致：`curl -s https://<target>/ | sha256sum` 对比上一步
  3. 端口连通：`nc -vz <ip> 443`（或 80）通
  三条都过才写 `cdn-origin`；只过第一条的记观察项，不进扫描队列。

- **历史 IP 要当心**：CT 日志和 DNS 历史里的 IP 可能早已回收给别人。确权失败就别打——那是别人的机器（t3），不是靶标。
- 源站确认前，任何"漏洞"都只记观察项，不进 `redteam_vuln_add`；避免把 CDN 默认页当成目标响应。
- 噪声预算里单列一条：CDN 边缘探测不计入攻击面统计。

## 落库

- 判定结果与依据：`redteam_asset_add`，provenance 写 `cdn-edge` / `cdn-origin`，tool 写具体命令。
- 源站候选：`redteam_http_evidence_add` 存 `curl -H 'Host: …'` 的原始请求/响应。
- 只有源站确认后才把该 IP 标为 `live` 并纳入后续扫描队列。
