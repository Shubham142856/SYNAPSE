# R1.1 Root-cause analysis

Status: diagnostic only. Nothing here repairs a failure. The Phase C and Phase D panels are used **retrospectively**, so they must not serve as confirmation panels after any further development.

## 1. What was run

| Step | Script | Output | Gate |
|---|---|---|---|
| Instrumented replay of Phase D (576 episodes, 9 configs) and Phase C (336 episodes, 6 configs) | `VIGIL_NEURO_FINAL/r1_1_instrument.py` | `runs/r1-1-diagnosis-v1/phase_{d,c}_episodes.jsonl.gz` | Re-aggregated results equal the archived summaries in every scenario/config cell (`instrument_check.json`: `matches_archived_summary: true` for both panels) |
| Counterfactual interventions (1,440 episodes) | `VIGIL_NEURO_FINAL/r1_1_counterfactual.py` | `counterfactual_episodes.jsonl.gz`, `counterfactual_summary.json` | Panel P7.10/P7.11 replays identical to the instrumented panel (40/40). The identity sham equals P7.10 in every episode (0 mismatches) |
| Offline analysis | `VIGIL_NEURO_FINAL/r1_1_analyze.py` | `analysis.json`, `EPISODE_COMPARISON_MATRIX.csv` | — |
| Ledger and manifest | `VIGIL_NEURO_FINAL/r1_1_ledger.py` | `CAUSAL_EVIDENCE_LEDGER.json`, `DIAGNOSTIC_REPRODUCIBILITY_MANIFEST.json` | — |

**Instrumentation.**
- The controller classes are subclassed inside worker processes. No frozen file was edited.
- Each tick logs only what the controller itself believes: the action, the reason, the estimated pose and speed, and P7.11's crossing-guard state (alert, visibility, confirmation, track position and velocity, margin).
- Simulator truth is read separately with non-mutating PyBullet queries: true pose, dynamic-actor positions, and closest distances. It is written to the log only and is never passed to a controller.

**Statistics.**
- The episode is the unit of analysis. Ticks are never treated as independent samples.
- Paired outcomes use the exact McNemar test.
- Risk differences carry 95% bootstrap CIs over episodes.
- p-values are Holm-adjusted within each comparison family.

## 2. The question R1.0 left open

R1.0 reproduced the Phase D result exactly: P7.11 reached 29/64 collision-free goals against P7.10's 33/64, with 1 gain and 5 losses. The working hypothesis going into R1.1 had two parts:
- **H1:** static red objects are mis-tracked as moving because the pose estimate drifts.
- That would produce false crossing brakes.

## 3. Findings

### 3.1 H1 is falsified as the cause of the losses
- **All losses involve a real moving forklift.** All 5 Phase D and all 4 Phase C P7.11-vs-P7.10 losses are on `warehouse_forklift_cross`. In every loss episode, every alert tick coincides with the moving forklift.
- **Static-scene false alerts exist, but drift does not cause them.** They occur in `night_mode` (D) and `looming_post_64` (C): 319 of 2,018 alert ticks across the three guard-carrying configs. At their onset:
  - pose error is 0.9–13 mm;
  - the fitted velocity of the static object is 0.115–0.19 m/s, just above the 0.11 m/s acceptance threshold.
- **Cost of the false alerts:** one Phase D episode (P711+Cond_D, `night_mode` 883042).
- **Likely mechanism (not tested):** a range-dependent ground-contact depth bias. See H1b and X5.

### 3.2 The P7.11 losses come from the timing of correct brakes (H2, causally attributed)
Typical loss episode (Phase D seed 883001):
1. The forklift travels back and forth along x ≈ 0.9 m at 0.42 m/s.
2. P7.11 confirms a track at tick 6 and brakes for about 25 ticks.
3. Its velocity estimate has the right direction but is low: 0.23–0.43 m/s.
4. The rover then detours and resumes on a stale track.
5. It reaches the lane about one forklift cycle later than P7.10.
6. The returning forklift strikes it at a bearing of −128°, outside the 81° camera FOV. The rover is moving at 0.35 m/s.
7. P7.10 never brakes and passes ahead of the forklift.

Interventions on 112 warehouse worlds (12 panel + 100 fresh) and 68 corridor worlds (8 panel + 60 fresh):

| Arm | What changes | Warehouse goals | Corridor goals / collisions |
|---|---|---:|---:|
| P7.10 | — | 43/112 | 0/68, 60 collisions |
| P7.11 | — | 31/112 | 3/68, 1 collision |
| **P7.10 yoked** | P7.10 forced to brake on exactly P7.11's crossing-brake ticks; no perception change | **31/112** | **3/68, 1 collision** |
| P7.11, alert ignored | Tracker runs, alert never acted on | 42/112 | 0/68, 60 collisions |
| P7.10 + 30-tick delay | Pure delay from tick 6 | 12/112 | 14/68, 1 collision |
| Identity sham | Delay wrapper, empty window | equals P7.10 in 180/180 | equals P7.10 |

