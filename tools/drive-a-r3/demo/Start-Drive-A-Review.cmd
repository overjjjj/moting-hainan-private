@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0Start-Demo.ps1" -DriveA -Review
if errorlevel 1 pause
