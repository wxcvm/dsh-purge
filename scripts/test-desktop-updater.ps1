$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'update-desktop-fork.ps1'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('dsh-purge-updater-test-' + [guid]::NewGuid().ToString('N'))
$profile = Join-Path $fixture 'profiles\desktop'
$plugin = Join-Path $profile 'node_modules\dsh-purge'
$bin = Join-Path $fixture 'bin'
$oldPath = $env:PATH
try {
  New-Item -Path (Join-Path $plugin 'lib\redteam') -ItemType Directory -Force | Out-Null
  New-Item -Path (Join-Path $plugin 'lib\redteam\adapters') -ItemType Directory -Force | Out-Null
  New-Item -Path $bin -ItemType Directory -Force | Out-Null
  $version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\package.json') -Raw | ConvertFrom-Json).version
  $hostPkg = Join-Path $profile 'node_modules\@deepseek-ai\dsh'
  New-Item -ItemType Directory -Path $hostPkg -Force | Out-Null
  $hostManifest = Join-Path $hostPkg 'package.json'
  Set-Content -LiteralPath $hostManifest -Value '{"name":"@deepseek-ai/dsh","version":"0.2.3-alpha.3"}' -NoNewline
  # Use one verified local candidate for the transaction tests, without network.
  $packageRoot = Join-Path $fixture 'local-source'
  New-Item -ItemType Directory -Path (Join-Path $packageRoot 'package') -Force | Out-Null
  $localManifest = Join-Path $packageRoot 'package\package.json'
  $engines = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\package.json') -Raw | ConvertFrom-Json).engines
  $candidate = @{name='dsh-purge';version=$version;engines=$engines} | ConvertTo-Json -Compress
  Set-Content -LiteralPath $localManifest -Value $candidate -NoNewline
  $localArchive = Join-Path $fixture 'local package.tgz'
  & tar.exe -czf $localArchive -C $packageRoot package
  if ($LASTEXITCODE -ne 0) { throw 'Could not create local archive fixture' }
  $manifest = '{"name":"dsh-profile-desktop","dsh":{"profile":{"bundles":["dsh-purge"]}},"dependencies":{"dsh-purge":"original-spec"}}'
  Set-Content -LiteralPath (Join-Path $profile 'package.json') -Value $manifest -NoNewline
  Set-Content -LiteralPath (Join-Path $profile 'cordis.patch.yml') -Value "- insert:`n    - id: dsh-purge" -NoNewline
  Set-Content -LiteralPath (Join-Path $profile 'pnpm-lock.yaml') -Value 'original-lock' -NoNewline
  Set-Content -LiteralPath (Join-Path $plugin 'package.json') -Value ('{"version":"' + $version + '"}') -NoNewline
  foreach ($file in @('client.js','lib\redteam\ui.js','lib\redteam\client.js','lib\redteam\tools.js','lib\redteam\task-context.js','lib\artex-knowledge.js','lib\redteam\adapters\wsl.js','lib\redteam\adapters\ssh-kali.js')) {
    Set-Content -LiteralPath (Join-Path $plugin $file) -Value 'fixture' -NoNewline
  }
  & $script -DshHome $fixture -CheckOnly
  if (-not $?) { throw 'CheckOnly did not succeed' }
  # Reproduce the old ZIP updater's partial payload: the consumer is present but its script is not.
  $consumer = Join-Path $plugin 'lib\redteam\vps-admin-config.js'
  Set-Content -LiteralPath $consumer -Value 'fixture' -NoNewline
  $rejected = $false
  try { & $script -DshHome $fixture -CheckOnly } catch {
    $rejected = $_.Exception.Message -like '*scripts*vps-admin-check.mjs*'
  }
  if (-not $rejected) { throw 'CheckOnly accepted missing runtime script' }
  New-Item -Path (Join-Path $plugin 'scripts') -ItemType Directory -Force | Out-Null
  $runtimeScript = Join-Path $plugin 'scripts\vps-admin-check.mjs'
  Set-Content -LiteralPath $runtimeScript -Value 'runtime fixture' -NoNewline
  & $script -DshHome $fixture -CheckOnly
  if (-not $?) { throw 'CheckOnly rejected restored runtime script' }
  # Files alone must not be treated as proof that the plugin has a host entry.
  $patchPath = Join-Path $profile 'cordis.patch.yml'
  Set-Content -LiteralPath $patchPath -Value '- replace: []' -NoNewline
  $rejected = $false
  try { & $script -DshHome $fixture -CheckOnly } catch {
    $rejected = $_.Exception.Message -like '*insert*'
  }
  if (-not $rejected) { throw 'CheckOnly accepted a profile without the plugin insert' }
  Set-Content -LiteralPath $patchPath -Value "- insert:`n    - id: dsh-purge" -NoNewline
  Set-Content -LiteralPath (Join-Path $profile 'package.json') -Value '{"name":"dsh-profile-desktop","dependencies":{"dsh-purge":"original-spec"}}' -NoNewline
  $rejected = $false
  try { & $script -DshHome $fixture -CheckOnly } catch {
    $rejected = $_.Exception.Message -like '*bundles*'
  }
  if (-not $rejected) { throw 'CheckOnly accepted a profile without the plugin bundle' }
  Set-Content -LiteralPath (Join-Path $profile 'package.json') -Value $manifest -NoNewline
    # Simulate a package manager which first overwrites package files and the
  # profile manifest, then fails both upgrade and dependency reinstall.
  $oldClient = 'previous-client-content'
  $oldUI = 'previous-ui-content'
  Set-Content -LiteralPath (Join-Path $plugin 'client.js') -Value $oldClient -NoNewline
  Set-Content -LiteralPath (Join-Path $plugin 'lib\redteam\ui.js') -Value $oldUI -NoNewline
  $mock = @'
@echo off
if /I "%~1"=="add" (
  echo changed>"%DSH_TEST_PLUGIN%\client.js"
  echo corrupt>"%DSH_TEST_PLUGIN%\package.json"
  del /q "%DSH_TEST_PLUGIN%\lib\redteam\ui.js"
  echo mutated>"%DSH_TEST_PROFILE%\package.json"
  exit /b 9
)
exit /b 7
'@
  Set-Content -LiteralPath (Join-Path $bin 'pnpm.cmd') -Value $mock -Encoding Ascii
  $env:DSH_TEST_PLUGIN = $plugin
  $env:DSH_TEST_PROFILE = $profile
  $env:PATH = $bin + [IO.Path]::PathSeparator + $env:PATH
  $stablePaths = @('package.json', 'pnpm-lock.yaml', 'cordis.patch.yml') | ForEach-Object { Join-Path $profile $_ }
  $stablePaths += (Join-Path $plugin 'client.js')
  $before = @($stablePaths | ForEach-Object { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash })
  Set-Content -LiteralPath $hostManifest -Value '{"name":"@deepseek-ai/dsh","version":"0.2.2-rc.4"}' -NoNewline
  $blocked = $false
  try { & $script -DshHome $fixture -LocalPackage $localArchive } catch {
    $blocked = $_.Exception.Message -like '*profile was not modified*'
  }
  $after = @($stablePaths | ForEach-Object { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash })
  if (-not $blocked -or ($before -join ',') -ne ($after -join ',')) {
    throw 'Retired host allowed an installer write'
  }
  Set-Content -LiteralPath $hostManifest -Value '{"name":"@deepseek-ai/dsh","version":"0.2.3-alpha.3"}' -NoNewline
  $failed = $false
  try { & $script -DshHome $fixture -LocalPackage $localArchive } catch {
    $failed = $_.Exception.Message -like '*pnpm add failed with code 9*'
  }
  if (-not $failed) { throw 'Expected simulated pnpm failure after the preflight' }
  if ((Get-Content -LiteralPath (Join-Path $profile 'package.json') -Raw) -ne $manifest) {
    throw 'Profile manifest was not restored'
  }
  if ((Get-Content -LiteralPath (Join-Path $profile 'pnpm-lock.yaml') -Raw) -ne 'original-lock') {
    throw 'Original lockfile was not restored'
  }
  if ((Get-Content -LiteralPath (Join-Path $plugin 'client.js') -Raw) -ne $oldClient) {
    throw 'The full previous client.js was not restored'
  }
  if ((Get-Content -LiteralPath (Join-Path $plugin 'lib\redteam\ui.js') -Raw) -ne $oldUI) {
    throw 'Deleted plugin UI was not restored from the snapshot'
  }
  if ((Get-Content -LiteralPath (Join-Path $plugin 'package.json') -Raw) -ne ('{"version":"' + $version + '"}')) {
    throw 'Previous plugin manifest was not restored'
  }
  # A branch name is not an immutable commit pin, and must fail before pnpm runs.
  $rejected = $false
  try { & $script -DshHome $fixture -Commit 'beta' } catch {
    $rejected = $_.Exception.Message -like '*40-character Git SHA*'
  }
  if (-not $rejected) { throw 'Installer accepted a mutable branch as a commit pin' }
  # pnpm reports success but omits a runtime file: this must still roll back.
  $env:DSH_TEST_SOURCE = 'file:' + $localArchive.Replace('\','/')
  $mockPartial = @'
@echo off
if /I "%~1"=="add" (
  if not "%~2"=="%DSH_TEST_SOURCE%" exit /b 8
  del /q "%DSH_TEST_PLUGIN%\scripts\vps-admin-check.mjs"
  exit /b 0
)
exit /b 7
'@
  Set-Content -LiteralPath (Join-Path $bin 'pnpm.cmd') -Value $mockPartial -Encoding Ascii
  $rejected = $false
  try { & $script -DshHome $fixture -LocalPackage $localArchive } catch {
    $rejected = $_.Exception.Message -like '*scripts*vps-admin-check.mjs*'
  }
  if (-not $rejected) { throw 'Successful pnpm exit concealed a missing runtime file' }
  if ((Get-Content -LiteralPath $runtimeScript -Raw) -ne 'runtime fixture') {
    throw 'Rollback failed to restore the runtime script'
  }
  # A local tarball must be passed to pnpm without a remote URL.
  $mockLocal = @'
@echo off
if /I "%~1"=="add" (
  if not "%~2"=="%DSH_TEST_SOURCE%" exit /b 8
  exit /b 0
)
exit /b 7
'@
  Set-Content -LiteralPath (Join-Path $bin 'pnpm.cmd') -Value $mockLocal -Encoding Ascii
  & $script -DshHome $fixture -LocalPackage $localArchive
  if (-not $?) { throw 'Local package install path failed' }
  $rejected = $false
  try { & $script -DshHome $fixture -LocalPackage $localArchive -Version '0.0.0' } catch {
    $rejected = $_.Exception.Message -like '*Local package validation failed*'
  }
  if (-not $rejected) { throw 'Local package accepted wrong version' }
  if ((Get-Content -LiteralPath (Join-Path $profile 'package.json') -Raw) -ne $manifest) { throw 'Local preflight changed profile' }
  Remove-Item Env:DSH_TEST_SOURCE -ErrorAction SilentlyContinue
    Write-Host 'PASS: read-only verification, partial payload rejection and failed-install full plugin/profile rollback'
  # Clear the expected non-zero native exit from our fake pnpm; otherwise the
  # GitHub pwsh wrapper treats a successful test as a failed job.
  $global:LASTEXITCODE = 0
} finally {
  $env:PATH = $oldPath
  Remove-Item Env:DSH_TEST_PLUGIN -ErrorAction SilentlyContinue
  Remove-Item Env:DSH_TEST_PROFILE -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $fixture -Recurse -Force -ErrorAction SilentlyContinue
}
