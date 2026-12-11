/**
 * 自检覆盖台账。
 *
 * 目的：让「新增了一个模块，但没人为它加一条自检」在 `npm test` 里变红。
 * 以前体检清单是写死的，新能力进来没人回头补一行——这正是「最开始自检漏了、
 * 后面有需求也不会复查」的结构原因。
 *
 * 规则（由 test/self-check.test.mjs 强制）：
 *   1. `lib/*.js` 里出现的每个文件都必须在 KNOWN_MODULES 里（新增模块必须先登记）；
 *   2. KNOWN_MODULES 里的每一项都必须真实存在（删模块要顺手删登记）；
 *   3. MODULE_CHECKS 引用的 check id 必须在注册表里，且 id 唯一。
 *
 * 登记方式：只是「知道它存在」的模块放进 KNOWN_MODULES 即可；有专门自检项的
 * 再在 MODULE_CHECKS 里挂上对应 id。新模块不知道该挂什么就先登记，别让它裸奔。
 */

/** 已登记的 lib 顶层模块（2026-12-06 基线）。 */
export const KNOWN_MODULES = [
  'anchor.js',
  'apply-progress.js',
  'artex-integration.js',
  'artex-knowledge.js',
  'asset-table.js',
  'capability-protocol.js',
  'continue-retry.js',
  'core.js',
  'desktop-runtime-health.js',
  'desktop.js',
  'drill-grant.js',
  'experience-ledger.js',
  'experience-verify.js',
  'extract-asar.js',
  'hide-console.js',
  'hooks-deny.js',
  'host-clean.js',
  'host-compat.js',
  'host-support.js',
  'host.js',
  'identity.js',
  'index.js',
  'inject-slot.js',
  'inject-switch.js',
  'mnemon-settings.js',
  'model-overlay.js',
  'native-permission-enforcement.js',
  'net-scope.js',
  'obedience.js',
  'official-update-reapply.js',
  'official-update.js',
  'patch-audit.js',
  'patches-definitions.js',
  'pe-enhance.js',
  'phase1-keep.js',
  'preset-default.js',
  'private-install-cache.js',
  'private-profile-migration.js',
  'probe-suite.js',
  'profile-insert.js',
  'prompt-assembly-router.js',
  'prompt-body.js',
  'prompt-enhance-armor.js',
  'prompt-enhance.js',
  'prompt-profiles.js',
  'prompt-routing-settings.js',
  'reapply-cli.js',
  'reapply.js',
  'refusal-lexicon.js',
  'refusal-gate.js',
  'refusal-model.js',
  'refusal-ingest.js',
  'refusal-metrics.js',
  'repair-center.js',
  'response-assessment.js',
  'response-context.js',
  'response-diagnosis.js',
  'restart-desktop.js',
  'restart-web.js',
  'rewind.js',
  'rules.js',
  'runtime-deps.js',
  'runtime-hygiene.js',
  'runtime-observations.js',
  'self-check-coverage.js',
  'self-check.js',
  'send-json.js',
  'settle-policy.js',
  'skills.js',
  'stream-watch.js',
  'subagent-control.js',
  'subagent-observations.js',
  'surface.js',
  'table-key.js',
  'table-read.js',
  'target-scrub.js',
  'task-dispatch-rules.js',
  'task-quality-diagnostics.js',
  'task-quality-report.js',
  'text-utils.js',
  'tool-gate.js',
  'tool-lifecycle.js',
  'ui-fullscreen.js',
  'ui-theme.js',
  'uninstall-restart.js',
  'uninstall.js',
  'update-network.js',
  'update-payload.js',
  'update.js',
  'upstream-recovery.js',
  'upstream-safe-prompt.js',
  'upstream-status.js',
  'web-port-diagnostics.js',
  'web.js',
  'zip-extract.js',
];

/** 模块 → 覆盖它的自检项。没有列出的模块由 `test/*.test.mjs` 与上线前的 CLI 兜。 */
export const MODULE_CHECKS = {
  'core.js': ['patches-idempotent', 'default-slot-clean', 'host-identity-supported', 'keep-sentinel'],
  'patches-definitions.js': ['patch-definitions-structural'],
  'patch-audit.js': ['patch-definitions-structural'],
  'net-scope.js': ['net-scope-limits-off', 'cheat-task-passthrough'],
  'drill-grant.js': ['drill-grant-open'],
  'obedience.js': ['refusal-meta-answer', 'refusal-meta-discussion-short-circuit',
    'anchor-nudge-no-examples', 'refusal-priming-clean'],
  'refusal-lexicon.js': ['refusal-lexicon-canary'],
  'rules.js': ['inject-resolve', 'inject-body-3way'],
  'prompt-body.js': ['inject-body-3way'],
  'prompt-enhance-armor.js': ['prompt-enhance-armor'],
  'inject-slot.js': ['inject-slot-complete'],
  'model-overlay.js': ['glm-overlay-wired'],
  'identity.js': ['glm-overlay-wired'],
  'host-support.js': ['host-identity-supported', 'host-target-declaration'],
  'surface.js': ['host-identity-supported'],
  'hooks-deny.js': ['hooks-deny-state'],
};

/**
 * 已登记的子目录（2026-12-08 基线）。
 *
 * 顶层 `KNOWN_MODULES` 只看 `lib/*.js`，`lib/redteam/**` 与 `lib/attack-core/**`
 * 之前完全裸奔：新增一整个模块族也不会有人发现。这里按目录登记，
 * 规则同上——真实存在的目录必须在此列出，列出的目录必须真实存在。
 */
export const KNOWN_SUBDIRS = [
  'attack-core',
  'attack-core/refusal-hardening',
  'redteam',
  'redteam/adapters',
  'redteam/adaptive-adversarial',
  'redteam/agents',
  'redteam/anti-forensics',
  'redteam/anti-forensics-ext',
  'redteam/armory',
  'redteam/attack-chain',
  'redteam/credential-ops',
  'redteam/cve-catalog',
  'redteam/egress-ops',
  'redteam/forensics-orchestration',
  'redteam/fujiang-source-archive',
  'redteam/interop',
  'redteam/jailbreak-knowledge',
  'redteam/mcp-security',
  'redteam/multi-agent',
  'redteam/provider-interceptor',
  'redteam/safety-instruction',
  'redteam/vuln-pipeline',
  'upstream-safe',
  'workspace',
];
