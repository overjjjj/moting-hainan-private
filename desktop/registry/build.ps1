param([Parameter(Mandatory=$true)][string]$Destination,[string]$OfflineSample,[string]$ExcelJS="$env:TEMP/hn-book-1216/node_modules/exceljs")
$ErrorActionPreference='Stop'
$runtime=(Resolve-Path "$PSScriptRoot/../../release/HainanDemo-Windows-x64").Path
$qr='D:/nodejs/node_modules/npm/node_modules/qrcode-terminal'
if ((Get-Content "$runtime/version" -Raw).Trim() -ne '40.10.2') {throw 'Unexpected Electron version'}
if(Test-Path -LiteralPath $Destination){throw 'Choose an empty destination'}
$bundle=New-Item -Path $Destination -ItemType Directory
Get-ChildItem -LiteralPath $runtime -File | Where-Object {$_.Extension -in '.dll','.pak','.bin','.dat' -or $_.Name -in 'version','LICENSE','LICENSES.chromium.html','vk_swiftshader_icd.json'} | Copy-Item -Destination $bundle.FullName
Copy-Item -LiteralPath "$runtime/locales" -Destination $bundle.FullName -Recurse
Copy-Item -LiteralPath "$runtime/海南变频器演示.exe" -Destination "$Destination/海南管理后台.exe"
$app=New-Item -Path "$Destination/resources/app" -ItemType Directory -Force
foreach($file in 'main.cjs','preload.cjs','package.json','style.css','index.html','ui.js','offline.cjs','import.xlsx','read-xlsx.js','maintenance.js'){
 Copy-Item -LiteralPath "$PSScriptRoot/$file" -Destination $app.FullName
}
Copy-Item -LiteralPath "$PSScriptRoot/../../backend/registry/book.cjs" -Destination $app.FullName
Copy-Item -LiteralPath "$ExcelJS/dist/exceljs.min.js" -Destination $app.FullName
Copy-Item -LiteralPath "$ExcelJS/LICENSE" -Destination "$Destination/LICENSE-exceljs.txt"
Copy-Item -LiteralPath "$qr/vendor/QRCode" -Destination $app.FullName -Recurse
Copy-Item -LiteralPath "$qr/LICENSE" -Destination "$Destination/LICENSE-qrcode-terminal.txt"
if($OfflineSample){
 $entry=Join-Path $app.FullName 'main.cjs'
 $content=[IO.File]::ReadAllText($entry).Replace('const simulation=false;','const simulation=true;')
 if(!$content.Contains('const simulation=true;')){throw 'Offline mode not available'}
 [IO.File]::WriteAllText($entry,$content,[Text.UTF8Encoding]::new($false))
 Copy-Item -LiteralPath $OfflineSample -Destination "$($app.FullName)/admin.json"
}else{Copy-Item -LiteralPath "$PSScriptRoot/使用说明.txt" -Destination $bundle.FullName}
