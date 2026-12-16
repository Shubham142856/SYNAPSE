<#
.SYNOPSIS
  One command: start the VIGIL X PyBullet backend (port 8765) and the AURORA studio (port 4173), then open the browser.
.EXAMPLE
  .\launch_vigil_demo.ps1            # live demo
  .\launch_vigil_demo.ps1 -Tour      # also start the automatic D01..D15 demonstration sequence
#>
param([switch]$Tour = $false, [int]$BackendPort = 8765, [int]$WebPort = 4173)

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
$Runtime = Join-Path $Root ".tools\rover-env-20261209"
if (-not (Test-Path (Join-Path $Runtime "python.exe"))) { throw "Python runtime not found at $Runtime" }

$env:PATH = "$Runtime\Library\bin;$Runtime;" + $env:PATH
$env:OPENBLAS_NUM_THREADS = "1"; $env:OMP_NUM_THREADS = "1"

Write-Host "[VIGIL] starting PyBullet backend on ws://127.0.0.1:$BackendPort/ws/telemetry" -ForegroundColor Cyan
$backend = Start-Process -FilePath (Join-Path $Runtime "python.exe") -PassThru -WindowStyle Minimized `
  -ArgumentList @("-B", (Join-Path $Root "VIGIL_NEURO_FINAL\studio_backend\server.py"), "--port", "$BackendPort")

$web = $null
$StudioDir = Join-Path $Root "studio_web"
if (-not (Test-Path (Join-Path $StudioDir "dist\index.html"))) {
  Write-Host "[VIGIL] studio_web/dist missing: building once (npm run build)" -ForegroundColor Yellow
  Push-Location $StudioDir; if (-not (Test-Path node_modules)) { npm install }; npm run build; Pop-Location
}
Write-Host "[VIGIL] starting AURORA studio on http://127.0.0.1:$WebPort/" -ForegroundColor Cyan
$web = Start-Process -FilePath "npx.cmd" -PassThru -WindowStyle Minimized -WorkingDirectory $StudioDir `
  -ArgumentList @("vite", "preview", "--host", "127.0.0.1", "--port", "$WebPort", "--strictPort")

$ok = $false
for ($i = 0; $i -lt 90; $i++) {
  try { Invoke-RestMethod "http://127.0.0.1:$BackendPort/api/v1/health" -TimeoutSec 2 | Out-Null; $ok = $true; break } catch { Start-Sleep 1 }
}
if (-not $ok) { throw "backend did not become healthy" }
Write-Host "[VIGIL] backend healthy" -ForegroundColor Green
if ($Tour) { Invoke-RestMethod -Method Post "http://127.0.0.1:$BackendPort/api/v1/demo/tour" | Out-Null; Write-Host "[VIGIL] demo tour started" }

Start-Process "http://127.0.0.1:$WebPort/"
Write-Host "[VIGIL] In the studio: Simulation Provider -> Live, pick D01..D15, press Start." -ForegroundColor Green
Write-Host "[VIGIL] Press Enter to stop both servers." -ForegroundColor Green
[void](Read-Host)
foreach ($p in @($backend, $web)) { if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
