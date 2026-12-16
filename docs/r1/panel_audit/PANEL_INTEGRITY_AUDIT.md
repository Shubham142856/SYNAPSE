# Step 4: Panel integrity audit (Phase C `dev_confirm_c`, Phase D `dev_confirm_d`)

Status: audit only.
- No controller was changed, trained or tuned.
- No result was re-scored as a replacement for the preregistered metric.
- Nothing was committed.

The confirmation panels were already retrospective after R1.1. This audit asks whether they **could** support confirmation claims in their current form.

**Scripts:**
- `VIGIL_NEURO_FINAL/r1_2_panel_audit.py`
- `VIGIL_NEURO_FINAL/r1_2_actor_check.py`
- `VIGIL_NEURO_FINAL/r1_2_summarize.py`

**Data:**
- `runs/r1-2-panel-audit-v1/`
- per-scene table: `PANEL_INTEGRITY_TABLE.csv`
- hashes and commands: `panel_audit_summary.json`

**Methods.**
- **P1 fingerprints.** Covers all 170 rows of `train_c`, `val_c`, `dev_confirm_c` and `dev_confirm_d`. Each fingerprint records:
  - the position and AABB of every static body;
  - actor trajectories while the rover brakes;
  - a hash of the first three RGB frames.
- **Actor check.** 13 seeds × 2 rover actions.
- **P2 feasibility search (ORACLE-DIAGNOSTIC).**
  - For each of the 120 confirmation worlds, a grid of 629–900 open-loop manoeuvres runs in the real simulator: wait → turn → forward → counter-turn → forward.
  - Success uses the panel's own rule: end-of-episode x ≥ `goal_x` and zero body contacts.
  - This is an existence proof of a solution, not a controller.
  - Run time: 2,555 s on 12 CPU workers. PyBullet runs on the CPU only.
- **P3 metric probe (ORACLE-PROGRESS).** Drive forward until true x ≥ `goal_x` + 3 cm, then brake.
- **P4–P6.**
  - Re-score the R1.1 instrumented episodes by whether each collision happened after the goal was reached.
  - Measure scene discriminativeness.
  - Power of the exact McNemar test, by Monte Carlo.

## 1. What the seed actually changes

| Backend | Scenes | What the seed changes | Layout and actors |
|---|---|---|---|
| `real_world` (RealWorldEnv) | warehouse_forklift_cross, corridor_pedestrian, lab_glass_wall, night_mode | terrain micro-bumps (1–4 mm std), colour tint, sensor noise | **fixed**: one layout per scene; actor schedule identical for every seed and for both rover actions (`audit_checks.json`: 1 schedule across 13 seeds × 2 actions) |
| `rover_sim` | looming_post / looming_post_64 | post x ~ U(0.60, 0.78) | 8 layouts per 8 seeds |
| `rover_sim` | freeze_outage_clear, occluded_hazard | sensor stream only | one layout |
| `p69` | chicane_slalom | chicane direction from seed parity | two layouts |

**Distinct layouts in the confirmation panels:**
- Phase C: 22 layouts in 56 episodes.
- Phase D: 24 layouts in 64 episodes.

Repeated episodes of one layout still differ in sensor noise. They are valid replicates of noise robustness. They are **not** independent worlds, so they cannot support claims of generalisation across worlds.

## 2. Train/confirm overlap

These confirmation layouts are identical to layouts in the Phase C training/validation splits (`train_c`, `val_c`), which `train_d` reuses:
- `warehouse_forklift_cross`: train 16, val 5, confirm C 12, confirm D 12. Same layout and same forklift schedule throughout.
- `occluded_hazard`: train 6, val 2, confirm C 8, confirm D 6.
- `lab_glass_wall`: train 4, confirm C 8, confirm D 6.
- `corridor_pedestrian`: train 6 and val 2 share the confirm D layout. Only the horizon differs (80 vs 96 ticks).
- `looming_post_64`: 1 of 8 layouts per panel coincides with a training layout to 1 mm.

**Consequence.** For every learned controller, results on these scenes are in-distribution in layout and actor timing. That covers Bio/Conv maneuver networks, ProtActionControl and Cond_A–D. The panels' "zero seed overlap" guarantee holds for seeds but not for worlds.

## 3. Feasibility and time budget (P2)

