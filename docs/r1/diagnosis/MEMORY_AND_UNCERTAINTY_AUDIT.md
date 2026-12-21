# R1.1 Memory and uncertainty audit

**Scope:**
- What the deployed controllers remember;
- how long they remember it;
- what uncertainty they carry;
- whether these limits match observed failures.

**Sources:**
- R1.1 instrumented panels;
- archived E.2 and E.3 reports and the map-swap replication;
- `runs/compass-benchmark/summary.json`;
- E.7 calibration.

## 1. Memory stores in the deployed stack

| Store | Holds | Lifetime | Uncertainty carried | Evidence it matters |
|---|---|---|---|---|
| `SensorLocalOccupancyMap.log_odds` | static occupancy in the odometry frame | episode | log-odds per cell; `heading_unc_rad` for pose | E.3 seed 897102 state substitution (see below); occupancy-map swap on 4 selected action-divergent cases |
| P7.11 crossing track | one actor: position, velocity, width | **1.0 s** after the last confirmed fit; history window 0.65 s | none (point estimate; margin inflated by 0.06·age) | track expiry precedes the out-of-FOV contacts (H3) |
| Odometry pose | x, y, yaw | episode | `heading_unc_rad` only | pre-contact drift median 0.10 m in warehouse (H5, non-identifiable) |
| Compass ring (connectome) vs GRU | heading | continuous | none exported | see section 3 |
| Cond_C/D ProbabilisticDynamicTracker | 16-dimensional track features fed to the maneuver network | 24-tick input window | a probabilistic tracker, but its outputs were **not instrumented** | not assessable (missing instrumentation) |

## 2. Object permanence for dynamic actors (F3)
**What the instrumented replay shows:**
- In loss episode 883001 the forklift leaves the image at tick 39.
- The track is unconfirmed after that, and the alert pathway is inactive from about tick 54.
- Contact comes at tick 114, from a bearing of −128°.

**Across both panels:**
- 115 of 121 dynamic-actor first contacts are outside the FOV.
- Nothing in the controller represents "an actor I saw is somewhere behind or beside me". Neither does any other controller in the panels.

**Classification:** partially attributed (observational).

**Required test:** X1, a sensor-only retained-actor memory with growing uncertainty. It is to be compared against a sham memory with the same compute that is never consulted.

## 3. Heading memory under conflict (compass benchmark, archived, verified from file in R1.0)

| Condition | Connectome ring | GRU | Odometry |
|---|---:|---:|---:|
| Cue conflict (mean abs error, °) | 5.78 | 22.06 | 4.07 |
| Blackout | 16.27 | 14.31 | — |
| After reacquisition | 4.50 | 2.83 | — |

- No integrator beats plain odometry under cue conflict.
- The ring resists conflict better than the GRU. The GRU does better during blackout and after reacquisition.

This is a trade-off, not an advantage. None of the panel failures traced in R1.1 involves heading memory.

## 4. Occupancy memory (historical; not re-run in R1.1)
**E.3 seed 897102.**
- Substituting the actual occupancy map during ticks 12–19 was sufficient to restore the goal.
- Substituting the bio embeddings, the maneuver decoder or the recovery head was not.

**Caveats:**
- E.3 carries a correction banner: ordinary-run scores used stale RGB after first reveal. The replacement scores are in `runs/e4-g0-corrected/`.
- E.2's earlier claim of "causally verified decision flips" was withdrawn by its authors.

**Map-swap replication:** 4 cases, all selected for having an action divergence.
- This is a conditional mechanism test. It doesn't isolate individual cells.
- Two of the cases come from the same seed, so they are dependent.

**Classification:** partially attributed.

## 5. Calibration (offline, E.7)
**4-second collision-risk Brier skill:**

| Arm | Brier skill |
|---|---:|
| RelayDN | 0.651 |
| Rewired | 0.743 |
| MLP64 | 0.750 |
| Dense RNN | 0.786 |

The connectome arms are the **least** calibrated of the trained models.

**Closed loop:** no deployed controller emits a calibrated probability of collision, so closed-loop calibration can't be measured. Recorded as missing.

## 6. Gaps (recorded rather than estimated)
1. **Crossing track:** no covariance and no visibility-aware time-to-live.
2. **Dynamic actors:** no memory that survives occlusion or leaving the FOV.
3. **ProbabilisticDynamicTracker outputs:** not logged in any panel.
4. **Occupancy log-odds:** not logged per tick in R1.1, so static-memory failures in the panels were not traced.
5. **Collision-risk probability:** no closed-loop output, so the uncertainty signals cannot be checked against outcomes.
