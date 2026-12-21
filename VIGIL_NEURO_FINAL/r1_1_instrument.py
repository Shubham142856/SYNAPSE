#!/usr/bin/env python3
"""R1.1 diagnostic instrumentation of the archived Phase C and Phase D closed-loop panels.

Re-runs the exact episode functions of p712_phase_c_eval / p712_phase_d_eval with recording wrappers installed
from outside (no frozen file is edited):

  * planner wrapper: per tick action, reason, estimated pose/speed (controller's own belief), and for P7.11 the
    crossing-guard state (alert, visible, confirmed track, estimated object velocity, margin, motion support);
  * simulator wrapper: per tick OFFLINE ground truth read with non-mutating PyBullet queries (true pose, positions of
    scripted dynamic obstacles, closest distance to each dynamic and static body).

Ground truth is written to the log only; it is never passed to any controller.

Consistency gate: the per-episode results are re-aggregated and must equal the archived panel summaries exactly
(runs/p712-phase-c/phase_c_confirm_eval.json, runs/p712-phase-d/phase_d_confirm_eval.json). If they do not, the
instrumentation changed behaviour and the output is marked invalid.

Output: runs/r1-1-diagnosis-v1/{phase_c,phase_d}_episodes.jsonl.gz and instrument_check.json
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
OUT = ROOT / "runs" / "r1-1-diagnosis-v1"

_TICKS: list = []
_GT: list = []


def _f(x, n=4):
    try:
        return round(float(x), n)
    except Exception:  # noqa: BLE001
        return None


def recording(base):
    """Subclass of a planner class that logs the controller's own per-tick state (no simulator truth)."""
    class Rec(base):
        def step(self, obs, occ_map, belief_snap, integrity, vis_out, *a, **k):
            act, rsn = super().step(obs, occ_map, belief_snap, integrity, vis_out, *a, **k)
            pose = getattr(occ_map, "pose", None)
            row = {"t": _f(obs.get("time_s"), 3), "a": act, "r": rsn,
                   "est": [_f(pose[0]), _f(pose[1]), _f(pose[2])] if pose is not None else None,
                   "est_v": _f(getattr(occ_map, "speed", None)),
                   "cam_ok": bool(getattr(integrity, "camera_healthy", True))}
            if hasattr(self, "crossing_alert"):
                tr = dict(getattr(self, "trace", {}) or {})
                track = getattr(self, "track", None)
                row["xg"] = {"alert": bool(self.crossing_alert), "vis": bool(tr.get("visible")), "conf": bool(tr.get("confirmed")),
                             "range": _f(tr.get("range_m")), "margin": _f(tr.get("margin_m")), "age": _f(tr.get("age_s"), 3),
                             "mot": tr.get("motion_supported"), "ret": tr.get("retinal_alert"),
                             "trk_v": [_f(track[2][0]), _f(track[2][1])] if track is not None else None,
                             "trk_p": [_f(track[1][0]), _f(track[1][1])] if track is not None else None}
            _TICKS.append(row)
            return act, rsn
    Rec.__name__ = base.__name__
    return Rec


