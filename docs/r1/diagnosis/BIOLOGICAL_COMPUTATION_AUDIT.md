# R1.1 Biological computation audit

**Question.** Does the connectome-derived structure do computation that a matched conventional model doesn't?

Having connectome data proves nothing by itself. Each claim below is measured against the controls already in the preregistered experiments.

**Sources:**
- `runs/e6-relaydn-transmission-v1/REPORT.md`
- `runs/e7-stageA-v1/REPORT.md`
- `runs/e7-looming-v1/REPORT.md`
- `runs/p712-phase-e1/PHASE_E1_REPORT.md`
- R1.1 `analysis.json` (closed loop)

E.6, E.7 Stage A and the E.7 looming test were reproduced bit-identically in R1.0 (`runs/r1-0-repro-v1/comparison.json`).

## 1. Adapter dominance (E.7 Stage A, offline decision task)

| Test | Result | Reading |
|---|---|---|
| A RelayDN: goal(intact) − goal(EMD mean-ablated) | +0.256 [+0.179, +0.329] | Motion is used |
| D RelayDN with rewired topology | +0.309 [+0.227, +0.385]; A − D = −0.053 [−0.100, −0.012] | The rewired graph uses motion *more* |
| B frozen connectome gains vs A | Δ +0.003 [−0.012, +0.021] | Training the connectome gains contributes nothing measurable. Motion use is learned in the trainable adapters (input bias, `w_z`, decoder) |
| C CtrlDN (control descending neurons) | +0.235 [+0.168, +0.303]; A − C = +0.021 [−0.015, +0.053] | The descending-neuron identity doesn't matter |
| F readout-placement variant | A − F = +0.015 [−0.018, +0.050] | Readout placement doesn't decide the result |
| Calibration (Brier skill) | A 0.651, D rewired 0.743, H MLP64 0.750, I dense RNN 0.786 | Conventional and rewired models are **better** calibrated |
| Unfiltered panel | +0.042 [−0.025, +0.117] | The effect needs the filtered (motion-decisive) histories |
| Time shuffle | +0.012 [−0.003, +0.029] | Little dependence on temporal order |
| Unnecessary waits (go would succeed) | A 0.616, MLP 0.528, Mode 3 0.384 | RelayDN is the most conservative |

**Verdict:** H7 is reproduced and causally attributed. Motion use is real, but topology-specific computation is not supported. The adapters and the training account for it.

## 2. Recurrence
- The dense parameter-matched RNN (I) matches RelayDN on intact accuracy: A − I = −0.003.
- It is better calibrated.
- The time-shuffle cost is small for every arm.

There is no evidence that RelayDN's recurrence gives it a temporal-integration advantage on this task. **Classification: not reproduced.**

## 3. Motion/looming redundancy (E.7 looming test)

| Arm | Looming use Δ | Intact goal |
|---|---|---|
| A RelayDN | +0.089 [+0.043, +0.141] | 0.980 |
| A RelayDN, looming removed | 0 | 0.975 |
| G Mode 3 | +0.250 [+0.189, +0.316] | 0.918 |

- In RelayDN, looming is used but is almost entirely redundant with motion.
- Mode 3 relies on looming more heavily and is less accurate overall.

**Classification: partially attributed (H8).**

## 4. Representations (Phase E.1)
- A random 340-dimensional projection reaches AP 0.9944.
- The Cond_D biological features reach 0.9968, on the same `m27 + sc6` inputs.
- The biological features carry almost no information beyond what a random projection of equal size gives.

## 5. E.6 transmission
- The RelayDN ÷ Mode 3 decision-gain ratio is 7.05×. That is the preregistered geometric mean.
- Per seed it ranges from 4.52× to 10.58×.
- Seed 71204 fails both G1 and the progression gate on its own.

This shows that signal is transmitted through the relay. It doesn't show that the connectome is better than a matched alternative.

## 6. Closed loop (Phase C/D, R1.1 paired analysis)

| Comparison | Gains / losses | RD [95% CI] | Exact p | Holm p |
|---|---|---|---|---|
| D: Cond_D Bio vs Cond_D Conv (same inputs) | 6 / 2 | +0.063 [−0.016, +0.156] | 0.29 | 1.0 |
| C: BioManeuverC vs ConvManeuverMLP | 2 / 2 | 0.000 | 1.0 | 1.0 |
| D: Cond_B Bio vs P7.10 | 7 / 0 | +0.109 [+0.047, +0.188] | 0.016 | 0.17 |
| D: Cond_D Bio vs P7.10 | 8 / 1 | +0.109 [+0.031, +0.203] | 0.039 | 0.39 |

- Cond_B and Cond_D gain mostly in `looming_post_64`, where the controller is limited by the time budget (H10). There, the bio arms win by taking fewer cautious manoeuvres.
- On collisions, Cond_D Bio vs Conv is 3 gains / 4 losses.

**Verdict:** no closed-loop biological advantage is demonstrated (H6: not reproduced).

## 7. What would change this verdict
A connectome-derived module would need to beat all four of these on fresh, seed-sensitive worlds, with the comparison preregistered:
1. its rewired or degree-preserving shuffle;
2. a random projection of equal width;
3. a parameter-matched MLP or RNN;
4. the frozen P7.10.

See requirement R7 and experiment X6.
