# Proposed minimal falsification experiments

These are proposed, not run. Each experiment must be preregistered (hypothesis, arms, primary metric, decision rule, seed block) **before** it is run.

## Common protocol
- **Seed blocks:** new blocks, checked against the repository for prior use before registration.
  - Do not use 960000–960159 (consumed by R1.1 diagnosis).
  - Do not use 883000–883063 or the Phase C panel (retrospective).
  - Do not use 871072–871095 (sealed).
- **Separate development and confirmation blocks.** No tuning on the confirmation block.
- **Episode as the unit.**
  - Exact McNemar for paired binary outcomes.
  - Bootstrap 95% CI over episodes.
  - Holm correction within each experiment.
  - Seed-invariant scenes are collapsed to one world.
- **Sample size.** Detecting a paired 0.10 goal-rate change with about 20% discordance (as seen in R1.1 warehouse) needs roughly 200 worlds per scene. The R1.1 fresh block (100) was too small to resolve P7.11 vs P7.10.
- **Diagnostic oracle arms.** Arms that use simulator truth are labelled `ORACLE-DIAGNOSTIC`. They exist only in offline runs, are never deployable, and are never reported as controller performance.
- **Compute.** Deterministic CPU with 12 workers and BLAS threads set to 1; no GPU needed. R1.1 cost was about 0.15 s of wall time per episode with 12 workers.

| ID | Tests | Arms | Primary metric | Decision rule (falsification) | Size / cost |
|---|---|---|---|---|---|
| X1 | R1 object permanence (H3) | P7.10; P7.10 + retained-actor memory (sensor-only); P7.10 + sham memory (same compute, output discarded); ORACLE-DIAGNOSTIC: true actor position injected as a phantom obstacle while out of FOV (upper bound only) | out-of-FOV dynamic first contacts; collision-free goals | R1 falsified if memory vs sham shows no reduction in out-of-FOV contacts (Holm p ≥ 0.05) **or** the oracle upper bound itself shows no reduction (then memory cannot help, and the cause lies elsewhere) | 2 scenes × 200 worlds × 4 arms ≈ 1,600 episodes, ~5 min |
| X2 | R2 timing-aware yielding (H2) | P7.10; P7.11; candidate timing-aware policy; best fixed delay chosen on the dev block (k ∈ {0, 5, …, 40}); yoked-delay replay of the candidate | collision-free goals | R2 falsified if the candidate does not beat the dev-chosen fixed delay on the confirmation block, **or** its yoked replay reproduces it 100% (its gain is only a schedule) | 2 scenes × 200 × 5 arms ≈ 2,000 |
| X3 | R3 reversal prediction (H4) | constant-velocity vs reversal-capable predictor, run offline on logged tracks; then closed loop inside X2 | position error at 0.5 / 1.0 / 1.5 s against truth (offline only) | falsified if the error does not fall by ≥ 25% at 1.0 s on the reciprocating forklift, or if the closed-loop X2 outcome is unchanged | offline: reuse R1.1 logs + new dev block |
| X4 | R6 / H5 pose drift | P7.10; ORACLE-DIAGNOSTIC P7.10 with true pose replacing odometry; sham with odometry noise of matched magnitude but independent | goals, collisions | H5 stays non-identifiable / R6 dropped if oracle pose changes no outcome (0 discordant pairs or Holm p ≥ 0.05) | warehouse + corridor + lab_glass, 200 each ≈ 1,800 |
| X5 | R4 / H1b static false alerts | P7.11 on static scenes (night_mode, looming_post_64, looming_post); range-bias-corrected guard; ego-motion-consistency guard | false-alert ticks per episode on static worlds; alert recall on moving-actor worlds | H1b falsified if the fitted static-object velocity does not scale with approach speed and range (logged regression), or the correction does not reduce false alerts without losing ≥ 5% recall | 3 static + 2 dynamic scenes × 100 |
| X6 | R7 biological value (H6–H8) | candidate bio module; degree-preserving rewired; random projection of equal width; parameter-matched MLP/RNN; P7.10 | collision-free goals (closed loop), plus Brier skill offline | the bio claim is falsified unless it beats **all** three controls (Holm p < 0.05) on the confirmation block | dependent on module |
| X7 | R8 panel integrity (H9–H11) | no controller change: (a) seed-sensitivity audit of every scene builder; (b) shortest feasible path time vs horizon for each scene; (c) reachability / abstention ground truth for occluded_hazard | proportion of seed-invariant scenes; horizon slack; reachable yes/no | the panel is unfit for confirmation if any counted scene is seed-invariant, has horizon slack < 20%, or has undefined reachability | analysis only, plus short planning runs |
| X8 | R5 calibration | any controller emitting a brake/yield probability | Brier skill and ECE10 per episode-level decision | falsified if Brier skill ≤ 0 relative to the base rate on fresh worlds | piggybacks on X1/X2 |

## Stop rules
- R1.1 has delivered diagnostics only. It ends here.
- Running any of X1–X8 requires the user's authorization and a preregistration file.
- Any controller developed afterwards is evaluated on a fresh, sealed confirmation panel. It is never evaluated on the R1.1 or Phase C/D data.
