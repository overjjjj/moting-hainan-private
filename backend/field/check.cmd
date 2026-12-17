@echo off
setlocal
cd /d "%~dp0"
set "NODE_PATH="
set "NODE_OPTIONS="
"%~dp0node.exe" --no-warnings --no-global-search-paths "%~dp0selfcheck.cjs"
set "result=%errorlevel%"
if not "%~1"=="--quiet" pause
exit /b %result%
