"""Run / verify the demonstration scenarios with real PyBullet physics (12 CPU workers).

  python -B demo_controller/run_demo.py verify --seeds 10            # all 15 scenarios
  python -B demo_controller/run_demo.py verify --only D03,D06 --seeds 5
  python -B demo_controller/run_demo.py replays                      # record one contract-frame replay per scenario

Labels: DEMONSTRATION results (simulator-state-assisted). Never mix into sensor-only research benchmarks.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import statistics
import sys
import time
from multiprocessing import get_context
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")
PKG = Path(__file__).resolve().parent.parent
ROOT = PKG.parent
sys.path.insert(0, str(PKG))
OUT = ROOT / "runs" / "demo-v1"


def run_episode(sid: str, seed: int, env_wrap=None) -> dict:
    from demo_controller.executive import DemoExecutive
    from demo_controller.scenarios import BY_ID
    from demo_controller.world import DemoEnv
    cfg = BY_ID[sid]
    ex = DemoExecutive(cfg)
    fault = cfg.get("camera_fault")
    ctrl_ms, min_clear, max_tilt = [], 9.0, 0.0
    fault_disp, fault_ref = 0.0, None
    with DemoEnv(cfg, seed) as raw:
        env = env_wrap(raw) if env_wrap else raw
        obs = env.observe()
        n_max = int((cfg.get("max_t", 30.0) + 1.0) * 20)
        post_goal = 0
        for _ in range(n_max):
            t0 = time.perf_counter()
            cmd = ex.act(env, obs)
            ctrl_ms.append((time.perf_counter() - t0) * 1000.0)
            obs = env.step(cmd)
            min_clear = min(min_clear, raw.min_clearance())
            max_tilt = max(max_tilt, raw.tilt_rad())
            if fault:
                tnow = float(obs["time_s"])
                if fault["t0"] + 0.3 <= tnow <= fault["t1"]:
                    x, y, _ = raw.true_pose()
                    if fault_ref is None:
                        fault_ref = (x, y)
                    fault_disp = max(fault_disp, math.hypot(x - fault_ref[0], y - fault_ref[1]))
            if ex.done:
                post_goal += 1
                if post_goal >= 5:
                    break
        ev = raw.evaluator()
    visited = set(ex.states_visited)
    checks = {}
    for c in cfg.get("checks", []):
        if c.startswith("state:"):
            checks[c] = c[6:] in visited
        elif c.startswith("state_any:"):
            checks[c] = any(s in visited for s in c[10:].split("|"))
        elif c == "abstained_in_fault":
            checks[c] = fault_ref is not None and fault_disp <= 0.03
        elif c == "no_wait":
            checks[c] = not (visited & {"WAIT", "PREDICT", "BRAKE", "ACTIVE_ESCAPE"})
        else:
            checks[c] = c in ex.flags
    goal = "GOAL_REACHED" in visited
    contacts = int(ev["body_contact_events"])
    return {"scenario": sid, "seed": seed, "goal": goal, "contacts": contacts, "t_end_s": round(float(obs["time_s"]), 2),
            "min_clearance_m": round(min_clear, 3), "max_tilt_deg": round(math.degrees(max_tilt), 2),
            "checks": checks, "passed": bool(goal and contacts == 0 and all(checks.values())),
            "states": ex.states_visited, "events": ex.events[:40], "fault_displacement_m": round(fault_disp, 3) if fault else None,
            "ctrl_ms_mean": round(statistics.mean(ctrl_ms), 2), "ctrl_ms_p95": round(sorted(ctrl_ms)[int(0.95 * (len(ctrl_ms) - 1))], 2),
            "ctrl_ms_max": round(max(ctrl_ms), 2), "final_xy": [round(ev["x_m"], 3), round(ev["y_m"], 3)]}


def _job(a):
    return run_episode(*a)


def verify(ids, seeds, workers, tag, base=5000):
    tasks = [(s, base + k) for s in ids for k in range(seeds)]
    t0 = time.time()
    with get_context("spawn").Pool(workers) as p:
        rows = p.map(_job, tasks, chunksize=1)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"verify_{tag}.json").write_text(json.dumps(rows, indent=1))
    print(f"{len(rows)} episodes in {time.time() - t0:.0f}s")
    for s in ids:
        rs = [r for r in rows if r["scenario"] == s]
        fails = [r for r in rs if not r["passed"]]
        print(f"{s}  passed {len(rs) - len(fails)}/{len(rs)}  goal {sum(r['goal'] for r in rs)}  contact-eps {sum(r['contacts'] > 0 for r in rs)}"
              f"  minclr {min(r['min_clearance_m'] for r in rs):.3f}  t {statistics.mean(r['t_end_s'] for r in rs):.1f}s"
              f"  ctrl p95 {max(r['ctrl_ms_p95'] for r in rs):.1f}ms"
              + (f"  FAIL e.g. seed {fails[0]['seed']}: checks {fails[0]['checks']} states {fails[0]['states'][-6:]} "
                 f"final {fails[0]['final_xy']}" if fails else ""))
    return rows


def record_replays(ids, seed=5000):
    """Record one contract-v1 frame stream per scenario by running through the studio backend's TapSim."""
    sys.path.insert(0, str(PKG / "studio_backend"))
    import server as srv
    rdir = OUT / "replays"
    rdir.mkdir(parents=True, exist_ok=True)
    index = []
    for sid in ids:
        sess = srv.Session(speed=1e6)
        sess.scene_id, sess.seed, sess.controller_id, sess.status = sid, seed, "demo_executive", "running"
        frames = []
        sess.publish = lambda m, f=frames: f.append(m)  # noqa: E731
        res = run_episode(sid, seed, env_wrap=lambda raw: srv.TapSim(raw, sess))
        tel = [m for m in frames if m["type"] == "telemetry_frame"]
        for m in tel:
            m["observation"]["rgb_jpeg_base64"] = None  # keep replay files small
        if tel:
            tel[-1]["status"] = "completed" if res["passed"] else ("collided" if res["contacts"] else "completed")
        man = next(m for m in frames if m["type"] == "environment_manifest")
        rec = {"label": "RECORDED REPLAY of an actual live demonstration run (simulator-state-assisted demo controller)",
               "scenario": sid, "seed": seed, "result": {k: res[k] for k in ("passed", "goal", "contacts", "min_clearance_m", "t_end_s")},
               "manifest": man, "frames": tel}
        (rdir / f"{sid}_seed{seed}.json").write_text(json.dumps(rec, separators=(",", ":")))
        index.append({"id": f"{sid}_seed{seed}", "scenario": sid, "frames": len(tel), **rec["result"]})
        print(sid, "replay frames", len(tel), "passed", res["passed"])
    (rdir / "index.json").write_text(json.dumps(index, indent=1))


if __name__ == "__main__":
    from demo_controller.scenarios import SCENARIOS
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["verify", "replays", "one"])
    ap.add_argument("--only", default="")
    ap.add_argument("--seeds", type=int, default=10)
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--tag", default="dev")
    ap.add_argument("--seed-base", type=int, default=5000)
    a = ap.parse_args()
    ids = [s for s in a.only.split(",") if s] or [s["id"] for s in SCENARIOS]
    if a.cmd == "verify":
        verify(ids, a.seeds, a.workers, a.tag, a.seed_base)
    elif a.cmd == "replays":
        record_replays(ids)
    else:
        r = run_episode(ids[0], 5000)
        print(json.dumps(r, indent=1))

