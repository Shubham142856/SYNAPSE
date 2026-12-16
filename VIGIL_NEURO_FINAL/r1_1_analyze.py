#!/usr/bin/env python3
"""R1.1 offline analysis of the instrumented Phase C/D panels and the counterfactual interventions.

Reads only runs/r1-1-diagnosis-v1/*.jsonl.gz (written by r1_1_instrument.py / r1_1_counterfactual.py).
Simulator truth is used here for offline diagnosis only.

Statistics: the episode is the unit (ticks are never treated as independent samples). Paired binary outcomes use the
exact McNemar test (two-sided binomial on discordant pairs); risk differences carry a 95% percentile bootstrap CI over
episodes (10,000 resamples, fixed seed); p-values are Holm-adjusted within each declared family.

Outputs: runs/r1-1-diagnosis-v1/analysis.json, docs/r1/diagnosis/EPISODE_COMPARISON_MATRIX.csv
"""
from __future__ import annotations

import csv
import gzip
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from scipy.stats import binomtest

ROOT = Path(__file__).resolve().parent.parent
RUN = ROOT / "runs" / "r1-1-diagnosis-v1"
DOC = ROOT / "docs" / "r1" / "diagnosis"
DT = 0.05
HALF_FOV_DEG = 40.67          # 2*atan(CX/FX) = 81.33 deg (t4_t5_vision defaults)
CONTACT_M = 0.005


def load(name):
    with gzip.open(RUN / name, "rt", encoding="utf-8") as f:
        return [json.loads(line) for line in f]


def outcome(r):
    if r["collision_free_goal_completion"]:
        return "G"
    if r["body_collisions"] > 0:
        return "C"
    if r["permanent_stall"]:
        return "S"
    if r.get("appropriate_abstention") or r.get("unnecessary_abstention"):
        return "A"
    return "T"


def holm(ps):
    order = sorted(range(len(ps)), key=lambda i: ps[i])
    adj, run = [0.0] * len(ps), 0.0
    for rank, i in enumerate(order):
        run = max(run, min(1.0, (len(ps) - rank) * ps[i]))
        adj[i] = run
    return adj


def paired(a, b, rng):
    """a, b: equal-length 0/1 arrays over the same episodes (b minus a)."""
    a, b = np.asarray(a, int), np.asarray(b, int)
    gains, losses = int(((b == 1) & (a == 0)).sum()), int(((b == 0) & (a == 1)).sum())
    p = binomtest(gains, gains + losses, 0.5).pvalue if gains + losses else 1.0
    idx = rng.integers(0, len(a), size=(10000, len(a)))
    d = (b[idx] - a[idx]).mean(axis=1)
    return {"n": len(a), "a_rate": round(a.mean(), 4), "b_rate": round(b.mean(), 4), "risk_difference": round((b - a).mean(), 4),
            "rd_ci95": [round(float(np.percentile(d, 2.5)), 4), round(float(np.percentile(d, 97.5)), 4)],
            "gains": gains, "losses": losses, "mcnemar_exact_p": round(float(p), 5)}


def family(tests, key="mcnemar_exact_p"):
    adj = holm([t[key] for t in tests])
    for t, h in zip(tests, adj):
        t["holm_p"] = round(h, 5)
    return tests


def gt_at(r, i):
    g = r["gt"]
    return g[min(i, len(g) - 1)] if g else None


def collision_geometry(r):
    """Which body was hit first and where it was relative to the rover's true heading."""
    ft = r["first_collision_tick"]
    if ft is None or not r["gt"]:
        return None
    g = gt_at(r, ft + 1)
    p = g["p"]
    dyn = [(d, k) for k, d in enumerate(g["dyn"]) if d[2] is not None and d[2] <= CONTACT_M]
    if dyn:
        d, _ = min(dyn, key=lambda x: x[0][2])
        bear = math.degrees(math.atan2(d[1] - p[1], d[0] - p[0]) - p[2])
        bear = (bear + 180) % 360 - 180
        prev = gt_at(r, ft)
        speed = math.hypot(g["p"][0] - prev["p"][0], g["p"][1] - prev["p"][1]) / DT
        return {"body": "dynamic", "bearing_deg": round(bear, 1), "in_camera_fov": abs(bear) <= HALF_FOV_DEG,
                "rover_speed_m_s": round(speed, 3)}
    return {"body": "static", "bearing_deg": None, "in_camera_fov": None}


