# SYNAPSE-X requirements derived from R1.1

These are requirements, not a design, and nothing here is implemented.

Each requirement:
- names the failure it addresses (ledger id);
- states the smallest capability that could address it;
- names the experiment that would falsify it (see MINIMAL_FALSIFICATION_EXPERIMENTS.md).

Not added, because no R1.1 failure calls for them: larger networks, reinforcement learning, new sensor hardware, complex cognitive modules. Scope stays civilian disaster-response and humanitarian navigation, with no autonomous-deployment capability.

| ID | Requirement | Addresses | Minimal capability | Falsified if | Experiment |
|---|---|---|---|---|---|
| R1 | **Object permanence for dynamic actors.** A confirmed actor stays represented after it leaves the image, with uncertainty that grows over time | H3 (F1+F3): 115/121 dynamic contacts outside the FOV | world-frame actor state with a covariance propagated on a constant-velocity or reciprocating model; visibility-aware expiry; whisker evidence used as an update | out-of-FOV dynamic contacts on fresh moving-actor worlds do not fall vs P7.10 **and** vs a never-consulted sham memory | X1 |
| R2 | **Timing-aware go/wait decision.** Choose between proceeding and yielding by predicting when the actor will occupy the lane, not only whether it is in the swept path now | H2 (F5): brake timing alone decides P7.11 outcomes | evaluate each candidate manoeuvre (go now / wait k ticks) against predicted lane occupancy over the full crossing time | its goals do not exceed the **best fixed delay chosen in hindsight** (the oracle envelope from the R1.1 dose arms) on fresh seeds, or its yoked-delay replay matches it as closely as P7.11's did (outcome depends only on brake schedule) | X2 |
| R3 | **Reversal-capable motion prediction** | H4 (F4): constant-velocity extrapolation; median direction error 24° | fit a periodic/reversal model when the track history supports it, otherwise constant velocity; report the predictive residual | prediction error at 0.5–1.5 s horizons does not fall on the reciprocating forklift, or the fall does not change decisions (no change in outcomes under X2) | X3 |
| R4 | **Static-object rejection in the crossing guard** | H1b (F1): false alerts at 0.115–0.19 m/s | correct the ground-contact range bias, or require motion consistent with ego-motion compensation, before accepting a track | false alerts on static worlds do not fall, or true-actor alert recall drops | X5 |
| R5 | **Calibrated, logged uncertainty** for every safety decision | F7 / memory audit: no calibrated closed-loop risk output; tracker outputs unlogged | each brake or yield decision emits a probability and its inputs; reliability is measured per episode | the emitted probability is no better calibrated (Brier, ECE) than a constant base rate on fresh worlds | X8 |
| R6 | **Pose-error awareness** | H5 (F2): non-identifiable drift up to 0.62 m | propagate pose covariance into the crossing margin and the occupancy updates | the oracle-pose diagnostic shows drift has no outcome effect (then R6 is dropped) | X4 |
| R7 | **Biological modules must earn their place** | H6, H7, H8 (F6): no closed-loop Bio advantage; motion use comes from the adapters; looming redundant; Bio arms least calibrated | any connectome-derived component (including a mushroom-body associative memory) ships only with a rewired control, a random projection of equal width, and a parameter-matched MLP/RNN control | it fails to beat all three on preregistered fresh-world closed-loop metrics | X6 |
| R8 | **Evaluation integrity** | H9, H10, H11, H2n (F7) | seed-sensitive worlds; a horizon-adequacy check per scene; reachability or abstention ground truth per scene; power analysis so that a ±0.10 goal-rate change can be detected; a fresh sealed confirmation panel for any SYNAPSE-X claim | the panel audit (X7) still finds seed-invariant worlds or horizon-limited scenes counted as safety outcomes | X7 |

## On mushroom-body memory specifically
- R1.1 found **no failure that specifically needs a mushroom-body-style associative memory.**
- The memory failure that was found (R1) concerns object permanence over seconds within one episode.
- A mushroom-body module could be one candidate implementation of R1 or R3, for example associating actor periodicity across encounters.
- It may be proposed only under R7's controls, and only after X1/X3 show that the capability itself matters.

## Order
1. Do **R8** first. Without it, no later result can be confirmed.
2. Then **R1** and **R2**. They address the two dominant, attributed failures.
3. **R3–R6** depend on what X1–X5 show.
4. **R7** applies to every candidate.
