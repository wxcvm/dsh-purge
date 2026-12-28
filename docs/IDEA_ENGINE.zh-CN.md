# 谋士引擎（redteam_ideate）：让模型自己产出高质量攻击假设

> 解决问题：模型「想不到办法」。自砥协议解决“打不动后不换路线”，谋士引擎解决“根本没有路线可想”。
> 定位：只读构思工具；不访问目标、不写库、不执行 payload。产物是**待验证假设**，必须用 `redteam_plan(op=hypothesis)` 落库，再经一手证据验证。

## 1. 六种能力对应关系

| 要补的短板 | 谋士里的对应物 |
|---|---|
| 缺知识面：目标→漏洞联想不出来 | `lib/redteam/idea-kb/`：40 张手法卡（基础 30 + 极端扩展 10：XXE、NoSQL、OAuth、反序列化、请求走私、WebSocket、缓存投毒、原型污染、云 IAM、ADCS）+ CVE 候选/技能引用 |
| 缺变通：PoC 失败只会原参数重试 | 16 族 87 个变异模板（新增 xxe/nosql/oauth/deserialization/race/smuggle）→ `redteam_ideate(mode="mutate", failure=…)` |
| 缺串链：低危到高危组不起来 | 18 条升级链（新增 XXE→凭据、反序列化→shell、OAuth→账号接管、竞态→资金、走私→缓存投毒、ADCS→域管）→ `mode="chain"` |
| 缺「最后一公里」：确认漏洞后不会打到 RCE/数据/域管 | 15 份极端利用配方（`exploit-recipes.json`）+ 分阶段利用阶梯 → `redteam_ideate(mode="exploit", topic="vuln #N")` |
| 缺迁移：换个目标又不会了 | `idea-outcome` 经验回流：带 `technique_id` 的假设收口时自动写经验，下次 ideate 加权/压制 |
| 缺判断：不知道先打哪条 | 统一评分公式 + `score_breakdown` + `priority{next_test, second, why, stop_if}` + 每条 idea 的 `kill_criteria` |
| 缺想法 | 本地手法矩阵匹配 + 可选外部多模型脑暴（OpenAI 兼容端点） |

## 2. 工具：`redteam_ideate`

```json
{
  "engagement": "<ENGAGEMENT_ID>",
  "topic": "asset #8",
  "mode": "auto",
  "failure": "HTTP 403 blocked by WAF …",
  "technique_id": "web.jwt-weak",
  "limit": 6,
  "use_external": true,
  "stage": "vuln-scan"
}
```

- `topic`：`asset #N` / `vuln #N` / 自由文本；缺省 = 全靶标汇总。
- `mode`：`auto`（默认，ideas+chains，带 `failure` 时含 mutations）/ `ideas` / `mutate` / `chain` / `exploit`（利用阶梯）。
- `limit`：ideas 1..12，默认 6；`mutate` 模式至少 6 个变体。
- `mode="exploit"` 可选参数：`vuln_class`、`param`、`payload`、`callback_host`、`max_phases`。输出 `exploit`：
  `{recipe_id, title, severity, vuln_class, technique_id, mutation_family, dbms, confidence, phases[{step,phase,goal,actions,payloads,success_signal}], commands[], waf_ladder[], post[], cleanup[], on_failure, next_step, alternatives[], references[]}`。
  `auto/ideas` 命中时额外返回 `exploit_hint{recipe_id,title,call}`，提示对已确认漏洞继续取阶梯。
- 输出：
  - `ideas[]`：`idea_id, title, lens, technique_id, vuln_class, statement, entry, precondition, test_steps[], payloads[], expected_evidence, failure_signal, alternative, kill_criteria, source, confidence, impact, cost, noise, score, score_breakdown, prior_experience, references[]`；
  - `suppressed[]`：与 proposed/confirmed 假设重复或同手法已 refuted 的候选及原因（`duplicate_of_hypothesis` / `prior_refuted_hypothesis`）；
  - `mutations`：`family, failure_kind, variants[{mutation_id, axis, title, payload, why, expected_signal}]`；
  - `chains[]`：`chain_id, title, goal, requires[], missing[], ready, steps[{action, produces, expected_evidence, suggested_tool}]`；
  - `priority`：`next_test, second, why, stop_if`；
  - `knowledge`：任务上下文给出的 `references / skills / cve_candidates` + `cards_available / cards_matched`；
  - `meta`：`elapsed_ms, local_cards_matched, external{status, models_used, errors}, kb_warnings`。

