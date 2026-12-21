# R1.0 part 2: reproduce P7.10, P7.11 and Phase C/D.
# Writes only into runs/r1-0-repro-v1/. Frozen weights and datasets are read from their original folders; datasets that
# a training script writes next to are copied (byte-identical) into a new folder first, so no original file is written.
$ErrorActionPreference = "Continue"   # native tools write banners to stderr; exit codes are checked instead
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root
$rt = Join-Path $Root ".tools\rover-env-20261209"
$env:PATH = "$rt\Library\bin;$rt;" + $env:PATH
$env:OPENBLAS_NUM_THREADS = "1"; $env:OMP_NUM_THREADS = "1"; $env:MKL_NUM_THREADS = "1"
$py = Join-Path $rt "python.exe"
$torchPy = "C:\Users\shiva\AppData\Local\hermes\hermes-agent\venv\Scripts\python.exe"   # the interpreter the Phase C/D reports used for training
$R = Join-Path $Root "runs\r1-0-repro-v1"
New-Item -ItemType Directory -Force $R | Out-Null
$log = "$R\reproduce_p71x.log"
function Stamp($m) { "[R1.0b] $(Get-Date -Format s) $m" | Tee-Object -FilePath $log -Append }
function Run($name, $exe, [string[]]$a, [switch]$AllowFail) {
  Stamp "start $name"
  $t0 = Get-Date
  & $exe -B @a 2>&1 | Where-Object { "$_" -notmatch "pybullet build|CUDA path could not|warnings.warn" } | Tee-Object -FilePath "$R\$name.log"
  $code = $LASTEXITCODE
  Stamp ("end {0} exit={1} {2:N0}s" -f $name, $code, ((Get-Date) - $t0).TotalSeconds)
  if ($code -ne 0 -and -not $AllowFail) { Stamp "FAILED: $name"; exit 1 }
}
function Fresh($dir) { if (Test-Path $dir) { throw "$dir exists; refusing to mix runs" }; New-Item -ItemType Directory $dir | Out-Null }

# 1-2. Closed-loop confirmation panels with the frozen weights (parallel; the scripts cap workers at 8)
Fresh "$R\p712-phase-c"; Run "phaseC_confirm" $py @("VIGIL_NEURO_FINAL\p712_phase_c_eval.py", "--confirm", "--workers", "8", "--out-dir", "$R\p712-phase-c")
Fresh "$R\p712-phase-d"; Run "phaseD_confirm" $py @("VIGIL_NEURO_FINAL\p712_phase_d_eval.py", "--confirm", "--workers", "8", "--out-dir", "$R\p712-phase-d")

# 3-4. Retraining on copies of the frozen datasets (GPU, the interpreter named in the reports)
Fresh "$R\p712-phase-c-train"; Copy-Item runs\p712-phase-c\train_c.npz, runs\p712-phase-c\val_c.npz "$R\p712-phase-c-train"
Run "phaseC_train" $torchPy @("VIGIL_NEURO_FINAL\p712_phase_c_train.py", "--data-dir", "$R\p712-phase-c-train", "--epochs", "45")
Fresh "$R\p712-phase-d-train"; Copy-Item runs\p712-phase-d\train_d.npz, runs\p712-phase-d\val_d.npz "$R\p712-phase-d-train"
Run "phaseD_train" $torchPy @("VIGIL_NEURO_FINAL\p712_phase_d_train.py", "--data-dir", "$R\p712-phase-d-train", "--phase-c-dir", "runs\p712-phase-c", "--epochs", "45")

# 5-8. Serial single-worker timing runs, one at a time with nothing else running
Fresh "$R\p711"
# P7.11: replays all 20 reference episodes and compares actions/contacts/goals with the saved ones; exit 1 = a trajectory changed
Run "p711_fresh_check" $py @("VIGIL_NEURO_FINAL\p711_crossing_eval.py", "deadlines", "--mode", "confirmed", "--fresh-check", "--timing-output-dir", "$R\p711") -AllowFail
# P7.10: ShadowPlanner observes only, so its actions are P7.10's
Run "p710_reference_deadlines" $py @("VIGIL_NEURO_FINAL\p711_crossing_eval.py", "deadlines", "--mode", "reference", "--timing-output-dir", "$R\p711")
Run "phaseC_timing" $py @("VIGIL_NEURO_FINAL\p712_phase_c_eval.py", "--timing-1760", "--out-dir", "$R\p712-phase-c")
Run "phaseD_timing" $py @("VIGIL_NEURO_FINAL\p712_phase_d_eval.py", "--timing-1760", "--out-dir", "$R\p712-phase-d")
Stamp "done"