def alert_truth(r):
    """Classify each P7.11 crossing alert tick against simulator truth."""
    out = []
    for i, t in enumerate(r["ticks"]):
        xg = t.get("xg")
        if not xg or not xg["alert"]:
            continue
        g0, g1 = gt_at(r, i), gt_at(r, i + 1)
        rec = {"tick": i, "moving_actor_present": False}
        if g0 and g1 and g1["dyn"]:
            vs = [((b[0] - a[0]) / DT, (b[1] - a[1]) / DT, b) for a, b in zip(g0["dyn"], g1["dyn"])]
            vx, vy, b = min(vs, key=lambda v: v[2][2] if v[2][2] is not None else 9)
            rec.update(moving_actor_present=math.hypot(vx, vy) > 0.05, true_v=[round(vx, 3), round(vy, 3)],
                       true_dist=b[2])
            if xg["trk_v"]:
                tv = np.array(xg["trk_v"])
                rec["speed_ratio"] = round(float(np.linalg.norm(tv) / max(1e-6, math.hypot(vx, vy))), 3)
                cosang = float(tv @ np.array([vx, vy]) / max(1e-9, np.linalg.norm(tv) * math.hypot(vx, vy)))
                rec["dir_err_deg"] = round(math.degrees(math.acos(max(-1, min(1, cosang)))), 1)
        out.append(rec)
    return out


def pose_error(r):
    errs, yerr = [], []
    for i, t in enumerate(r["ticks"]):
        g = gt_at(r, i + 1)
        if not g or t["est"] is None or "p" not in g:
            continue
        errs.append(math.hypot(t["est"][0] - g["p"][0], t["est"][1] - g["p"][1]))
        dy = (t["est"][2] - g["p"][2] + math.pi) % (2 * math.pi) - math.pi
        yerr.append(abs(math.degrees(dy)))
    return (round(max(errs), 4) if errs else None, round(float(np.mean(errs)), 4) if errs else None,
            round(max(yerr), 2) if yerr else None)


def first_div(a, b):
    for i, (x, y) in enumerate(zip(a["actions_seq"], b["actions_seq"])):
        if x != y:
            return i
    return None


def panel(recs, cfgs, ref, comparisons, rng):
    by = defaultdict(dict)
    for r in recs:
        by[(r["scenario_label"], r["seed"])][r["cfg"]] = r
    keys = sorted(by)
    res = {"episodes": len(keys), "configs": {}, "by_scenario": {}, "tests": {}}
    for c in cfgs:
        oc = Counter(outcome(by[k][c]) for k in keys)
        res["configs"][c] = dict(oc)
    for sc in sorted({k[0] for k in keys}):
        ks = [k for k in keys if k[0] == sc]
        res["by_scenario"][sc] = {c: "".join(outcome(by[k][c]) for k in ks) for c in cfgs}
    for metric, fn in (("cf_goal", lambda r: int(r["collision_free_goal_completion"])),
                       ("no_collision", lambda r: int(r["body_collisions"] == 0))):
        tests = []
        for a, b in comparisons:
            t = paired([fn(by[k][a]) for k in keys], [fn(by[k][b]) for k in keys], rng)
            t["comparison"] = f"{b} vs {a}"
            tests.append(t)
        res["tests"][metric] = family(tests)
    all_fail = [k for k in keys if not any(by[k][c]["collision_free_goal_completion"] for c in cfgs)]
    res["all_config_fail"] = {"n": len(all_fail), "by_scenario": dict(Counter(k[0] for k in all_fail)),
                              "modes": dict(Counter(outcome(by[k][ref]) for k in all_fail))}
    return by, keys, res


