param([Parameter(Mandatory=$true)][string]$Destination,[Parameter(Mandatory=$true)][string]$Seed,[string]$Scanner="$env:TEMP/hn-wechat-test-20261215/node_modules/jsqr")
$ErrorActionPreference='Stop'
if((node -p "process.versions.node.split('.')[0]") -ne '24'){throw 'Node 24 required'}
if(Test-Path -LiteralPath $Destination){throw 'Output already exists'}
$dest=New-Item -ItemType Directory -Path $Destination
$backend=New-Item -ItemType Directory -Path "$Destination/backend"
$app=New-Item -ItemType Directory -Path "$Destination/backend/field"
$faults=New-Item -ItemType Directory -Path "$Destination/backend/faults"
Set-Content -LiteralPath "$Destination/package.json" -Value '{"type":"commonjs"}' -Encoding ASCII
$qr='D:/nodejs/node_modules/npm/node_modules/qrcode-terminal'
Copy-Item "$qr/vendor/QRCode" $app.FullName -Recurse
Copy-Item "$qr/LICENSE" "$Destination/LICENSE-qrcode-terminal.txt"
Copy-Item "$Scanner/dist/jsQR.js" $app.FullName
Copy-Item "$Scanner/LICENSE" "$Destination/LICENSE-jsqr.txt"
$faultSource=[IO.File]::ReadAllText("$PSScriptRoot/../faults/record.cjs")
[IO.File]::WriteAllText("$($faults.FullName)/record.cjs",$faultSource.Replace((" "+[char]0xB7+" "),[string][char]0xFF0C),[Text.UTF8Encoding]::new($false))
Copy-Item "$PSScriptRoot/../isf.cjs" $backend.FullName
Copy-Item "$PSScriptRoot/../../desktop/registry/style.css" "$($app.FullName)/registry.css"
Copy-Item "$PSScriptRoot/profiles" $app.FullName -Recurse
Copy-Item "$PSScriptRoot/../../demo/MAP-SOURCE.md","$PSScriptRoot/../../demo/LUCIDE-LICENSE" $dest.FullName
New-Item -ItemType Directory -Path "$Destination/backend/uplink" | Out-Null
Copy-Item "$PSScriptRoot/../uplink/frames.cjs" "$Destination/backend/uplink"
$excel="$env:TEMP/hn-book-1216/node_modules/exceljs"
Copy-Item "$excel/dist/exceljs.min.js" $app.FullName
Copy-Item "$excel/LICENSE" "$Destination/LICENSE-exceljs.txt"
New-Item -ItemType Directory -Path "$Destination/backend/registry" | Out-Null
Copy-Item "$PSScriptRoot/../registry/book.cjs" "$Destination/backend/registry" 
foreach($name in 'maintenance.js','read-xlsx.js','import.xlsx'){Copy-Item "$PSScriptRoot/../../desktop/registry/$name" $app.FullName}
& "$PSScriptRoot/compile-isf.ps1" -OutDir "$($app.FullName)/isf"
foreach($name in 'public301.cjs','commission.cjs','evidence.cjs','merge.cjs','fourth.js','transfer.cjs','geometry.cjs','energy.cjs','power.cjs','identity.cjs','alerts.cjs','third.js','library.html','library.js','feed.cjs','operations.js','capture.cjs','console.html','console.js','mobile.html','mobile.js','acceptance.cjs','device.js','device.html','quick.js','worker.html','worker.js','worker.css','worker.cjs','index.html','app.css','app.js','server.cjs','serial.cjs','store.cjs'){Copy-Item "$PSScriptRoot/$name" $app.FullName}
& node "$PSScriptRoot/bundle-a.cjs" $app.FullName
if($LASTEXITCODE){throw 'Unable to build A review'}
& node "$PSScriptRoot/bundle-layout.cjs" $app.FullName
if($LASTEXITCODE){throw 'Unable to build layout'}
& node "$PSScriptRoot/bundle-board.cjs"  $app.FullName
if($LASTEXITCODE){throw 'Unable to build monitor'}
$energy=[IO.File]::ReadAllText("$PSScriptRoot/energy-view.js")
foreach($entry in 'third.js','mobile.js'){
 $target=Join-Path $app.FullName $entry
 [IO.File]::WriteAllText($target,$energy+[Environment]::NewLine+[IO.File]::ReadAllText($target),[Text.UTF8Encoding]::new($false))
}
$fresh=[IO.File]::ReadAllText("$PSScriptRoot/freshness.js")
foreach($entry in 'console.js','mobile.js','board.js','device.js'){
 $target=Join-Path $app.FullName $entry
 [IO.File]::WriteAllText($target,$fresh+[Environment]::NewLine+[IO.File]::ReadAllText($target),[Text.UTF8Encoding]::new($false))
}
$book=(Get-Content -LiteralPath $Seed -Raw -Encoding UTF8 | ConvertFrom-Json).book
if($book.Count -ne 93){throw 'Unexpected dictionary'}
[IO.File]::WriteAllText("$($app.FullName)/book.json",($book | ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
Copy-Item (Get-Command node.exe).Source $dest.FullName
Get-Content "$PSScriptRoot/start.cmd" | Set-Content "$Destination/启动安装网关.cmd" -Encoding ASCII
Copy-Item "$PSScriptRoot/通信状态.md","$PSScriptRoot/工人安装说明.txt","$PSScriptRoot/现场验收表.html","$PSScriptRoot/交付清单.txt" $dest.FullName

Copy-Item "$PSScriptRoot/A17交付说明.md","$PSScriptRoot/A17通用电量.md" $dest.FullName
Copy-Item "$PSScriptRoot/selfcheck.cjs" $dest.FullName
Get-Content "$PSScriptRoot/check.cmd" | Set-Content "$Destination/离线自检.cmd" -Encoding ASCII
$files=[ordered]@{}
foreach($item in Get-ChildItem -LiteralPath $dest.FullName -Recurse -File){
 $name=$item.FullName.Substring($dest.FullName.Length+1).Replace('\','/')
 $files[$name]=(Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
}
$manifest=@{node=(node -p "process.versions.node");files=$files} | ConvertTo-Json -Depth 3
[IO.File]::WriteAllText("$($dest.FullName)/manifest.json",$manifest,[Text.UTF8Encoding]::new($false))
& "$($dest.FullName)/离线自检.cmd" --quiet
if($LASTEXITCODE){throw 'Package self-check failed'}
