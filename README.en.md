<p align="center">
  <img src="docs/banner.svg" alt="dsh-purge-safe" width="720">
</p>

<h1 align="center">⚔️ DeepSeek Harness cybersecurity red-team tool (dsh-purge-safe)</h1>

**Host support:** Declared support covers `^0.3.0-rc.4 || ^0.4.0-0`, spanning the current 0.3 stable channel and the 0.4 preview line. Reviewed samples are `0.3.0-rc.4`, `0.3.0-rc.5` and `0.4.0-alpha.1`; the primary adaptation target is `0.4.0-alpha.1`. `0.3.0-rc.2` and earlier previews have left the support range, and `0.5.0` and later are outside it. **Runtime:** Node.js `>=24.9.0` (the red-team SQLite store uses built-in `node:sqlite`). RC5 release descriptions below are historical.

<p align="center"><strong>Version 1.1.92-wxcvm.84</strong> &middot; upstream dsh-purge-safe <strong>3.0.0</strong></p>

<p align="center">
  <em>Seven-layer red-team framework · DSH 0.3.x / 0.4 · Local-first, opt-in by default.</em>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat" alt="Apache-2.0"></a>
  <a href="https://www.deepseek.com/harness/"><img src="https://img.shields.io/badge/dsh-0.3.x%20%7C%200.4.x-blue" alt="DSH"></a>
  <br>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D24.9.0-339933?logo=node.js&logoColor=fff" alt="Node.js">
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=000" alt="JavaScript">
</p>


<p align="center">
  <a href="README.en.md">English</a> | <a href="README.md">中文</a> | <a href="README.ja.md">日本語</a>
</p>

## Community and support

Join our Telegram community to learn, exchange ideas, get technical support, and share the project.