def main():
    rng = np.random.default_rng(20261216)
    DOC.mkdir(parents=True, exist_ok=True)
    D = load("phase_d_episodes.jsonl.gz")
    C = load("phase_c_episodes.jsonl.gz")
    CF = load("counterfactual_episodes.jsonl.gz")

    dcfg = list(dict.fromkeys(r["cfg"] for r in D))
    ccfg = list(dict.fromkeys(r["cfg"] for r in C))
    dcmp = [("P710_sensor_only", c) for c in dcfg[1:]] + [("Cond_D_Conv_53", "Cond_D_Bio_53"),
                                                          ("Cond_C_Bio_40", "P711_plus_Cond_C_Bio"), ("Cond_D_Bio_53", "P711_plus_Cond_D_Bio")]
    ccmp = [("P710_sensor_only", c) for c in ccfg[1:]] + [("ConvManeuverMLP", "BioManeuverC"), ("BioManeuverC", "P711_plus_BioManeuverC")]
    dby, dkeys, dres = panel(D, dcfg, "P710_sensor_only", dcmp, rng)
    cby, ckeys, cres = panel(C, ccfg, "P710_sensor_only", ccmp, rng)

    # ---- P7.11-family alert truth, pose error, collision geometry (both panels) ----
    alerts, geo, pose = [], defaultdict(list), defaultdict(list)
    for pname, recs in (("D", D), ("C", C)):
        for r in recs:
            if r["gt"] and "xg" in (r["ticks"][0] if r["ticks"] else {}):
                for a in alert_truth(r):
                    alerts.append({"panel": pname, "cfg": r["cfg"], "scenario": r["scenario_label"], **a})
            g = collision_geometry(r)
            if g:
                geo[pname].append({"cfg": r["cfg"], "scenario": r["scenario_label"], "seed": r["seed"], **g})
            if r["cfg"] in ("P710_sensor_only", "P711_motion_confirmed") and r["gt"]:
                mx, mean, ymx = pose_error(r)
                pose[pname].append({"cfg": r["cfg"], "scenario": r["scenario_label"], "seed": r["seed"], "max_pos_err_m": mx,
                                    "mean_pos_err_m": mean, "max_yaw_err_deg": ymx, "cf_goal": r["collision_free_goal_completion"]})
    a_ok = [a for a in alerts if a["moving_actor_present"]]
    alert_summary = {
        "alert_ticks": len(alerts), "alert_ticks_with_moving_actor": len(a_ok),
        "alert_ticks_static_scenes": sum(1 for a in alerts if not a["moving_actor_present"]),
        "by_scenario": dict(Counter((a["panel"], a["scenario"], a["moving_actor_present"]) for a in alerts).most_common()),
        "speed_ratio_median_iqr": [round(float(np.percentile([a["speed_ratio"] for a in a_ok if "speed_ratio" in a], q)), 3) for q in (25, 50, 75)] if a_ok else None,
        "dir_err_deg_median_iqr": [round(float(np.percentile([a["dir_err_deg"] for a in a_ok if "dir_err_deg" in a], q)), 1) for q in (25, 50, 75)] if a_ok else None,
    }
    alert_summary["by_scenario"] = {f"{k[0]}|{k[1]}|moving={k[2]}": v for k, v in alert_summary["by_scenario"].items()}

    def geo_summary(rows):
        out = {}
        for sc in sorted({g["scenario"] for g in rows}):
            gs = [g for g in rows if g["scenario"] == sc]
            dy = [g for g in gs if g["body"] == "dynamic"]
            out[sc] = {"first_collisions": len(gs), "dynamic": len(dy), "static": len(gs) - len(dy),
                       "dynamic_outside_fov": sum(1 for g in dy if not g["in_camera_fov"]),
                       "dynamic_rover_moving": sum(1 for g in dy if g["rover_speed_m_s"] > 0.05)}
        return out

    def pose_summary(rows):
        out = {}
        for sc in sorted({p["scenario"] for p in rows}):
            ps = [p for p in rows if p["scenario"] == sc and p["max_pos_err_m"] is not None]
            if ps:
                out[sc] = {"episodes": len(ps), "median_max_pos_err_m": round(float(np.median([p["max_pos_err_m"] for p in ps])), 4),
                           "max_max_pos_err_m": round(max(p["max_pos_err_m"] for p in ps), 4),
                           "median_max_yaw_err_deg": round(float(np.median([p["max_yaw_err_deg"] for p in ps])), 2)}
        return out

    # ---- P7.11 vs P7.10 discordant episodes, Phase D and C ----
    def discordant(by, keys):
        out = []
        for k in keys:
            a, b = by[k]["P710_sensor_only"], by[k]["P711_motion_confirmed"]
            if a["collision_free_goal_completion"] == b["collision_free_goal_completion"]:
                continue
            i = first_div(a, b)
            al = [t for t, x in enumerate(b["ticks"]) if x.get("xg", {}).get("alert")]
            out.append({"scenario": k[0], "seed": k[1], "winner": "P710" if a["collision_free_goal_completion"] else "P711",
                        "P710": outcome(a), "P711": outcome(b), "first_divergence_tick": i,
                        "P711_reason_at_divergence": b["ticks"][i]["r"] if i is not None and i < len(b["ticks"]) else None,
                        "P711_alert_ticks": len(al), "P711_first_alert_tick": al[0] if al else None,
                        "P711_brake_ticks": b["brake_ticks"], "P711_collision": collision_geometry(b),
                        "P710_collision": collision_geometry(a)})
        return out

    # ---- counterfactuals ----
    cf = defaultdict(dict)
    for r in CF:
        cf[(r["scenario_label"], r["block"], r["seed"])][r["variant"]] = r
    cf_res = {}
    panel_check = []
    for k, v in cf.items():
        if k[1] == "panel_retrospective":
            for var, cn in (("P710", "P710_sensor_only"), ("P711", "P711_motion_confirmed")):
                ref = dby.get((k[0], k[2]), {}).get(cn)
                if ref is not None:
                    panel_check.append(ref["actions_seq"] == v[var]["actions_seq"])
    for sc in sorted({k[0] for k in cf}):
        for blk in ("panel_retrospective", "fresh_diagnostic", "pooled"):
            ks = sorted(k for k in cf if k[0] == sc and (blk == "pooled" or k[1] == blk))
            if not ks:
                continue
            variants = list(cf[ks[0]])
            rates = {var: {"cf_goal": sum(cf[k][var]["collision_free_goal_completion"] for k in ks),
                           "collision": sum(cf[k][var]["body_collisions"] > 0 for k in ks), "n": len(ks)} for var in variants}
            tests = []
            for a, b in [("P710", "P711"), ("P710", "P711_noalert"), ("P710", "P710_yoked"), ("P711", "P710_yoked")] + \
                        [("P710", f"P710_delay{d}") for d in (10, 20, 30)]:
                for metric, fn in (("cf_goal", lambda r: int(r["collision_free_goal_completion"])),
                                   ("no_collision", lambda r: int(r["body_collisions"] == 0))):
                    t = paired([fn(cf[k][a]) for k in ks], [fn(cf[k][b]) for k in ks], rng)
                    t.update(comparison=f"{b} vs {a}", metric=metric)
                    tests.append(t)
            family(tests)
            yoked_same_outcome = sum(outcome(cf[k]["P711"]) == outcome(cf[k]["P710_yoked"]) for k in ks)
            yoked_same_actions = sum(cf[k]["P711"]["actions_seq"] == cf[k]["P710_yoked"]["actions_seq"] for k in ks)
            noalert_same_actions = sum(cf[k]["P711_noalert"]["actions_seq"] == cf[k]["P710"]["actions_seq"] for k in ks)
            cf_res[f"{sc}|{blk}"] = {"rates": rates, "tests": tests,
                                     "P711_vs_yoked_same_outcome": f"{yoked_same_outcome}/{len(ks)}",
                                     "P711_vs_yoked_identical_action_sequence": f"{yoked_same_actions}/{len(ks)}",
                                     "P711_noalert_vs_P710_identical_action_sequence": f"{noalert_same_actions}/{len(ks)}",
                                     "episodes_with_any_P711_crossing_brake": sum(1 for k in ks if cf[k]["P710_yoked"]["forced_ticks"])}
    cf_geo = {}
    for var in ("P710", "P711", "P710_yoked", "P710_delay30"):
        rows = [g for r in CF if r["variant"] == var and r["scenario_label"] == "warehouse_forklift_cross"
                for g in [collision_geometry(r)] if g]
        dy = [g for g in rows if g["body"] == "dynamic"]
        cf_geo[var] = {"first_collisions": len(rows), "dynamic": len(dy), "dynamic_outside_fov": sum(not g["in_camera_fov"] for g in dy),
                       "dynamic_rover_moving": sum(g["rover_speed_m_s"] > 0.05 for g in dy),
                       "bearing_median_abs_deg": round(float(np.median([abs(g["bearing_deg"]) for g in dy])), 1) if dy else None}

    # ---- supplementary checks (false-alert onset, pre-contact drift, seed invariance, progress budget) ----
    false_onsets = []
    for pname, recs in (("D", D), ("C", C)):
        for r in recs:
            if not r["ticks"] or "xg" not in r["ticks"][0]:
                continue
            at = alert_truth(r)
            fa = [a for a in at if not a["moving_actor_present"]]
            if fa:
                i = fa[0]["tick"]
                tk, g = r["ticks"][i], gt_at(r, i + 1)
                false_onsets.append({"panel": pname, "cfg": r["cfg"], "scenario": r["scenario_label"], "seed": r["seed"],
                                     "false_alert_ticks": len(fa), "first_tick": i, "trk_v": tk["xg"]["trk_v"],
                                     "trk_speed": round(math.hypot(*tk["xg"]["trk_v"]), 3) if tk["xg"]["trk_v"] else None,
                                     "range_m": tk["xg"]["range"], "retinal": tk["xg"]["ret"],
                                     "pose_err_m": round(math.hypot(tk["est"][0] - g["p"][0], tk["est"][1] - g["p"][1]), 4),
                                     "cf_goal": r["collision_free_goal_completion"],
                                     "P710_cf_goal": (dby if pname == "D" else cby)[(r["scenario_label"], r["seed"])]["P710_sensor_only"]["collision_free_goal_completion"]})
    pre = defaultdict(list)
    for r in D + C:
        if r["cfg"] not in ("P710_sensor_only", "P711_motion_confirmed") or not r["gt"]:
            continue
        stop = r["first_collision_tick"] if r["first_collision_tick"] is not None else len(r["ticks"])
        e = [math.hypot(t["est"][0] - gt_at(r, i + 1)["p"][0], t["est"][1] - gt_at(r, i + 1)["p"][1]) for i, t in enumerate(r["ticks"][:stop])]
        if e:
            pre[r["scenario_label"]].append(max(e))
    invariance = {}
    for pname, recs in (("D", D), ("C", C)):
        for sc in sorted({r["scenario_label"] for r in recs}):
            rs = [r for r in recs if r["scenario_label"] == sc and r["cfg"] == "P710_sensor_only"]
            ep = defaultdict(list)
            for r in recs:
                if r["scenario_label"] == sc:
                    ep[r["seed"]].append(tuple(r["actions_seq"]))
            invariance[f"{pname}|{sc}"] = {"episodes": len(rs), "distinct_initial_states": len({json.dumps(r["gt"][:3]) for r in rs}),
                                           "distinct_P710_trajectories": len({json.dumps(r["gt"]) for r in rs}),
                                           "distinct_all_config_action_profiles": len({tuple(v) for v in ep.values()})}
    progress = {}
    for sc in ("looming_post", "looming_post_64", "occluded_hazard", "corridor_pedestrian"):
        for c in ("P710_sensor_only", "P711_motion_confirmed", "Cond_B_Bio_37", "Cond_D_Bio_53"):
            rs = [r for r in D if r["scenario_label"] == sc and r["cfg"] == c]
            acts = Counter(a for r in rs for a in r["actions_seq"])
            n = sum(acts.values())
            progress[f"{sc}|{c}"] = {"cf_goals": sum(r["collision_free_goal_completion"] for r in rs), "mean_x_m": round(float(np.mean([r["x_m"] for r in rs])), 3),
                                     "max_x_m": round(max(r["x_m"] for r in rs), 3), "forward_frac": round(acts["forward"] / n, 3), "brake_frac": round(acts["brake"] / n, 3),
                                     "top_reasons": Counter(t["r"].split("(")[0] for r in rs for t in r["ticks"]).most_common(3)}
    supplementary = {"false_alert_onsets": false_onsets,
                     "pre_contact_max_pos_err_m": {k: {"n": len(v), "median": round(float(np.median(v)), 4), "max": round(max(v), 4)} for k, v in sorted(pre.items())},
                     "seed_invariance": invariance,
                     "distinct_counts_total": {p: {m: sum(v[m] for k, v in invariance.items() if k.startswith(p + "|"))
                                                   for m in ("episodes", "distinct_initial_states", "distinct_all_config_action_profiles")} for p in ("D", "C")},
                     "progress_budget": progress}

    out = {"phase_d": dres, "phase_c": cres, "supplementary": supplementary,
           "phase_d_P711_vs_P710_discordant": discordant(dby, dkeys),
           "phase_c_P711_vs_P710_discordant": discordant(cby, ckeys),
           "alert_truth": alert_summary,
           "collision_geometry": {"D": geo_summary(geo["D"]), "C": geo_summary(geo["C"])},
           "pose_error": {p: {c: pose_summary([x for x in pose[p] if x["cfg"] == c]) for c in ("P710_sensor_only", "P711_motion_confirmed")} for p in pose},
           "counterfactual": cf_res, "counterfactual_collision_geometry_warehouse": cf_geo,
           "counterfactual_panel_replay_identical": f"{sum(panel_check)}/{len(panel_check)}",
           "notes": {"half_fov_deg": HALF_FOV_DEG, "contact_threshold_m": CONTACT_M,
                     "bearing": "centre of the contacted dynamic body relative to the rover's true heading (approximate for long bodies)"}}
    (RUN / "analysis.json").write_text(json.dumps(out, indent=1, default=str), encoding="utf-8")

    # ---- episode-level comparison matrix ----
    with open(DOC / "EPISODE_COMPARISON_MATRIX.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        allc = list(dict.fromkeys(dcfg + ccfg))
        w.writerow(["panel", "scenario", "seed"] + [f"out_{c}" for c in allc] +
                   ["n_success_configs", "P711_minus_P710", "first_divergence_tick", "P711_reason_at_divergence",
                    "P711_alert_ticks", "P711_alert_ticks_moving_actor", "P711_crossing_brake_ticks",
                    "P710_first_contact", "P711_first_contact", "P710_max_pose_err_m", "P711_max_pose_err_m"])
        for pname, by, keys in (("D", dby, dkeys), ("C", cby, ckeys)):
            for k in keys:
                e = by[k]
                a, b = e["P710_sensor_only"], e["P711_motion_confirmed"]
                at = alert_truth(b)
                i = first_div(a, b)

                def contact(r):
                    g = collision_geometry(r)
                    if not g:
                        return ""
                    return g["body"] if g["body"] == "static" else f'dynamic@{g["bearing_deg"]}deg{"" if g["in_camera_fov"] else "(outside_fov)"}'
                w.writerow([pname, k[0], k[1]] + [outcome(e[c]) if c in e else "" for c in allc] +
                           [sum(e[c]["collision_free_goal_completion"] for c in e),
                            int(b["collision_free_goal_completion"]) - int(a["collision_free_goal_completion"]),
                            "" if i is None else i, "" if i is None or i >= len(b["ticks"]) else b["ticks"][i]["r"],
                            len(at), sum(x["moving_actor_present"] for x in at),
                            sum(1 for t in b["ticks"] if t["a"] == "brake" and t["r"].startswith("p711:")),
                            contact(a), contact(b), pose_error(a)[0], pose_error(b)[0]])
    print(json.dumps({"phase_d_tests": dres["tests"], "phase_c_tests": cres["tests"]}, indent=0)[:6000])
    for k in ("alert_truth", "collision_geometry", "pose_error", "counterfactual_collision_geometry_warehouse",
              "counterfactual_panel_replay_identical", "phase_d_P711_vs_P710_discordant", "phase_c_P711_vs_P710_discordant"):
        print(k, json.dumps(out[k], default=str)[:3000])
    for k, v in cf_res.items():
        print(k, {x: v[x] for x in v if x not in ("tests",)})
        for t in v["tests"]:
            print("   ", t["metric"], t["comparison"], t["gains"], t["losses"], t["risk_difference"], t["rd_ci95"], t["mcnemar_exact_p"], t["holm_p"])
    print("all-fail D", dres["all_config_fail"], "C", cres["all_config_fail"])


if __name__ == "__main__":
    main()
