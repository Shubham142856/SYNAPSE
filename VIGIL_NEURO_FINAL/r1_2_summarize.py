#!/usr/bin/env python3
"""Summarise the Step 4 panel audit into docs/r1/panel_audit/PANEL_INTEGRITY_TABLE.csv and panel_audit_summary.json."""
from __future__ import annotations

import csv
import hashlib
import json
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUN = ROOT / "runs" / "r1-2-panel-audit-v1"
DOC = ROOT / "docs" / "r1" / "panel_audit"
sys.path.insert(0, str(ROOT / "VIGIL_NEURO_FINAL"))


def main():
    from evaluation_metrics_v2 import SCENARIO_SPECS
    DOC.mkdir(parents=True, exist_ok=True)
    fp = json.loads((RUN / "fingerprints.json").read_text(encoding="utf-8"))["rows"]
    fe = json.loads((RUN / "feasibility.json").read_text(encoding="utf-8"))["worlds"]
    pr = json.loads((RUN / "probe.json").read_text(encoding="utf-8"))
    au = json.loads((RUN / "audit.json").read_text(encoding="utf-8"))

    # layout identity ignores horizon length: geometry + whether actors exist (actor schedules verified seed- and
    # action-independent separately, see audit_checks.json)
    layout = lambda f: hashlib.sha256(json.dumps([f["label"].replace("_64", ""), f["geom"], f["dyn_hash"] is not None]).encode()).hexdigest()[:12]
    train_layouts = {layout(f) for f in fp if f["split"] in ("train_c", "val_c")}
    rows = []
    for split in ("dev_confirm_c", "dev_confirm_d"):
        for sc in sorted({f["label"] for f in fp if f["split"] == split}):
            F = [f for f in fp if f["split"] == split and f["label"] == sc]
            W = [w for w in fe if w["split"] == split and w["label"] == sc]
            P = [p for p in pr if p["split"] == split and p["label"] == sc]
            base = F[0]["scenario"]
            spec = SCENARIO_SPECS.get(base)
            disc = au["discriminativeness"].get(f"phase_{split[-1]}|{sc}", {})
            resc = au["rescoring_collision_after_goal"].get(split[-1].upper(), {}).get(sc, {})
            slack = [w["horizon_slack"] for w in W if w["horizon_slack"] is not None]
            rows.append({
                "panel": split, "scene": sc, "backend": F[0]["backend"], "episodes": len(F), "max_steps": F[0]["max_steps"],
                "goal_x": spec["goal_x"] if spec else 0.60, "goal_spec_defined": spec is not None,
                "distinct_layouts": len({layout(f) for f in F}), "distinct_sensor_streams": len({f["obs_hash"] for f in F}),
                "layouts_also_in_train_or_val": sum(1 for lay in {layout(f) for f in F} if lay in train_layouts),
                "oracle_feasible_worlds": f'{sum(w["feasible"] for w in W)}/{len(W)}',
                "min_horizon_slack": min(slack) if slack else None, "median_horizon_slack": sorted(slack)[len(slack) // 2] if slack else None,
                "oracle_success_fraction_median": sorted(w["successes"] / w["sequences"] for w in W)[len(W) // 2] if W else None,
                "straight_forward_success": sum(w["straight_forward"]["ok"] for w in W),
                "stop_at_goal_probe_success": sum(p["ok"] for p in P),
                "episodes_with_config_disagreement": disc.get("episodes_with_any_config_disagreement"),
                "collisions_after_goal_reached": f'{resc.get("collision_after_goal_reached", 0)}/{resc.get("collided", 0)}' if resc else "0/0",
            })
    with open(DOC / "PANEL_INTEGRITY_TABLE.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)

    tot = {}
    for split in ("dev_confirm_c", "dev_confirm_d"):
        R = [r for r in rows if r["panel"] == split]
        tot[split] = {"episodes": sum(r["episodes"] for r in R), "distinct_layouts": sum(r["distinct_layouts"] for r in R),
                      "discriminating_episodes": sum(r["episodes_with_config_disagreement"] or 0 for r in R),
                      "scenes_with_zero_disagreement": [r["scene"] for r in R if not r["episodes_with_config_disagreement"]]}
    files = {}
    for p in sorted(list(RUN.glob("*")) + list((ROOT / "VIGIL_NEURO_FINAL").glob("r1_2_*.py"))):
        if p.is_file():
            files[str(p.relative_to(ROOT)).replace("\\", "/")] = hashlib.sha256(p.read_bytes()).hexdigest()
    head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    tracked = subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT, capture_output=True, text=True).stdout.split()
    summary = {"generated": datetime.now().isoformat(timespec="seconds"), "git_head": head, "git_tracked_changes": tracked,
               "totals": tot, "table": rows, "power": au["power"],
               "feasibility_elapsed_s": json.loads((RUN / "feasibility.json").read_text(encoding="utf-8"))["elapsed_s"],
               "commands": ["python -B VIGIL_NEURO_FINAL/r1_2_panel_audit.py --parts P1 P3 P4 --workers 12",
                            "python -B VIGIL_NEURO_FINAL/r1_2_panel_audit.py --parts P2 --workers 12",
                            "python -B VIGIL_NEURO_FINAL/r1_2_summarize.py"],
               "files_sha256": files}
    (DOC / "panel_audit_summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    for r in rows:
        print(r)
    print(json.dumps(tot, indent=1))


if __name__ == "__main__":
    main()
