param(
    [Parameter(Mandatory = $true)][string]$ElectronZip,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '../release/HainanDemo-Windows-x64')
)
$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$destination = [IO.Path]::GetFullPath($OutputDirectory)
$expectedHash = '25ea6cfdc06deba58dafa6a3fc1fbd6dcda9e06a14035150ee1d9f73bca2e651'
if ((Get-FileHash -LiteralPath $ElectronZip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedHash) {
    throw 'Electron archive does not match the official v40.10.2 Windows x64 SHA-256.'
}
if (Test-Path -LiteralPath $destination) {
    throw "Output already exists. Choose a new directory: $destination"
}
New-Item -ItemType Directory -Path $destination | Out-Null
Expand-Archive -LiteralPath $ElectronZip -DestinationPath $destination
Rename-Item -LiteralPath (Join-Path $destination 'electron.exe') -NewName '海南变频器演示.exe'
$crashLibrary = Join-Path $destination 'electron_wer.dll'
if (Test-Path -LiteralPath $crashLibrary) {
    Rename-Item -LiteralPath $crashLibrary -NewName '海南变频器演示_wer.dll'
}
$appDirectory = Join-Path $destination 'resources/app'
New-Item -ItemType Directory -Path $appDirectory | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'main.cjs'), (Join-Path $PSScriptRoot 'preload.cjs'), (Join-Path $PSScriptRoot 'package.json') -Destination $appDirectory
Copy-Item -LiteralPath (Join-Path $projectRoot 'demo/dist') -Destination $appDirectory -Recurse
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '使用说明.txt') -Destination $destination
$licenses = Join-Path $destination '项目说明与许可'
New-Item -ItemType Directory -Path $licenses | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'demo/LUCIDE-LICENSE'), (Join-Path $projectRoot 'demo/MAP-SOURCE.md'), (Join-Path $projectRoot 'THIRD_PARTY_NOTICES.md'), (Join-Path $projectRoot 'demo/README.md') -Destination $licenses
$revision = & git -C $projectRoot rev-parse HEAD
@{
    source = 'https://github.com/overjjjj/moting-hainan'
    revision = $revision
    demoVersion = '1.2.0'
    runtime = 'Electron 40.10.2 Windows x64'
    runtimeSha256 = $expectedHash
    builtAt = [DateTimeOffset]::Now.ToString('o')
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $destination 'BUILD-INFO.json') -Encoding utf8
Write-Output "Package ready: $destination"
