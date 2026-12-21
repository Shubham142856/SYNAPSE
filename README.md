# VIGIL-ROVER X

**A simulation study of whether fruit-fly visual and heading circuits can guide a robot around obstacles.**

VIGIL-ROVER X is a PyBullet rover with a forward camera, IMU, wheel encoders and tactile feelers. Its perception and memory modules are built from *Drosophila* connectome data (FAFB v783 and MaleCNS v1.0): looming detection (LPLC2/LC4), ego-motion-compensated motion vision (T4/T5), and a central-complex heading compass (EPG/PEG/PEN/Δ7). Each module is compared against conventional baselines under matched sensors, compute and scenarios.

All results are measured in simulation. The ROS and serial hardware adapters are interface stubs, and performance on a physical rover has not been tested.

---

## Contents

- [Project status](#project-status)
- [System overview](#system-overview)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Running tests and experiments](#running-tests-and-experiments)
- [Documentation map](#documentation-map)
- [Data and third-party sources](#data-and-third-party-sources)
- [Scope and limitations](#scope-and-limitations)

---

## Project status

| Track | State | Key result |
| --- | --- | --- |
| **P7.10:** sensor-only 2D occupancy and motion-lattice navigation | Frozen operational baseline | 16/16 held-out chicanes reached, 15/16 second-barrier clearances, zero contacts, zero permanent stalls. [Evaluation](runs/p710-nav/matched_eval_final_80t.json) |
| **P7.11:** moving-obstacle safety | Candidate | Avoided all four previously failing contacts and reproduced all 16 static P7.10 action sequences. On the Ryzen 7 7840HS it missed 0 of 1,760 control deadlines. [Results](runs/p711-safety/) |
| **P7.12:** interventional dataset | Audited | 7,570 rows split by episode (48/6/6), with zero shared episodes or duplicate histories across partitions. |
| **E.4 / E.5:** crossing recovery and Stage 5 benchmark | Complete | A frozen crossing benchmark and a Stage 5 motion-history comparison of the intact, rewired and MLP arms. [Stage 5](runs/e5-stage5-full-v1/) |
| **E.6:** motion-signal transmission | Active | Graph reduction removed the lobula-plate relay neurons, so in the reduced model T4/T5 motion does not reach the go/wait readout. The pathway-preserving variant **failed** its preregistered gate: T4/T5 gain was 3.72×, below the required 5×. [Diagnosis](docs/reports/E6_TRANSMISSION_DIAGNOSIS_AND_CORRECTED_PLAN.md) · [Variant test](runs/e6-variant-transmission-v1/REPORT.md) |
| **P8–P9:** benchmark suite, validation and manuscript | Planned | [Roadmap](ROADMAP.md) |

The full chronological record, with commits and gate decisions, is in the [project record](VIGIL_NEURO_FINAL/PROJECT_RECORD.md) and [gate tracker](VIGIL_NEURO_FINAL/Implementation_Acceptance_Gates.csv).

---

## System overview

```
 Camera / IMU / encoders / feelers          (PyBullet sensor model: distortion, rolling shutter, noise, slip)
              │
              ▼
 ┌─────────────────────────────┐
 │ Perception                  │  LPLC2/LC4 looming · T4/T5 EMD motion (ego-compensated)
 │                             │  monocular ground-range (IPM) · brightness/contrast
 └──────────────┬──────────────┘
                ▼
 ┌─────────────────────────────┐
 │ Belief and memory           │  von Mises heading compass · 15-sector spatial belief
 │                             │  sensor-only 2D occupancy · persistent motion lattice
 └──────────────┬──────────────┘
                ▼
 ┌─────────────────────────────┐
 │ Planning and safety         │  lattice planner · multi-horizon survival heads
 │                             │  safety arbitration · footprint turn checker · braking
 └──────────────┬──────────────┘
                ▼
           Wheel commands (20 Hz control loop, 50 ms deadline)
```

Methods are written out in the [mathematical registry](docs/reports/VIGIL_MATHEMATICAL_REGISTRY.md), and the biological sources are listed in the [research plan](docs/design/NEURO_RESEARCH_PLAN.md).

---

## Repository layout

| Path | Contents |
| --- | --- |
| [`VIGIL_NEURO_FINAL/`](VIGIL_NEURO_FINAL/README.md) | All source code: simulator, perception, belief, planners, experiment drivers (`e4_*`, `e5_*`, `e6_*`) and the `test_*.py` suite. Kaggle training kernels are in `kaggle-*/`. |
| [`runs/`](runs/README.md) | Experiment outputs: evaluation JSON, traces, replays, checkpoints, `REPORT.md` files and `SHA256.json` manifests. |
| [`docs/`](docs/) | [Design documents](docs/design/), [technical reports](docs/reports/) and the [development status](docs/development-status.md). |
| [`data/`](data/) | FAFB v783 and MaleCNS v1.0 connectome extracts. Large files are stored with Git LFS. |
| [`references/`](references/) | Archival specifications, earlier reports and the `EMD-LPLC2-GF-model` submodule. |
| `graphify-out/` | Cached code-graph analysis output. |
| `*.ps1` | Environment setup, Python wrappers and pipeline scripts (see below). |

---

## Getting started

### Prerequisites

- Windows 10/11 with PowerShell 5.1 or later (the primary development platform), or Linux/macOS
- [Git LFS](https://git-lfs.com/)
- [micromamba](https://mamba.readthedocs.io/) and [uv](https://docs.astral.sh/uv/). `setup-env.ps1` uses both.

### Setup

```powershell
git clone --recurse-submodules https://github.com/Shubham142856/vigil-rover-x-neuroai.git
```

```powershell
cd vigil-rover-x-neuroai
```

```powershell
git lfs pull
```

```powershell
.\setup-env.ps1
```

This creates two pinned environments:

| Environment | Purpose | Spec |
| --- | --- | --- |
| `.tools/rover-env` | Simulation runtime (Python 3.11, PyBullet 3.2.5, NumPy, SciPy, Gymnasium) | [`environment-rover-env.yml`](environment-rover-env.yml) · [`requirements-rover-env.txt`](requirements-rover-env.txt) |
| `.venv` | Kaggle CLI and tooling | [`requirements-venv.txt`](requirements-venv.txt) |

On Linux/macOS, build the same environments by hand:

```bash
micromamba env create -f environment-rover-env.yml -p .tools/rover-env
uv venv .venv --python 3.11 && uv pip install --python .venv -r requirements-venv.txt
```

### Python wrappers

Run project code through these wrappers instead of calling `python` directly. They select the right interpreter and keep temporary files and caches under `.cache/`.

| Script | Interpreter | Use |
| --- | --- | --- |
| `rover-python.ps1` | `.tools/rover-env` | Simulator, experiments and tests |
| `malecns-python.ps1` | `.venv-malecns` | MaleCNS GPU training (local, not tracked) |
| `rover-antigravity.ps1` | n/a | Opens an isolated Antigravity IDE profile under `.tools/antigravity` |

---

## Running tests and experiments

**Simulator smoke test**

```powershell
.\rover-python.ps1 -m unittest discover -s VIGIL_NEURO_FINAL -p "test_rover_sim.py" -v
```

**Full regression suite**

```powershell
.\rover-python.ps1 -m unittest discover -s VIGIL_NEURO_FINAL -p "test_*.py" -v
```

**Pipelines**

| Script | What it does |
| --- | --- |
| [`run_p700_pipeline.ps1`](run_p700_pipeline.ps1) | Generates P7.0 labels, builds the Kaggle upload bundle, trains on GPU and evaluates |
| [`run_p711_review.ps1`](run_p711_review.ps1) | Runs the P7.11 moving-obstacle review panel |

**Without running anything:** open the [interactive chicane replay](runs/research-studio/chicane-75004.html) or the [Research Studio](runs/research-studio/index.html) in a local browser. Each experiment directory under `runs/` also has a `REPORT.md` with its results.

---

## Documentation map

| I want to… | Start here |
| --- | --- |
| See completed phases and what comes next | [Development roadmap](ROADMAP.md) · [Development status](docs/development-status.md) |
| Understand the design and biological basis | [Research plan](docs/design/NEURO_RESEARCH_PLAN.md) · [Source catalog](docs/design/Research_Resources.csv) |
| Read the methods precisely | [Mathematical registry](docs/reports/VIGIL_MATHEMATICAL_REGISTRY.md) |
| Understand the MaleCNS model | [Architecture and protocol](docs/reports/MALECNS_ARCHITECTURE_AND_PROTOCOL.md) · [Functional pathways](docs/reports/MALECNS_FUNCTIONAL_PATHWAYS.md) · [V2 spec](docs/reports/STAGE4_VIGIL_MALECNS_V2_ARCHITECTURE_SPEC.md) |
| Find the code for a component | [Source guide](VIGIL_NEURO_FINAL/README.md) |
| Find an experiment, its weights or its scores | [Results guide](runs/README.md) · [Consolidated results](docs/reports/COMPLETE_EXPERIMENTAL_RESULTS_AND_ANSWERS.md) |
| Review milestones and decisions | [Project record](VIGIL_NEURO_FINAL/PROJECT_RECORD.md) · [Gate tracker](VIGIL_NEURO_FINAL/Implementation_Acceptance_Gates.csv) |
| Sync work between machines | [Git and laptop sync notes](docs/reports/GITIGNORE_AND_LAPTOP_SYNC_NOTES.md) |

---

## Data and third-party sources

- **FAFB v783** whole-brain connectome (female adult fly brain): synapse tables and neurotransmitter predictions in [`data/fafb-v783/`](data/fafb-v783/)
- **MaleCNS v1.0** male central nervous system connectome, in [`data/male-cns-v1.0/`](data/male-cns-v1.0/). The data manifest is [here](docs/reports/MALECNS_DATA_MANIFEST.json).
- **EMD-LPLC2-GF model:** the reference looming model, included as a Git submodule at [`references/EMD-LPLC2-GF-model`](references/). Gate G04 reproduces its Octave response within 7.11 × 10⁻¹⁵.

These datasets and models are subject to their original licences and citation requirements. Cite the original connectome publications in any work that uses them.

---

## Scope and limitations

- **Simulation only.** Every navigation, safety and timing figure comes from PyBullet. Timings were measured on the development laptop.
- **Results are reported as measured, including failed gates.** Negative outcomes (for example the E.6 variant gate and the earlier P7.11 deadline misses on slower hardware) are kept in the record alongside the positive ones.
- **Biological claims are limited to the reduced models built here.** For example, the E.6 finding describes our reduced graph, not fly motion vision.
- **Licence:** this repository does not yet include a licence file. Contact the maintainer before reusing the code.
