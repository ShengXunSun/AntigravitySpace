@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Assemble-AntigravitySpace.ps1" %*
exit /b %ERRORLEVEL%
