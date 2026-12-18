@echo off
setlocal
cd /d "%~dp0"
set "cs=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%cs%" set "cs=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
set "dest=..\..\local-data\Delivery-R3"
if not exist "%dest%" mkdir "%dest%"
copy /y "A-7.5kW.xml" "%dest%\" >nul || exit /b 1
"%cs%" /nologo /codepage:65001 /target:exe /out:"%dest%\DeliveryTest.exe" Profile.cs Bus.cs Delivery.cs DeliveryTest.cs || exit /b 1
"%dest%\DeliveryTest.exe" %* || exit /b 1
"%cs%" /nologo /codepage:65001 /target:winexe /out:"%dest%\Hainan-Delivery.exe" Profile.cs Bus.cs Delivery.cs Assistant.cs DeliveryWindow.cs || exit /b 1
echo Built %dest%\Hainan-Delivery.exe. Keep A-7.5kW.xml and the original R3 app subfolder alongside the executable.
