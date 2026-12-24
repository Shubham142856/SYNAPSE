# SYNAPSE

**Does connectome wiring help a robot avoid collisions? A controlled simulation study using the *Drosophila* visual and heading circuits**

[![Python 3.11](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)](environment-rover-env.yml)
[![PyBullet 3.2.5](https://img.shields.io/badge/Physics-PyBullet%203.2.5-orange)](VIGIL_NEURO_FINAL/rover_sim.py)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/Shubham142856/SYNAPSE/blob/main/LICENSE)
[![Evidence: simulation only](https://img.shields.io/badge/Evidence-simulation%20only-lightgrey)](#limitations)

## Abstract

Connectomes are increasingly proposed as structural priors for artificial neural networks, but a network built from biological wiring can perform well for reasons unrelated to that wiring. SYNAPSE tests this directly on a robotics problem. We build recurrent networks from the FAFB v783 and MaleCNS v1.0 *Drosophila* connectomes, covering looming detection (LC4/LPLC2), motion vision (T4/T5) and heading (central complex), and evaluate them on a simulated rover that must avoid static and moving obstacles. The connectome networks are compared with degree-preserving rewired graphs, matched-readout controls, multilayer perceptrons and parameter-matched recurrent networks.

Restoring the lobula-plate relay neurons that graph reduction had removed made the trained network's decisions depend on motion input (+25.6 percentage points, 95% CI 17.9 to 32.9). **The effect was not specific to the anatomy:** the rewired graph depended on motion at least as strongly, and conventional networks matched the connectome model's accuracy with better calibration. In closed-loop navigation we found no significant advantage for connectome-derived features. We report these negative results alongside the positive ones, with preregistered decision rules for the main E.6 and E.7 experiments, archived outputs and a reproducibility audit.

> **Scope.** All results come from simulation. The ROS and serial hardware adapters are stubs, and nothing here has been tested on a physical robot.

**Contents:** [Research questions](#research-questions) · [Results](#results) · [Methods](#methods) · [Installation](#installation) · [Reproducing the results](#reproducing-the-results) · [Limitations](#limitations) · [Data](#data) · [Repository guide](#repository-guide) · [Citation](#citation) · [References](#references)

## Research questions

| | Question | Current answer | Evidence |
| --- | --- | --- | --- |
| **RQ1** | Does motion information survive the reduction of a connectome to a real-time network? | Only weakly, unless the lobula-plate relay neurons are kept. | [E.6](runs/e6-relaydn-transmission-v1/REPORT.md) |
| **RQ2** | After training, do the network's decisions depend on that motion input? | Yes, on the offline crossing task. The experiment's overall preregistered verdict was HOLD. | [E.7 Stage A](runs/e7-stageA-v1/INTERPRETATION.md) |
| **RQ3** | Is the anatomical wiring responsible? | Not supported. Rewired and conventional controls match or exceed it. | [E.7 Stage A](runs/e7-stageA-v1/REPORT.md) |
| **RQ4** | Do connectome-derived features improve closed-loop navigation? | No significant advantage found. | [Computation audit](docs/r1/diagnosis/BIOLOGICAL_COMPUTATION_AUDIT.md) |

## Results

Values are taken from the archived run files. Brackets show 95% confidence intervals.

### Motion use is real but not specific to the anatomy

Each history in this offline go/wait crossing task is paired with another that ends on the same final frame but has the opposite correct action, so the final frame alone cannot solve it. The test set has 34 held-out pairs, and each arm was trained with five seeds. *Motion dependence* is the drop in goal rate when the motion channels are replaced by their mean.

| Model | Parameters | Goal rate | Motion dependence |
| --- | ---: | ---: | ---: |
| **RelayDN** (connectome, relays restored) | 135,975 | 0.997 | +0.256 [0.179, 0.329] |
| RelayDN, connectome gains frozen | 83,574 | 0.997 | +0.253 [0.179, 0.327] |
| RelayDN, degree-preserving rewired | 135,975 | 1.000 | +0.309 [0.227, 0.385] |
| Matched non-relay readout | 135,755 | 0.994 | +0.235 [0.168, 0.303] |
| Mode 3 (connectome, relays removed) | 118,631 | 0.779 | −0.021 [−0.073, 0.032] |
| MLP, 64 units | 24,964 | 0.997 | +0.368 [0.309, 0.423] |
| Dense recurrent, parameter-matched | 135,869 | 1.000 | +0.371 [0.291, 0.450] |

- **What made the difference** was adding the relay neurons to the graph (Mode 3 against the relay-restored models).
- **Training the connectome gains added nothing measurable.** Motion use was learned in the input weights, readout and decoder.
- **Calibration favoured the conventional models:** Brier skill was 0.75 (MLP) and 0.79 (dense recurrent), against 0.65 for RelayDN.
- **The benefit did not extend to unfiltered histories:** +0.042 [−0.025, 0.117].

Both E.7 experiments ended in a preregistered **HOLD**. Stage A passed its motion endpoint but failed its looming-preservation gate. The [looming test](runs/e7-looming-v1/INTERPRETATION.md) failed non-inferiority because an approaching obstacle produces both looming and motion signals, so the task cannot separate them.

### Signal transmission before training

In untrained networks, RelayDN carried T4/T5 motion to the decision **7.05×** more strongly than Mode 3 (geometric mean of three seeds: 7.32, 4.52 and 10.58; preregistered threshold 5×). An earlier relay variant reached 3.72× and [failed the same threshold](runs/e6-variant-transmission-v1/REPORT.md). Rewired graphs in that earlier test transmitted more than either, at 14.3× and 35.6×. This measures whether a signal is available, not whether a trained controller uses it.

### Navigation

The operational baseline, **P7.10**, uses no trained network in its decisions. It plans over a sensor-derived 2D occupancy map using a motion lattice.

| Test | Outcome |
| --- | --- |
| Held-out static chicanes (16 randomised layouts) | 16/16 reached without contact [0.79, 1.00] |
| Static and mixed scenes (40 seeds each) | chicane 40/40, night 39/40, pothole 34/40, forklift crossing 33/40 |
| **Pedestrian corridor** (40 seeds) | **3/40 reached, 28 episodes with contact** |
| Control deadline (20 Hz, 50 ms) | 0 of 1,760 ticks missed; worst-episode p95 7.4 ms on a Ryzen 7 7840HS |

Sources: [chicanes](runs/p710-nav/matched_eval_final_80t.json), [scene sweep](runs/studio-sweep-v1/p710_heldout.json), [timing](docs/r1/CURRENT_RESEARCH_STATE.md). In the sweep, the seed changes sensor and terrain noise much more than layout, so those counts measure robustness to noise rather than generalisation to new worlds.

Moving obstacles are the main unsolved problem. Most contacts with them happen outside the camera's field of view, and the controller has no memory of an obstacle once it leaves the image ([root-cause analysis](docs/r1/diagnosis/ROOT_CAUSE_ANALYSIS.md)).

### Prediction did not translate into control

A connectome-based collision predictor reached an average precision of 0.813, against 0.608 for an MLP. In closed loop, the two controllers performed identically: 35 of 56 goals and 5 collisions each. In the larger Phase D panel, connectome and conventional features on the same inputs did not differ significantly (6 paired gains, 2 losses, exact *p* = 0.29).

<details>
<summary><b>Results that should not be cited as confirmed findings</b></summary>

<br>

The [panel integrity audit](docs/r1/panel_audit/PANEL_INTEGRITY_AUDIT.md) found that the Phase C and Phase D panels cannot support confirmatory claims. They contain only 22 distinct layouts in 56 episodes and 24 in 64, and several of those layouts also appear in the training data. Treat these as exploratory:

| Result | Why it is exploratory |
| --- | --- |
| Hybrid controller had 4 collision episodes, against 13 for P7.10 (of 64) | Single development panel with repeated and overlapping layouts |
| P7.11 motion guard avoided four known collisions | Those four cases informed its design. On Phase D it reached 29/64 goals, against 33/64 for P7.10; the difference is not significant. |
| Connectome compass error of 5.78° under cue conflict, against 22.06° for a GRU | Plain odometry did better (4.07°), and the GRU was better during blackout and reacquisition |

</details>

## Methods

```mermaid
flowchart LR
    S["Sensors<br/>camera, IMU, encoders, feelers"] --> P["Perception<br/>T4/T5 motion, LC4/LPLC2 looming,<br/>ground range"]
    P --> B["Belief<br/>heading compass,<br/>2D occupancy"]
    B --> D["Decision<br/>motion lattice,<br/>safety arbitration"]
    D --> A["Wheel commands<br/>20 Hz"]
    C[("FAFB v783<br/>MaleCNS v1.0")] --> N["Connectome networks<br/>and matched controls"]
    P --> N
    N -. "experimental arms only" .-> D
```

**Simulator.** A differential-drive rover in PyBullet, with camera distortion, rolling shutter, IMU noise, encoder slip and feeler debounce ([sensor model](VIGIL_NEURO_FINAL/real_sensor_model.py), [environment](VIGIL_NEURO_FINAL/real_world_env.py)).

**Connectome networks.** Connectivity comes from the published synapse tables.

| Graph | Source | Neurons | Directed edges | Role |
| --- | --- | ---: | ---: | --- |
| Escape circuit | FAFB v783 | 316 | 1,513 | Looming and collision prediction |
| Compass circuit | FAFB v783 | 151 | 4,364 | Heading memory |
| Mode 3 | MaleCNS v1.0 | 1,674 | 35,057 | Reduced real-time network |
| RelayDN | MaleCNS v1.0 | 3,303 | 52,401 | Mode 3 with relay neurons and relay-fed readouts restored |

**Controls.** Degree-preserving rewiring, frozen connectome gains, a matched non-relay readout, channel ablation, an MLP and a parameter-matched dense recurrent network.

**Statistics.** Comparisons are paired by history or episode. Intervals are bootstrapped over pairs, closed-loop outcomes use exact McNemar tests, and families of comparisons are Holm-corrected. The E.6 transmission and E.7 decision rules were written to a `PREREGISTRATION.json` file before measurement. These are local, timestamped files, not entries in a public registry.

Full equations are in the [mathematical registry](docs/reports/VIGIL_MATHEMATICAL_REGISTRY.md), and the MaleCNS model is described in the [architecture and protocol](docs/reports/MALECNS_ARCHITECTURE_AND_PROTOCOL.md).

## Installation

**Requirements:** [Git LFS](https://git-lfs.com/), [micromamba](https://mamba.readthedocs.io/) or Conda, and about 7 GB of free disk space. The commands below are for Windows PowerShell, where all reported results were produced.

```powershell
git clone --recurse-submodules https://github.com/Shubham142856/SYNAPSE.git
cd SYNAPSE
git lfs pull
```

The copy of `.tools/rover-env` stored in the repository is incomplete and will not start. Remove it, then build the pinned environment:

```powershell
Remove-Item -Recurse -Force .tools\rover-env
.\setup-env.ps1 -SkipVenv
```

Use micromamba or Conda for this step. The script's `uv` and `pip` fallbacks have to compile PyBullet, which requires the Microsoft C++ Build Tools.

The experiment scripts also use three packages that the pinned file does not list:

```powershell
.\rover-python.ps1 -m pip install psutil==7.2.2 pandas==3.0.5 pyarrow==25.0.1
```

Retraining the Phase C and D predictors additionally needs PyTorch (2.5.1 with CUDA 12.1 was used).

On Linux or macOS, which we have not tested, create the environment with `micromamba create -f environment-rover-env.yml -p .tools/rover-env` and call its Python directly instead of using the `.ps1` wrapper.

## Reproducing the results

`rover-python.ps1` runs the pinned interpreter with single-threaded linear algebra, which the timing results depend on.

**1. Check the installation**

```powershell
.\rover-python.ps1 -m unittest discover -s VIGIL_NEURO_FINAL -p "test_rover_sim.py" -v
```

**2. Run the test suite**

```powershell
.\rover-python.ps1 -m unittest discover -s VIGIL_NEURO_FINAL -p "test_*.py"
```

On Windows 11, 281 of the 287 tests passed in our latest run (24 December 2026). The six known failures are:

- **Five E.4 file-hash checks.** The archived hashes were recorded from files with a mix of Windows and Unix line endings, so no single Git line-ending setting satisfies all of them.
- **One gradient check** in `test_recovery_v2_gate.py`, which gives a relative error of 0.0325 against a tolerance of 0.03. We have not yet investigated it.

**3. Reproduce a headline result**

This repeats the E.6 transmission test in two to three minutes on a laptop CPU and writes to a new folder:

```powershell
.\rover-python.ps1 VIGIL_NEURO_FINAL\e6_relaydn_transmission.py --out-dir runs\repro\e6
```

Compare `runs\repro\e6\results.json` with the [archived result](runs/e6-relaydn-transmission-v1/results.json). Everything except timing and memory should match.

**4. Reproduce the remaining experiments**

The [reproducibility manifest](docs/r1/REPRODUCIBILITY_MANIFEST.json) gives the exact command, runtime, hardware and input hashes for E.7 and Phases C and D. Always pass a new `--out-dir` so that archived evidence is not overwritten.

### Audit status

An internal audit on 16 December 2026 re-ran the experiments in its scope on the original hardware ([full report](docs/r1/CURRENT_RESEARCH_STATE.md)):

- **Re-execution:** 11 of 13 headline claims were re-executed, with results identical apart from timing and memory.
- **File integrity:** of 898 hashed files, 895 match (57 only after normalising line endings). Three E.4 scripts were edited after their runs, so E.4 cannot be reproduced from the exact code that produced it.
- **Not covered:** E.4, the early P1–P6 stages and the GPU training of the P7.10 weights.

No independent group has replicated these results.

## Limitations

- **Simulation only.** Transfer to real sensors, dynamics and environments is untested.
- **Reduced models.** Conclusions apply to the reduced graphs built here, not to fly vision or to connectome-constrained networks in general.
- **Small, saturated offline benchmark.** Most trained models score close to 1.0 on the 34 test pairs, so accuracy alone cannot separate them.
- **Confounded signals.** The current tasks do not separate looming from motion.
- **Limited closed-loop evidence.** The panels have few distinct layouts and are underpowered. The audit estimates that 200 to 300 independent worlds are needed per primary comparison.
- **Rewired control.** Rewiring preserves degree but not each neuron's excitatory or inhibitory identity (Dale's law).

The next planned experiments are a preregistered panel in which looming and motion disagree, and a [rebuilt closed-loop benchmark](docs/r1/diagnosis/MINIMAL_FALSIFICATION_EXPERIMENTS.md) with independent worlds.

## Data

| Dataset | Location | Source and terms |
| --- | --- | --- |
| FAFB v783 (female brain) | [`data/fafb-v783/`](data/fafb-v783/) | [FlyWire Codex](https://codex.flywire.ai/api/download?dataset=fafb); follow the [FlyWire guidelines](https://join.flywire.ai/guidelines). Cite [1, 2]. |
| MaleCNS v1.0 (male central nervous system) | [`data/male-cns-v1.0/`](data/male-cns-v1.0/) | [Janelia](https://male-cns.janelia.org/download/), CC-BY. Cite [3]. Files and checksums are in the [manifest](docs/reports/MALECNS_DATA_MANIFEST.json). |
| EMD–LPLC2–GF reference model | `references/EMD-LPLC2-GF-model` (submodule) | [Original repository](https://github.com/zhaojunyu01/EMD-LPLC2-GF-model). Cite [4]. |

Our looming implementation matches the reference model's Octave output to within 7.11 × 10⁻¹⁵ ([parity check](runs/original-octave-v2/parity.json)).

## Repository guide

| Path | Contents |
| --- | --- |
| [`VIGIL_NEURO_FINAL/`](VIGIL_NEURO_FINAL/README.md) | Simulator, models, experiment scripts and tests |
| [`runs/`](runs/README.md) | Archived outputs, reports, preregistrations and hashes |
| [`docs/r1/`](docs/r1/CURRENT_RESEARCH_STATE.md) | Reproducibility audit, root-cause analysis and panel audit. **Start here for the current state of the evidence.** |
| [`docs/reports/`](docs/reports/) | Methods and technical reports |
| [`docs/design/`](docs/design/NEURO_RESEARCH_PLAN.md) | Research plan and source catalogue |
| [`ROADMAP.md`](ROADMAP.md) | Development history and phase checklist |
| [`src/`](src/), [`studio_web/`](studio_web/) | Optional web visualisations, not part of the evidence |

Some folder and file names keep an earlier `VIGIL` prefix so that archived paths and hashes stay valid. Experiment scripts are prefixed by phase: `p710_` is Phase 7.10, `e7_` is Experiment 7, and so on. Where an older report disagrees with `docs/r1/`, use `docs/r1/`.

## Citation

A manuscript is in preparation. Until it is available, please cite the software along with the commit you used:

```bibtex
@software{synapse2026,
  author = {Raikwar, Shubham and {SYNAPSE contributors}},
  title  = {{SYNAPSE}: Connectome-Informed Neural Networks for Simulated Rover Navigation},
  year   = {2026},
  url    = {https://github.com/Shubham142856/SYNAPSE}
}
```

Work that uses the connectome data should also cite the original dataset papers [1–3].

## License

The code is released under the [MIT License](https://github.com/Shubham142856/SYNAPSE/blob/main/LICENSE). The datasets, reference model and visual assets keep their own licences.

## References

1. Dorkenwald, S. et al. Neuronal wiring diagram of an adult brain. *Nature* (2024). [doi:10.1038/s41586-024-07558-y](https://doi.org/10.1038/s41586-024-07558-y)
2. Schlegel, P. et al. Whole-brain annotation and multi-connectome cell typing of *Drosophila*. *Nature* (2024). [doi:10.1038/s41586-024-07686-5](https://doi.org/10.1038/s41586-024-07686-5)
3. Berg, S. et al. Sexual dimorphism in the complete *Drosophila* male central nervous system connectome. *Cell* (2026). [doi:10.1016/j.cell.2026.08.015](https://doi.org/10.1016/j.cell.2026.08.015)
4. Zhao, J., Xi, S., Li, Y., Guo, A. & Wu, Z. A fly inspired solution to looming detection for collision avoidance. *iScience* (2023). [doi:10.1016/j.isci.2023.106337](https://doi.org/10.1016/j.isci.2023.106337)
5. Klapoetke, N. C. et al. Ultra-selective looming detection from radial motion opponency. *Nature* (2017). [doi:10.1038/nature24626](https://doi.org/10.1038/nature24626)
6. Ache, J. M. et al. Neural basis for looming size and velocity encoding in the *Drosophila* giant fiber escape pathway. *Current Biology* (2019). [doi:10.1016/j.cub.2019.01.079](https://doi.org/10.1016/j.cub.2019.01.079)
7. Hulse, B. K. et al. A connectome of the *Drosophila* central complex reveals network motifs suitable for flexible navigation and context-dependent action selection. *eLife* (2021). [doi:10.7554/eLife.66039](https://doi.org/10.7554/eLife.66039)

References 5 to 7 describe the biological basis of the looming and heading circuits. The full list of sources is in the [catalogue](docs/design/Research_Resources.csv).
