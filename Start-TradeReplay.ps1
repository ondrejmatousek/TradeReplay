$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Nainstaluj Node.js 24 nebo novější.' }
$taskNodeMajor = [int]((node -p 'process.versions.node').Split('.')[0])
if ($taskNodeMajor -lt 24) { throw 'TradeReplay vyžaduje Node.js 24 nebo novější.' }
$env:NODE_USE_SYSTEM_CA = '1'
if (-not (Test-Path -LiteralPath node_modules)) {
    npm ci
    if ($LASTEXITCODE -ne 0) { throw 'Instalace závislostí selhala.' }
}
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Sestavení aplikace selhalo.' }
Write-Host 'Otevři http://127.0.0.1:4173. Server ukončíš Ctrl+C.'
npm start
