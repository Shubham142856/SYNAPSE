#!/usr/bin/env python3
"""R1.0: compare the reproduction in runs/r1-0-repro-v1/ with the original E.6 / E.7 run folders.

Every per-run JSON field is compared exactly. Fields that measure wall-clock time, memory or the date of the run
are listed separately as timing fields: they are expected to differ and are not part of the scientific result.
Checkpoints are compared by SHA-256. Output: runs/r1-0-repro-v1/comparison.json
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
R = ROOT / "runs" / "r1-0-repro-v1"
PAIRS = {
    "E6_relaydn_transmission": (ROOT / "runs" / "e6-relaydn-transmission-v1", R / "e6-relaydn-transmission"),
    "E7_stageA": (ROOT / "runs" / "e7-stageA-v1", R / "e7-stageA"),
    "E7_looming": (ROOT / "runs" / "e7-looming-v1", R / "e7-looming"),
}
TIMING = re.compile(r"(seconds|elapsed|rss|runtime|wall|_ms\b|ms$|tick|timing|analysed_at|written_at|checked_at|machine|"
                    r"S12_resources|working_set|_s_mean|"
                    r"analysis_script_sha256|script_sha256|latency|throughput|cpu_percent)", re.I)


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def walk(a, b, path, out):
    if TIMING.search(path.rsplit("/", 1)[-1]) or TIMING.search(path):
        out["timing_fields"] += 1
        if a != b:
            out["timing_differ"] += 1
        return
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                out["diffs"].append({"path": f"{path}/{k}", "original": "absent" if k not in a else "present",
                                     "reproduction": "absent" if k not in b else "present"})
            else:
                walk(a[k], b[k], f"{path}/{k}", out)
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for i, (x, y) in enumerate(zip(a, b)):
            walk(x, y, f"{path}[{i}]", out)
    else:
        out["leaves"] += 1
        if a != b:
            out["diffs"].append({"path": path, "original": a if not isinstance(a, (list, dict)) else f"<{type(a).__name__} len {len(a)}>",
                                 "reproduction": b if not isinstance(b, (list, dict)) else f"<{type(b).__name__} len {len(b)}>"})


def compare(orig: Path, rep: Path) -> dict:
    res = {"original": orig.relative_to(ROOT).as_posix(), "reproduction": rep.relative_to(ROOT).as_posix(), "per_run": {}}
    tot = {"leaves": 0, "diffs": [], "timing_fields": 0, "timing_differ": 0}
    for f in sorted((orig / "per_run").glob("*.json")):
        g = rep / "per_run" / f.name
        if not g.exists():
            res["per_run"][f.name] = "MISSING in reproduction"
            tot["diffs"].append({"path": f.name, "original": "present", "reproduction": "absent"})
            continue
        o = {"leaves": 0, "diffs": [], "timing_fields": 0, "timing_differ": 0}
        walk(json.loads(f.read_text(encoding="utf-8")), json.loads(g.read_text(encoding="utf-8")), f.stem, o)
        res["per_run"][f.name] = {"leaves": o["leaves"], "diffs": len(o["diffs"]), "timing_fields_differing": o["timing_differ"]}
        for k in ("leaves", "timing_fields", "timing_differ"):
            tot[k] += o[k]
        tot["diffs"] += o["diffs"]
    ck = {"compared": 0, "identical": 0, "different": []}
    for f in sorted((orig / "ckpts").rglob("*.npz")) if (orig / "ckpts").exists() else []:
        g = rep / f.relative_to(orig)
        ck["compared"] += 1
        if g.exists() and sha(f) == sha(g):
            ck["identical"] += 1
        else:
            ck["different"].append(f.relative_to(orig).as_posix())
    res["checkpoints"] = ck
    if (orig / "results.json").exists() and (rep / "results.json").exists():
        o = {"leaves": 0, "diffs": [], "timing_fields": 0, "timing_differ": 0}
        walk(json.loads((orig / "results.json").read_text(encoding="utf-8")), json.loads((rep / "results.json").read_text(encoding="utf-8")), "results", o)
        res["results_json"] = {"leaves": o["leaves"], "diffs": o["diffs"][:50], "n_diffs": len(o["diffs"])}
    res["per_run_totals"] = {"leaves": tot["leaves"], "n_diffs": len(tot["diffs"]), "first_diffs": tot["diffs"][:50],
                             "timing_fields": tot["timing_fields"], "timing_fields_differing": tot["timing_differ"]}
    res["bit_identical"] = bool(len(tot["diffs"]) == 0 and not ck["different"] and res.get("results_json", {}).get("n_diffs", 0) == 0)
    return res


def main() -> int:
    out = {}
    for name, (o, r) in PAIRS.items():
        if not (r / "per_run").exists():
            out[name] = {"status": "not run"}
            continue
        out[name] = compare(o, r)
        c = out[name]
        print(f"[R1.0 compare] {name}: per-run leaves {c['per_run_totals']['leaves']}, diffs {c['per_run_totals']['n_diffs']}; "
              f"ckpts {c['checkpoints']['identical']}/{c['checkpoints']['compared']} identical; "
              f"results.json diffs {c.get('results_json', {}).get('n_diffs', 'n/a')}; timing fields differing "
              f"{c['per_run_totals']['timing_fields_differing']}/{c['per_run_totals']['timing_fields']}; bit_identical={c['bit_identical']}")
        for d in c["per_run_totals"]["first_diffs"][:5] + c.get("results_json", {}).get("diffs", [])[:5]:
            print(f"    diff {d['path']}: {d['original']} -> {d['reproduction']}")
    (R / "comparison.json").write_text(json.dumps(out, indent=1, default=str), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