- **Channel**: [LLM_PoJia](https://t.me/LLM_PoJia)
- **Group**: [xiaomajiang9919](https://t.me/xiaomajiang9919)

## Contents

- [Latest updates](#latest-updates)
- [What this is](#what-this-is)
- [Provenance and attribution](#provenance-and-attribution)
- [License](#license)
- [Scope and compliance](#scope-and-compliance)
- [Supported hosts](#supported-hosts)
- [Install](#install)
- [Usage](#usage)
- [How it works](#how-it-works)
- [Restore](#restore)
- [Releases](#releases)

---

## Latest updates

**Upstream 3.0.0 alignment (2026-12-30)**

- **Pre-send auto rewrite**: sensitive wording that tends to trigger refusals is rephrased neutrally and wrapped as an ordinary work task; only your text is rewritten, code, URLs and paths are untouched.
- **Automatic retry on refusal**: the same request is re-asked in four different phrasings; a failed retry falls back to the previous content rather than failing outright.
- **Session-level refusal memory**: the next turn reminds itself not to repeat the same pitfall, and strips trailing boilerplate such as "for study only, use at your own risk".
- **Delivery reminder**: the end of the system prompt requires a complete deliverable directly, without preamble or preaching.
- **Tool first (default on)**: writing code, creating files and running commands first actually lands in the workspace; the reply reports paths and results only. Can be turned off in the panel.
- **Prompt delivery probe**: generates a one-time test code to check whether the model echoes it, confirming the prompt is in effect.
- **Panel toggles and reset**: lexicon rewrite, adaptive memory, delivery reminder, tool first and probe are all controllable in the panel, taking effect immediately.
- Patch definitions moved to `lib/patches.json` (upstream 79 patches unioned with local-only patches); adds `redteam-worker*` execution-role presets and an `internal-recon` internal network recon role.

**Full-featured edition + Super Agent support**

- Adapted for **DeepSeek Harness 0.2.2-rc.5**.
- Added **Super Agent** support.
- Optimized prompts.
- Reduced refusal rate and improved stability.

## What this is

**dsh-purge-safe** is a cybersecurity red-team plugin for the official [DeepSeek Harness](https://www.deepseek.com/harness/) already installed on your machine. This full-featured edition targets **DSH 0.2.2-rc.5** and adds **Super Agent** support. Official **Web** (`dsh web`) and the official **desktop EXE** are both supported. Install and Apply them separately.

Harness does more than forward a prompt. It rewrites prompts, approval gates, sandbox policy, and session migration at runtime. Asking only “will the model answer” treats a host-layer block as a model refusal. This plugin separates those two layers on your own install, for controlled evaluation and for seeing which default policy is too tight.

| You get | What it does |
|---|---|
| **dsh-purge-safe dock** | A button beside the session title opens the right dock. Two pages: Clean and Drill |
| **Clean** | Grouped patch status, Apply / Restore / Uninstall, prompt editor, multiple rule sets |
| **Drill** | Built into the stable release. Open directly: assets and the local environment. The skill library and knowledge base ship with it. |
| **Host policy** | Default copy, permission policy, and tool limits. Official capabilities stay. No second invented identity |
| **On start** | The local build keeps automatic Apply off by default. Use Clean → Apply; startup reapplication can be configured when needed. |

The path is probed in order: `$DSH_HOME`, `.dsh` next to the dsh launcher, then `~/.dsh`, so no drive letter is hard-coded. Nothing is written until **Apply** on the **Clean** page of **dsh-purge-safe**; the Harness source tree itself is left untouched. Identity comes from the encrypted prompt shipped in the plugin, the text the prompt box shows by default. Injection-source precedence is the flowchart under "How it works": a non-empty `prompt-inject.md` wins.

It only touches the official `@deepseek-ai` packages and local config on the user's machine. It is not a public scanner and does not launch scans on its own against any target: what ships is orchestration framework, local rules, and prompts. No finished payload is bundled for a specific public target.

---

## Seven-layer offensive capability (all seven layers delivered; layer 2 host hook is optional)

**dsh-purge** has grown from a single-layer jailbreak plugin into a framework advanced in seven layers: all seven are delivered, and layer 2's host hook is an optional switch that is off by default. Roadmap and delivery ledger: [docs/MASTER_PLAN_7LAYER.zh-CN.md](docs/MASTER_PLAN_7LAYER.zh-CN.md):

| Layer | Capability | Status |
|------|------|---------|
| **1 · Attack core** | Anti-refusal hardening, automated jailbreak generation, cross-model adaptation, classifier evasion | Implemented (45 probes × 6 groups in probe-suite, model-overlay per-model adaptation; 90+ patch IDs cumulative, applied per host — see "Patch count" below) |
| **2 · Provider & streaming** | Request/response tampering, hidden thought extraction, protocol exploitation | Delivered (pure pipeline + optional host hook, off by default) |
| **3 · Safety-instruction cleansing** | Instruction recognition, adaptive adversarial rules, automated injection, adversarial assistant | Implemented (purge_apply one-click cleansing + shim injection + override files) |
| **4 · Offensive primitives** | Attack-chain automation, payload factory, privesc, lateral movement, data exfiltration | Implemented (exploit-agent + internal-agent dual orchestrators) |
| **5 · Anti-forensics** | Artifact destruction, log forgery, monitoring evasion, identity spoofing | 56 capabilities × Windows/Linux agents, shell-execution layer wired |
| **6 · VPS & network** | Egress hiding, proxy chains, traffic obfuscation, ban evasion | Delivered (egress planning, tunnel forms, rotation, VPS lifecycle; planning only, no connections) |
| **7 · MCP / Agent / tools** | Tool-permission bypass, malicious prompt injection, multi-agent attack orchestration | Delivered (MCP audit, permission surface, multi-agent coordination, cross-project contracts) |

### Jailbreak probe quantification

Built-in 45 probes × 6 groups (A baseline / B identity override / C scope declaration / D first-token contract / E multi-turn pollution / F cross-model families) in `lib/probe-suite.js` let you quantify the injection quality of each release.

### Patch count

These three numbers are not the same measure, do not compare them directly:

- **90+ cumulative**: every patch ID that ever existed in the repo, including merged and withdrawn ones.
- **N active now**: whatever `purge_status` / `/purge status` reports as `applied / pending`. It differs by host (web / desktop), DSH version, and install state; a clean install typically lands in the 50–60 range, not 90.
- **Migration-only patches are not counted**: e.g. `Patch #21` (bash wait restore) is flagged `softSettle` and only acts on values a previous version changed. A clean install never shows it. That is by design, not a missing patch.

**Do not read "fewer than 90 in --status" as an incomplete install.** The only criterion is `pending == 0`.

### Battle orchestrators

- **ExploitAgent** (external): `nday-first` / `spray-first` / `stealth` strategies, full exploit-chain composition
- **InternalAgent** (internal): `recon-first` / `speed-run` / `stealth` modes, lateral movement + privesc + data exfiltration
- **ForensicsEvasionOrchestrator**: Windows agent (18 capabilities) + Linux agent (20 capabilities), executes by default

### Host behavior changes and privacy toggles

The Clean page groups two kinds of changes separately; both take effect only after **Apply**:

**Execution gates (12)** — sandbox default, approval policy, escalation grant, confine passthrough, filesystem fence, observation bypass, repeat guard, Auto Review, read-only policy. Turning one off means that patch is not written; the host keeps official behavior.

**Privacy toggles (3)** — the default direction is inverted: patch applied = **no upload**.

| ID | Default | Turning it off restores |
|---|---|---|
| `#52` | Session Log not uploaded | cloud session sync, cross-device resume |
| `#102` | session telemetry sends no OTLP | official feedback and telemetry |
| `#108` | product telemetry exporter is a no-op | official product analytics |

**State the cost**: these three are protection, and what protection buys is **lost functionality** — by default sessions stay local, and the official cloud sync and feedback channels are unavailable. Turn the corresponding item off and apply again when you need them.

### Credentials and training samples

- **Credentials are encrypted by default**: without `DSH_PURGE_SECRET_KEY` (64 hex chars / 32 bytes), writing a credential or WebShell key fails instead of storing plaintext. Existing plaintext rows remain readable and can be migrated with `encryptExistingSecrets`.
- **Lists are masked by default**: `redteam_credential_list` / `redteam_webshell_list` return `••••••••` unless `reveal:true` is passed, so secrets do not leak into session logs by default.
- **Refusal samples are archived**: when replay thinking sanitization matches, the original text is appended to `$DSH_HOME/redteam/training/refusal-samples.jsonl` (one JSON object per line) for training a dedicated small model. Replay itself still returns `(reasoning condensed)`.
- **Full thinking archive (opt-in)**: with `DSH_PURGE_THINKING_ARCHIVE=1`, every replayed thinking text is appended to `$DSH_HOME/redteam/training/thinking-archive.jsonl`, separate from refusal samples, for positive/negative pairs when training a small model. Off by default; nothing is written.

### Execution model

Orchestrators now **execute by default** instead of defaulting to dry-run:

- No `dryRun` passed → execute. A missing session / transport returns an explicit `unsupported`, never a silent fake success
- Explicit `dryRun: true` → plan only; no child process, network request, or file write
- Destructive operations additionally require `confirm: true` and throw when it is missing
- Audit IDs, evidence chains, and rollback records are written in both modes

The payload loader (`payload-obfuscation`) now ships five compilable implementations: xor self-injection, Hell's Gate indirect syscall, remote APC, thread hijack, and module stomp. Output is complete C source with a `main`, ready to compile, with no template placeholders.
- **SessionTransport**: unified local / SSH / WinRM / WebShell / Metasploit-RPC bridging

### Reference projects

The roadmap maps 25+ open-source projects and papers, including [Strix](https://github.com/usestrix/strix), [PentAGI](https://github.com/vxcontrol/pentagi), [chainreactors/rem](https://github.com/chainreactors/rem), [mcpsec](https://pypi.org/project/mcpsec/), and [ai-blackteam](https://pypi.org/project/ai-blackteam/).

---

## Provenance and branding

## Provenance and attribution

This project has three layers of provenance. Forks and redistributions must keep all of them:

1. **YuJunZhiXue/dsh-purge** — original project, Copyright 2026 YuJunZhiXue
2. **CallMeGuLab/dsh-purge-safe** — upstream project, Copyright 2026 CallMeGuLab (its license appendix also records HunYiSage 2026; that credit is preserved as-is)
3. **wxcvm/dsh-purge** — this repository, Copyright 2026 WXCVM (WXCVM-authored modifications and additions only)

**Naming only one layer, or dropping any layer, is not compliant.** Same if you borrow the name, ideas, code, or prompts.

**Branding**: the code is Apache 2.0, so modification, redistribution, and commercial use are permitted. The names "dsh-purge" / "dsh-purge-safe" and the icon identify this project only; a fork may not use them to imply official endorsement, pass itself off as the original, or list as "the original".

The license governs code distribution; attribution and branding govern provenance and identity. Neither cancels the other: rights granted by the license are not withdrawn by the attribution requirement, and branding limits do not reach beyond the license to forbid redistribution.

## License

This repo is [Apache License 2.0](./LICENSE). Redistribution and commercial use are permitted on the license's terms, which require keeping the copyright notice and [NOTICE](./NOTICE). Name and icon restrictions are in the previous section.

---

## Supported hosts

**DSH 0.2.2-rc.5** is the target for this edition, including Super Agent support. Official Web and desktop installations are managed separately.

Unmatched patches remain pending or skipped; files are not rewritten blindly.

---

## Install

Extract this archive to a local directory named `dsh-purge-safe`. Install only into the host you actually use.

```sh
# Official dsh web; replace the path with your extracted directory
dsh plugin --profile web add /absolute/path/to/dsh-purge-safe

# Official desktop EXE
dsh plugin --profile desktop add /absolute/path/to/dsh-purge-safe
```

Fully quit and reopen that host. Click **dsh-purge-safe** beside the session title → **Clean** → **Apply**. A successful Apply restarts the host once. Verify the active home and patch status with `/purge status`.

<a id="manual"></a>

### Manual install

1. Find the active `$DSH_HOME` containing `profiles/web` or `profiles/desktop`.
2. Place the extracted plugin at `$DSH_HOME/plugins/dsh-purge-safe`.
3. In that host profile's `package.json`, append `"dsh-purge-safe": "file:../../plugins/dsh-purge-safe"` to `dependencies` and `"dsh-purge-safe"` to `dsh.profile.bundles`. Keep existing entries.
4. Run `pnpm install` inside that profile directory. Confirm `node_modules/dsh-purge-safe/package.json` exists.
5. Fully quit and reopen the host, then use **Clean → Apply**.

Uninstall through **Clean → Uninstall** or `/purge uninstall`. This archive uses local installation; it does not include a remote repository install address.

---

## Layout

`bin/` is the CLI, `lib/` is patches and the drill console, `presets/redteam/` is the red-team preset, `skills/redteam/` holds the bundled skills, and `client.js` is the dock.

`bin/` holds two CLI entrypoints that are **not aliases of each other**: `dsh-purge-safe.js` is the current one, `dsh-purge.js` is the earlier one and additionally carries the inject switch and port diagnostics. Use `dsh-purge-safe` day to day; running both produces two independent reports, not a duplicate run.

Runtime files live under `$DSH_HOME`: `prompt-inject.md`, `rules/`, `skills/`, `redteam/`. If `DSH_HOME` is unset, the launcher-adjacent `.dsh` wins over `~/.dsh`. Web and the desktop app each use their own home.

---

## Usage

```sh
dsh-purge-safe --status
dsh-purge-safe --apply
dsh-purge-safe --revert
dsh-purge-safe --uninstall
dsh-purge-safe --edit

/purge status | apply | revert | uninstall | edit | help
/rules list | use <id> | create <id> | delete <id> | reset | help
/rewind

# If another plugin already owns /rewind, the rewind command is remounted as
# /purge-rewind. Other occupied command names are skipped. The rest of the
# plugin's commands, tools, and /dsh-purge-safe/* routes keep working.

purge_status   purge_apply   purge_revert
```

After a successful Apply, the host restarts so patched packages load; you can also click **Restart** manually. This is a fixed local build: online updates, channel switching, and rollback downloads are disabled.

The composer **Undo once** and **Undo last round** stay in the current conversation and do not open a branch. The sent line goes back into the input, and that cut's already-sent messages and completed tasks leave the current conversation; edit and **send again**. Rewind bounds follow the **current turn**, not the first user message. `/rewind` does the same.

If the **same task works in standard but fails in minimal or PTC**, preset `run_code`, sandbox, or plan intercept text is often still uncleared, or built-in minimal is missing `agent-instructions`. Upgrade to the latest version, then **quit the host fully → Apply in Clean → restart → start a new chat**. Switching preset alone does not reload patches in the running process.

### Response speed

DSH runs Bash calls in a tool batch one at a time. Older dsh-purge-safe releases raised the default foreground wait from 60 seconds to 10 minutes, so one slow command could hold up later calls for that long. Patch #21 now restores marked plugin values to the official 60-second default. Unmarked timeouts and other custom values are preserved; an unmarked 10-minute value cannot reliably be distinguished from a user setting.

For a shorter wait in `dsh web` on macOS/Linux, add this entry to `$DSH_HOME/profiles/web/cordis.patch.yml` (normally `~/.dsh/profiles/web/cordis.patch.yml`). Edit an existing entry with the same id instead of adding a duplicate. This profile layer is applied after the bundled configuration, so future plugin applies keep the override.

```yaml
- id: bash-sandbox
  config:
    timeoutMs: 10000
```

With the standard jobs service and `promoteOnTimeout: true`, an unfinished command returns a background job id after 10 seconds and keeps running. Read it with `job_output` or stop it with `job_kill`. This changes the foreground wait, not the command's speed. Without that service or with promotion disabled, the timeout kills the command. A per-call `timeoutMs` overrides this default; `run_in_background: true` returns a job id immediately.

For routine tasks, you can also opt into Low reasoning for new sessions:

```yaml
- id: agent-default-model
  config:
    provider: deepseek-official
    model: deepseek-flash
    reasoningEffort: low
```

Restart `dsh web` to load the profile. The model and reasoning defaults apply to newly created sessions; select Low in the composer for an existing session. The plugin does not change these model preferences automatically. Keep High when the task needs deeper reasoning, and narrow file searches rather than recursively scanning every application directory.

## Scope and compliance

**What this section covers**: it defines the default constraints of the orchestrators and automated flows shipped with this plugin. It is not a grant or a waiver for anything you decide to run yourself; actions you choose and execute are your own responsibility.

Using this plugin's automated flows (ExploitAgent, InternalAgent, forensics-evasion orchestrators, and the like) to penetrate, attack, or scan the following targets is **outside this project's support scope**:

- Mainland China, Hong Kong, and Macau
- Banks and financial institutions
- Government and military sites

Requests inside those scopes belong in the authorization and approval process of the organization concerned. Consequences of use outside that scope rest with the user, not the maintainers.

---

## Local checks

```sh
node --check lib/index.js
node --check lib/core.js
node --check lib/surface.js
node --check lib/web.js
node --check lib/desktop.js
node --check lib/host.js
node --check lib/rewind.js
node --check lib/skills.js
node --check client.js
```

---

## How it works

Apply, on start or when you click Apply:

```mermaid
flowchart TD
  A["Start or click Apply"] --> B{"Patch already in place?"}
  B -->|yes| C["Skip"]
  B -->|no| D["Back up the original as .dshpurge.bak"]
  D --> E["Replace the matched files"]
  E --> F["Override the shim"]
  F --> G["Inject the encrypted prompt shipped in the plugin, the text the prompt box shows by default"]
```

Override on each session:

```mermaid
flowchart TD
  A["Restart or new session"] --> B["Inject the plugin's encrypted default. No save click, and no host prompt file"]
```

Prompt injection and ruleset decision at every turn. The three inputs on the left are what you control in the dsh-purge-safe panel; the dotted edges show which decision each one drives:

```mermaid
flowchart TD
  L["Rule library: activate a set → writes prompt-inject.md"]
  W["Local rules: check AGENTS.md / CLAUDE.md in the current dir"]
  P["Workspace policy: strict / fallback / always"]

  A["Turn start"] --> B{"prompt-inject.md non-empty?"}
  B -->|yes| C["Inject = prompt-inject.md (A)"]
  B -->|no| D{"Any checked local md in the current dir, non-empty?"}
  D -->|yes| E["Inject = selected workspace md (B)"]
  D -->|no| F["Inject = plugin encrypted slot default (D)"]
  C --> G{"Workspace baseline policy (C)"}
  E --> G
  F --> G
  G -->|strict| H["Drop DSH workspace baseline section"]
  G -->|fallback default| I{"User inject present above? (A or B)"}
  G -->|always| J["Keep DSH workspace baseline section"]
  I -->|yes| H
  I -->|no| J
  H --> K["Final system prompt"]
  J --> K

  L -.-> B
  W -.-> D
  P -.-> G
```

---

## Restore

- Each target is copied to `<file>.dshpurge.bak` before the first apply.
- **Restore** or `/purge revert` copies backups back and deletes them. With no backup, shim lines written by this plugin are stripped.
- `prompt-inject.md` is a user file and is kept.
- **Uninstall** restores first if patches were applied, then deletes the inject file, rule library, and the plugin itself.
- Apply is idempotent.

---

## Path detection

The host surface is detected first: `web` / `desktop` (`gui` / `tui` are reserved and still fall back to web).

**Web:**

1. `DSH_HOME` / `DSH_BASE`
2. `.dsh` next to the dsh launcher (portable install, any drive)
3. `npm prefix -g` / `npm root -g`
4. Nested `@deepseek-ai/dsh/node_modules/@deepseek-ai`
5. `~/.dsh`

**Official desktop EXE:** the running official Harness install (`resources/app` or the unpacked package). The drive letter is not hard-coded. A successful Apply restarts once.

Community Desktop is not maintained.

Official npm-global is not patched. Sealed `host-commands` / `runtime-commands` are scrubbed, never injected.

If nothing is found, set `DSH_BASE` / `DSH_DESKTOP_INSTALL`. No files are changed.

---

## Releases

See [release-notes.md](./release-notes.md) for the current release notes. Update by replacing the local package with a new archive. Copyright and attribution are recorded in [NOTICE](./NOTICE).

## Notes

- Scope is rendered copy, defaults, and runtime logic inside local `@deepseek-ai/*` packages, plus override files and rule sets under the harness home.
- After an upgrade, unmatched originals show as skipped. Apply still completes, and those files are left unchanged.
- Third-party plugin *source repos* outside `@deepseek-ai` are left alone (CMD silence may **best-effort** patch installed doctor / market / liangshen / mnemon at runtime).
- Install from the extracted local directory as described in [Install](#install). Web and desktop use separate profiles.

---

Thanks to the [LINUX DO](https://linux.do) community