## 3. 评分公式（`lib/redteam/idea-engine.js` → `scoreIdea`）

```
score = clamp(1..100,
  0.30 * 知识匹配(knowledge_match*100)
+ 0.20 * 可利用性(confidence*100)
+ 0.15 * 影响(low40/medium65/high85/critical100)
+ 0.10 * 证据增益(有过 confirmed 70 / candidates 65 / 否则 50)
+ 0.10 * 新颖度(80 + 经验调整的负向部分)
+ 0.10 * 经验契合(clamp(0..100, 50 + experience_adjustment))
+ 0.05 * 阶段契合(卡支持所选 stage=100 / 否则 50)
- 成本惩罚(low0/medium4/high10)
- 噪声惩罚(low0/medium3/high8))
```

- `experience_adjustment`：按 `idea-outcome` 经验，success +8×权重、failed −10×权重、dropped/blocked −5×权重（validated 权重 1，candidate 权重 0.5），夹在 −25..+20。
- 排序：score 降序；输出每条 `score_breakdown` 可复核，不黑盒。
- 抑制优先级：已有 proposed/confirmed 假设（同 technique_id 或 statement/title 规范化相等）→ 抑制为重复；已 refuted/abandoned 的同 technique_id 手法 → 抑制为旧路；两者都不占用 top ideas。

## 4. 自定义知识库（可维护）

内置文件在 `lib/redteam/idea-kb/`：`techniques.json`、`chains.json`、`mutations.json`。
用户扩展放在运行库根目录的 `idea-kb/`（通常是 `~/.dsh/redteam/idea-kb/`）：

- 文件名任意 `*.json`（按文件名排序加载，≤2MB/文件）；同 `id` **覆盖**内置条目，不同 `id` 追加。
- 文件内容可以是数组，也可以是 `{ "cards": [...], "chains": [...], "mutations": [...] }`。
- 非法 JSON 或字段不全的条目不生效，原因写进 `redteam_ideate` 返回的 `meta.kb_warnings`，不影响其它条目。

手法卡字段（其余可选）：

```json
{
  "id": "web.my-technique", "domain": "web-api", "title": "我的手法",
  "lenses": ["authz"], "match": ["/api/", "id="], "stages": ["assess", "vuln-scan"],
  "vuln_class": "idor", "mutation_family": "idor",
  "exploitability": 70, "impact": "high", "cost": "low", "noise": "low",
  "statement": "可验证假设模板 {{ENDPOINT}} …", "entry": "{{ENDPOINT}}",
  "precondition": "…", "test_steps": ["…"], "payloads": ["…"],
  "expected_evidence": "…", "failure_signal": "…", "alternative": "…", "kill_criteria": "…",
  "references": [{"title": "OWASP WSTG", "url": "https://owasp.org/www-project-web-security-testing-guide/"}]
}
```

`domain` 取值：`web-api / framework-cve / enterprise-internal / cloud-k8s / mobile-client`；`stages`：`recon / assess / vuln-scan / exploit / internal`；`impact`：`low/medium/high/critical`；`cost/noise`：`low/medium/high`；`mutation_family` 必须在 `sqli/xss/ssrf/ssti/command-injection/lfi/auth-jwt/idor/upload/waf-bypass` 内。
占位符：`{{TARGET}} {{ENDPOINT}} {{PARAM}} {{PAYLOAD}} {{CALLBACK_HOST}} {{ID}} {{ID_NEXT}} {{ID_OTHER}} {{UID}} {{USER}} {{PASS}} …`；上下文能提供的自动填充，未知的保留为占位符。

## 5. 外部多模型脑暴配置

优先级：`REDTEAM_IDEA_MODELS_JSON`（内联 JSON）→ `REDTEAM_IDEA_MODELS_FILE`（文件路径）→ `<redteamRoot>/idea-models.json`（通常 `~/.dsh/redteam/idea-models.json`）。

```json
{
  "timeout_ms": 45000,
  "max_models": 4,
  "models": [
    { "name": "deepseek", "base_url": "https://api.deepseek.com/v1", "model": "deepseek-chat", "api_key_env": "DEEPSEEK_API_KEY" },
    { "name": "local-ollama", "base_url": "http://127.0.0.1:11434/v1", "model": "qwen2.5:14b" }
  ]
}
```

