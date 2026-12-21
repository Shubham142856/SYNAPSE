# R1.1 Failure taxonomy

**Classification scale:**
- reproduced and causally attributed
- partially attributed
- non-identifiable
- not reproduced
- insufficient evidence

Each row points to an entry in `CAUSAL_EVIDENCE_LEDGER.json`. Numbers come from `runs/r1-1-diagnosis-v1/analysis.json`.

**Outcome codes** used in `EPISODE_COMPARISON_MATRIX.csv`:

| Code | Meaning |
|---|---|
| G | collision-free goal |
| C | body collision |
| S | permanent stall |
| A | abstention |
| T | timeout or other non-completion |

## F1 Perception failures

| Instance | Evidence | Classification | Ledger |
|---|---|---|---|
| Moving actor outside the 81° camera FOV at first contact | Phase D 84/90, Phase C 31/31, fresh warehouse P7.10 63/66 dynamic first contacts | partially attributed (observational, consistent across all controllers) | H3 |
| Static objects tracked as moving (false crossing alert) | 319/2,018 alert ticks, in `night_mode` (D) and `looming_post_64` (C). Fitted speed 0.115–0.19 m/s against a 0.11 m/s gate. Outcome cost: 1 episode | partially attributed (mechanism untested) | H1b |
| Velocity-estimate error on true actors | speed ratio median 0.99 (IQR 0.64–1.20); direction error median 24° (IQR 11–43°) | insufficient evidence for a causal role | H4 |

## F2 State-estimation failures

| Instance | Evidence | Classification | Ledger |
|---|---|---|---|
| Odometry position drift before first contact | `warehouse_forklift_cross` median 0.10 m (max 0.62 m); static rover_sim scenes ≤ 0.02 m | non-identifiable (no intervention) | H5 |
| Pose drift as the cause of false alerts | pose error at false-alert onset 0.9–13 mm | not reproduced | H1 |

## F3 Memory failures

| Instance | Evidence | Classification | Ledger |
|---|---|---|---|
| No object permanence for an actor that leaves the image (track TTL 1.0 s) | Coincides with the out-of-FOV contacts above. In the 883001 trace the track goes stale at tick 39 and contact occurs at tick 114 | partially attributed | H3 |
| Occupancy memory needed for reveal-driven decisions | E.3 seed 897102 substitution and the map-swap replication. Conditional on selected cases; E.3 carries a stale-RGB correction | partially attributed (historical, not re-run) | MEMORY_AND_UNCERTAINTY_AUDIT.md |

## F4 Predictive failures

| Instance | Evidence | Classification | Ledger |
|---|---|---|---|
| Constant-velocity extrapolation with a straight-ahead ego path; actor reversal not modelled | Code inspection of `p711_crossing.CrossingPlanner.crossing`; trace 883001 | insufficient evidence for a causal role | H4 |

## F5 Decision failures

| Instance | Evidence | Classification | Ledger |
|---|---|---|---|
| Brake timing relative to an actor with repeating motion decides the outcome (P7.11) | Yoked delay reproduces P7.11 outcomes 112/112 (warehouse) and 68/68 (corridor). Alert ablation restores P7.10. 30-tick delay: −0.277 goals in warehouse, +0.206 in corridor | **reproduced and causally attributed** | H2 |
| Collision avoided by waiting, then no completion (corridor) | P7.11 0 collisions / 0 goals on the corridor panel (8/8 T) | reproduced and causally attributed (same mechanism) | H2 |
| Bilateral tactile stop never escapes (`occluded_hazard`) | every config ends at x = 0.33 m | insufficient evidence | H11 |
| Cautious manoeuvres exhaust the 64-tick budget (`looming_post_64`) | P7.10 mean x 0.78 m, no brakes | partially attributed | H10 |

## F6 Biological-computation failures

| Instance | Evidence | Classification | Ledger |
|---|---|---|---|
| Bio maneuver representation shows no closed-loop advantage over matched Conv | Phase D 6 gains / 2 losses, p = 0.29; Phase C 2 / 2 | not reproduced (no advantage) | H6 |
| E.7 motion use does not depend on connectome topology | rewired +0.309 vs intact +0.256; frozen gains Δ +0.003; conventional arms better calibrated | reproduced and causally attributed | H7 |
| RelayDN looming channel is redundant | removing looming changes intact accuracy 0.980 → 0.975 | partially attributed | H8 |

## F7 Epistemic and evaluation failures

| Instance | Evidence | Classification | Ledger |
|---|---|---|---|
| Pseudo-replicated scenes | D: 52 distinct initial states / 64 episodes; C: 38 / 56 | reproduced and causally attributed | H9 |
| Headline "P7.11 worse than P7.10" not statistically supported | fresh warehouse 16 gains / 23 losses, p = 0.34 | insufficient evidence | H2n |
| Nominal Bio-vs-P7.10 wins disappear under Holm correction | Holm p 0.17 / 0.39 | not reproduced | H6 |
| E.4-G1 generating source lost | see E4_RECOVERY_STATUS.md | partially attributed | H12 |

## Episodes in which every configuration fails

| Panel | Count | By scene | Modes (P7.10) |
|---|---:|---|---|
| D | 18/64 | corridor_pedestrian 8, occluded_hazard 6, looming_post_64 3, warehouse 1 | C 8, T 9, A 1 |
| C | 16/56 | looming_post_64 8, occluded_hazard 8 | T 16 |

## Missing instrumentation (recorded rather than estimated)
- **Occupancy map:** log-odds per tick not logged. Needed for an F3 analysis of static-obstacle memory.
- **Cond_C/D ProbabilisticDynamicTracker:** its 16-dimensional track features were not logged, so the tracker's uncertainty could not be evaluated.
- **Whiskers:** per-whisker contact state not logged. Tactile-stop analysis relies on reason strings only.
- **Track covariance:** none exists. The P7.11 track is a point estimate, and the margin grows only by 0.06·age.
- **Contact point:** the contact bearing uses the actor's body centre, not the actual contact point.
