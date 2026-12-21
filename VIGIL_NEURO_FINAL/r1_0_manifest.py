#!/usr/bin/env python3
"""R1.0 reproducibility manifest: assembles docs/r1/REPRODUCIBILITY_MANIFEST.json from
runs/r1-0-repro-v1/{data_integrity.json, comparison.json, reproduce.log} and the preregistrations. Reads only."""
from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
R = ROOT / "runs" / "r1-0-repro-v1"
OUT = ROOT / "docs" / "r1" / "REPRODUCIBILITY_MANIFEST.json"

PY = r".tools\rover-env-20261209\python.exe -B"
COMMANDS = {
    "E6_relaydn_transmission": f"{PY} VIGIL_NEURO_FINAL\\e6_relaydn_transmission.py --out-dir runs\\r1-0-repro-v1\\e6-relaydn-transmission",
    "E7_stageA": f"{PY} VIGIL_NEURO_FINAL\\e7_stageA.py --out-dir runs\\r1-0-repro-v1\\e7-stageA --workers 12 ; "
                 f"{PY} VIGIL_NEURO_FINAL\\e7_analyze.py --run-dir runs\\r1-0-repro-v1\\e7-stageA",
    "E7_looming": f"{PY} VIGIL_NEURO_FINAL\\e7_looming_experiment.py --out-dir runs\\r1-0-repro-v1\\e7-looming --workers 12",
    "PhaseC_confirm": f"{PY} VIGIL_NEURO_FINAL\\p712_phase_c_eval.py --confirm --workers 8 --out-dir runs\\r1-0-repro-v1\\p712-phase-c",
    "PhaseD_confirm": f"{PY} VIGIL_NEURO_FINAL\\p712_phase_d_eval.py --confirm --workers 8 --out-dir runs\\r1-0-repro-v1\\p712-phase-d",
    "PhaseC_train": r"<hermes-agent venv python> -B VIGIL_NEURO_FINAL\p712_phase_c_train.py --data-dir runs\r1-0-repro-v1\p712-phase-c-train --epochs 45   (train_c/val_c copied in)",
    "PhaseD_train": r"<hermes-agent venv python> -B VIGIL_NEURO_FINAL\p712_phase_d_train.py --data-dir runs\r1-0-repro-v1\p712-phase-d-train --phase-c-dir runs\p712-phase-c --epochs 45",
    "P711_fresh_check": f"{PY} VIGIL_NEURO_FINAL\\p711_crossing_eval.py deadlines --mode confirmed --fresh-check --timing-output-dir runs\\r1-0-repro-v1\\timing-ac",
    "P710_reference_replay": f"{PY} VIGIL_NEURO_FINAL\\p711_crossing_eval.py deadlines --mode reference --timing-output-dir runs\\r1-0-repro-v1\\timing-ac",
    "PhaseC_D_timing": f"{PY} VIGIL_NEURO_FINAL\\p712_phase_c_eval.py --timing-1760 --out-dir runs\\r1-0-repro-v1\\timing-ac  (and p712_phase_d_eval.py)",
    "all": r"powershell -File VIGIL_NEURO_FINAL\r1_0_reproduce.ps1 ; r1_0_reproduce_p71x.ps1 ; r1_0_timing_ac.ps1 ; then r1_0_verify_data.py, "
           r"r1_0_compare.py, r1_0_compare_p71x.py, r1_0_ledger.py, r1_0_manifest.py",
}
TORCH_PY = r"C:\Users\shiva\AppData\Local\hermes\hermes-agent\venv\Scripts\python.exe"
PREREG = {
    "E6_relaydn_transmission": "runs/e6-relaydn-transmission-v1/PREREGISTRATION.json",
    "E7_stageA": "runs/e7-stageA-v1/PREREGISTRATION.json",
    "E7_looming": "runs/e7-looming-v1/PREREGISTRATION.json",
}


def J(p: Path):
    return json.loads(p.read_text(encoding="utf-8-sig")) if p.exists() else None


