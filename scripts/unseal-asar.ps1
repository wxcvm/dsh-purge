param(
  [switch]$DryRun,
  [switch]$NoRelaunch,
  [string]$Exe = 'D:\dsh\DeepSeek Harness.exe'
)
$ErrorActionPreference = 'Continue'
$logPath = Join-Path $env:TEMP 'dsh-unseal.log'
function Log([string]$m) {
  $line = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + ' ' + $m
  Write-Host $line
  try { Add-Content -LiteralPath $logPath -Value $line -Encoding utf8 } catch {}
}

if (-not (Test-Path -LiteralPath $Exe)) { Log "FAIL exe not found: $Exe"; exit 2 }
$res  = Join-Path (Split-Path -Parent $Exe) 'resources'
$asar = Join-Path $res 'app.asar'
$app  = Join-Path $res 'app'
$ok = (Test-Path -LiteralPath (Join-Path $app 'package.json')) -and
      (Test-Path -LiteralPath (Join-Path $app 'lib\main.js')) -and
      (Test-Path -LiteralPath (Join-Path $app 'dsh\node_modules\@deepseek-ai\dsh\package.json'))
Log ("exe      : " + $Exe)
Log ("app.asar : " + (Test-Path -LiteralPath $asar) + "  " + $asar)
Log ("app\ OK  : " + $ok + "  " + $app)
if (-not $ok) { Log 'FAIL extracted app dir incomplete'; exit 2 }
if (-not (Test-Path -LiteralPath $asar)) { Log 'OK asar already absent; restart the client once'; exit 0 }

$bak = $asar + '.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
if ($DryRun) {
  Log 'DRY RUN'
  Log ("  stop  : DeepSeek Harness.exe (all)")
  Log ("  rename: " + $asar + "  ->  " + $bak)
  Log ("  start : " + $Exe)
  exit 0
}

# 1) 结束本安装的全部进程（进程名带空格，必须写全）
$procs = @(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)
Log ("stop   : " + $procs.Count + " process(es)")
foreach ($p in $procs) { try { $p.Kill() } catch { Log ("  kill fail pid=" + $p.Id) } }
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 250
  if (-not (Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)) { break }
}
Log ("left   : " + (@(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)).Count)

# 2) 改名（句柄释放有延迟，重试 40 次 x 500ms）
$moved = $false
for ($i = 0; $i -lt 40; $i++) {
  try {
    Rename-Item -LiteralPath $asar -NewName (Split-Path $bak -Leaf) -ErrorAction Stop
    $moved = $true
    break
  } catch {
    if ($i -eq 0 -or $i -eq 19) { Log ('  rename retry ' + $i + ': ' + $_.Exception.Message) }
    Start-Sleep -Milliseconds 500
  }
}
if (-not $moved) { Log 'FAIL rename blocked'; exit 3 }
Log ("renamed: " + $bak)

# 3) 重新拉起（此后 Electron 加载 resources\app，补丁生效）
if (-not $NoRelaunch) {
  Start-Sleep -Milliseconds 800
  # 走 explorer：从非交互会话/服务上下文起 GUI 时，只有 explorer 会把进程放回用户桌面。
  try {
    & explorer.exe $Exe
    Log ('relaunch via explorer: ' + $Exe)
  } catch {
    Log ('explorer relaunch failed: ' + $_.Exception.Message)
    try { Start-Process -FilePath $Exe; Log 'relaunch via Start-Process' } catch { Log ('Start-Process failed: ' + $_.Exception.Message) }
  }
}
Log 'DONE'
exit 0
