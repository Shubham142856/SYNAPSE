# VIGIL X demonstration system: build and verification report (2026-12-09)

**Status:** all 15 demonstration scenarios verified on actual PyBullet physics: **450/450** passes on 30 previously
unused seeds each (see `RESULTS.md`). This is a **demonstration** result produced by a deterministic,
**simulator-state-assisted** controller. It is not a sensor-only benchmark, not learned behaviour, and is not to be
added to any research report as evidence of neural learning. P7.10, E.6/E.7 results and all historical evidence are
untouched.

## What was built

| Part | Location |
|---|---|
| Curated scenarios D01..D15 (versioned `demo-v1.0.0`) | `VIGIL_NEURO_FINAL/demo_controller/scenarios.py` |
| Demo world (subclass of frozen `RealWorldEnv`, scripted actors, continuous drive, faults, disturbance) | `demo_controller/world.py` |
| A*, path smoothing, pure pursuit, footprint geometry | `demo_controller/planning.py` |
| Finite-state executive, maneuver library, swept-footprint prediction | `demo_controller/executive.py` |
| Verifier (12 workers), replay recorder | `demo_controller/run_demo.py` |
| Studio backend integration (scenes, `demo_executive`, tour, replays, state/candidate telemetry) | `studio_backend/server.py` |
| Tests | `demo_controller/test_demo.py` (4), `studio_backend/test_server.py` (7) |
| Replays (contract-v1 frames of actual runs) | `runs/demo-v1/replays/` (15 files + index) |
| Live studio screenshots + recording | `runs/demo-v1/media/` |

## Privileged information used (labelled in the UI as simulator-state-assisted)

- Curated static map (hidden obstacles are excluded until a simulated line-of-sight camera check sees them).
- Scripted actor trajectories (analytic; allowed for the demonstration controller by the plan).
- Simulator rover pose.

Real onboard signals used: camera frame validity and age (sensor-health abstention) and terrain roughness (speed limit).
The T4/T5 / LC4 / LPLC2 observer runs on the real onboard frames and is shown as **SHADOW MODE**: it does not drive
the demonstration controller.

## Modification log (every change made while getting scenarios to pass)

| # | Problem found by running | Change | Kind |
|---|---|---|---|
| 1 | Route-following candidate flagged static-infeasible because the prediction model cut corners; rover "waited" with no threat | Static checks apply to off-route maneuvers only (A* route is static-safe by construction) | controller logic |
| 2 | Rover stalled beside boxes: whisker rays (0.20 m) touched obstacles while rounding corners, tactile brake blocked forward motion | A* inflation raised to rover radius + 0.12 m (beyond whisker reach) | planner parameter |
| 3 | With the larger inflation the 0.43 m chicane gaps became nearly impassable | Chicane gaps widened to 0.60 m (corridor 1.26 m, rover 0.16 m wide) | scene feasibility |
| 4 | Real command used a pursuit policy already advanced to the end of the 4 s rollout (steered 1.4 m ahead, cut into the box) | Fresh policy for the executed command | controller bug |
| 5 | First fresh-seed run 295/300: rover body pitched up to 78 deg on heightfield micro-bumps (no obstacle contact); Euler yaw flips caused false "disturbance" detections and one forklift contact | Demo chassis pitch/roll inertia raised (yaw unchanged) to model a 4-wheel chassis; seeds 6000..6019 then no longer counted as unseen; final run on new seeds 7000..7029 | demo physics model |
| 6 | Scenario text said D03 escapes "sideways"; runs show reverse then a 90 deg turn-and-advance | Descriptions corrected to match observed behaviour (text only) | documentation |

No obstacle is removed during a run, no actor is slowed to help the rover, and no result was labelled before it was run.

## Known limitations

- The front end currently displays the action enum (`forward/slow/brake/left/right`); reverse is reported as `brake`
  in that field. The true command `[v, w]`, the executive state and the reason are in `action_reason` /
  `executive_state` (see `ARCHITECTURE.md` for the front-end hand-off).
- The demo chassis model (change 5) differs from the frozen `RealWorldEnv` rover; frozen research runs are unaffected.
- D07 "reveal" uses a ray-cast line-of-sight check, a simulated camera field of view, not image recognition.
