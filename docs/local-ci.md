# CI and optional self-hosted runners

## Required gates: GitHub-hosted only

`compatibility.yml` runs the release gate on disposable GitHub-hosted Windows and Ubuntu runners for pull requests, pushes to `master`, and manual dispatches. Both jobs pin Node `24.22.3` and install the application from `package-lock.json` with `npm ci --ignore-scripts --omit=optional`; CI never executes dependency lifecycle scripts.

The `api-contracts` job covers package contents, self-checks, the host fixture, packed installation, generated client parity, syntax, preset parity, Windows build/rollback/ACL checks and the unit/API suite. The `alpha-contracts` matrix exercises the declared reviewed host samples (`0.3.0-rc.4`, `0.3.0-rc.5` and `0.4.0-alpha.1`) on both operating systems; the default fixture is the primary target, `0.4.0-alpha.1`. Local compatibility is not accepted as a substitute for a green CI result on the exact commit being released.

## Optional local runner workflows

`local-windows-compatibility.yml`, `local-windows-smoke.yml` and `pending-specs.yml` are manual diagnostics for a machine labelled `[self-hosted, Windows, X64, purge-ci]`. They are not required by the hosted gate and are not triggered by a push or pull request. A broken local runner therefore cannot leave `master` queued forever.

To use the optional Windows workflow, register a runner that actually has the Node distribution expected by the Actions runner, keep its cache and workspace healthy, then dispatch the workflow manually. Never store registration tokens or credentials in the repository. Run only trusted repository code on a personal machine; do not route fork pull requests to a self-hosted runner.

`PURGE_CI_TEST_CONCURRENCY` can still cap test workers on shared machines. The hosted default uses available parallelism; set it to `2` only if a hosted or local run needs lower memory pressure. The variable limits test workers, not total machine load.

## Local verification

Run these before pushing, in order:

```sh
npm run verify
npm test
npm run check:self:fast
```

`npm run verify` checks the generated browser bundle, JavaScript syntax across the repository, and the cross-file project contract (Node engine, DSH range, lockfile root, README translations, and workflow Node pins). `npm test` does not execute lifecycle scripts. `npm run check:self` is the fuller device-aware check and includes the slower `patchDoctor` path.

## Release

Release remains a manual action on `master`. Use `dry_run: true` to verify the ZIP and checksums without creating or modifying a GitHub Release. Publishing uses the workflow's `GITHUB_TOKEN`. Source version, green CI on the exact commit, a tag, and a published GitHub Release are separate states and must be recorded separately.