| Scene | Horizon | Oracle-feasible worlds | Horizon slack (min / median) | Fraction of manoeuvres that succeed (median) | Straight-forward succeeds |
|---|---:|---|---|---:|---|
| warehouse_forklift_cross | 120 | 24/24 | 0.63 / 0.66 | 0.50 | **22/24** |
| corridor_pedestrian | 96 | 8/8 | 0.45 / 0.54 | 0.33 | 0/8 |
| lab_glass_wall | 80 | 14/14 | 0.61 / 0.66 | 0.66–0.68 | **14/14** |
| night_mode | 96 | 8/8 | 0.62 / 0.63 | 0.68 | 2/8 |
| looming_post (80 ticks) | 80 | 16/16 | 0.26 / 0.26–0.29 | 0.44–0.48 | 0/16 |
| **looming_post_64** | 64 | 16/16 | **0.08 / 0.08–0.11** | **0.07–0.10** | 0/16 |
| **occluded_hazard** | 64 | 14/14 | **0.00 / 0.00** | **0.003** (2 of 629) | 0/14 |
| freeze_outage_clear | 64 | 10/10 | 0.42 / 0.42 | 0.52 | 0/10 |
| chicane_slalom | 96 | 10/10 | 0.47 / 0.47 | 0.39 | 0/10 |

Slack is the fraction of the horizon left after the fastest successful manoeuvre first reaches `goal_x`.

**`occluded_hazard`: reachable, with no margin at all.**
- The only successful manoeuvres turn left about 9 ticks, go forward 30, and counter-turn 3. They cross `goal_x` on the last tick.
- The universal timeout in R1.1 (H11) is therefore a **time-budget artifact**, not evidence of a safety or memory failure.
- This settles H11: the goal is reachable, but only with zero slack, so the scene is unfit as designed.

**`looming_post_64`: reachable but tight.**
- Slack is 8–11%, and only 7–10% of manoeuvres succeed.
- This confirms H10: the scene measures progress rate. Cond_B's gains there are speed, not safety.

**`warehouse_forklift_cross`: the forklift lane needs no avoidance.**
- Driving straight at full speed with no reaction succeeds in 22 of 24 worlds. The rover clears the lane before the forklift arrives.
- The scene rewards speed through the lane. Any controller that brakes risks arriving in phase with the forklift, which is exactly the R1.1 H2 mechanism.

**`lab_glass_wall` is solved by driving straight in every world** (14/14).

## 4. The success metric

**The rule.** `classify_episode` scores `x_end ≥ goal_x AND body_contact_events == 0`. Episodes never stop at the goal; they always run the full horizon, and `goal_x` is not given to any controller.

| Finding | Evidence |
|---|---|
| Every warehouse collision occurs after the rover had already passed `goal_x` | Phase D 51/51, Phase C 33/33 (true pose from R1.1 instrumentation) |
| Most corridor collisions are after the goal | 27/39 |
| `goal_x` for warehouse (0.60 m) lies before the forklift lane (x = 0.74–1.06 m) | scene spec and geometry |
| Stopping at the goal line does not avoid the forklift | stop-at-goal probe: 3/24 warehouse successes, 21 contacts |
| A stationary rover is struck in corridor | stop-at-goal probe: 0/8, 6 contacts |
| `chicane_slalom` has no entry in `SCENARIO_SPECS`; the default `goal_x` = 0.60 is used | `evaluation_metrics_v2.py` |
| `looming_post_64` is scored with the 80-tick `looming_post` spec (goal 0.85 m) at 64 ticks | `p712_phase_c_collect.py`, `p712_phase_d_belief.py` |
| `occluded_hazard` has `stop_valid: True`, but `stop_valid` is not used by the classifier | `evaluation_metrics_v2.py` |

**Interpretation.**
- In the crossing scenes, "failure" usually means being struck after the task was done, during the forced continuation to the horizon.
- The metric is a legitimate safety measure of being hit at any time. But it is not a measure of "reaching the goal", and it penalises controllers that keep moving after the line.

**Not done.** None of this was used to re-score results. A changed metric would have to be preregistered for a new panel.

## 5. Which scenes actually separate controllers

