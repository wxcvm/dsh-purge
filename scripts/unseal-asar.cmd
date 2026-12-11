@echo off
pwsh.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0unseal-asar.ps1" >> "%TEMP%\dsh-unseal.out" 2>&1
