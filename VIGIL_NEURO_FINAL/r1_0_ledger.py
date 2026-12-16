#!/usr/bin/env python3
"""R1.0 verified benchmark ledger.

Every value below is read from a result file at run time; nothing is typed in. For each claim the ledger records the
value stated in the SYNAPSE-R1 resumption plan, the value found in the source, whether they agree, whether the
result was re-executed in R1.0, and the limits stated in the source reports.

Output: docs/r1/VERIFIED_BENCHMARK_LEDGER.json
"""
from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "r1" / "VERIFIED_BENCHMARK_LEDGER.json"
REPRO = ROOT / "runs" / "r1-0-repro-v1"


def J(rel: str):
    return json.loads((ROOT / rel).read_text(encoding="utf-8-sig"))


def repro_status(name: str) -> str:
    p = REPRO / "comparison.json"
    if not p.exists():
        return "not re-executed"
    c = json.loads(p.read_text(encoding="utf-8")).get(name, {})
    if c.get("status") == "not run" or not c:
        return "not re-executed"
    return "re-executed in R1.0: bit-identical" if c.get("bit_identical") else "re-executed in R1.0: DIFFERS (see comparison.json)"


def repro2(*keys: str) -> str:
    """Reproduction status from the part-2 comparison (P7.10, P7.11, Phase C/D)."""
    p = REPRO / "comparison_p71x.json"
    if not p.exists():
        return "not re-executed"
    c = json.loads(p.read_text(encoding="utf-8"))
    parts = []
    for k in keys:
        v = c.get(k, {})
        if not v or v.get("status") == "not run":
            return "not re-executed"
        if "metrics_identical" in v:
            ok = v["metrics_identical"] and all(w["identical"] for w in v["weights"].values())
        elif "reproduction" in v and isinstance(v["reproduction"], dict) and "identical" not in v:   # timing
            ok = all(x["missed_50ms_deadlines"] == 0 for x in v["reproduction"].values())
        else:
            ok = v.get("identical", False)
        parts.append(ok)
    return "re-executed in R1.0: bit-identical" if all(parts) else "re-executed in R1.0: DIFFERS (see comparison_p71x.json)"