| Panel | Episodes where any two configs differ in outcome | Scenes with zero disagreement |
|---|---|---|
| Phase C (6 configs) | **11/56**, all `warehouse_forklift_cross` | chicane, freeze_outage, lab_glass, looming_post, looming_post_64, occluded_hazard |
| Phase D (9 configs) | 28/64 (warehouse 11, corridor 8, looming_post_64 5, lab_glass 2, looming_post 1, night 1) | chicane, freeze_outage, occluded_hazard |

Every Phase C between-controller conclusion rests on 11 noise replicates of one warehouse layout and one forklift schedule. That layout and schedule are also in the training split.

## 6. Statistical power (exact two-sided McNemar, Monte Carlo, 4,000 replicates)

| n (independent paired worlds) | Discordance 0.20, RD 0.10, α = 0.05 | Same, Holm worst case (α/11) | Discordance 0.10, RD 0.10, α = 0.05 |
|---:|---:|---:|---:|
| 64 | 0.33 | 0.09 | 0.63 |
| 100 | 0.54 | 0.22 | 0.95 |
| 200 | 0.89 | 0.60 | 1.00 |
| 300 | 0.98 | 0.86 | 1.00 |
| 400 | 0.99 | 0.95 | 1.00 |

- The R1.1 fresh-seed warehouse comparison of P7.11 vs P7.10 had 39% discordance (16 gains + 23 losses in 100 episodes). At that level power is lower still (the 0.35 rows in `audit.json`).
- With n = 64 episodes of 24 layouts, the panels could not resolve a 10-point paired difference.

## 7. Verdict per scene (fitness as a confirmation panel)

**Criteria (from X7).** A scene is unfit as a counted confirmation scene if any of these holds:
- its layouts are seed-invariant but counted as replicates;
- its horizon slack is below 20%;
- its reachability or scoring spec is undefined;
- its layout is in the training split.

| Scene | Verdict | Reason |
|---|---|---|
| warehouse_forklift_cross | **unfit** | one layout and actor schedule; in training split; straight driving solves 22/24; all collisions after the goal |
| corridor_pedestrian | **unfit** | one layout and actor schedule; in training/validation; 27/39 collisions after the goal |
| lab_glass_wall | **unfit** | one layout; in training; trivially solved by straight driving |
| night_mode | unfit as counted replicates; usable as one noise-robustness world | one layout |
| occluded_hazard | **unfit** | horizon slack 0; one layout; in training |
| looming_post_64 | **unfit** | horizon slack 0.08–0.11 |
| freeze_outage_clear | regression check only (one world) | one layout; no controller disagreement |
| chicane_slalom | unfit until specified | no `SCENARIO_SPECS` entry; 2 layouts; no disagreement |
| looming_post (80) | fit, weakly discriminative | 8 distinct layouts per 8 seeds; slack 0.26; 0–1 disagreeing episodes |

**Overall.** Neither `dev_confirm_c` nor `dev_confirm_d` can support a confirmation claim in its current form. This adds to their retrospective status after R1.1.

## 8. Requirements for a replacement panel (not built here)
1. **World generators that vary the seed meaningfully.**
   - Actor start phase, speed, direction and lane offset must vary for the forklift and pedestrian.
   - Layouts must vary for lab_glass, night and occluded.
   - The fingerprint check in `r1_2_panel_audit.py` P1 must show ≥ 95% distinct worlds.
2. **No world shared with training.** Check layout and actor schedule by fingerprint, not by seed.
3. **Horizon slack ≥ 0.20** for every world, from the P2 oracle search. Use `goal_x` and horizon values recorded per scene.
4. **A `SCENARIO_SPECS` entry for every scene,** including chicane and any variant label.
5. **A preregistered decision on post-goal behaviour.** Choose one:
   - terminate at the goal and score collisions up to then; or
   - keep full-horizon scoring, but report "struck after goal" separately.
6. **Discriminativeness pilot** on a development block: drop scenes where all reference controllers agree in more than 90% of worlds.
7. **Size.** About 200–300 independent worlds per primary comparison (section 6), with a fixed list of comparisons for Holm correction.
8. **Seed blocks** checked before use. Already used:
   - 960000–960159 (R1.1);
   - 961000+ (the `e5_paired_decision_pilot` seed base);
   - 871072–871095 (sealed).
9. **Faster feasibility checks.** Rendering is not needed for open-loop oracle checks. Turning it off should be validated for identical physics before it is used.
