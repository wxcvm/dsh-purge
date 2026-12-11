@echo off
setlocal
set DELAY=%~1
if "%DELAY%"=="" set DELAY=30
timeout /t %DELAY% /nobreak >nul
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0restart-app.ps1" >> "%TEMP%\dsh-unseal.out" 2>&1
endlocal