def _install(mod):
    """Wrap the planner classes and world builders that `mod` (a p712 eval module) uses."""
    import pybullet as pb

    mod.MotionLatticePlanner = recording(mod.MotionLatticePlanner)
    mod.MotionConfirmedPlanner = recording(mod.MotionConfirmedPlanner)

    def ground_truth(sim):
        c = getattr(sim, "client", None)
        rv = getattr(sim, "rover", None)
        if c is None or rv is None:
            return {"available": False}
        (x, y, _), q = pb.getBasePositionAndOrientation(rv, physicsClientId=c)
        yaw = pb.getEulerFromQuaternion(q)[2]
        dyn_ids = [getattr(o, "body_id", None) for o in getattr(sim, "_dynamic_objs", [])]
        dyn = []
        for b in dyn_ids:
            if b is None:
                continue
            (dx, dy, _), _ = pb.getBasePositionAndOrientation(b, physicsClientId=c)
            pts = pb.getClosestPoints(rv, b, 3.0, physicsClientId=c)
            dyn.append([_f(dx), _f(dy), _f(min((p[8] for p in pts), default=None))])
        stat = [b for b in getattr(sim, "solids", []) if b not in dyn_ids]
        d_stat = None
        for b in stat:
            pts = pb.getClosestPoints(rv, b, 3.0, physicsClientId=c)
            if pts:
                m = min(p[8] for p in pts)
                d_stat = m if d_stat is None else min(d_stat, m)
        return {"p": [_f(x), _f(y), _f(yaw)], "dyn": dyn, "d_stat": _f(d_stat)}

    def wrap_world(builder):
        def build(*a, **k):
            sim = builder(*a, **k)
            orig_enter = sim.__enter__

            def enter():
                s = orig_enter()
                orig_step = s.step

                def step(action):
                    o = orig_step(action)
                    _GT.append(ground_truth(s))
                    return o
                s.step = step
                _GT.append(ground_truth(s))       # state before the first decision
                return s
            sim.__enter__ = enter            # instance attribute: used by `with ctx as sim` only if class lookup is bypassed
            return _Ctx(sim, enter)
        return build

    mod.build_scenario = wrap_world(mod.build_scenario)
    mod.build_p69_world = wrap_world(mod.build_p69_world)


class _Ctx:
    """Context manager that returns the wrapped simulator (the `with` statement looks up __enter__ on the type)."""
    def __init__(self, sim, enter):
        self.sim, self.enter = sim, enter

    def __enter__(self):
        return self.enter()

    def __exit__(self, *a):
        return self.sim.__exit__(*a)


_MOD = None


def _worker_init(panel):
    global _MOD
    for v in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
        os.environ[v] = "1"
    import importlib
    _MOD = importlib.import_module("p712_phase_c_eval" if panel == "C" else "p712_phase_d_eval")
    _install(_MOD)


def _run(task_and_panel):
    task, panel = task_and_panel
    _TICKS.clear()
    _GT.clear()
    fn = _MOD._run_phase_c_episode if panel == "C" else _MOD._run_phase_d_episode
    rec = fn(task)
    rec["ticks"] = list(_TICKS)
    rec["gt"] = list(_GT)
    return rec


def tasks_for(panel):
    if panel == "C":
        import p712_phase_c_eval as m
        from p712_phase_c_collect import phase_c_splits
        eps = phase_c_splits()["dev_confirm_c"]
        W, P = str(m.PHASE_C_WEIGHTS), str(m.PROT_CONTROL_WEIGHTS)
        cfg = [("P710_sensor_only", "p710", {"mode": "sensor_only"}, "", ""),
               ("P711_motion_confirmed", "p711", {"mode": "sensor_only"}, "", ""),
               ("ProtActionControl_R1", "p710", {"mode": "bio_terminal", "bio_symmetric_excess_risk": True}, P, ""),
               ("ConvManeuverMLP", "p710", {"mode": "bio_maneuver_c"}, W, "ConvManeuverMLP"),
               ("BioManeuverC", "p710", {"mode": "bio_maneuver_c"}, W, "BioManeuverC"),
               ("P711_plus_BioManeuverC", "p711", {"mode": "bio_maneuver_c"}, W, "BioManeuverC")]
        return [(cn, pc, cd, r["backend"], r["scenario"], r["scenario_label"], int(r["seed"]), int(r["max_steps"]), ws, ap)
                for cn, pc, cd, ws, ap in cfg for r in eps]
    import p712_phase_d_eval as m
    from p712_phase_d_belief import dev_confirm_d_manifest
    rows = dev_confirm_d_manifest()
    D = m.PHASE_D_DIR
    W = str(m.PHASE_C_WEIGHTS)
    cfg = [("P710_sensor_only", "p710", "sensor_only", "A", "", ""),
           ("P711_motion_confirmed", "p711", "sensor_only", "A", "", ""),
           ("Cond_A_Bio_24", "p710", "bio_maneuver_c", "A", W, "BioManeuverC"),
           ("Cond_B_Bio_37", "p710", "bio_maneuver_c", "B", str(D / "weights_cond_B.npz"), "BioManeuverC"),
           ("Cond_C_Bio_40", "p710", "bio_maneuver_c", "C", str(D / "weights_cond_C.npz"), "BioManeuverC"),
           ("Cond_D_Bio_53", "p710", "bio_maneuver_c", "D", str(D / "weights_cond_D.npz"), "BioManeuverC"),
           ("Cond_D_Conv_53", "p710", "bio_maneuver_c", "D", str(D / "weights_cond_D.npz"), "ConvManeuverMLP"),
           ("P711_plus_Cond_C_Bio", "p711", "bio_maneuver_c", "C", str(D / "weights_cond_C.npz"), "BioManeuverC"),
           ("P711_plus_Cond_D_Bio", "p711", "bio_maneuver_c", "D", str(D / "weights_cond_D.npz"), "BioManeuverC")]
    return [(cn, pc, md, cd, r["backend"], r["scenario"], r["scenario_label"], int(r["seed"]), int(r["max_steps"]), ws, ap)
            for cn, pc, md, cd, ws, ap in cfg for r in rows]


