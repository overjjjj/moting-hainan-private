param([switch]$DriveA, [switch]$Review)
$ErrorActionPreference = 'Stop'
$demoRoot = $PSScriptRoot
$env:PORT = if ($Review) { '4174' } else { '4173' }
$demoUrl = "http://127.0.0.1:$env:PORT"
$targetUrl = if ($Review) { "$demoUrl/?view=monitor&device=a&panel=review" } elseif ($DriveA) { "$demoUrl/?view=monitor&device=a" } else { $demoUrl }
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$demoNode = if ($nodeCommand) { $nodeCommand.Source } else { Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' }
if (-not (Test-Path -LiteralPath $demoNode)) {
    if ($Review) { throw 'Node.js is required for COM7 review.' }
    if ($DriveA) {
        Start-Process (([Uri](Join-Path $demoRoot 'dist\index.html')).AbsoluteUri + '?view=monitor&device=a')
    } else { Start-Process (Join-Path $demoRoot 'dist\index.html') }
    Write-Host 'Node.js is unavailable. Opened the local HTML demo. Camera access may be unavailable.'
    exit
}
function Test-MonitorReady {
    try {
        if ($Review) {
            return (Invoke-WebRequest -Uri "$demoUrl/drive-a/review-ready" -UseBasicParsing -TimeoutSec 1).Content -eq 'COM7-03'
        }
        return (Invoke-WebRequest -Uri "$demoUrl/index.html" -UseBasicParsing -TimeoutSec 1).Content -match 'INVERTER|mini.css'
    } catch { return $false }
}
$demoReady = Test-MonitorReady
if (-not $demoReady) {
    $demoServer = Join-Path $demoRoot 'server.cjs'
    $serverArgs = @('"' + $demoServer + '"')
    if ($Review) { $serverArgs += '--drive-a-review' }
    Start-Process -FilePath $demoNode -ArgumentList $serverArgs -WorkingDirectory $demoRoot -WindowStyle Hidden
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        Start-Sleep -Milliseconds 250
        if (Test-MonitorReady) { $demoReady = $true; break }
    }
}
if ($demoReady) { Start-Process $targetUrl }
else { Write-Host "Could not start port $env:PORT. Check Node.js and port usage."; Read-Host 'Press Enter to close' }

