# R1.0 part 2b: the four serial 1,760-tick deadline runs, repeated on AC power with Windows "Best performance" mode.
# (The first pass of P7.11/P7.10 timing in runs/r1-0-repro-v1/p711 ran on battery in "Best power efficiency" mode.)
# One run at a time, nothing else running. Writes only into runs/r1-0-repro-v1/timing-ac/.
$ErrorActionPreference = "Continue"
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root
$rt = Join-Path $Root ".tools\rover-env-20261209"
$env:PATH = "$rt\Library\bin;$rt;" + $env:PATH
$env:OPENBLAS_NUM_THREADS = "1"; $env:OMP_NUM_THREADS = "1"; $env:MKL_NUM_THREADS = "1"
$py = Join-Path $rt "python.exe"
$T = Join-Path $Root "runs\r1-0-repro-v1\timing-ac"
if (Test-Path $T) { throw "$T exists; refusing to mix runs" }
New-Item -ItemType Directory $T | Out-Null
$log = "$T\timing.log"
function Stamp($m) { "[R1.0t] $(Get-Date -Format s) $m" | Tee-Object -FilePath $log -Append }
$b = Get-CimInstance Win32_Battery
Stamp ("power: BatteryStatus={0} (2 = on AC) charge={1}%" -f $b.BatteryStatus, $b.EstimatedChargeRemaining)
function Run($name, [string[]]$a, [switch]$AllowFail) {
  Stamp "start $name"; $t0 = Get-Date
  & $py -B @a 2>&1 | Where-Object { "$_" -notmatch "pybullet build|CUDA path could not|warnings.warn" } | Tee-Object -FilePath "$T\$name.log"
  $code = $LASTEXITCODE
  Stamp ("end {0} exit={1} {2:N0}s" -f $name, $code, ((Get-Date) - $t0).TotalSeconds)
  if ($code -ne 0 -and -not $AllowFail) { Stamp "FAILED: $name"; exit 1 }
}
Run "p711_fresh_check" @("VIGIL_NEURO_FINAL\p711_crossing_eval.py", "deadlines", "--mode", "confirmed", "--fresh-check", "--timing-output-dir", $T) -AllowFail
Run "p710_reference_deadlines" @("VIGIL_NEURO_FINAL\p711_crossing_eval.py", "deadlines", "--mode", "reference", "--timing-output-dir", $T)
Run "phaseC_timing" @("VIGIL_NEURO_FINAL\p712_phase_c_eval.py", "--timing-1760", "--out-dir", $T)
Run "phaseD_timing" @("VIGIL_NEURO_FINAL\p712_phase_d_eval.py", "--timing-1760", "--out-dir", $T)
Stamp "done"
