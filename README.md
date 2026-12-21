<div align="center">

# SYNAPSE

### Connectome-informed NeuroAI for autonomous rover navigation

*Can the wiring of a fruit-fly brain help a rover anticipate collisions, hold its heading through visual loss and choose a safe recovery?*

[![Node.js](https://img.shields.io/badge/Node.js-20.19%2B%20%7C%2022.12%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Three.js](https://img.shields.io/badge/Three.js-0.187-000000?logo=three.js&logoColor=white)](https://threejs.org/)
[![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)](environment-rover-env.yml)
[![PyBullet](https://img.shields.io/badge/Physics-PyBullet%203.2.5-orange)](VIGIL_NEURO_FINAL/rover_sim.py)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Status](https://img.shields.io/badge/status-active%20research-blueviolet)](docs/r1/CURRENT_RESEARCH_STATE.md)

[Overview](#overview) · [Quick start](#quick-start) · [Architecture](#architecture) · [Research status](#research-status) · [Python research stack](#python-research-stack) · [API](#http-api) · [Documentation](#documentation)

</div>

---

## Overview

SYNAPSE (developed under the project name **VIGIL-ROVER X**) is a simulation research platform that tests whether *Drosophila* connectome wiring improves the decisions of an autonomous rover. It combines two parts:

| Part | What it is | Where |
| --- | --- | --- |
| **Research stack** | PyBullet rover benchmark, fly-inspired vision and heading memory, connectome graph extraction, Kaggle GPU training, preregistered experiments and audited evidence | [`VIGIL_NEURO_FINAL/`](VIGIL_NEURO_FINAL/), [`runs/`](runs/), [`docs/`](docs/) |
| **Studio** | Interactive 3D web app that runs the trained `.npz` weights in pure Node.js, replays recorded PyBullet traces and visualizes the connectome and rover telemetry live | [`server.ts`](server.ts), [`src/`](src/), [`studio_web/`](studio_web/) |

The perception and memory modules are built from *Drosophila* connectome data: looming detection (LPLC2/LC4), ego-motion-compensated motion vision (T4/T5) and a central-complex heading compass (EPG/PEG/PEN/Δ7). Each module is compared against conventional baselines under matched sensors, compute and scenarios.

The connectome data comes from **FAFB v783** (a 316-neuron escape graph and a 151-neuron compass graph) and **MaleCNS v1.0** (a Mode 3 real-time subgraph with 1,674 neurons and 35,057 directed edges).

> [!IMPORTANT]
> All results are measured **in simulation**. The ROS and serial hardware adapters are stubs, and performance on a physical rover has not been tested. See [Research status](#research-status) for what each claim does and does not show.

## Highlights

**Studio (web app)**

- **3D planetary rover.** A 6-wheel rocker-bogie rover with a pan-tilt sensor mast, left and right tactile whiskers and a looming-vision cone.
- **Four scenarios.** *Olympus Looming Threat Loop*, *Ares Habitat Outpost*, *Jezero Narrow Chicane* and *Gale Crater Survey*.
- **Adverse conditions.** Daylight, Night Ops, Solar Glare and Dust Storm, plus an obstacle injector (set goal, place rock, place wall, loom drone).
- **Camera modes.** Chase, Orbit, Mast and Top.
- **Live neural telemetry.** Firing meters for four circuits (T4/T5 motion, LC4/LPLC2 looming, CX heading, DN readout), a 360° LiDAR and threat radar, a predicted-trajectory fan and a 2.5D spatial-memory map.
- **Connectome explorer.** An anatomical MaleCNS v1.0 diagram with Mode 3, Mode 2 and relay-restored views.
- **Inference without Python.** The Node.js server loads the `.npz` checkpoints directly and serves the recorded PyBullet Phase E.3 replays.
- **Narrated showcase.** A scripted cinematic sequence with neural voiceover, using Gemini TTS when a key is set and Edge neural voices otherwise.

**Research stack**

- **Simulator.** A PyBullet rover with camera distortion, rolling shutter, IMU noise, encoder slip and whisker debounce.
- **Fly-inspired perception.** T4/T5 motion vision with compensation for the rover's own movement, a looming detector checked against the Octave reference (max difference 7.11 × 10⁻¹⁵) and a camera compass.
- **Planning.** A sensor-local 2D occupancy map and motion-lattice planner (P7.10), the frozen operational baseline.
- **Evidence.** Preregistered experiments with SHA-256 manifests, plus a reproducibility audit that re-ran each experiment in scope and got bit-identical results (R1.0).

## Quick start

### Prerequisites

| Tool | Version | Needed for |
| --- | --- | --- |
| [Node.js](https://nodejs.org/) | `^20.19.0` or `>=22.12.0` (required by Vite 8) | Studio |
| [Git LFS](https://git-lfs.com/) | any | Connectome tables and MaleCNS `.feather` files |
| Python, via micromamba or conda | 3.11 | Research stack only (optional) |

### Run the Studio

```bash
git clone --recurse-submodules https://github.com/Shubham142856/SYNAPSE.git
```

```bash
cd SYNAPSE
```

```bash
git lfs pull
```

```bash
npm install
```

```bash
npm run dev
```

Open **http://localhost:3000**. The Express server hosts the API and the Vite dev middleware on a single port.

### Production build

```bash
npm run build
```

```bash
npm start
```

### Configuration

Copy `.env.example` to `.env` and adjust it if needed. Every variable is optional.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `NODE_ENV` | `development` | Set to `production`, or pass `--prod`, to serve `dist/` |
| `GEMINI_API_KEY` | *(empty)* | Turns on Gemini voiceover. Without it, Edge neural TTS is used. |

### npm scripts

| Script | Action |
| --- | --- |
| `npm run dev` | Starts the server with Vite middleware (`tsx server.ts`) |
| `npm run build` | Builds the production bundle into `dist/` |
| `npm start` | Serves the built bundle (`tsx server.ts --prod`) |
| `npm run lint` | Type-checks the project (`tsc --noEmit`) |

## Architecture

```mermaid
flowchart LR
    subgraph Research["Research stack (Python 3.11)"]
        CNS[(FAFB v783<br/>MaleCNS v1.0)] --> BUILD[Connectome<br/>graph builder]
        BUILD --> TRAIN[Kaggle GPU<br/>training]
        SIM[PyBullet rover<br/>RealWorldEnv] --> TRAIN
        SIM --> RUNS[(runs/<br/>evidence + replays)]
        TRAIN --> W[(.npz weights)]
        SIM --> BACK[studio_backend<br/>FastAPI :8765]
    end

    subgraph Studio["Synapse Studio (Node.js)"]
        W --> ENG[NeuroAiEngine<br/>pure-TS inference]
        RUNS --> ENG
        ENG --> API[Express API :3000]
        API --> UI[React + Three.js<br/>rover, telemetry, connectome]
    end

    BACK -. WebSocket telemetry .-> AURORA[studio_web<br/>Aurora 4K frontend]
```

There are two web frontends:

- **Synapse Studio** (repository root, port 3000). Self-contained: it runs the checkpoints in TypeScript and needs no Python.
- **Aurora Studio** ([`studio_web/`](studio_web/), port 5173). A photorealistic frontend for the PyBullet backend. Live mode needs [`studio_backend/server.py`](VIGIL_NEURO_FINAL/studio_backend/server.py); preview and replay modes work without it. Its interface is defined in the [integration contract](docs/BACKEND_INTEGRATION_CONTRACT.md).

### Control pipeline

```text
 Camera / IMU / encoders / feelers     (sensor model: distortion, rolling shutter, noise, slip)
              │
              ▼
 ┌─────────────────────────────┐
 │ Perception                  │  LPLC2/LC4 looming · T4/T5 EMD motion (ego-compensated)
 │                             │  monocular ground range (IPM) · brightness/contrast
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

The methods are written out in the [mathematical registry](docs/reports/VIGIL_MATHEMATICAL_REGISTRY.md).

### Bundled models

| Checkpoint | Description |
| --- | --- |
| `data/neuroai/p710_weights.npz` | P7.10: 316-neuron FAFB v783 connectome RNN, 3 seeds |
| `data/neuroai/weights_e3_relational.npz` | Phase E.3 relational memory |
| `data/neuroai/weights_e3_conv.npz` | Phase E.3 conventional comparison |
| `data/neuroai/weights_e3_rand_enc.npz` | Phase E.3 random-encoder control |
| `data/neuroai/replays/*_trace.json` | Recorded PyBullet episodes |

## Repository layout

```text
Synapse/
├── server.ts                 # Express server: API, inference, voiceover, Vite middleware
├── src/
│   ├── sim/                  # Three.js rover, terrain, connectome 3D, perception overlays
│   ├── components/           # Telemetry, MaleCNS, spatial-memory and mission panels
│   ├── server/               # NeuroAiEngine, .npz loader, voiceover service
│   ├── shared/               # Scenarios, A* and footprint navigation, shared types
│   └── showcase/             # Narrated cinematic showcase
├── studio_web/               # Aurora 4K frontend (Vite + Vitest)
├── VIGIL_NEURO_FINAL/        # Python research code: simulator, vision, planners, experiments, tests
│   ├── studio_backend/       # FastAPI + WebSocket backend for live PyBullet telemetry
│   └── kaggle-*/             # GPU training notebooks and trainers
├── data/
│   ├── fafb-v783/            # FAFB connectome tables (Git LFS)
│   ├── male-cns-v1.0/        # MaleCNS annotations and weights (Git LFS)
│   └── neuroai/              # Trained weights, metrics, graphs, replays
├── runs/                     # Every experiment's outputs and manifests (see runs/README.md)
├── docs/                     # Design spec, reports, R1 reproducibility audit
├── references/               # Source specifications and EMD-LPLC2-GF model (submodule)
└── ROADMAP.md                # Phase checklist with linked evidence
```

## Research status

*Taken from the [R1.0 audit](docs/r1/CURRENT_RESEARCH_STATE.md) (16 December 2026). The [roadmap](ROADMAP.md) has full detail.*

| Result | Value | Limitation |
| --- | --- | --- |
| Held-out static navigation, P7.10 | **16/16** chicane goals, 0 contacts, 0 stalls | Chicanes only. Dynamic crossing remains weak: 3/40 corridor-pedestrian episodes. |
| Real-time control | **0 / 1,760** deadline misses; worst-episode p95 7.4–11.9 ms | Measured for P7.10, P7.11 and the Phase C/D controllers, not RelayDN |
| Collision-risk prediction | AP **81.3%** vs 60.8% for the MLP comparison | Offline only. In closed loop both reach 35/56 goals. |
| Protected hybrid controller | **−69%** collisions (4 vs 13 of 64) | One development panel, not yet tested on held-out seeds |
| Motion transmission | **7.05×** (per seed 4.5–10.6×) | Untrained networks |
| Heading under cue conflict | 5.78° vs 22.06° for the GRU | Odometry does better (4.07°) |
| E.7 looming test | **HOLD** (preregistered) | Motion and looming signals are confounded in the current tasks |

Eleven of thirteen headline claims were re-executed bit-identically. Of 898 hashed evidence files, 895 match (57 of them after line-ending normalization) and 3 were edited after their runs.

**Open question.** The biological network uses motion signals causally, but nothing yet shows that the *anatomical wiring* is responsible: rewired, dense-RNN and MLP controls match it. The next step is a preregistered panel in which looming and lateral motion disagree.

## Python research stack

The research environment is pinned in [`environment-rover-env.yml`](environment-rover-env.yml) (Python 3.11, PyBullet, NumPy, SciPy, Gymnasium).

**Windows**

```powershell
.\setup-env.ps1
```

**Linux / macOS**

```bash
micromamba env create -f environment-rover-env.yml -p .tools/rover-env
```

```bash
uv venv .venv --python 3.11 && uv pip install --python .venv -r requirements-venv.txt
```

On Windows, run project code through the wrappers rather than calling `python` directly. They pick the right interpreter and keep caches under `.cache/`.

| Script | Interpreter | Use |
| --- | --- | --- |
| `rover-python.ps1` | `.tools/rover-env` | Simulator, experiments and tests |
| `malecns-python.ps1` | `.venv-malecns` | MaleCNS GPU training (local, not tracked) |
| `run_p700_pipeline.ps1` | — | Generates P7.0 labels, builds the Kaggle bundle, trains on GPU and evaluates |
| `run_p711_review.ps1` | — | Runs the P7.11 moving-obstacle review panel |

Simulator smoke test:

```powershell
.\rover-python.ps1 -m unittest discover -s VIGIL_NEURO_FINAL -p "test_rover_sim.py" -v
```

Full regression suite:

```powershell
.\rover-python.ps1 -m unittest discover -s VIGIL_NEURO_FINAL -p "test_*.py" -v
```

On Linux or macOS, activate `.tools/rover-env` and run the same `python -m unittest` commands.

To look at results without running anything, open the [autonomous Research Studio](runs/research-studio/chicane-autonomous.html) in a browser. Each experiment folder under `runs/` has a `REPORT.md` or result JSON.

Start the live PyBullet backend for the Aurora Studio. It needs FastAPI and Uvicorn, which are not in the pinned environment.

```bash
python -B VIGIL_NEURO_FINAL/studio_backend/server.py --port 8765
```

```bash
cd studio_web && npm install && npm run dev
```

Experiment scripts are named after their phase: `p700_*` is P7.0, `e6_*` is Phase E.6, and so on. The [research source guide](VIGIL_NEURO_FINAL/README.md) maps each subsystem to its entry points.

## HTTP API

All endpoints are served by `server.ts` under `/api`.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service status, loaded models and replay counts |
| `GET` | `/api/scenarios` · `/api/scenarios/:id` | Scenario catalogue and definitions |
| `POST` | `/api/planner/evaluate` | A* path, LPLC2 threat and footprint-clearance evaluation |
| `GET` | `/api/neuroai/summary` | Model and benchmark summary |
| `GET` | `/api/neuroai/malecns` | MaleCNS graph data |
| `GET` | `/api/neuroai/replays` · `/api/neuroai/replays/:id` | Recorded PyBullet traces |
| `POST` | `/api/neuroai/infer` | Runs inference with a bundled checkpoint |
| `POST` | `/api/neuroai/learn` | Online-learning update |
| `GET` | `/api/neuroai/learn/stats` | Online-learning statistics |
| `POST` | `/api/neuroai/learn/mode` · `/api/neuroai/learn/reset` | Online-learning mode and reset |
| `GET` · `POST` | `/api/telemetry/live` | Latest live telemetry frame |
| `GET` · `POST` · `DELETE` | `/api/missions` · `/api/missions/:id` | Saved mission snapshots (held in memory) |
| `GET` | `/api/voiceover/status` | Voiceover provider status |
| `POST` | `/api/voiceover/synthesize` | Synthesizes narration audio |

## Documentation

| Document | Contents |
| --- | --- |
| [ROADMAP.md](ROADMAP.md) | Phase-by-phase checklist with linked evidence |
| [docs/r1/CURRENT_RESEARCH_STATE.md](docs/r1/CURRENT_RESEARCH_STATE.md) | Latest audited research state |
| [docs/design/NEURO_RESEARCH_PLAN.md](docs/design/NEURO_RESEARCH_PLAN.md) | Research and implementation specification |
| [docs/BACKEND_INTEGRATION_CONTRACT.md](docs/BACKEND_INTEGRATION_CONTRACT.md) | Contract v1.0.0 between the studio frontend and backend |
| [docs/reports/VIGIL_MATHEMATICAL_REGISTRY.md](docs/reports/VIGIL_MATHEMATICAL_REGISTRY.md) | Exact methods and equations |
| [docs/reports/COMPLETE_EXPERIMENTAL_RESULTS_AND_ANSWERS.md](docs/reports/COMPLETE_EXPERIMENTAL_RESULTS_AND_ANSWERS.md) | Consolidated results |
| [VIGIL_NEURO_FINAL/Implementation_Acceptance_Gates.csv](VIGIL_NEURO_FINAL/Implementation_Acceptance_Gates.csv) | Gate tracker |
| [docs/reports/](docs/reports/) | Experiment, audit and architecture reports |
| [VIGIL_NEURO_FINAL/PROJECT_RECORD.md](VIGIL_NEURO_FINAL/PROJECT_RECORD.md) | Development history, methods and tools |
| [runs/README.md](runs/README.md) | Index of experiment outputs |
| [studio_web/PRESENTATION_GUIDE.md](studio_web/PRESENTATION_GUIDE.md) | Guide to presenting the Aurora Studio |

## Data and acknowledgements

- **FAFB v783** connectome (FlyWire) and **MaleCNS v1.0**. Provenance, releases and checksums are listed in [`MALECNS_DATA_MANIFEST.json`](data/male-cns-v1.0/MALECNS_DATA_MANIFEST.json) and [`Research_Resources.csv`](docs/design/Research_Resources.csv). Follow each dataset's own citation and reuse terms.
- **[EMD-LPLC2-GF model](https://github.com/zhaojunyu01/EMD-LPLC2-GF-model)**, included as a submodule, is the reference for the looming escape circuit.
- Studio models, textures and HDRIs are mostly from [Poly Haven](https://polyhaven.com/) (CC0). The character models come from the Three.js examples and the Khronos glTF Sample Assets (CC-BY 4.0). Each asset's license is listed in [`ASSET_MANIFEST.json`](studio_web/ASSET_MANIFEST.json).

## Scope and limitations

- **Simulation only.** Every navigation, safety and timing figure comes from PyBullet, with timings measured on the development laptop.
- **Failed gates are reported.** Negative outcomes, such as the E.6 variant gate and the E.7 HOLD verdict, stay in the record beside the positive ones.
- **Biological claims are limited to the reduced models built here.** For example, the E.6 finding describes the reduced graph, not fly motion vision.

## License

This project is licensed under the [MIT License](LICENSE). Third-party datasets and assets remain under their own licenses as noted under [Data and acknowledgements](#data-and-acknowledgements).
