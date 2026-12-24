param([string]$OutDir,[switch]$Fixture)
$ErrorActionPreference='Stop'
$source=Resolve-Path "$PSScriptRoot/../../a485"
$dll=Join-Path $source 'MQTTnet.dll'
if(!(Test-Path $dll)){$dll=Resolve-Path "$PSScriptRoot/../../../a485/mqttlib/lib/net48/MQTTnet.dll"}
New-Item -ItemType Directory -Force $OutDir | Out-Null
Copy-Item $dll $OutDir
Copy-Item "$source/MQTTnet-license.txt" $OutDir
$files=Get-ChildItem "$source/*.cs" | Where-Object {$_.Name -notlike '*Tests.cs'} | ForEach-Object {$_.FullName}
$OutDir=(Resolve-Path $OutDir).Path
$flags=@()
if($Fixture){$flags+='/define:FIELD_FIXTURE'}
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /codepage:65001 /target:exe /main:FieldIsf "/out:$OutDir/FieldIsf.exe" "/r:$dll" /r:System.Web.Extensions.dll /r:System.Net.Http.dll @flags (Resolve-Path "$PSScriptRoot/FieldIsf.cs").Path @files
if($LASTEXITCODE){throw 'ISF build failed'}

