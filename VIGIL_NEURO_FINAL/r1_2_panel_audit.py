#!/usr/bin/env python3
"""R1 Step 4: integrity audit of the Phase C / Phase D evaluation panels (no controller is changed or trained).

Parts
  P1  World fingerprints for every row of train_c, val_c, dev_confirm_c, dev_confirm_d:
        geometry  = every non-rover, non-ground body: base position + AABB extents (1 mm)
        dynamics  = actor positions over the full horizon while the rover brakes in place
        sensing   = SHA-256 of the first three delivered RGB frames (sensor-noise sensitivity)
      -> distinct worlds per split/scene and exact world overlap across splits (train/val vs confirm).
  P2  ORACLE-DIAGNOSTIC feasibility: open-loop manoeuvre search in the real simulator for every confirm world
        sequence = brake*w + A1*k1 + forward*f1 + A2*k2 + forward*rest   (A2 = opposite turn)
      Success uses the panel's own rule (end-of-episode x >= goal_x and zero body-contact events).
      This is an existence proof of a collision-free goal within the horizon. It is not a controller.
  P3  Metric probe (ORACLE-PROGRESS): drive forward until true x >= goal_x + 0.03 m, then brake to the horizon.
  P4  Re-scoring sensitivity on the R1.1 instrumented episodes: did the first collision occur after the rover had
      already reached goal_x? (Reported only; the preregistered metric is not changed.)
  P5  Scene discriminativeness from the R1.1 panels.
  P6  Power of the exact paired McNemar test for the panel sizes.

Output: runs/r1-2-panel-audit-v1/{fingerprints,feasibility,probe,audit}.json
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import itertools
import json
import os
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
OUT = ROOT / "runs" / "r1-2-panel-audit-v1"
R11 = ROOT / "runs" / "r1-1-diagnosis-v1"


def _env():
    for v in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
        os.environ[v] = "1"


def rows_all():
    from p712_phase_c_collect import phase_c_splits
    from p712_phase_d_belief import dev_confirm_d_manifest
    sp = phase_c_splits()
    out = []
    for split in ("train_c", "val_c", "dev_confirm_c"):
        for r in sp[split]:
            out.append({"split": split, "scenario": r["scenario"], "label": r.get("scenario_label", r["scenario"]),
                        "backend": r["backend"], "seed": int(r["seed"]), "max_steps": int(r["max_steps"])})
    for r in dev_confirm_d_manifest():
        out.append({"split": "dev_confirm_d", "scenario": r["scenario"], "label": r["scenario_label"],
                    "backend": r["backend"], "seed": int(r["seed"]), "max_steps": int(r["max_steps"])})
    return out


def build(row):
    from closed_loop_benchmark import build_scenario
    from p69_targeted_dataset import build_p69_world
    if row["backend"] == "p69":
        return build_p69_world(row["scenario"], row["seed"])
    return build_scenario(row["scenario"], row["seed"], env_mode=row["backend"])


def goal_x(scenario):
    from evaluation_metrics_v2 import SCENARIO_SPECS
    return SCENARIO_SPECS.get(scenario, {"goal_x": 0.60})["goal_x"], scenario in SCENARIO_SPECS


# ---------------------------------------------------------------- P1
def fingerprint(row):
    _env()
    import pybullet as pb
    with build(row) as sim:
        c, rover = sim.client, sim.rover
        dyn_ids = {getattr(o, "body_id", None) for o in getattr(sim, "_dynamic_objs", [])}
        geom = []
        for i in range(pb.getNumBodies(physicsClientId=c)):
            b = pb.getBodyUniqueId(i, physicsClientId=c)
            if b == rover or b in dyn_ids:
                continue
            p, _ = pb.getBasePositionAndOrientation(b, physicsClientId=c)
            lo, hi = pb.getAABB(b, physicsClientId=c)
            ext = [round(hi[k] - lo[k], 3) for k in range(3)]
            if ext[0] > 5 and ext[1] > 5:          # ground plane
                continue
            geom.append([round(v, 3) for v in p] + ext)
        geom.sort()
        frames, dyn = [], []
        obs = sim.observe()
        frames.append(hashlib.sha256(obs["rgb"].tobytes()).hexdigest())
        n_dyn_steps = row["max_steps"] if dyn_ids else 0
        for t in range(max(3, n_dyn_steps)):
            obs = sim.step("brake")
            if len(frames) < 3:
                frames.append(hashlib.sha256(obs["rgb"].tobytes()).hexdigest())
            if dyn_ids:
                dyn.append([[round(v, 3) for v in pb.getBasePositionAndOrientation(b, physicsClientId=c)[0][:2]] for b in sorted(dyn_ids)])
    h = lambda o: hashlib.sha256(json.dumps(o).encode()).hexdigest()[:16]
    return {**row, "geom": geom, "geom_hash": h(geom), "dyn_hash": h(dyn) if dyn else None,
            "dyn_first_last": [dyn[0], dyn[-1]] if dyn else None, "obs_hash": h(frames),
            "world_hash": h([geom, dyn])}


# ---------------------------------------------------------------- P2 / P3
def rollout(row, seq, stop_after_goal=False):
    _env()
    gx, _ = goal_x(row["scenario"])
    with build(row) as sim:
        sim.observe()
        t_goal, stopped = None, False
        for t in range(row["max_steps"]):
            ev = sim.evaluator()
            if t_goal is None and ev["x_m"] >= gx:
                t_goal = t
            if stop_after_goal:
                a = "brake" if (stopped or ev["x_m"] >= gx + 0.03) else "forward"
                stopped = stopped or a == "brake"
            else:
                a = seq[t] if t < len(seq) else "forward"
            sim.step(a)
            if sim.evaluator()["body_contact_events"] > 0:
                return {"ok": False, "contact_tick": t, "t_goal": t_goal, "x": round(sim.evaluator()["x_m"], 3)}
        ev = sim.evaluator()
        if t_goal is None and ev["x_m"] >= gx:
            t_goal = row["max_steps"]
        return {"ok": bool(ev["x_m"] >= gx and ev["body_contact_events"] == 0), "contact_tick": None, "t_goal": t_goal,
                "x": round(ev["x_m"], 3)}


def sequences(dynamic):
    waits = (0, 10, 20, 30, 40) if dynamic else (0,)
    ks = (0, 4, 8, 12) if dynamic else (0, 3, 6, 9, 12, 15)
    fs = (0, 8, 16, 24, 32, 40) if dynamic else (0, 5, 10, 15, 20, 25, 30, 35, 40)
    seen = set()
    for w, a1, k1, f1, k2 in itertools.product(waits, ("left", "right"), ks, fs, ks):
        a2 = "right" if a1 == "left" else "left"
        seq = ("brake",) * w + (a1,) * k1 + ("forward",) * f1 + (a2,) * k2
        if seq not in seen:
            seen.add(seq)
            yield {"w": w, "a1": a1, "k1": k1, "f1": f1, "k2": k2}, list(seq)


def search_world(row):
    t0 = time.perf_counter()
    dynamic = row["backend"] == "real_world" and row["scenario"] in ("warehouse_forklift_cross", "corridor_pedestrian")
    n = succ = 0
    best = None
    for params, seq in sequences(dynamic):
        r = rollout(row, seq)
        n += 1
        if r["ok"]:
            succ += 1
            if best is None or r["t_goal"] < best["t_goal"]:
                best = {**params, "t_goal": r["t_goal"]}
    forward = rollout(row, [])
    return {**{k: row[k] for k in ("split", "label", "scenario", "backend", "seed", "max_steps")},
            "sequences": n, "successes": succ, "feasible": succ > 0, "best": best,
            "horizon_slack": round(1 - best["t_goal"] / row["max_steps"], 3) if best else None,
            "straight_forward": forward, "elapsed_s": round(time.perf_counter() - t0, 1)}


def probe_world(row):
    return {**{k: row[k] for k in ("split", "label", "scenario", "seed")}, **rollout(row, None, stop_after_goal=True)}


# ---------------------------------------------------------------- P4-P6
def rescoring():
    import math
    out = {}
    for pname in ("d", "c"):
        with gzip.open(R11 / f"phase_{pname}_episodes.jsonl.gz", "rt", encoding="utf-8") as f:
            recs = [json.loads(line) for line in f]
        rows = defaultdict(lambda: Counter())
        for r in recs:
            if r["first_collision_tick"] is None:
                continue
            gx, _ = goal_x(r["scenario"])
            xs = [g["p"][0] for g in r["gt"] if "p" in g]
            tg = next((i for i, x in enumerate(xs) if x >= gx), None)
            k = r["scenario_label"]
            rows[k]["collided"] += 1
            if tg is not None and tg <= r["first_collision_tick"]:
                rows[k]["collision_after_goal_reached"] += 1
        out[pname.upper()] = {k: dict(v) for k, v in rows.items()}
    return out


def discriminativeness():
    a = json.loads((R11 / "analysis.json").read_text(encoding="utf-8"))
    out = {}
    for p in ("phase_d", "phase_c"):
        for sc, strs in a[p]["by_scenario"].items():
            cols = list(strs.values())
            n = len(cols[0])
            disagree = sum(1 for i in range(n) if len({c[i] for c in cols}) > 1)
            goals = Counter(ch for c in cols for ch in c)
            out[f"{p}|{sc}"] = {"episodes": n, "episodes_with_any_config_disagreement": disagree,
                                "outcome_mix_all_configs": dict(goals)}
    return out


def power(n, p_disc, rd, alpha, sims=4000, seed=7):
    """Monte-Carlo power of the two-sided exact McNemar test; paired discordance p_disc, risk difference rd."""
    import numpy as np
    from scipy.stats import binom
    rng = np.random.default_rng(seed)
    pg, pl = (p_disc + rd) / 2, (p_disc - rd) / 2
    if pl < 0:
        return None
    hit = 0
    crit = {}
    for _ in range(sims):
        g, l, _ = rng.multinomial(n, [pg, pl, 1 - pg - pl])
        m = g + l
        if m == 0:
            continue
        k = min(g, l)
        p = min(1.0, 2 * binom.cdf(k, m, 0.5))
        hit += p < alpha
    return round(hit / sims, 3)


def power_table():
    tab = {}
    for n in (64, 100, 200, 300, 400):
        for p_disc in (0.10, 0.20, 0.35):
            for rd in (0.05, 0.10):
                for alpha, tag in ((0.05, "alpha0.05"), (0.05 / 11, "holm11_worst")):
                    tab[f"n={n}|disc={p_disc}|rd={rd}|{tag}"] = power(n, p_disc, rd, alpha)
    return tab


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--parts", nargs="*", default=["P1", "P2", "P3", "P4"])
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    rows = rows_all()
    confirm = [r for r in rows if r["split"] in ("dev_confirm_c", "dev_confirm_d")]
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        if "P1" in args.parts:
            t0 = time.perf_counter()
            fps = list(pool.map(fingerprint, rows, chunksize=2))
            (OUT / "fingerprints.json").write_text(json.dumps({"elapsed_s": round(time.perf_counter() - t0, 1), "rows": fps}, indent=1), encoding="utf-8")
            print("P1 done", len(fps), flush=True)
        if "P3" in args.parts:
            pr = list(pool.map(probe_world, confirm, chunksize=2))
            (OUT / "probe.json").write_text(json.dumps(pr, indent=1), encoding="utf-8")
            print("P3 done", sum(p["ok"] for p in pr), "/", len(pr), flush=True)
        if "P2" in args.parts:
            t0 = time.perf_counter()
            fe = list(pool.map(search_world, confirm, chunksize=1))
            (OUT / "feasibility.json").write_text(json.dumps({"elapsed_s": round(time.perf_counter() - t0, 1), "worlds": fe}, indent=1), encoding="utf-8")
            print("P2 done", sum(f["feasible"] for f in fe), "/", len(fe), flush=True)
    if "P4" in args.parts:
        audit = {"rescoring_collision_after_goal": rescoring(), "discriminativeness": discriminativeness(), "power": power_table()}
        (OUT / "audit.json").write_text(json.dumps(audit, indent=1), encoding="utf-8")
        print("P4-P6 done", flush=True)


if __name__ == "__main__":
    main()
