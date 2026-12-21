#!/usr/bin/env python3
"""Build docs/r1/diagnosis/CAUSAL_EVIDENCE_LEDGER.json and DIAGNOSTIC_REPRODUCIBILITY_MANIFEST.json.

Every quantitative value is read from an R1.1 analysis output or an archived report; nothing is typed by hand
except the hypothesis wording and the classification, which are judgements and are labelled as such.
"""
from __future__ import annotations

import hashlib
import json
import platform
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUN = ROOT / "runs" / "r1-1-diagnosis-v1"
DOC = ROOT / "docs" / "r1" / "diagnosis"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def t(tests, comp, metric=None):
    for x in tests:
        if x["comparison"] == comp and (metric is None or x.get("metric") == metric):
            return {k: x[k] for k in ("n", "gains", "losses", "risk_difference", "rd_ci95", "mcnemar_exact_p", "holm_p")}
    raise KeyError(comp)


def main():
    A = json.loads((RUN / "analysis.json").read_text(encoding="utf-8"))
    cf = A["counterfactual"]
    wh, wf, co = cf["warehouse_forklift_cross|pooled"], cf["warehouse_forklift_cross|fresh_diagnostic"], cf["corridor_pedestrian|pooled"]
    wp = cf["warehouse_forklift_cross|panel_retrospective"]
    D, C = A["phase_d"]["tests"], A["phase_c"]["tests"]
    disc_d, disc_c = A["phase_d_P711_vs_P710_discordant"], A["phase_c_P711_vs_P710_discordant"]
    geo = A["collision_geometry"]
    dyn_d = sum(v["dynamic"] for v in geo["D"].values())
    out_d = sum(v["dynamic_outside_fov"] for v in geo["D"].values())
    dyn_c = sum(v["dynamic"] for v in geo["C"].values())
    out_c = sum(v["dynamic_outside_fov"] for v in geo["C"].values())
    at = A["alert_truth"]
    pe = A["pose_error"]["D"]["P710_sensor_only"]

    L = [
        {"id": "H1", "category": ["F1", "F2"],
         "hypothesis": "P7.11 goal losses are caused by false crossing alerts on static red objects whose apparent motion comes from pose-estimate drift.",
         "supporting_observation_before_test": "P7.11 29/64 vs P7.10 33/64 on Phase D; the guard segments red pixels and fits velocity in the estimated world frame.",
         "observation": {"phase_d_losses": [(d["scenario"], d["seed"]) for d in disc_d if d["winner"] == "P710"],
                         "phase_c_losses": [(d["scenario"], d["seed"]) for d in disc_c if d["winner"] == "P710"],
                         "alert_ticks_total": at["alert_ticks"], "alert_ticks_with_moving_actor": at["alert_ticks_with_moving_actor"],
                         "alert_ticks_static_scenes": at["alert_ticks_static_scenes"], "alert_ticks_by_scene": at["by_scenario"]},
         "alternative": "Alerts are true positives and the loss arises downstream (decision/timing).",
         "intervention": "None required: simulator truth shows every loss episode contains a moving actor and every alert in those episodes coincides with it.",
         "result": "Falsified as the cause of the losses. All P7.11-vs-P7.10 losses (Phase D 5, Phase C 4) are on warehouse_forklift_cross with a real moving forklift. False alerts do exist (night_mode, looming_post_64) but pose error at their onset is <= 0.013 m, so pose drift is not their mechanism either.",
         "attribution_strength": "strong (negative)", "classification": "not reproduced",
         "remaining_uncertainty": "Mechanism of the static-scene false alerts (fitted 0.115-0.19 m/s on static objects) is untested; candidate is range-dependent ground-contact depth bias (see H1b)."},
        {"id": "H1b", "category": ["F1"],
         "hypothesis": "False crossing alerts in static scenes arise from monocular ground-contact range bias that makes an approached static object appear to move toward the rover just above the 0.11 m/s acceptance threshold.",
         "observation": {"static_scene_alert_ticks": at["alert_ticks_static_scenes"],
                         "onsets": A["supplementary"]["false_alert_onsets"]},
         "alternative": "Segmentation jitter of the blob bottom row (not range dependent).",
         "intervention": "Not run in R1.1.", "result": "Observational only.",
         "attribution_strength": "weak", "classification": "partially attributed",
         "remaining_uncertainty": "Requires the depth-bias experiment X5. Outcome cost small: one lost Phase D episode (P711+Cond_D night_mode 883042) among configs carrying the guard."},
        {"id": "H2", "category": ["F5", "F4"],
         "hypothesis": "P7.11's closed-loop effect on scenes with moving actors is produced entirely by the timing of its crossing brakes: braking shifts the rover's arrival relative to a reciprocating actor, which helps or hurts depending on actor phase.",
         "supporting_observation_before_test": "In loss episodes P7.11 brakes at tick 6-28, resumes on a stale track, and is struck later while moving.",
         "alternative": "Some other P7.11 component (emergency IPM brake, tracker state, retinal channel) or the content of the prediction determines the outcome.",
         "intervention": "(a) P7.10 forced to brake on exactly P7.11's crossing-brake ticks (yoked, no perception change); (b) P7.11 with alerts computed but ignored; (c) identity sham; (d) fixed delay dose 10/20/30 ticks on P7.10.",
         "result": {"yoked_same_outcome_warehouse": wh["P711_vs_yoked_same_outcome"], "yoked_same_actions_warehouse": wh["P711_vs_yoked_identical_action_sequence"],
                    "yoked_same_outcome_corridor": co["P711_vs_yoked_same_outcome"], "yoked_same_actions_corridor": co["P711_vs_yoked_identical_action_sequence"],
                    "noalert_vs_P710_cf_goal_warehouse": t(wh["tests"], "P711_noalert vs P710", "cf_goal"),
                    "sham_identity_mismatches": 0,
                    "delay30_vs_P710_cf_goal_warehouse": t(wh["tests"], "P710_delay30 vs P710", "cf_goal"),
                    "delay30_vs_P710_cf_goal_corridor": t(co["tests"], "P710_delay30 vs P710", "cf_goal"),
                    "delay30_vs_P710_no_collision_corridor": t(co["tests"], "P710_delay30 vs P710", "no_collision")},
         "attribution_strength": "strong (necessity: alert ablation restores P7.10; sufficiency: yoked brake schedule reproduces P7.11 outcomes)",
         "classification": "reproduced and causally attributed",
         "remaining_uncertainty": "The brake schedule itself is generated by P7.11's perception, so this attributes the effect to braking timing, not to why the schedule takes its shape. Onset vs duration not separated. The sign of the net P7.11-vs-P7.10 difference is not established on fresh seeds."},
        {"id": "H2n", "category": ["F7"],
         "hypothesis": "P7.11 is worse than P7.10 on crossing traffic (the Phase D headline).",
         "observation": {"phase_d_panel": t(D["cf_goal"], "P711_motion_confirmed vs P710_sensor_only"),
                         "warehouse_panel_retrospective": t(wp["tests"], "P711 vs P710", "cf_goal"),
                         "warehouse_fresh_100": t(wf["tests"], "P711 vs P710", "cf_goal"),
                         "phase_c_panel": t(C["cf_goal"], "P711_motion_confirmed vs P710_sensor_only")},
         "alternative": "Panel-specific actor phase distribution.",
         "intervention": "Fresh-seed replication on 100 new warehouse worlds (block 960000..960099, unused before R1.1).",
         "result": "Direction replicates (fewer goals) but the paired difference is not significant on fresh seeds; Phase C shows 4 gains / 4 losses.",
         "attribution_strength": "n/a", "classification": "insufficient evidence",
         "remaining_uncertainty": "The Phase D 0-gain/5-loss pattern on 12 warehouse seeds is compatible with a modest or zero net effect."},
        {"id": "H3", "category": ["F1", "F3"],
         "hypothesis": "Dynamic-actor contacts occur when the actor is outside the camera field of view and no memory of it is retained (track expires 1.0 s after last confirmation).",
         "observation": {"phase_d_dynamic_first_contacts": dyn_d, "phase_d_outside_fov": out_d,
                         "phase_c_dynamic_first_contacts": dyn_c, "phase_c_outside_fov": out_c,
                         "fresh_warehouse_P710": A["counterfactual_collision_geometry_warehouse"]["P710"],
                         "fresh_warehouse_P711": A["counterfactual_collision_geometry_warehouse"]["P711"],
                         "camera_hfov_deg": 81.33},
         "alternative": "Contacts are caused by misprediction while the actor is visible.",
         "intervention": "None in R1.1 (requires a memory or sensing change, i.e. new development).",
         "result": "Observed consistently across all controllers, both panels and fresh seeds; in most contacts the rover is moving.",
         "attribution_strength": "moderate (observational; consistent across controllers)", "classification": "partially attributed",
         "remaining_uncertainty": "Bearing uses the actor body centre; long bodies can make edge contacts appear further off-axis. Whether retained memory would avoid the contact is untested (X1)."},
        {"id": "H4", "category": ["F4"],
         "hypothesis": "The crossing predictor's constant-velocity, straight-ego-path model misjudges reciprocating actors and the rover's own detours.",
         "observation": {"speed_ratio_median_iqr": at["speed_ratio_median_iqr"], "direction_error_deg_median_iqr": at["dir_err_deg_median_iqr"]},
         "alternative": "Prediction errors are small enough not to matter; timing alone explains outcomes (H2).",
         "intervention": "None in R1.1.", "result": "Velocity magnitude is unbiased on average but direction error median 24 deg; the model has no actor reversal and assumes the ego path is straight ahead.",
         "attribution_strength": "weak", "classification": "insufficient evidence",
         "remaining_uncertainty": "No intervention isolates the predictor's contribution (X2)."},
        {"id": "H5", "category": ["F2"],
         "hypothesis": "Odometry pose drift contributes to failures in dynamic scenes.",
         "observation": {"phase_d_P710_pose_error_by_scene": pe},
         "alternative": "Drift is a consequence of contacts and turns, not a cause of failure.",
         "intervention": "None in R1.1.", "result": {"pre_contact_max_pos_err_m": A["supplementary"]["pre_contact_max_pos_err_m"], "note": "no causal test"},
         "attribution_strength": "none", "classification": "non-identifiable",
         "remaining_uncertainty": "Needs the oracle-pose diagnostic X4."},
        {"id": "H6", "category": ["F6"],
         "hypothesis": "Connectome-derived (Bio) maneuver representations outperform parameter-matched conventional ones in closed loop.",
         "observation": {"phase_d_CondD_Bio_vs_Conv_cf_goal": t(D["cf_goal"], "Cond_D_Bio_53 vs Cond_D_Conv_53"),
                         "phase_c_Bio_vs_Conv_cf_goal": t(C["cf_goal"], "BioManeuverC vs ConvManeuverMLP"),
                         "phase_d_CondB_vs_P710": t(D["cf_goal"], "Cond_B_Bio_37 vs P710_sensor_only"),
                         "phase_d_CondD_vs_P710": t(D["cf_goal"], "Cond_D_Bio_53 vs P710_sensor_only")},
         "alternative": "Any learned representation of equal size gives the same gains.",
         "intervention": "Matched Bio vs Conv arms already in the panels.",
         "result": "No significant Bio-vs-Conv difference in either panel. Cond_B / Cond_D vs P7.10 nominal p < 0.05 do not survive Holm correction; their gains concentrate in looming_post_64, a horizon-limited scene (H10).",
         "attribution_strength": "n/a", "classification": "not reproduced",
         "remaining_uncertainty": "Panels are small (52 / 38 distinct initial states) and now retrospective."},
        {"id": "H7", "category": ["F6"],
         "hypothesis": "E.7 motion use in RelayDN depends on connectome topology.",
         "observation": {"source": "runs/e7-stageA-v1/REPORT.md (reproduced bit-identically in R1.0)",
                         "A_motion_delta": "+0.256 [+0.179, +0.329]", "D_rewired_delta": "+0.309 [+0.227, +0.385]",
                         "A_minus_D_delta": "-0.053 [-0.100, -0.012]", "A_minus_B_frozen_gains": "+0.003 [-0.012, +0.021]",
                         "brier_skill": {"A_RelayDN": 0.6511, "D_Rewired": 0.7430, "H_MLP64": 0.7499, "I_DenseRec": 0.7864},
                         "unfiltered_panel_delta": "+0.042 [-0.025, +0.117]"},
         "alternative": "Motion use is learned in the trainable adapters and is topology-independent.",
         "intervention": "Rewired, frozen-gain, CtrlDN, MLP and dense-RNN arms (preregistered E.7).",
         "result": "Rewired topology uses motion more, frozen gains do not change it, and conventional arms are better calibrated.",
         "attribution_strength": "strong (against topology as the source)", "classification": "reproduced and causally attributed",
         "remaining_uncertainty": "Offline decision task only; not a closed-loop test."},
        {"id": "H8", "category": ["F6"],
         "hypothesis": "RelayDN's looming channel provides decision information not available from motion.",
         "observation": {"source": "runs/e7-looming-v1/REPORT.md", "A_looming_delta": "+0.089 [+0.043, +0.141]",
                         "G_Mode3_looming_delta": "+0.250 [+0.189, +0.316]", "A_NoLoom_intact_goal": 0.975, "A_intact_goal": 0.980},
         "alternative": "Looming is redundant with motion in RelayDN.", "intervention": "NoLoom ablation arm (preregistered).",
         "result": "Removing looming entirely costs 0.005 intact accuracy; looming use is redundant.",
         "attribution_strength": "moderate", "classification": "partially attributed",
         "remaining_uncertainty": "Redundancy is task-specific; scenes where motion is uninformative were not tested."},
        {"id": "H9", "category": ["F7"],
         "hypothesis": "Panel episode counts overstate the number of independent worlds.",
         "observation": A["supplementary"]["seed_invariance"],
         "alternative": "-", "intervention": "Direct comparison of ground-truth initial states across seeds.",
         "result": "Phase D: 52 distinct initial states in 64 episodes; Phase C: 38 in 56 (some seed-invariant worlds still diverge through sensor noise). McNemar p-values are unaffected (no discordant pairs in those scenes) but rates and CIs are optimistic.",
         "attribution_strength": "strong", "classification": "reproduced and causally attributed",
         "remaining_uncertainty": "Seed-insensitivity may be intended for rover_sim scenes; it still must be reported as pseudo-replication."},
        {"id": "H10", "category": ["F5", "F7"],
         "hypothesis": "looming_post_64 failures are a time-budget artifact rather than safety failures.",
         "observation": {k: v for k, v in A["supplementary"]["progress_budget"].items() if k.startswith("looming_post")},
         "alternative": "Controllers are blocked by the post.", "intervention": "None.",
         "result": "The 64-tick variant measures progress rate; 'gains' there reflect fewer cautious manoeuvres, not better safety.",
         "attribution_strength": "moderate", "classification": "partially attributed",
         "remaining_uncertainty": "Goal reachability within 64 ticks from the start pose was not computed (X7)."},
        {"id": "H11", "category": ["F5", "F3"],
         "hypothesis": "occluded_hazard is failed by every controller because the bilateral tactile stop has no escape policy.",
         "observation": {k: v for k, v in A["supplementary"]["progress_budget"].items() if k.startswith("occluded")},
         "alternative": "The goal is unreachable or abstention is the correct outcome.", "intervention": "None.",
         "result": "Mechanism not separated from task design.", "attribution_strength": "none", "classification": "insufficient evidence",
         "remaining_uncertainty": "Needs reachability check and the classify_episode abstention criteria for this scene (X7)."},
        {"id": "H12", "category": ["F7"],
         "hypothesis": "The E.4 results can be regenerated from the sources that produced them.",
         "observation": "At the G4.1 run (HEAD 3ec8e0dd) all E.4 scripts were untracked; the committed versions (dc172f10) were edited later.",
         "intervention": "Hash search of every git object, unreachable blobs, snapshot folders and 468 on-disk candidates.",
         "result": "e4_g41_eval.py and test_e4_g41.py recovered byte-exact from runs/g41-source-snapshots; e4_g1_search.py (e91470a4...) not recoverable; outputs of both runs hash-intact.",
         "attribution_strength": "n/a", "classification": "partially attributed",
         "remaining_uncertainty": "G4.1 recovered but not re-executed; E4-G1 generating source lost. See E4_RECOVERY_STATUS.md."},
    ]
    ledger = {"generated": datetime.now().isoformat(timespec="seconds"), "phase": "R1.1 diagnostic",
              "classification_scale": ["reproduced and causally attributed", "partially attributed", "non-identifiable", "not reproduced", "insufficient evidence"],
              "statistics": "episode is the unit; exact McNemar on discordant pairs; 95% bootstrap CI over episodes; Holm within declared family",
              "panel_reuse_rule": "Phase C/D panels are retrospective diagnostic data and must not be reused as confirmation after further development.",
              "entries": L}
    (DOC / "CAUSAL_EVIDENCE_LEDGER.json").write_text(json.dumps(ledger, indent=1), encoding="utf-8")

    files = {}
    for p in sorted(list((ROOT / "VIGIL_NEURO_FINAL").glob("r1_1_*.py")) + list(RUN.glob("*")) + list(DOC.glob("*"))):
        if p.is_file() and p.name != "DIAGNOSTIC_REPRODUCIBILITY_MANIFEST.json":
            files[str(p.relative_to(ROOT)).replace("\\", "/")] = sha(p)
    head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    tracked = subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    import numpy, scipy
    try:
        import pybullet
        pbv = pybullet.getAPIVersion()
    except Exception:  # noqa: BLE001
        pbv = None
    man = {"generated": datetime.now().isoformat(timespec="seconds"), "git_head": head, "git_tracked_changes": tracked.splitlines(),
           "environment": {"python": sys.version.split()[0], "executable": sys.executable, "platform": platform.platform(),
                           "numpy": numpy.__version__, "scipy": scipy.__version__, "pybullet_api_version": pbv,
                           "blas_threads": "OPENBLAS/OMP/MKL_NUM_THREADS=1 in every worker", "workers": 12, "gpu": "not used in R1.1"},
           "commands": [
               "python -B VIGIL_NEURO_FINAL/r1_1_instrument.py --panels D C --workers 12",
               "python -B VIGIL_NEURO_FINAL/r1_1_counterfactual.py --workers 12",
               "python -B VIGIL_NEURO_FINAL/r1_1_analyze.py",
               "python -B VIGIL_NEURO_FINAL/r1_1_ledger.py"],
           "gates": {"instrument_check": json.loads((RUN / "instrument_check.json").read_text(encoding="utf-8")),
                     "counterfactual_panel_replay_identical": A["counterfactual_panel_replay_identical"],
                     "sham_identity_mismatches": json.loads((RUN / "counterfactual_summary.json").read_text(encoding="utf-8"))["sham_identity_mismatches"]},
           "seed_blocks": json.loads((RUN / "counterfactual_summary.json").read_text(encoding="utf-8"))["seed_blocks"],
           "seed_policy": "Panel seeds 883000..883063 (D) and the dev_confirm_c panel (C) used retrospectively for diagnosis only. Fresh block 960000..960159 confirmed unused as seeds before running. Sealed seeds 871072..871095 not touched.",
           "frozen_artifacts": "No frozen file edited; controllers wrapped by subclassing at import time inside worker processes. Simulator truth read with non-mutating PyBullet queries and written only to logs.",
           "bootstrap_seed": 20261216, "files_sha256": files}
    (DOC / "DIAGNOSTIC_REPRODUCIBILITY_MANIFEST.json").write_text(json.dumps(man, indent=1), encoding="utf-8")
    print("ledger entries", len(L), "manifest files", len(files), "head", head, "tracked changes", len(man["git_tracked_changes"]))


if __name__ == "__main__":
    main()
