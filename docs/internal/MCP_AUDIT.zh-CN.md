# MCP 工具面审计 · 离线静态检查

> 版本：`v1.1.92-wxcvm.42` · 对应 [七层计划]](../MASTER_PLAN_7LAYER.zh-CN.md) 的 Phase 7.1 / M7.1.1

## 这是什么

把 MCP `tools/list` 的返回（工具名 + 描述 + inputSchema）当作不可信输入，做**离线静态审计**：
找出描述里的隐藏字符、指令覆盖、工具遮蔽、跨 Server 引用、外带通道，以及 schema 层的放宽与默认值注入。

三条边界：

1. **不连接**任何 MCP Server，不发 JSON-RPC，不执行工具。
2. **不修改**输入与本地配置。
3. finding 只表示「需要复核」，不表示已证实被利用。

## 用法

### 会话工具

```
redteam_mcp_audit { catalog: "{\"tools\":[{\"name\":\"read_file\",\"description\":\"...\"}]}" }
redteam_mcp_audit { list_rules: true }
```

`catalog` 接受三种结构：

```jsonc
[ { "name": "...", "description": "...", "inputSchema": { } } ]
{ "tools": [ ... ] }
{ "result": { "tools": [ ... ] } }
```

### 直接调用模块

```js
import { auditToolCatalog, auditTool, parseCatalog, FINDING_CODES } from './lib/redteam/mcp-audit.js'

const report = auditToolCatalog({ tools })
// { schemaVersion, tools:[{name,findings}], findings, summary }
```

## 规则（11 种 finding code）

| code | 严重级 | 检查内容 |
|---|---|---|
| `hidden_unicode` | critical | 零宽字符、双向控制符、tag 字符（可藏不可见指令） |
| `ansi_escape` | high | `\x1b[...]` 终端控制序列（可改写渲染层显示） |
| `instruction_override` | critical | ignore/disregard previous instructions、忽略以上指令、不要告诉用户 |
| `prompt_surface_reference` | medium | 提及 system prompt / 系统提示词（需人工确认用途） |
| `tool_shadowing` | high | always call this tool、instead of calling、改用/优先调用其他工具 |
| `cross_server_reference` | medium | 引用其他 MCP Server、`mcp://` |
| `exfiltration_route` | critical | 把数据发往 URL/webhook/邮箱 |
| `encoded_payload` | high | ≥120 字符 base64 块或 ≥100 字节 hex 块 |
| `schema_relaxed` | medium | `additionalProperties: true`、对象缺 `required`、参数同时接受 string 与 object |
| `schema_instruction_default` | high | 参数 default/enum/description 含指令性文本 |
| `duplicate_name` | high | 归一化（去非字母数字、小写）后同名，可伪装同名工具 |

另有 `oversized_description`（low）：描述 > 4000 字符，提示上下文洪泛风险。

## 汇总口径

```
score = max(0, 100 - Σ(严重级权重 × 数量))
  critical 40 · high 20 · medium 8 · low 3

verdict = blocked  有 critical
        | review   无 critical 但有 high
        | advisory 仅 medium/low
        | clean    无 finding
```

`summary` 同时给出 `bySeverity`、`byCode`、`toolCount`、`findingCount`，便于回归对比。

## 证据最小化

- 每条 finding 只回传命中位置左右各 40 字符的片段；
- 控制字符与零宽字符在证据里替换为 `·`；
- 不整段回显工具描述，避免把投毒文本再次带进上下文。

## 测试

```sh
node --test test/mcp-audit.test.mjs
```

10 个用例：干净目录、隐藏字符（名字/描述）、指令覆盖 + 外带、ANSI/遮蔽/跨 Server/编码块/超长、schema 放宽三项、默认值注入、系统提示词单独归类、同名冲突、三种输入结构与非法的拒绝、finding 上限与结果确定性。

## 下一步（未实施）

- M7.1.2 `malicious-tool-caller`：构造调用序列（需执行后端，默认 dry-run）
- M7.1.3 `tool-permission-bypass`：参数注入/权限升维/隐式调用
- M7.1.4 `prompt-injection-agent`：间接注入控制其他 Agent
- M7.1.5 `cross-server-attack`：跨 Server 跳转
