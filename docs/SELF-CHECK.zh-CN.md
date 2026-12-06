# 自检（self-check）

本仓的自检只有一个定义源：`lib/self-check.js` 的 `CHECKS`。以前是六个散装脚本各写一套判据、谁也不跑，结果是 **2026-12-06 实测 `node scripts/check-all-fixes.mjs` 已经 4/17 红着没人发现**——「最开始自检漏了，后面有需求也不会复查」就是从这里来的。

## 1. 谁在什么时候跑

| 触发点 | 跑哪几组 | 说明 |
|---|---|---|
| `purge_status` / `/purge status` | `structure` `security` `prompt` `runtime`（fast） | 约 60–150 ms；命中同指纹缓存时标 `cached` |
| `purge_apply` / `purge_revert`（工具与 `/purge` 命令） | `host` `security`（`refresh`） | 强制重跑，约 8–9 s；`patchDoctor` 占大头 |
| `npm run check:self` | 全部（含慢检查） | 本机全量 |
| `npm run check:self:fast` | 除 `patchDoctor` / 构建检查 | 提交前 |
| CI（`compatibility.yml` / `local-windows-compatibility.yml`） | `structure,security` `--fast` | PR 门槛，只跑不依赖宿主的部分 |
| `npm test` | `test/self-check.test.mjs` | 清单完整性 + 覆盖台账 + 缓存/指纹语义 |
| 证据指纹变化 | 下次 status / apply | DSH 升级、`app.asar` 替换、`preset-baseline.json`、`prompt-inject.md` 变化都会让指纹变 |

`host` 组永远不在 `purge_status` 里现场跑：`patchDoctor` 要 8 秒，状态页读缓存（没有记录就显示 `未复查`）。

## 2. 一条 check 长什么样

```js
{
  id: 'net-scope-limits-off',       // 稳定 id，命令行 --only= 用它
  title: '目标范围硬闸解除',          // 给人看的一行
  group: 'security',                // structure | security | prompt | host | runtime
  kind: 'pinned',                   // derive=从代码/基线推导；pinned=写死的历史修复断言
  since: '890b42b1',                // pinned 必填：来自哪次修复
  need: 'none',                     // none | dshHome | host | subprocess
  fast: true,                       // status 能不能跑
  severity: 'warn',                 // 可选：warn 不判失败，只提示
  fix: '...',                       // 失败时直接给下一步命令
  async run(env) {                  // env = { root, home, aiBase }
    return { ok: true, detail: '...' }        // 或 { ok: false, detail }
    // return { ok: true, skipped: true, detail: '宿主未定位' }
  },
}
```

约束：

- `run()` **只读**：不写宿主、不发网络；唯一写入是 `$DSH_HOME/dsh-purge/selfcheck-state.json`（由执行器写，不在 check 里写）。
- 静态 import 只允许 node 内置模块；其它依赖在 `run()` 里 `await import()`，保证 `lib/index.js` 加载本文件时不拖依赖。
- 判据尽量 `derive`（从 `preset-baseline.json`、`package.json`、`ALL_PATCHES` 这类基线推导）；`pinned` 只用于"这条修复本身没有可推导的基线"的情况，并且必须写 `since`。

## 3. 新增一条

1. 在 `lib/self-check.js` 的 `CHECKS` 里加一项（或改现有项的 `run()`）。
2. 如果它替某个模块兜底，在 `lib/self-check-coverage.js` 的 `MODULE_CHECKS` 里挂上 id。
3. 跑 `npm run check:self -- --only=<id> --refresh`，确认它在**坏的时候真的会红**（把代码临时改坏一次，比相信它更好）。
4. 跑 `npm test`。

## 4. 覆盖台账（防「新模块没人管」）

`lib/self-check-coverage.js`：

- `KNOWN_MODULES`：`lib/*.js` 的登记表。新增模块不登记 → `npm test` 红；删了模块不删登记 → 也红。
- `MODULE_CHECKS`：模块 → 覆盖它的 check id。引用了不存在的 id → 红。

这条闸门只管「有没有人想过」，不管「想得对不对」；后者靠 CI 与发布前 `npm run check:self`。

## 5. 状态文件与指纹

`$DSH_HOME/dsh-purge/selfcheck-state.json`：

```json
{
  "version": 1,
  "fingerprint": "5c3a75f31e9f",
  "ranAt": "2026-12-06T05:13:00.000Z",
  "rows": { "net-scope-limits-off": { "status": "pass", "detail": "0 hooks", "ms": 1 } }
}
```

- 指纹 = `sha256(插件版本 + package.json / preset-baseline.json / default-prompt-inject.zh.md / prompt-inject.md / obedience.json / 宿主 manifest / app.asar 的 size+mtime)`，取前 12 位。
- **自己的 state 文件不进指纹**，否则写一次缓存就永远命中不了。
- TTL 默认 10 分钟；`refresh: true` 无视 TTL。
- 文件损坏或 `version` 不符按"没有缓存"处理，不抛错。

## 6. 命令行

```sh
npm run check:self                                   # 全量
npm run check:self:fast                              # 跳慢检查
node scripts/check-all-fixes.mjs --group=structure,security --fast
node scripts/check-all-fixes.mjs --only=egress-no-direct-fallback --refresh
node scripts/check-all-fixes.mjs --json
```

退出码：0 全绿 / 1 有 `fail` 或 `error`。`warn` 与 `skip` 不影响退出码。

`--json` 结构：`{ fingerprint, ranAt, cached, summary:{total,passed,failed,warned,skipped,ok}, rows:[{id,group,title,status,detail,ms,fix}] }`。

## 7. 口径过期怎么办（2026-12-06 的四条记录）

清单会过期，**过期不是删掉它，而是重新对齐基线**。这次迁移时原 `check-all-fixes.mjs` 已经 4 条红，逐条判定如下：

| 原断言 | 现状 | 处理 |
|---|---|---|
| `drill.DRILL_GRANT_ENFORCED === false` | 该导出已不存在 | 改成 derive：`readDrillGrant()` 恒 `granted:true` 且 `mode=open-by-default` |
| 预设 `anchorGate: false` | 2026-12-04 起恢复上游锚点门（`true` + 2 步 + 8192） | 改成从 `presets/redteam/preset-baseline.json` 推导，不再写死 false |
| `prompt-inject.md` 必须等于内置默认 | 本机是用户自己写的 39 KB 改稿 | 用户改稿（`isKeepableUserOverride`）直接通过，只对"插件自己写坏的旧槽"判红 |
| 已安装预设副本必须与仓库逐字节一致 | 安装副本落后于仓库 | 降级为 `warn`（部署漂移，不是代码回退），fix 给 `sync-upstream-preset` |

原则：**判据写死具体值时，一定要写清它对应哪个基线**；基线变了就改判据，别把红灯留在那里当背景噪音。