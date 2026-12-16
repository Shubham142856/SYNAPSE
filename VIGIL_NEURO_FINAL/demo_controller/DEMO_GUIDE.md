# VIGIL X demonstration guide

## Start everything (one command, from the repo root)

```powershell
.\launch_vigil_demo.ps1
```

This starts the PyBullet backend (port 8765) and the AURORA studio (port 4173), then opens the browser.
In the studio: **Simulation Provider -> Live**, choose a scene `D01`..`D15`, controller
**[DEMO] VIGIL Deterministic Executive** (the default), then **Start**. **Reset** loads the next seed.

Automatic tour of all 15 scenarios (about 4 minutes):
`Invoke-RestMethod -Method Post http://127.0.0.1:8765/api/v1/demo/tour`

Fallback without live physics: `GET http://127.0.0.1:8765/api/v1/replays` lists recorded actual runs.

## What to say for each scenario (all verified 30/30 on fresh seeds)

| ID | Show | Watch for (`executive_state`) |
|---|---|---|
| D01 | Route around a single box | NAVIGATE |
| D02 | Threading four obstacles | NAVIGATE |
| D03 | Cart drives straight at the rover; braking is not enough | THREAT_DETECTED -> PREDICT/WAIT -> ACTIVE_ESCAPE (reverse, then 90 deg turn-and-advance) -> RECOVER |
| D04 | Pedestrian crosses the route | WAIT until the predicted crossing clears |
| D05 | Forklift patrolling a lane | PREDICT / timing a gap |
| D06 | Parked rover, cart heading for it | ACTIVE_ESCAPE while on standby, then the mission at dispatch |
| D07 | Hidden box behind a wall | ACTIVE_SCAN: viewpoint, look, reveal, replan |
| D08 | Two-baffle chicane | NAVIGATE with turn-in-place |
| D09 | Night + camera blackout | SENSOR_ABSTENTION (stays put), VERIFY_CLEARANCE, resume |
| D10 | Frozen camera (stale timestamps) | SENSOR_ABSTENTION while frames are stale |
| D11 | Physical knock rotates the rover by 63 deg | RECOVER (re-orient), continue |
| D12 | People walking nearby but not toward the route | never stops (no WAIT) |
| D13 | Two pedestrians + patrolling cart | PREDICT/WAIT gaps |
| D14 | Cart cuts across mid-mission | ACTIVE_ESCAPE then RECOVER and finish |
| D15 | Rough, low-grip terrain with rocks | reduced speed, controlled motion |

## Honesty line for the presentation

"Demonstration mode is a deterministic, simulator-state-assisted controller: it knows the scene map and the scripted
actor paths. Its decisions are algorithmic (A*, prediction, maneuver selection), not learned by MaleCNS. Research
results (P7.10, E.6, E.7) are reported separately and unchanged."

## Re-verify

```powershell
.tools\rover-env-20261209\python.exe -B VIGIL_NEURO_FINAL\demo_controller\run_demo.py verify --seeds 30 --seed-base 7000 --tag final_v2   # 12 workers, ~2 min
```

