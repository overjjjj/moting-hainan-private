@echo off
setlocal
set "NODE_PATH="
set "NODE_OPTIONS="
cd /d "%~dp0"
"%~dp0node.exe" --no-warnings --no-global-search-paths "%~dp0backend\field\worker.cjs"
pause
