#!/usr/bin/env python3
"""R1.0 part 2: compare the P7.10 / P7.11 / Phase C-D reproduction with the original results.

Closed-loop panels are compared field by field (elapsed time excluded). Trajectory replays are compared on the fields
the original fresh check used (actions, contacts, goals, stalls, barrier clearance). Retrained predictors are compared
metric by metric, with the largest absolute difference reported, because GPU training is not guaranteed to be
bit-deterministic. Timing is reported, not compared. Output: runs/r1-0-repro-v1/comparison_p71x.json
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
R = ROOT / "runs" / "r1-0-repro-v1"
TRAJ_FIELDS = ("actions", "body_collisions", "collision_free_goal_completion", "permanent_stall", "cleared_b1", "cleared_b2")


def J(p: Path):
    return json.loads(p.read_text(encoding="utf-8-sig")) if p.exists() else None


def sha(p: Path) -> str | None:
    return hashlib.sha256(p.read_bytes()).hexdigest() if p.exists() else None


def diff(a, b, path="", out=None, skip=("elapsed_s",)):
    out = [] if out is None else out
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k in skip:
                continue
            if k not in a or k not in b:
                out.append({"path": f"{path}/{k}", "original": a.get(k, "absent"), "reproduction": b.get(k, "absent")})
            else:
                diff(a[k], b[k], f"{path}/{k}", out, skip)
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for i, (x, y) in enumerate(zip(a, b)):
            diff(x, y, f"{path}[{i}]", out, skip)
    elif a != b:
        out.append({"path": path, "original": a, "reproduction": b})
    return out


def numeric_gap(a, b):
    gaps = []
    def walk(x, y, p):
        if isinstance(x, dict) and isinstance(y, dict):
            for k in set(x) & set(y):
                walk(x[k], y[k], f"{p}/{k}")
        elif isinstance(x, (int, float)) and isinstance(y, (int, float)) and not isinstance(x, bool):
            gaps.append((abs(float(x) - float(y)), p, x, y))
    walk(a, b, "")
    gaps.sort(reverse=True)
    return gaps


def panel(name, orig, rep):
    o, r = J(orig), J(rep)
    if r is None:
        return {"status": "not run"}
    d = diff(o, r)
    return {"original": str(orig.relative_to(ROOT)), "reproduction": str(rep.relative_to(ROOT)), "n_diffs": len(d),
            "diffs": d[:40], "identical": not d,
            "overall": {k: {kk: v["overall"][kk] for kk in ("goals", "collisions", "stalls")} for k, v in r["summary"].items()}}


def trajectories(rep_file: Path, refs: dict) -> dict:
    rows = J(rep_file)
    if rows is None:
        return {"status": "not run"}
    changed, compared = [], 0
    for row in rows:
        ref = refs.get(row["seed"])
        if ref is None:
            changed.append({"seed": row["seed"], "reason": "no reference"})
            continue
        compared += 1
        bad = [k for k in TRAJ_FIELDS if row.get(k) != ref.get(k)]
        if bad:
            changed.append({"seed": row["seed"], "fields": bad})
    return {"episodes": len(rows), "compared": compared, "changed": changed, "identical": compared == len(rows) and not changed,
            "missed_50ms_deadlines": sum(r["missed_50ms_deadlines"] for r in rows),
            "worst_episode_p95_ms": max(r["ctrl_p95_ms"] for r in rows), "ticks": sum(r.get("steps", r.get("max_steps", 0)) for r in rows)}


def training(name, orig_report, rep_report, key, weights):
    o, r = J(orig_report), J(rep_report)
    if r is None:
        return {"status": "not run"}
    gaps = numeric_gap(o[key], r[key])
    w = {wf: {"original": sha(ROOT / "runs" / ("p712-phase-c" if "phase_c" in wf else "p712-phase-d") / wf),
              "reproduction": sha(rep_report.parent / wf)} for wf in weights}
    for v in w.values():
        v["identical"] = v["original"] == v["reproduction"]
    return {"metrics_compared": len(gaps), "max_abs_gap": gaps[0][0] if gaps else 0.0,
            "largest_gaps": [{"path": p, "original": x, "reproduction": y, "abs_gap": round(g, 6)} for g, p, x, y in gaps[:12]],
            "metrics_identical": bool(gaps) and gaps[0][0] == 0.0, "weights": w,
            "reproduced_metrics": r[key]}


def main() -> int:
    saf = ROOT / "runs" / "p711-safety"
    refs_p711 = {row["seed"]: row for p in ("contacts", "static") for row in J(saf / f"MotionConfirmedPlanner-{p}.json")}
    refs_p710 = dict(refs_p711)                                  # P7.10 and P7.11 share the 16 static trajectories
    refs_p710.update({row["seed"]: row for row in J(saf / "ShadowPlanner-contacts.json")})   # P7.10 actions on the 4 dynamic cases
    out = {
        "P711_fresh_check_vs_saved": trajectories(R / "p711" / "MotionConfirmedPlanner-cache-check.json", refs_p711),
        "P711_fresh_check_vs_new_device_run": trajectories(R / "p711" / "MotionConfirmedPlanner-cache-check.json",
                                                           {r["seed"]: r for r in J(ROOT / "runs/p711-new-device/MotionConfirmedPlanner-cache-check.json")}),
        "P710_reference_vs_saved": trajectories(R / "p711" / "ShadowPlanner-deadlines.json", refs_p710),
        "PhaseC_confirm": panel("C", ROOT / "runs/p712-phase-c/phase_c_confirm_eval.json", R / "p712-phase-c/phase_c_confirm_eval.json"),
        "PhaseD_confirm": panel("D", ROOT / "runs/p712-phase-d/phase_d_confirm_eval.json", R / "p712-phase-d/phase_d_confirm_eval.json"),
        "PhaseC_train": training("C", ROOT / "runs/p712-phase-c/phase_c_train_report.json", R / "p712-phase-c-train/phase_c_train_report.json",
                                 "val_metrics", ("phase_c_weights.npz", "phase_c_protected_control_weights.npz")),
        "PhaseD_train": training("D", ROOT / "runs/p712-phase-d/phase_d_ablation_train.json", R / "p712-phase-d-train/phase_d_ablation_train.json",
                                 "offline_ablation_val_disjoint", ("weights_cond_B.npz", "weights_cond_C.npz", "weights_cond_D.npz")),
        # Second replay pass, on AC power in "Best performance" mode (the first pass ran on battery, "Best power efficiency")
        "P711_ac_replay_vs_saved": trajectories(R / "timing-ac" / "MotionConfirmedPlanner-cache-check.json", refs_p711),
        "P710_ac_replay_vs_saved": trajectories(R / "timing-ac" / "ShadowPlanner-deadlines.json", refs_p710),
        "PhaseC_timing": {"original": J(ROOT / "runs/p712-phase-c/phase_c_1760_serial_timing.json"),
                          "reproduction": J(R / "timing-ac/phase_c_1760_serial_timing.json")},
        "PhaseD_timing": {"original": J(ROOT / "runs/p712-phase-d/phase_d_1760_serial_timing.json"),
                          "reproduction": J(R / "timing-ac/phase_d_1760_serial_timing.json")},
    }
    (R / "comparison_p71x.json").write_text(json.dumps(out, indent=1, default=str), encoding="utf-8")
    for k, v in out.items():
        if "timing" in k:
            rep = v["reproduction"] or {}
            print(f"[R1.0b] {k}: " + "; ".join(f"{c} {x['missed_50ms_deadlines']}/{x['total_ticks']} missed, worst p95 {x['worst_episode_p95_ms']} ms "
                                                 f"(orig {v['original'][c]['worst_episode_p95_ms']})" for c, x in rep.items()) if rep else f"[R1.0b] {k}: not run")
        elif "train" in k:
            print(f"[R1.0b] {k}: " + (v.get("status") or f"metrics identical={v['metrics_identical']} max gap {v['max_abs_gap']}; weights identical "
                                                         + str({w: x['identical'] for w, x in v['weights'].items()})))
        elif "confirm" in k:
            print(f"[R1.0b] {k}: " + (v.get("status") or f"identical={v['identical']} diffs={v['n_diffs']} overall={v['overall']}"))
        else:
            print(f"[R1.0b] {k}: " + (v.get("status") or f"{v['compared']}/{v['episodes']} compared, changed={v['changed']}, "
                                                         f"misses {v['missed_50ms_deadlines']}, worst p95 {v['worst_episode_p95_ms']} ms"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