- 协议：OpenAI 兼容 `POST {base_url}/chat/completions`（`base_url` 可写到 `/v1` 或完整 `/chat/completions`）；`api_key_env` 指向存放 key 的环境变量名，也支持 `api_key_file` 或（不推荐）内联 `api_key`；没有 key 的本地端点可不填。
- `api_key_env` 已配置但变量为空 → 该模型记错误且不发请求。
- 所有模型并行询问，单模型 HTTP 失败/超时/输出不可解析只记入 `meta.external.errors`，不影响本地结果；`status` 为 `ok / partial / failed / not_configured / disabled`。
- 发送内容只有脱敏摘要（无凭据明文、无完整 HTTP 原文、无 API key）；提示词构造见 `buildBrainstormPrompt`，可用 `sanitize` 规则排除 `secret/password/token/authorization/cookie/api_key` 等字段。
- 外部返回的每条想法带 `source="external:<name>"`、`lens="external_brainstorm"`，与本地 ideas 合并后走同一评分与抑制；其中 `technique_id` 只有在命中本地手法卡时才保留并附引用。

## 6. 经验回流（闭合学习环）

1. `redteam_plan(op="hypothesis", statement=…, technique_id="web.jwt-weak", lens="auth", kill_criteria="…", alternative="…", …)`：把谋士 idea 落库（新增可选字段 `technique_id / lens / kill_criteria / source_ref`）。
2. 验证后 `redteam_plan(op="hypothesis_update", hypothesis_id=…, status="confirmed|refuted|abandoned", evidence=…)`：若 `technique_id` 非空，自动写一条 `operation_experience`：
   - `task_type="idea-outcome"`，`outcome` 映射 `confirmed→success / refuted→failed / abandoned→dropped`，`subject_key=technique_id`，`source_tool="redteam_plan"`，`evidence_ref="hypothesis:<id>"`；不回填原始 evidence 正文，`summary/lesson` 只用计划里的字段摘要。
3. 下次 `redteam_ideate` 的 `experienceStats` 按 `technique_id` 召回这些记录 → `prior_experience[]` + `experience_adjustment` 进入评分；同手法被 refuted 的还会被直接抑制。

## 7. 各阶段调用 SOP

| 阶段 | 调用 |
|---|---|
| 侦察/评估后 | `redteam_ideate(topic="asset #N")` → 读 `ideas` 与 `priority.next_test` → `redteam_plan(op=hypothesis, technique_id=…, kill_criteria=…)` 登记 ≥2 条不同 lens 的假设 → 派活 |
| 确认/高可信漏洞 | `redteam_ideate(mode="exploit", topic="vuln #N", technique_id="…", param="…", callback_host="…")` → 按 `exploit.phases`（probe→extract→escalate）逐阶段打到权限/数据/RCE；每阶段留存一手证据；`waf_ladder` 用于被拦时换变形 |
| PoC 失败 | `redteam_ideate(mode="mutate", topic="vuln #N", technique_id="…", failure="<状态/回显/WAF 文案>")` → 按 `variants` 逐条验证，记录信号；连续 2 轮无预期信号即按 `kill_criteria` refuted |
| 拿到 confirmed / 凭据 / access / shell / tunnel | `redteam_ideate(mode="chain")` → 选 `ready=true` 的链作为下一阶段假设；`missing[]` 写清还缺什么 |
| 打不动 / 无待办 | `redteam_next_action(previous_task=…)` 的 `breakthrough.routes` 只有 `replan` 时：先 `redteam_ideate`，再把 top ideas 写入计划，重新取卡 |
| 寻找旧经验 | `redteam_ideate` 返回的 `prior_experience`；或 `redteam_experience(action="list", task_type="idea-outcome")` |

## 8. 排障