def aggregate(rows):
    """Same per-scenario and overall counts as the archived panel summaries."""
    import numpy as np
    out = {}
    for cn in dict.fromkeys(r["cfg"] for r in rows):
        cr = [r for r in rows if r["cfg"] == cn]
        by = {}
        for sl in sorted({r["scenario_label"] for r in rows}):
            sr = [r for r in cr if r["scenario_label"] == sl]
            by[sl] = {"episodes": len(sr), "goals": sum(int(r["collision_free_goal_completion"]) for r in sr),
                      "collisions": sum(int(r["body_collisions"] > 0) for r in sr), "stalls": sum(int(r["permanent_stall"]) for r in sr),
                      "mean_x_m": round(float(np.mean([r["x_m"] for r in sr])), 4),
                      "mean_brake_ticks": round(float(np.mean([r["brake_ticks"] for r in sr])), 2)}
        out[cn] = {"overall": {k: sum(v[k] for v in by.values()) for k in ("episodes", "goals", "collisions", "stalls")}, "by_scenario": by}
    return out


def check(panel, rows):
    arch = json.loads((ROOT / ("runs/p712-phase-c/phase_c_confirm_eval.json" if panel == "C" else
                               "runs/p712-phase-d/phase_d_confirm_eval.json")).read_text(encoding="utf-8"))["summary"]
    agg = aggregate(rows)
    diffs = []
    for cn, v in agg.items():
        for k in ("episodes", "goals", "collisions", "stalls"):
            if v["overall"][k] != arch[cn]["overall"][k]:
                diffs.append(f"{cn}/overall/{k}: {arch[cn]['overall'][k]} -> {v['overall'][k]}")
        for sl, s in v["by_scenario"].items():
            for k, x in s.items():
                if arch[cn]["by_scenario"][sl][k] != x:
                    diffs.append(f"{cn}/{sl}/{k}: {arch[cn]['by_scenario'][sl][k]} -> {x}")
    return {"panel": panel, "episodes": len(rows), "matches_archived_summary": not diffs, "diffs": diffs[:30],
            "ground_truth_available_episodes": sum(1 for r in rows if r["gt"] and r["gt"][0].get("available", True))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--panels", nargs="*", default=["D", "C"])
    ap.add_argument("--workers", type=int, default=12)
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    report = {}
    for panel in args.panels:
        t0 = time.perf_counter()
        tasks = tasks_for(panel)
        with ProcessPoolExecutor(max_workers=args.workers, initializer=_worker_init, initargs=(panel,)) as pool:
            rows = list(pool.map(_run, [(t, panel) for t in tasks], chunksize=1))
        with gzip.open(OUT / f"phase_{panel.lower()}_episodes.jsonl.gz", "wt", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r) + "\n")
        report[panel] = check(panel, rows)
        report[panel]["elapsed_s"] = round(time.perf_counter() - t0, 1)
        print(f"[R1.1 instrument] panel {panel}: {report[panel]}", flush=True)
    (OUT / "instrument_check.json").write_text(json.dumps(report, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
