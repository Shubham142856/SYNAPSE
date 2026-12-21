#!/usr/bin/env python3
"""R1.1 counterfactual interventions on the P7.11 crossing-guard loss mechanism.

Hypothesis H-DELAY (from the instrumented Phase D panel): P7.11's crossing alerts on warehouse_forklift_cross are
true positives, but the brake they trigger shifts the rover's arrival at the forklift lane by roughly one forklift
cycle; the returning forklift then strikes the rover from outside the camera field of view.

Interventions (all deterministic, controller-side only; simulator truth is only logged, never fed back):
  P710            frozen operational baseline (recorded wrapper only)
  P711            frozen P7.11 MotionConfirmedPlanner
  P711_noalert    P7.11 with the crossing alert computed but never acted on      (necessity of the alert pathway)
  P710_delay0     P7.10 through the delay wrapper with an empty window            (sham / identity control: must equal P710)
  P710_delay{k}   P7.10 forced to emergency-brake (plan cleared, action brake) for k ticks from tick 6,
                  i.e. a pure delay with no perception or prediction change       (dose-response of delay alone)
  P710_yoked      P7.10 forced to brake on exactly the ticks where P7.11 braked for crossing reasons on the same
                  seed, before P7.11's first contact                              (sufficiency of the delay pattern)

Seeds: the retrospective panel seeds of the two scenes that contain moving actors (883000..883019; diagnostic use
only, never as confirmation) plus a fresh, previously unused block 960000..960159 (declared before running).
Output: runs/r1-1-diagnosis-v1/counterfactual_episodes.jsonl.gz, counterfactual_summary.json
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import r1_1_instrument as ri

OUT = ri.OUT
DELAY_START = 6       # first P7.11 crossing alert in the panel episodes occurs at tick 6
DOSES = (10, 20, 30)
BLOCKS = [("warehouse_forklift_cross", "real_world", 120, list(range(883000, 883012)), "panel_retrospective"),
          ("warehouse_forklift_cross", "real_world", 120, list(range(960000, 960100)), "fresh_diagnostic"),
          ("corridor_pedestrian", "real_world", 96, list(range(883012, 883020)), "panel_retrospective"),
          ("corridor_pedestrian", "real_world", 96, list(range(960100, 960160)), "fresh_diagnostic")]

_MOD = None
_BASE = {}


def _worker_init():
    global _MOD
    for v in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
        os.environ[v] = "1"
    import importlib
    _MOD = importlib.import_module("p712_phase_d_eval")
    _BASE["MLP"], _BASE["MCP"] = _MOD.MotionLatticePlanner, _MOD.MotionConfirmedPlanner   # originals
    ri._install(_MOD)


def _forced_brake(base, ticks):
    ticks = frozenset(ticks)

    class Forced(base):
        def step(self, obs, occ_map, *a, **k):
            i = getattr(self, "_r11_i", 0)
            self._r11_i = i + 1
            if i in ticks:
                self.plan.clear()                        # same effect as EmergencyBrakePlanner's stop
                self.plan_name = "emergency_brake"
                return "brake", "r11:forced_delay"
            return super().step(obs, occ_map, *a, **k)
    return Forced


def _no_alert(base):
    class NoAlert(base):
        def crossing(self, obs, occ, integrity, vis):
            super().crossing(obs, occ, integrity, vis)     # keep the tracker's internal state identical
            return False
    return NoAlert


def _run(task):
    variant, sc, bk, ms, seed, block, yoke = task
    if variant == "P711":
        cls, pc = ri.recording(_BASE["MCP"]), "p711"
    elif variant == "P711_noalert":
        cls, pc = ri.recording(_no_alert(_BASE["MCP"])), "p711"
    elif variant == "P710":
        cls, pc = ri.recording(_BASE["MLP"]), "p710"
    elif variant == "P710_yoked":
        cls, pc = ri.recording(_forced_brake(_BASE["MLP"], yoke)), "p710"
    else:
        k = int(variant.split("delay")[1])
        cls, pc = ri.recording(_forced_brake(_BASE["MLP"], range(DELAY_START, DELAY_START + k))), "p710"
    if pc == "p711":
        _MOD.MotionConfirmedPlanner = cls
    else:
        _MOD.MotionLatticePlanner = cls
    ri._TICKS.clear()
    ri._GT.clear()
    rec = _MOD._run_phase_d_episode((variant, pc, "sensor_only", "A", bk, sc, sc, seed, ms, "", ""))
    rec.update(variant=variant, block=block, ticks=list(ri._TICKS), gt=list(ri._GT),
               forced_ticks=sorted(yoke) if yoke else None)
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=12)
    args = ap.parse_args()
    t0 = time.perf_counter()
    base = [(sc, bk, ms, sd, blk) for sc, bk, ms, seeds, blk in BLOCKS for sd in seeds]
    v1 = ["P710", "P711", "P711_noalert", "P710_delay0"] + [f"P710_delay{k}" for k in DOSES]
    with ProcessPoolExecutor(max_workers=args.workers, initializer=_worker_init) as pool:
        rows = list(pool.map(_run, [(v, sc, bk, ms, sd, blk, None) for v in v1 for sc, bk, ms, sd, blk in base], chunksize=2))
        p711 = {(r["scenario_label"], r["seed"]): r for r in rows if r["variant"] == "P711"}
        yokes = []
        for sc, bk, ms, sd, blk in base:
            r = p711[(sc, sd)]
            stop = r["first_collision_tick"] if r["first_collision_tick"] is not None else len(r["ticks"])
            ticks = [i for i, t in enumerate(r["ticks"][:stop]) if t["a"] == "brake" and t["r"].startswith("p711:")]
            yokes.append(("P710_yoked", sc, bk, ms, sd, blk, ticks))
        rows += list(pool.map(_run, yokes, chunksize=2))
    with gzip.open(OUT / "counterfactual_episodes.jsonl.gz", "wt", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")
    summ = {}
    for r in rows:
        s = summ.setdefault(f'{r["scenario_label"]}|{r["block"]}|{r["variant"]}', {"n": 0, "goals": 0, "collisions": 0, "stalls": 0})
        s["n"] += 1
        s["goals"] += int(r["collision_free_goal_completion"])
        s["collisions"] += int(r["body_collisions"] > 0)
        s["stalls"] += int(r["permanent_stall"])
    sham = [(a["scenario_label"], a["seed"]) for a in rows if a["variant"] == "P710_delay0"
            for b in rows if b["variant"] == "P710" and (b["scenario_label"], b["seed"]) == (a["scenario_label"], a["seed"])
            and a["actions_seq"] != b["actions_seq"]]
    out = {"summary": summ, "sham_identity_mismatches": sham, "episodes": len(rows), "elapsed_s": round(time.perf_counter() - t0, 1),
           "seed_blocks": [{"scenario": sc, "seeds": [s[0], s[-1]], "n": len(s), "block": blk} for sc, _, _, s, blk in BLOCKS]}
    (OUT / "counterfactual_summary.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in out.items() if k != "summary"}), flush=True)
    for k in sorted(summ):
        print(k, summ[k])


if __name__ == "__main__":
    sys.exit(main())