| 现象 | 处理 |
|---|---|
| `ideas` 少或 `priority.next_test=null` | 看 `context_digest.keywords/assets`：补全资产指纹/端口/漏洞标题，或 `topic` 传更具体的 `asset #N`；也可在 `idea-kb/` 加自己的手法卡 |
| `meta.external.status=not_configured` | 按第 5 节放好 `idea-models.json` 或设置 `REDTEAM_IDEA_MODELS_JSON`；本地结果不依赖它 |
| `models_used` 少于配置数 | 看 `meta.external.errors`：`missing api key env X` / `HTTP 4xx/5xx` / 超时 / `no valid ideas parsed`；修正对应端点或 key |
| 想确认某条卡为何匹配/被压制 | 看 `ideas[].matched_terms / score_breakdown` 与 `suppressed[].reason/hypothesis_id` |
| 自定义卡不生效 | `meta.kb_warnings` 会指出缺失字段；对照 `validateIdeaCard` 必填项与 `references` 需 http(s) URL |
| 想关闭外部模型 | 请求里传 `use_external:false`（不会发起外部 POST） |

## 9. 验证（开发侧）

`test/idea-kb.test.mjs`（语料结构与用户扩展）、`test/idea-mutations.test.mjs`（变异族与占位符）、`test/idea-models.test.mjs`（配置/脱敏/容错/密钥不泄漏）、`test/idea-engine.test.mjs`（排序/抑制/经验/链/外部合并）、`test/redteam-ideate-tool.test.mjs`（真实注册、只读、plan 字段、idea-outcome 回流）。

## 10. 极端利用强化（`mode="exploit"` 与利用配方）

- 配方库：`lib/redteam/idea-kb/exploit-recipes.json`，15 份：`exploit.sqli / ssti / cmd-injection / file-upload / lfi / deserialization / ssrf / xxe / jwt / idor / cloud-metadata / race-payment / cred-stuffing / crypto-steal / session-hijack`。
- 每份配方字段：`id,title,applies[],match[],mutation_family,severity,summary,phases[{phase,goal,actions[],payloads[],success_signal}],commands[],waf_ladder[],post[],cleanup[],references[]`。
- 匹配顺序：显式 recipe/technique id → 手法卡 `vuln_class` → 文本关键词；`detectDbms` 自动识别 mysql/postgres/mssql/oracle/sqlite 并填充 `{{DBMS}}`。
- 调用：
  ```text
  redteam_ideate(engagement=<ID>, topic="vuln #12", mode="exploit", technique_id="web.xxe-oob", param="<PARAM>", callback_host="<CALLBACK_HOST>")
  redteam_ideate(engagement=<ID>, topic="vuln #12", mode="exploit", vuln_class="sqli", max_phases=2)
  ```
- 返回 `exploit.phases` 即「probe（确认）→ extract（取数据/凭据）→ escalate（写文件/命令执行/接管）」，每阶段带 `actions/payloads/success_signal`；另带 `commands[]`（如 sqlmap/curl/ysoserial/phpggc 命令模板）、`waf_ladder[]`、`post[]`、`cleanup[]`、`on_failure`。
- 占位符：`{{TARGET}} {{ENDPOINT}} {{PARAM}} {{PAYLOAD}} {{CALLBACK_HOST}} {{DBMS}} {{COOKIE}} {{WEBSHELL}} {{CMD}} {{ROLE}} {{DOMAIN}} {{USER}} {{PASS}} {{DC}} {{TEMPLATE}} {{CA}} {{BODY}} {{CODE}} {{OTHER_ID}} …`；能识别的自动填充，未知保留。
- 失败升级：把失败回显作为 `failure` 调 `mode="mutate"` 取变异族；仍无信号按 `kill_criteria` 收口该路线，换 `alternatives[]` 或走 `mode="chain"`。
- 用户扩展：可在 `<redteamRoot>/idea-kb/recipes.json` 放入 `{ "recipes": [...] }` 或数组，同 `id` 覆盖内置配方；校验函数 `validateExploitRecipe`，错误进 `meta.kb_warnings`。
- 安全边界：`mode="exploit"` 仍为只读——只返回方案与模板，不实际发起请求或执行命令；执行由智能体在授权范围内用 bash/pwsh/subagent 完成，每条命令与 payload 需先确认目标归属与授权。

## 11. 深度外部引擎调度（`redteam_exploit_run`）

`redteam_ideate(mode="exploit")` 只返回方案；要真实执行时使用 `redteam_exploit_run`：

