# 只重启桌面客户端（不动 app.asar）。
# 用 explorer.exe 拉起，保证进程回到用户桌面会话，而不是服务的 session 0。
param([string]$Exe = 'D:\dsh\DeepSeek Harness.exe')
$ErrorActionPreference = 'Continue'
$log = Join-Path $env:TEMP 'dsh-unseal.log'
function Log([string]$m) {
  $line = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + ' [restart] ' + $m
  Write-Host $line
  try { Add-Content -LiteralPath $log -Value $line -Encoding utf8 } catch {}
}
if (-not (Test-Path -LiteralPath $Exe)) { Log "FAIL exe not found: $Exe"; exit 2 }
$procs = @(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)
Log ("stop : " + $procs.Count + " process(es)")
foreach ($p in $procs) { try { $p.Kill() } catch {} }
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 250
  if (-not (Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)) { break }
}
Log ("left : " + (@(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)).Count)
Start-Sleep -Milliseconds 800
try { & explorer.exe $Exe; Log 'relaunch via explorer' } catch { Start-Process -FilePath $Exe; Log 'relaunch via Start-Process' }
Log 'DONE'
exit 0