What the interventions show:
- **Sufficiency.** Same outcome as P7.11 in 112/112 warehouse and 68/68 corridor episodes. The action sequences are identical in 110/112 and 68/68.
- **Necessity.** Ignoring the alert returns P7.10 behaviour (1 gain, 2 losses vs P7.10).
- **Delay alone is enough.**
  - In warehouse, a 30-tick delay costs −0.277 goals [−0.375, −0.179] (Holm p < 0.001).
  - In corridor, the same delay *adds* +0.206 [+0.118, +0.309] goals and removes 59/60 collisions.

**Conclusion.** P7.11's closed-loop effect on scenes with moving actors comes entirely through *when it brakes*. Braking moves the rover's arrival time relative to an actor whose motion repeats. That helps in some actor phases (the corridor pedestrian) and hurts in others (the reciprocating forklift).

**What this does not show.** It doesn't explain why the brake schedule takes the shape it does. It doesn't separate the onset of braking from its duration.

### 3.3 "P7.11 is worse than P7.10" is not established (H2n)
| Data | Gains / losses (P7.11 vs P7.10) | Risk difference [95% CI] | Exact p |
|---|---|---|---|
| Phase D panel, 64 | 1 / 5 | −0.063 [−0.141, 0.000] | 0.22 (Holm 1.0) |
| Warehouse, 100 fresh worlds | 16 / 23 | −0.07 [−0.19, +0.05] | 0.34 |
| Phase C panel, 56 | 4 / 4 | 0.000 | 1.0 |

The direction replicates, but the size and sign of the net effect cannot be told apart from zero.

### 3.4 Dominant failure on moving-actor scenes: contacts from outside the field of view (H3)
- **Nearly all dynamic-actor first contacts happen outside the camera FOV:**
  - Phase D: 84 of 90;
  - Phase C: 31 of 31;
  - fresh warehouse, P7.10: 63 of 66.
- **The rover is usually moving at contact** (Phase D: 67 of 90).
- **The crossing guard can't help here, by design:**
  - its track expires 1.0 s after the last confirmation;
  - there is no memory of an actor that has left the image;
  - there is no rear or side sensing apart from the whiskers.

This is the main reason **every** controller fails on `corridor_pedestrian` and on half of `warehouse_forklift_cross`. It is a perception-coverage problem (F1) combined with an object-permanence problem (F3). Being observational, it is classified as *partially attributed*.

### 3.5 The panels themselves
- **Pseudo-replication (H9).**
  - `freeze_outage_clear`, `occluded_hazard` and `chicane_slalom` produce one initial world for every seed.
  - Phase D therefore has 52 distinct initial states in 64 episodes, and Phase C 38 in 56.
  - McNemar p-values are unaffected, because those scenes have no discordant pairs. Rates and CIs, however, are optimistic.
- **Time budget (H10).** `looming_post_64` is limited by its 64-tick horizon.
  - P7.10 ends at a mean x of 0.78 m with no brakes.
  - Cond_B gets further (0.89 m mean, 0.95 max) by making fewer cautious manoeuvres.
  - So "gains" in this scene measure how fast the rover progresses, not how safely it moves.
- **`occluded_hazard` (H11).** Every controller ends at x = 0.33 m under the bilateral tactile stop. Whether the goal is reachable, or abstention is the right outcome, was not determined.

### 3.6 Biological representations in closed loop (H6)
- **No significant Bio-vs-Conv difference in either panel:**
  - Phase D, Cond_D Bio vs Conv: 6 gains / 2 losses, p = 0.29;
  - Phase C: 2 / 2, p = 1.0.
- **Cond_B and Cond_D vs P7.10 don't survive Holm correction:**
  - nominal p = 0.016 and 0.039;
  - Holm p = 0.17 and 0.39;
  - most of their gains are in `looming_post_64`, the horizon-limited scene from 3.5.

See BIOLOGICAL_COMPUTATION_AUDIT.md.

## 4. Ranked root causes

1. **Moving actors outside the FOV, with no memory of them** (F1 + F3). This accounts for most dynamic collisions in every controller.
2. **Timing-blind braking decisions** (F5, with an F4 contribution). This is causally attributed: it is the entire mechanism of P7.11's effect, both good and bad.
3. **Weaknesses in the evaluation panels** (F7). These include pseudo-replication, a horizon-limited scene, a scene whose cause is unidentified, and confirmation panels small enough that ±5 episodes can't be resolved.
4. **Static false alerts in the crossing guard** (F1). They are real but cost almost nothing; partially attributed.
5. **Pose drift** (F2). It is measurable but non-identifiable as a cause.

## 5. What R1.1 does not claim
- No failure has been repaired.
- No new controller was trained or tuned.
- No result here should be read as evidence that a biological or connectome-derived component is better.
- The fresh 960000–960159 block was used for diagnosis. It is now consumed and is not a confirmation panel.