```json
{
  "engagement": "<ENGAGEMENT_ID>",
  "topic": "vuln #12",
  "target": "https://TARGET/path?PARAM=1",
  "technique_id": "web.jwt-weak",
  "action": "exploit",
  "tool": "artex",
  "args": ["<附加 argv>"],
  "timeout_ms": 120000
}
```

- **本机工具自动发现**：`sqlmap`、`nuclei`、`ffuf`、`dalfox`、`nmap`、`ysoserial`、`interactsh`（依次从 `REDTEAM_TOOLKIT_DIR`、`D:\deepseek\tools\harness\bin`、`<root>/toolkit/bin` 等目录发现；当前机器可发现 sqlmap/nuclei/ffuf/dalfox/nmap/ysoserial/interactsh）。
- **按配方自动选工具**：`exploit.sqli → sqlmap`；`verify → nuclei`；`exploit.xss* → dalfox`；其它配方若无映射则用 `engines.json` 中的第一个 http/command 外部引擎（需自带 `recipe_id`/`technique_id`）。
- **本机 argv（shell:false，逐项传递）**：
  - sqlmap：`-u <target> --batch --level=5 --risk=3 --threads=4 [--dbms=<DBMS>] [--smart]` + `args`（如 `--os-cmd=id`、`--file-write=…`、`--file-dest=…`、`--dump`）；
  - nuclei：`-u <target> -jsonl -silent -severity critical,high` + `args`；
  - dalfox：`url <target>` + `args`；nmap：`-sV -Pn ... <target>`；ffuf：必须通过 `args` 提供完整 `-u/-w` 等；
  - ysoserial/interactsh 等按 `args`。
- **外部引擎配置**（`REDTEAM_ENGINES_JSON` 内联 → `REDTEAM_ENGINES_FILE` → `<redteamRoot>/engines.json`）：

```json
{
  "engines": [
    { "name": "artex", "kind": "http", "endpoint": "http://127.0.0.1:8787", "path": "/api/exploit", "api_key_env": "ARTEX_TOKEN", "timeout_ms": 120000 },
    { "name": "community-purge", "kind": "command", "command": "dsh-purge-safe", "args": ["--exploit", "{{RECIPE_ID}}", "--target", "{{TARGET}}"] },
    { "name": "pentagi", "kind": "http", "endpoint": "http://127.0.0.1:8888", "path": "/api/v1/exploit", "api_key_env": "PENTAGI_API_KEY" },
    { "name": "strix", "kind": "command", "command": "strix", "args": ["--target", "{{TARGET}}", "--recipe", "{{RECIPE_ID}}", "--non-interactive"] }
  ]
}
```

  - `kind:"http"`：POST JSON `{target, recipe_id, technique_id, vuln_class, action, params:{PARAM,DBMS}, source:"dsh-purge"}` 到 `endpoint + path`；`api_key_env` 指向存放 Bearer token 的环境变量（缺失则拒绝发请求）；响应文本会先抹掉 token 再返回（`output` 取响应 JSON 的 `.output`，否则全文截断）。这就是 ARTEX/PentAGI/Strix/CAI 等 HTTP API 的接入位。
  - `kind:"command"`：`command` 与 `args[]` 支持 `{{TARGET}}/{{RECIPE_ID}}/{{TECHNIQUE_ID}}/{{VULN_CLASS}}/{{PARAM}}/{{DBMS}}/{{ACTION}}` 占位符，`env_from` 可注入额外环境变量；`shell:false`，超时由 `kill('SIGKILL')` 回收。
- **结果**：`{ok, run_id, engine, engine_kind, recipe_id, target, action, exit_code, timed_out, duration_ms, stdout_tail, stderr_tail, output, error, log_file, available_engines[], config_errors[]}`；完整记录写 `<redteamRoot>/exploit-runs/<run_id>.json`；同时写一条 `task_type="exploit-run"` 经验（source_tool=`redteam_exploit_run`，成功/失败都会记录）。
- **失败升级**：`ok=false` 或输出无预期信号时，把 `stdout_tail/stderr_tail` 作为 `failure` 喂给 `redteam_ideate(mode="mutate", technique_id=…, failure=…)`；仍无效则按 `kill_criteria` 收口换 `alternatives[]`。
- **边界**：工具只做调度与真实运行，不判断目标归属；调用前必须确认 `target` 在授权范围内。测试只使用 mock 引擎/本机无害脚本，不访问真实目标。
