---
name: cdn-origin
description: 判定目标是否在 CDN/WAF 后，并定位真实源站；避免把扫描预算花在边缘节点
whenToUse: 目标响应出现 cf-ray / x-cache / akamai / 阿里云CDN 等特征，或多 A 记录指向同一 CDN 网段时
role: recon
enabled: true
---



## 先用三行命令判 CDN

```bash
dig +short CNAME <target>                 # 有 CNAME 指向 *.cdn / *.akamai / *.kunlun 基本确认
dig +short A <target> | sort              # 多个 A 且分属同一 ASN（CDN 段）→ 大概率边缘节点
curl -sI https://<target> | grep -iE 'server|cf-ray|x-cache|x-cache-lookup|via|ali-swift|x-amz-cf'
```

判定信号（命中两条以上即按 CDN 处理）：

| 信号 | 说明 |
|---|---|
| CNAME 到第三方 CDN 域 | 最直接 |
| A 记录多且 ASN 属于 Cloudflare/Akamai/CloudFront/阿里云/腾讯云/网宿/白山 | 边缘节点 |
| 响应头 `cf-ray` / `x-cache` / `x-cache-lookup` / `x-amz-cf-pop` / `ali-swift` | CDN 或 WAF |
| 证书签发者不是目标自有 CA，而是 CDN 通配证书 | 托管证书 |
| TTL 异常短（30–60s）且频繁变化 | 调度型 CDN |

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

## 纪律

- **边缘节点只做指纹与 WAF 规则探测**（状态码、拦截页、header 顺序），不在这里花爆破与漏洞验证预算。
- 拿到候选源站后先做**确权**：直连 `curl -H 'Host: <target>'` 能返回同一站点内容，才算源站。
- 源站确认前，任何"漏洞"都只记观察项，不进 `redteam_vuln_add`；避免把 CDN 默认页当成目标响应。
- 噪声预算里单列一条：CDN 边缘探测不计入攻击面统计。

## 落库

- 判定结果与依据：`redteam_asset_add`，provenance 写 `cdn-edge` / `cdn-origin`，tool 写具体命令。
- 源站候选：`redteam_http_evidence_add` 存 `curl -H 'Host: …'` 的原始请求/响应。
- 只有源站确认后才把该 IP 标为 `live` 并纳入后续扫描队列。
