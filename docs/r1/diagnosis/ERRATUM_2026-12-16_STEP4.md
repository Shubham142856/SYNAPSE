# Erratum to R1.1, from the Step 4 panel integrity audit (2026-12-16)

The R1.1 files are left unchanged, because their hashes are recorded in `DIAGNOSTIC_REPRODUCIBILITY_MANIFEST.json`. This note corrects three statements in them.

Evidence:
- `runs/r1-2-panel-audit-v1/fingerprints.json`: geometry of every body in each world;
- `runs/r1-2-panel-audit-v1/audit_checks.json`: actor trajectories across 13 seeds × 2 rover actions;
- the source of `real_world_env.RealWorldEnv`, `p69_targeted_dataset.build_p69_world` and `blindspot_dataset.make_paired_world`.

## 1. Independent worlds (ledger H9)
R1.1 counted "distinct initial states" from the first three ticks of rover pose and distances. That measure is wrong in both directions:

**`chicane_slalom` has two layouts, not one.** `build_p69_world` sets the chicane direction from seed parity. R1.1 missed this because its fingerprint contained no static geometry.

**The real-world scenes have one layout and one actor schedule each.** This applies to `warehouse_forklift_cross`, `corridor_pedestrian`, `lab_glass_wall` and `night_mode`.
- The seed changes only terrain micro-bumps (1–4 mm standard deviation), colour tint and sensor noise.
- The forklift and pedestrian trajectories are identical for every seed and for both rover actions tested.

The correct count of distinct layouts per panel is in `docs/r1/panel_audit/PANEL_INTEGRITY_TABLE.csv`.

## 2. "Fresh worlds" in the R1.1 counterfactuals (H2, H2n, H3)
**What was actually tested.** The "100 fresh warehouse worlds" (960000–960099) and "60 fresh corridor worlds" (960100–960159) are 100 and 60 **noise realizations of one layout and one actor schedule**. They are not new worlds.

**H2 still stands.** Its yoked-delay finding is a within-episode causal test, so the correction leaves it intact. It holds for this one forklift schedule and this one pedestrian schedule.

**H2n's scope is narrower.** The comparison of P7.11 with P7.10 on fresh seeds generalises only across sensor and terrain noise, not across actor timing or layout.

**H3 is unchanged in substance.** Out-of-FOV contacts dominate, but this has only been shown for two actor schedules.

## 3. Train/confirm overlap (not recognised in R1.1)
The Phase C training and validation splits contain **the same layout and actor schedule** as both confirmation panels for:
- `warehouse_forklift_cross`;
- `occluded_hazard`;
- `lab_glass_wall`.

The corridor training layout matches the Phase D corridor layout as well. Its hash differs only because the horizon differs (80 vs 96 ticks).

Consequences for the learned controllers trained on `train_c`/`train_d`:
- Their results on these scenes are in-distribution with respect to layout and actor timing.
- This includes the Bio/Conv maneuver networks and Cond_A–D.
- These results are not evidence of generalisation.