def durations() -> dict:
    out = {}
    for name, log, pat in (("E6_relaydn_transmission", "e6.log", r"\(([\d.]+)s\)\s*$"),
                           ("E7_stageA", "e7a.log", r"all jobs done in (\d+)s"),
                           ("E7_looming", "e7l.log", r"all jobs done in (\d+)s")):
        p = R / log
        if p.exists():
            m = [re.search(pat, ln) for ln in p.read_text(encoding="utf-8", errors="replace").splitlines()]
            m = [x for x in m if x]
            out[name] = float(m[-1].group(1)) if m else None
    # The Stage A training pass ran in the first attempt; the resumed pass reused its cached per-run results, and its
    # log line ("all jobs done in 5s") is not the training time. Use the reproduce.log stamps around the first pass.
    lines = (R / "reproduce.log").read_text(encoding="utf-8").splitlines() if (R / "reproduce.log").exists() else []
    stamps = [(datetime.fromisoformat(ln.split()[1]), ln) for ln in lines if ln.startswith("[R1.0]")]
    for i, (t, ln) in enumerate(stamps[:-1]):
        if "E.7 Stage A (" in ln:
            out["E7_stageA"] = (stamps[i + 1][0] - t).total_seconds()
            out["E7_stageA_note"] = "training wall time of the first pass (45 jobs, 12 workers), from reproduce.log stamps"
            break
    for logf in ("reproduce_p71x.log", "timing-ac/timing.log"):
        p = R / logf
        if p.exists():
            for ln in p.read_text(encoding="utf-8").splitlines():
                m = re.search(r"end (\S+) exit=(\d+) ([\d,]+)s", ln)
                if m:
                    key = m.group(1) + ("_ac" if "timing-ac" in logf else "")
                    out[key] = float(m.group(3).replace(",", ""))
    return out


def torch_env() -> dict:
    import subprocess
    try:
        r = subprocess.run([TORCH_PY, "-c", "import torch,numpy,sys;print('|'.join([sys.version.split()[0],torch.__version__,str(torch.version.cuda),"
                            "torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'none',numpy.__version__]))"],
                           capture_output=True, text=True, timeout=120)
        py, tv, cu, dev, npv = r.stdout.strip().split("|") if r.stdout.strip() else [None] * 5
        return {"interpreter": TORCH_PY, "python": py, "torch": tv, "cuda": cu, "device": dev, "numpy": npv}
    except Exception as e:  # noqa: BLE001
        return {"interpreter": TORCH_PY, "error": str(e)}


def main() -> int:
    integ = J(R / "data_integrity.json") or {}
    comp = J(R / "comparison.json") or {}
    pre = {}
    for k, rel in PREREG.items():
        d = J(ROOT / rel) or {}
        ids = {kk: vv for kk, vv in d.items() if "sha256" in kk.lower()}
        pre[k] = {"file": rel, "written_at": d.get("written_at"), "input_identities": ids}
    res = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "git_head": integ.get("git_head"),
        "git_tracked_changes": integ.get("git_tracked_changes"),
        "git_lfs_fsck": integ.get("git_lfs_fsck"),
        "hardware_and_software": integ.get("environment"),
        "environment_notes": [
            "CuPy 14.2.0 (cupy_cuda12x) was installed in this runtime at 2026-12-09 01:20, after the original E.7 Stage A run "
            "(finished 01:00:53) and before the original E.7 looming run. Results are bit-identical with and without it; "
            "peak working set per worker rose from ~185 MB to ~342 MB in every arm, consistent with an extra import.",
            "BLAS threads pinned to 1 per process (OPENBLAS/OMP/MKL_NUM_THREADS=1); parallelism is 12 worker processes "
            "(8 for the Phase C/D panels, whose scripts cap workers at 8).",
            "Power: the first P7.11/P7.10 replay pass (runs/r1-0-repro-v1/p711) ran on battery with Windows power mode "
            "'Best power efficiency'. The deadline measurements reported come from the second pass (timing-ac), on AC power "
            "with 'Best performance' mode. Trajectories were identical in both passes.",
            "Phase C/D training used the interpreter named in the Phase C/D reports (hermes-agent venv, PyTorch, CUDA); "
            "retraining was bit-identical to the original weights.",
        ],
        "training_environment": torch_env(),
        "p710_source_snapshot": integ.get("p710_source_snapshot"),
        "commands": COMMANDS,
        "runtime_seconds": durations(),
        "preregistrations_and_dataset_identities": pre,
        "reproduction": {k: {kk: v.get(kk) for kk in ("bit_identical", "checkpoints", "per_run_totals")} if isinstance(v, dict) else v
                         for k, v in comp.items()},
        "evidence_integrity": {"manifest_totals": integ.get("manifest_totals"),
                               "content_changed": {m: v["content_changed"] for m, v in (integ.get("manifests") or {}).items()
                                                   if v.get("content_changed")}},
        "frozen_artifacts_sha256": integ.get("frozen_artifacts"),
        "reproduction_part2": J(R / "comparison_p71x.json"),
        "not_reproduced_in_R1_0": ["E.4 (G1, G4.1): three scripts were edited after those runs and the executed versions were never committed",
                                   "Earlier stages (P1-P6, R05, Kaggle GPU training of P7.10 weights): not in R1.0 scope"],
    }
    for k in ("per_run_totals",):
        for v in res["reproduction"].values():
            if isinstance(v, dict) and v.get(k):
                v[k] = {kk: vv for kk, vv in v[k].items() if kk != "first_diffs"}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(f"[manifest] written {OUT.relative_to(ROOT)}; runtimes {res['runtime_seconds']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
