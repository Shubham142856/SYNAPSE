# R1.0 reproduction of E.6 RelayDN transmission, E.7 Stage A and E.7 looming test.
# Writes only into runs/r1-0-repro-v1/. The original run folders are read, never written.
$ErrorActionPreference = "Continue"   # native tools write banners to stderr; exit codes are checked instead
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root
$rt = Join-Path $Root ".tools\rover-env-20261209"
$env:PATH = "$rt\Library\bin;$rt;" + $env:PATH
$env:OPENBLAS_NUM_THREADS = "1"; $env:OMP_NUM_THREADS = "1"; $env:MKL_NUM_THREADS = "1"
$py = Join-Path $rt "python.exe"
$R = Join-Path $Root "runs\r1-0-repro-v1"
New-Item -ItemType Directory -Force $R | Out-Null
function Stamp($m) { "[R1.0] $(Get-Date -Format s) $m" | Tee-Object -FilePath "$R\reproduce.log" -Append }
function Check($what) { if ($LASTEXITCODE -ne 0) { Stamp "FAILED: $what (exit $LASTEXITCODE)"; exit 1 } }

if (Test-Path "$R\e6-relaydn-transmission\results.json") { Stamp "E.6 already reproduced; skipping" } else {
Stamp "E.6 RelayDN transmission (single process, timing measured alone)"
& $py -B VIGIL_NEURO_FINAL\e6_relaydn_transmission.py --out-dir "$R\e6-relaydn-transmission" 2>&1 | Where-Object { "$_" -notmatch "pybullet build" } | Tee-Object -FilePath "$R\e6.log"; Check "E.6"
}

Stamp "E.7 Stage A (45 jobs, 12 workers); preregistration copied unchanged from runs/e7-stageA-v1"
New-Item -ItemType Directory -Force "$R\e7-stageA" | Out-Null
Copy-Item runs\e7-stageA-v1\PREREGISTRATION.json "$R\e7-stageA\PREREGISTRATION.json"
Copy-Item runs\e7-stageA-v1\dataset_manifest.json "$R\e7-stageA\dataset_manifest.json"   # written before training; read by e7_analyze.py
& $py -B VIGIL_NEURO_FINAL\e7_stageA.py --out-dir "$R\e7-stageA" --workers 12 2>&1 | Where-Object { "$_" -notmatch "pybullet build" } | Tee-Object -FilePath "$R\e7a.log"; Check "E.7 Stage A training"
& $py -B VIGIL_NEURO_FINAL\e7_analyze.py --run-dir "$R\e7-stageA" 2>&1 | Where-Object { "$_" -notmatch "pybullet build" } | Tee-Object -FilePath "$R\e7a.log" -Append; Check "E.7 Stage A analysis"

Stamp "E.7 looming test (35 jobs, 12 workers); preregistration copied unchanged from runs/e7-looming-v1"
New-Item -ItemType Directory -Force "$R\e7-looming" | Out-Null
Copy-Item runs\e7-looming-v1\PREREGISTRATION.json "$R\e7-looming\PREREGISTRATION.json"
& $py -B VIGIL_NEURO_FINAL\e7_looming_experiment.py --out-dir "$R\e7-looming" --workers 12 2>&1 | Where-Object { "$_" -notmatch "pybullet build" } | Tee-Object -FilePath "$R\e7l.log"; Check "E.7 looming training"
Stamp "done"