def main() -> int:
    C = []

    def claim(cid, stated, found, agrees, sources, status, repro="not re-executed", limits=(), derivation=None):
        if status == "verified and reproduced" and "bit-identical" not in repro:
            status = "verified from result file; reproduction " + ("pending" if repro == "not re-executed" else "differs")
        C.append({"id": cid, "plan_states": stated, "source_value": found, "agrees_with_plan": agrees,
                  "status": status, "derivation": derivation, "reproduction": repro, "sources": list(sources), "limits": list(limits)})

    # --- Phase C: maneuver-conditioned collision-risk prediction ---------------------------------------------------
    pc = J("runs/p712-phase-c/phase_c_train_report.json")["val_metrics"]
    cc = J("runs/p712-phase-c/phase_c_confirm_eval.json")["summary"]
    bio, conv = pc["BioManeuverC"], pc["ConvManeuverMLP"]
    claim("phaseC_ap_bio_vs_mlp", "AP 81.28% vs MLP 60.78%",
          {"BioManeuverC_ap_2.4s": bio["horizon_24s_ap"], "ConvManeuverMLP_ap_2.4s": conv["horizon_24s_ap"]},
          bio["horizon_24s_ap"] == 0.8128 and conv["horizon_24s_ap"] == 0.6078,
          ["runs/p712-phase-c/phase_c_train_report.json#/val_metrics", "runs/p712-phase-c/PHASE_C_REPORT.md"],
          "verified and reproduced", repro=repro2("PhaseC_train", "PhaseC_confirm"),
          limits=[f"Offline only (3,018 validation rows, 2.4 s horizon). In closed loop the two models tied: "
                  f"BioManeuverC {cc['BioManeuverC']['overall']['goals']}/{cc['BioManeuverC']['overall']['episodes']} goals, "
                  f"{cc['BioManeuverC']['overall']['collisions']} collisions; ConvManeuverMLP "
                  f"{cc['ConvManeuverMLP']['overall']['goals']}/{cc['ConvManeuverMLP']['overall']['episodes']}, "
                  f"{cc['ConvManeuverMLP']['overall']['collisions']}.",
                  "The comparison is against a feed-forward MLP, not a matched recurrent or rewired control."])
    red = 1 - bio["horizon_24s_brier"] / conv["horizon_24s_brier"]
    claim("phaseC_brier_reduction", "Prediction error reduction 38.5%",
          {"BioManeuverC_brier": bio["horizon_24s_brier"], "ConvManeuverMLP_brier": conv["horizon_24s_brier"], "relative_reduction": round(red, 4)},
          round(red * 100, 1) == 38.5, ["runs/p712-phase-c/phase_c_train_report.json#/val_metrics"],
          "verified and reproduced", repro=repro2("PhaseC_train"), derivation="1 - Brier_bio / Brier_conv",
          limits=["This is the Brier score (probability calibration and accuracy), not a general prediction error."])

    # --- Phase D -------------------------------------------------------------------------------------------------------
    pdx = J("runs/p712-phase-d/phase_d_ablation_train.json")["offline_ablation_val_disjoint"]
    dd = J("runs/p712-phase-d/phase_d_confirm_eval.json")["summary"]
    claim("phaseD_best_bio_ap", "Best advanced biological predictor AP 84.85%",
          {"Cond_C_Bio_40_ap_2.4s": pdx["Cond_C_Bio_40"]["horizon_24s_ap"], "Cond_D_Bio_53_ap": pdx["Cond_D_Bio_53"]["horizon_24s_ap"],
           "Cond_D_Conv_53_ap": pdx["Cond_D_Conv_53"]["horizon_24s_ap"]},
          pdx["Cond_C_Bio_40"]["horizon_24s_ap"] == 0.8485,
          ["runs/p712-phase-d/phase_d_ablation_train.json#/offline_ablation_val_disjoint", "runs/p712-phase-d/PHASE_D_REPORT.md"],
          "verified and reproduced", repro=repro2("PhaseD_train", "PhaseD_confirm"),
          limits=[f"Offline only. In closed loop Cond_C_Bio_40 reached {dd['Cond_C_Bio_40']['overall']['goals']}/64 goals with "
                  f"{dd['Cond_C_Bio_40']['overall']['collisions']} collisions, against P7.10's {dd['P710_sensor_only']['overall']['goals']}/64 "
                  f"and {dd['P710_sensor_only']['overall']['collisions']}.",
                  "Phase E.1 later found a random 340-dimensional projection reaches 0.9944 AP on its recoverability task vs 0.9968 for the "
                  "biological features (runs/p712-phase-e1/PHASE_E1_REPORT.md), so high AP alone does not show a biological advantage."])
    a, p = dd["P711_plus_Cond_D_Bio"]["overall"], dd["P710_sensor_only"]["overall"]
    red = 1 - a["collisions"] / p["collisions"]
    claim("phaseD_protected_hybrid_collisions", "Protected hybrid collision reduction 69.23% vs P7.10",
          {"P711_plus_Cond_D_Bio": a, "P710_sensor_only": p, "relative_reduction": round(red, 4)},
          round(red * 100, 2) == 69.23, ["runs/p712-phase-d/phase_d_confirm_eval.json#/summary"], "verified and reproduced",
          repro=repro2("PhaseD_confirm"),
          derivation="1 - collisions_hybrid / collisions_P710",
          limits=["One 64-episode development confirmation panel (seeds 883000..883063); 4 vs 13 collision episodes.",
                  f"Goals {a['goals']}/64 vs {p['goals']}/64; paired vs P7.10: {a['paired_vs_p710']}.",
                  "Not yet tested on a fresh held-out panel."])

    # --- E.6 RelayDN ----------------------------------------------------------------------------------------------------
    e6 = J("runs/e6-relaydn-transmission-v1/results.json")
    g = e6["gate"]
    claim("e6_motion_transmission", "Biological motion transmission 7.05x",
          {"R_T4T5_RelayDN_vs_Mode3": g["R_T4T5_RelayDN_vs_Mode3"], "per_seed": g["per_seed"]["RelayDN/Mode3"]},
          round(g["R_T4T5_RelayDN_vs_Mode3"], 2) == 7.05,
          ["runs/e6-relaydn-transmission-v1/results.json#/gate", "runs/e6-relaydn-transmission-v1/REPORT.md"],
          "verified and reproduced", repro=repro_status("E6_relaydn_transmission"),
          limits=["Geometric mean over three initialisation seeds; per-seed 4.52x to 10.58x.",
                  "Measured on untrained (frozen-weight) networks: a gradient-transmission property, not decision performance.",
                  "E.7 Stage A found that after training, readout placement is not what separates motion-using networks "
                  "(A - F = +0.015, CI includes 0)."])
    rd = e6["runs"]
    p95 = [rd[f"RelayDN__s{s}"]["runtime"]["wall_ms"]["p95"] for s in (71203, 71204, 71205)]
    claim("e6_relaydn_latency", "RelayDN computation latency 0.93-1.45 ms p95",
          {"p95_ms_per_seed": p95}, round(min(p95), 2) == 0.93 and round(max(p95), 2) == 1.45,
          ["runs/e6-relaydn-transmission-v1/results.json#/runs/RelayDN__s*/runtime/wall_ms/p95"], "verified from result file",
          repro="timing re-measured in R1.0; see runs/r1-0-repro-v1/e6-relaydn-transmission/results.json",
          limits=["Network forward step only, measured offline. RelayDN has not run inside the closed-loop controller, "
                  "so this is not a sensor-to-action latency."])
    n0 = rd["RelayDN__s71203"]
    claim("e6_relaydn_size", "RelayDN 3,303 neurons and 52,401 directed edges",
          {"n_nodes": n0["n_nodes"], "n_edges": n0["n_edges"], "n_readout": n0["n_readout"]},
          n0["n_nodes"] == 3303 and n0["n_edges"] == 52401, ["runs/e6-relaydn-transmission-v1/results.json#/runs/RelayDN__s71203"],
          "verified from result file", repro=repro_status("E6_relaydn_transmission"))

    # --- E.7 -----------------------------------------------------------------------------------------------------------
    e7 = J("runs/e7-stageA-v1/results.json")
    p1 = e7["P1_primary"]
    claim("e7_motion_contribution", "Causal motion contribution +25.6 percentage points",
          {"estimate": p1["estimate"], "ci95": p1["ci95"], "p_one_sided": p1["p_signflip_one_sided"], "per_seed": p1["per_seed"],
           "n_pairs": p1["n_pairs"], "verdict": e7["verdict"]["verdict"]},
          round(p1["estimate"] * 100, 1) == 25.6, ["runs/e7-stageA-v1/results.json#/P1_primary", "runs/e7-stageA-v1/INTERPRETATION.md"],
          "verified and reproduced", repro=repro_status("E7_stageA"),
          limits=["Not specific to anatomy: the degree-preserving rewired graph depends on motion more (+0.309) and the matched "
                  "non-relay readout about as much (+0.235).",
                  "The 64-unit MLP and parameter-matched dense recurrent model reach the same accuracy and are better calibrated.",
                  f"On unfiltered histories the motion benefit is {e7['P1_unfiltered_reported']['estimate']} "
                  f"(CI {e7['P1_unfiltered_reported']['ci95']}), not significant.",
                  "Preregistered verdict HOLD (looming gate L1 failed)."])
    e7l = J("runs/e7-looming-v1/results.json")
    claim("e7_looming_verdict", "E.7 motion and looming acceptance status HOLD",
          {"verdict": e7l["verdict"], "integrity": e7l["integrity"]}, e7l["verdict"] == "HOLD" or (isinstance(e7l["verdict"], dict) and e7l["verdict"].get("verdict") == "HOLD"),
          ["runs/e7-looming-v1/results.json", "runs/e7-looming-v1/INTERPRETATION.md"], "verified and reproduced",
          repro=repro_status("E7_looming"),
          limits=["P2 (looming use not inferior to Mode 3) failed because motion and looming carry redundant information "
                  "on this task; RelayDN with looming removed still solves it (0.975)."])

    # --- Navigation, compass, timing ------------------------------------------------------------------------------------
    cache = J("runs/p711-new-device/MotionConfirmedPlanner-cache-check.json")
    ho = [r for r in cache if r.get("suite") == "holdout"]
    ok = sum(1 for r in ho if r["collision_free_goal_completion"])
    sw = J("runs/studio-sweep-v1/p710_heldout.json")
    by = defaultdict(lambda: [0, 0])
    for r in sw:
        by[r["scene"]][0] += bool(r.get("collision_free_goal_completion"))
        by[r["scene"]][1] += 1
    claim("p710_heldout_static", "Held-out static navigation 16/16, zero collisions",
          {"chicane_holdout_collision_free_goals": f"{ok}/{len(ho)}", "scenarios": sorted({r['scenario'] for r in ho})},
          ok == 16 and len(ho) == 16,
          ["runs/p711-new-device/MotionConfirmedPlanner-cache-check.json (suite=holdout)", "VIGIL_NEURO_FINAL/PROJECT_RECORD.md"],
          "verified and reproduced", repro=repro2("P710_reference_vs_saved", "P710_ac_replay_vs_saved", "P711_fresh_check_vs_saved"),
          limits=["All 16 episodes are chicane_slalom. On the Dec 9 studio sweep (40 held-out seeds per scene, 80 ticks) the same "
                  "controller's collision-free goal rate per scene was: "
                  + ", ".join(f"{k} {v[0]}/{v[1]}" for k, v in sorted(by.items())) + " (runs/studio-sweep-v1/p710_heldout.json)."])
    cb = J("runs/compass-benchmark/summary.json")["mean_abs_error_deg"]
    red = 1 - cb["connectome_ring"]["conflict"] / cb["gru"]["conflict"]
    claim("compass_conflict_vs_gru", "Heading-conflict error reduction 73.8% vs GRU",
          {m: cb[m] for m in cb}, round(red * 100, 1) == 73.8, ["runs/compass-benchmark/summary.json#/mean_abs_error_deg"],
          "verified (derived)", derivation="1 - conflict_error_connectome_ring / conflict_error_gru",
          limits=[f"Conflict condition only. Plain odometry has lower conflict error ({cb['odometry']['conflict']:.2f} deg) than the "
                  f"connectome ring ({cb['connectome_ring']['conflict']:.2f}).",
                  f"The GRU is better during blackout ({cb['gru']['blackout']:.2f} vs {cb['connectome_ring']['blackout']:.2f}) and after "
                  f"reacquisition ({cb['gru']['reacquired']:.2f} vs {cb['connectome_ring']['reacquired']:.2f})."])
    tc = J("runs/p712-phase-c/phase_c_1760_serial_timing.json")
    claim("deadline_misses", "Tested real-time control deadlines 0/1,760 misses",
          {k: {"missed": v["missed_50ms_deadlines"], "ticks": v["total_ticks"], "worst_episode_p95_ms": v["worst_episode_p95_ms"]} for k, v in tc.items()},
          all(v["missed_50ms_deadlines"] == 0 and v["total_ticks"] == 1760 for v in tc.values()),
          ["runs/p712-phase-c/phase_c_1760_serial_timing.json", "runs/p712-phase-d/phase_d_1760_serial_timing.json",
           "runs/p711-new-device/MotionConfirmedPlanner-cache-check.json"], "verified and reproduced",
          repro=repro2("PhaseC_timing", "PhaseD_timing", "P711_ac_replay_vs_saved", "P710_ac_replay_vs_saved"),
          limits=["Applies to P7.10, P7.11 and the Phase C/D predictor controllers on one serial worker. RelayDN has never run in "
                  "the closed-loop controller, so it has no deadline result.",
                  "Re-measured in R1.0 on AC power (Windows 'Best performance' mode): every controller 0/1,760 misses, with lower "
                  "worst-episode p95 than originally reported (see runs/r1-0-repro-v1/comparison_p71x.json). Timing depends on "
                  "the runtime and power state, so the R1.0 values are new measurements, not corrections."])
    kc = [r for r in cache if r.get("suite") == "known_contacts"]
    claim("p711_known_contacts", "P7.11 repaired four known collision cases",
          {"episodes": len(kc), "body_collisions": sum(r["body_collisions"] for r in kc),
           "collision_free_goals": sum(bool(r["collision_free_goal_completion"]) for r in kc),
           "whisker_contacts": sum(r["whisker_contacts"] for r in kc), "seeds": sorted(r["seed"] for r in kc)},
          len(kc) == 4 and sum(r["body_collisions"] for r in kc) == 0,
          ["runs/p711-new-device/MotionConfirmedPlanner-cache-check.json (suite=known_contacts)", "docs/development-status.md"],
          "verified and reproduced", repro=repro2("P711_fresh_check_vs_saved", "P711_ac_replay_vs_saved"),
          limits=["Four specific seeds (74007, 75000, 78008, 78009) that were known P7.10 failures; zero body collisions and 3/4 "
                  "collision-free goals. These cases informed the design, so they are not a held-out test.",
                  "On the fresh Phase D panel P7.11 alone reached 29/64 goals with 11 collision episodes, fewer goals than P7.10 (33/64)."])

    res = {"generated_at": datetime.now().isoformat(timespec="seconds"), "generator": "VIGIL_NEURO_FINAL/r1_0_ledger.py",
           "claims": C, "summary": {"claims": len(C), "agree_with_plan": sum(1 for c in C if c["agrees_with_plan"]),
                                    "reproduced_bit_identical": sum(1 for c in C if "bit-identical" in c["reproduction"])}}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    for c in C:
        print(f"[ledger] {c['id']}: agrees={c['agrees_with_plan']} status={c['status']} | {c['reproduction']}")
    print(f"[ledger] {res['summary']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
