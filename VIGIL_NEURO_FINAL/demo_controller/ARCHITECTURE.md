# VIGIL X AURORA: final architecture

```
 studio_web (Three.js, Antigravity)  <--- ws://127.0.0.1:8765/ws/telemetry + REST /api/v1 --->  studio_backend/server.py
                                                                                                   |
        Operating modes (controller descriptor `operating_mode`)                                   |
        DEMONSTRATION  demo_executive (D01..D15), oracle_dodge_demo                                |-- TapSim telemetry tap
        AUTONOMOUS     p710_baseline (frozen, validated, sensor-only)                              |   (read-only, contract v1)
        RESEARCH       malecns_v2_relaydn (HOLD, offline)                                          |
        MANUAL         manual teleoperation                                                        |-- DemoEnv / RealWorldEnv
        RECORDED REPLAY runs/demo-v1/replays via /api/v1/replays                                   |   (PyBullet physics)
```

## Demonstration executive (`demo_controller/executive.py`)

Every control tick (20 Hz):

1. **Goal / budget**: `GOAL_REACHED` within 0.15 m; `FAILED` when `max_t` is exceeded.
2. **Sensor health**: frame invalid or older than 0.35 s -> `SENSOR_ABSTENTION` (brake). It needs 10 consecutive fresh
   ticks (0.5 s), then `VERIFY_CLEARANCE` re-checks predictions before moving.
3. **Reveal**: hidden obstacles enter the map when a ray from the camera hits them inside the 66 deg FOV.
4. **Behaviour layer**: `STANDBY` (before `dispatch_t`), `RECOVER` (heading disturbance: observed yaw change exceeds the
   commanded change by >0.35 rad/tick), `ACTIVE_SCAN` (the planned route enters an unobserved occluded zone: go to the
   viewpoint, face the zone, hold 0.3 s, mark it observed, replan), else `NAVIGATE` (A* route + pure pursuit).
5. **Safety layer**: roll out the nominal behaviour 4 s ahead (0.1 s steps). Check every actor's predicted footprint
   (oriented boxes for vehicles, circles for pedestrians) against the rover's 0.128 m circle.
   - Full-speed nominal clears by 0.10 m: execute it. Leaving `WAIT` needs 3 consecutive clear ticks (hysteresis).
   - Otherwise `THREAT_DETECTED` -> try `PREDICT` (follow at 0.20 / 0.10 m/s).
   - Otherwise `WAIT` if the stationary footprint stays clear by 0.06 m.
   - Otherwise `ACTIVE_ESCAPE`: evaluate the maneuver library (arcs, turn-and-advance x4 timings each side, reverse,
     forward escape), reject unsafe ones (actors and static clearance), and pick
     `min(clearance, 0.5) + 0.25*goal_progress - 0.03*duration`. Commit while it stays feasible.
   - Then `RECOVER` (replan from the escape pose) -> `NAVIGATE`.
   - If nothing is feasible: best-effort maximum-clearance candidate (`BRAKE` if that is waiting).

No randomness: identical inputs give identical decisions (`test_demo.TestRuns.test_deterministic`).

## Contract v1 additions (backward compatible, extra fields only)

| Where | Field | Meaning |
|---|---|---|
| ControllerDescriptor | `operating_mode` | demonstration / autonomous / research / manual |
| environment_manifest | `operating_mode`, `demo{id,title,capability,mechanism,scenario_version,control_note}` | explanation-panel text |
| environment_manifest | `goal_pb=[x,y]`, `goal_tol_m=0.15` | demo scenes use a goal point (benchmark scenes keep the goal line) |
| telemetry_frame | `executive_state` | one of the FSM states above |
| telemetry_frame | `action_reason` | `"STATE: reason [v=.. m/s, w=.. rad/s]"`, the true command (reverse included) |
| telemetry_frame | `predicted_trajectories` | evaluated candidates (`points_pb`, `selected`, `feasible`, `min_clearance_m`) |
| capabilities | `supports_predicted_trajectories: true` | |
| REST | `POST /api/v1/demo/tour` | automatic D01..D15 sequence |
| REST | `GET /api/v1/replays`, `GET /api/v1/replays/{id}` | recorded actual runs (manifest + frames) |

## Front-end hand-off for Antigravity (not implemented here; `studio_web/` was not modified)

1. Explanation panel: show `manifest.demo.title / capability / mechanism`, plus a "SIMULATOR-STATE-ASSISTED DEMO"
   badge when `manifest.operating_mode == "demonstration"`.
2. Live state chip from `frame.executive_state`; the reason line from `frame.action_reason`.
3. Draw `frame.predicted_trajectories` (selected = solid, feasible = thin, infeasible = red dashed).
4. Goal marker at `goal_pb` with radius `goal_tol_m` when it is > 0.
5. "Demo tour" button calling `POST /api/v1/demo/tour`; replay picker from `GET /api/v1/replays`.
6. Scene dropdown: show `display_name` from `GET /api/v1/scenes` (currently shows raw ids `D01..`).
7. Optional: `favicon.ico` (the only 404 in the console).
