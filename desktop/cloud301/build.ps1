param([Parameter(Mandatory=$true)][string]$Destination,[string]$OfflineSample)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$runtime=Join-Path $root 'release/HainanDemo-Windows-x64'
if ((Get-Content "$runtime/version" -Raw).Trim() -ne '40.10.2') {throw 'Unexpected Electron version'}
if (Test-Path -LiteralPath $Destination){throw 'Output already exists'}
$bundle=New-Item -Path $Destination -ItemType Directory
Get-ChildItem -LiteralPath $runtime -File | Where-Object {$_.Extension -in '.dll','.pak','.bin','.dat' -or $_.Name -in 'version','LICENSE','LICENSES.chromium.html','vk_swiftshader_icd.json'} | Copy-Item -Destination $bundle.FullName
Copy-Item -LiteralPath "$runtime/locales" -Destination $bundle.FullName -Recurse
Copy-Item -LiteralPath "$runtime/海南变频器演示.exe" -Destination "$Destination/海南电机监控.exe"
$app=New-Item -Path "$Destination/resources/app" -ItemType Directory -Force
foreach($name in 'main.cjs','preload.cjs','package.json','style.css','index.html','view.js'){
 Copy-Item -LiteralPath "$PSScriptRoot/$name" -Destination $app.FullName
}
Copy-Item -LiteralPath "$root/miniprogram/status.js" -Destination $app.FullName
$qr='D:/nodejs/node_modules/npm/node_modules/qrcode-terminal'
Copy-Item -LiteralPath "$qr/vendor/QRCode" -Destination $app.FullName -Recurse
Copy-Item -LiteralPath "$qr/LICENSE" -Destination "$Destination/LICENSE-qrcode-terminal.txt"
if($OfflineSample){
 $entry=Join-Path $app.FullName 'main.cjs'
 $content=[IO.File]::ReadAllText($entry).Replace('const simulation=false;','const simulation=true;')
 if(!$content.Contains('const simulation=true;')){throw 'Offline mode not available'}
 [IO.File]::WriteAllText($entry,$content,[Text.UTF8Encoding]::new($false))
 Copy-Item -LiteralPath $OfflineSample -Destination "$($app.FullName)/offline.json"
}
if(!$OfflineSample){Copy-Item -LiteralPath "$PSScriptRoot/使用说明.txt" -Destination $bundle.FullName}
