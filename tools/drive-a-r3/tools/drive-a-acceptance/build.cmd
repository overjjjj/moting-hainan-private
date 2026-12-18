@echo off
setlocal
cd /d "%~dp0"
set "cs=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%cs%" set "cs=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
set "dest=..\..\local-data\DriveA"
if not exist "%dest%" mkdir "%dest%"
"%cs%" /nologo /codepage:65001 /target:exe /out:"%dest%\Test.exe" Profile.cs Bus.cs Test.cs || exit /b 1
copy /y "A-7.5kW.xml" "%dest%\" >nul || exit /b 1
"%dest%\Test.exe" || exit /b 1
"%cs%" /nologo /codepage:65001 /target:winexe /out:"%dest%\DriveA-Review.exe" Profile.cs Bus.cs Window.cs || exit /b 1
echo Built %dest%\DriveA-Review.exe
