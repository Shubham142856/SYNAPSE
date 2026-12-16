#!/usr/bin/env python3
"""Step 4 check: does the seed (or the rover's own action) change the scripted actor schedule or the layout of
the real_world scenes? Writes runs/r1-2-panel-audit-v1/audit_checks.json."""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "VIGIL_NEURO_FINAL"))
OUT = ROOT / "runs" / "r1-2-panel-audit-v1" / "audit_checks.json"

SEEDS = {"corridor_pedestrian": (880022, 881008, 883012, 883019, 960100, 960159),
         "warehouse_forklift_cross": (880000, 881000, 882000, 883000, 883011, 960000, 960099)}


def traj(sc, seed, n, act):
    import pybullet as pb
    from closed_loop_benchmark import build_scenario
    with build_scenario(sc, seed, env_mode="real_world") as sim:
        ids = [o.body_id for o in sim._dynamic_objs]
        out = []
        for _ in range(n):
            sim.step(act)
            out.append([[round(v, 4) for v in pb.getBasePositionAndOrientation(b, physicsClientId=sim.client)[0][:2]] for b in ids])
        tint = round(float(getattr(sim, "_tint", float("nan"))), 4)
    return hashlib.sha256(json.dumps(out).encode()).hexdigest()[:16], tint


def main():
    res = {}
    for sc, seeds in SEEDS.items():
        rec = {}
        for s in seeds:
            for act in ("brake", "forward"):
                h, tint = traj(sc, s, 96, act)
                rec[f"{s}|{act}"] = {"actor_traj_hash_96": h, "tint": tint}
        res[sc] = {"runs": rec, "distinct_actor_schedules": len({v["actor_traj_hash_96"] for v in rec.values()}),
                   "distinct_tints": len({v["tint"] for v in rec.values()})}
    res["seed_effects_from_source"] = ("real_world_env.RealWorldEnv: seed drives terrain micro-bumps (bump_std 1-4 mm for these scenes), "
                                       "colour tint uniform(0.85,1.0) and RealSensorModel noise; layout and dynamic-actor specs are fixed per scene")
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps({k: (v if isinstance(v, str) else {x: v[x] for x in v if x != "runs"}) for k, v in res.items()}, indent=1))


if __name__ == "__main__":
    main()
