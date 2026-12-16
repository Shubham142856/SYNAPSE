"""Fifteen curated demonstration scenarios (versioned). Units: metres, seconds, PyBullet z-up frame.

Every visible navigation-relevant object is a real PyBullet body. Obstacles are never removed during a run.
`checks` lists what the verifier must observe for the scenario to count as demonstrated (beyond goal + 0 contacts).
"""
from __future__ import annotations

SCENARIO_VERSION = "demo-v1.0.0"

WALL = [0.62, 0.64, 0.68, 1]
BOX = [0.55, 0.38, 0.22, 1]
BOLLARD = [0.95, 0.78, 0.1, 1]


def _box(x, y, hx, hy, hz=0.2, rgba=None, **kw):
    return {"pos": [x, y, hz], "half": [hx, hy, hz], "rgba": rgba or BOX, **kw}


SCENARIOS = [
    {"id": "D01", "title": "Static obstacle navigation",
     "capability": "Plans a collision-free route around a stationary obstacle and reaches the goal.",
     "mechanism": "Inflated occupancy grid, A* reference path, pure-pursuit tracking.",
     "statics": [_box(1.0, 0.0, 0.15, 0.25)], "goal": [2.0, 0.0], "checks": []},

    {"id": "D02", "title": "Multiple static obstacles",
     "capability": "Threads a route through several obstacles of different sizes.",
     "mechanism": "A* over a footprint-inflated grid with line-of-sight path smoothing.",
     "statics": [_box(0.8, 0.2, 0.12, 0.2), _box(1.35, -0.25, 0.15, 0.15), _box(1.9, 0.25, 0.1, 0.3, 0.15),
                 _box(2.3, -0.2, 0.05, 0.05, 0.3, BOLLARD)],
     "goal": [2.7, 0.0], "checks": []},

    {"id": "D03", "title": "Direct approaching threat",
     "capability": "Detects a cart driving straight at the rover; braking would not avoid it, so the rover backs off to gain time, then turns 90 deg and drives out of the cart's lane before resuming.",
     "mechanism": "Swept-footprint prediction over a 4 s horizon; maneuver library; braking is rejected when unsafe.",
     "actors": [{"type": "cart", "name": "cart", "half": [0.18, 0.15, 0.25],
                 "traj": {"kind": "linear", "x0": 3.4, "y0": 0.0, "vx": -0.30, "vy": 0.0, "t_start": 1.0, "t_end": 22.0}}],
     "goal": [2.8, 0.0], "max_t": 35.0, "checks": ["state:ACTIVE_ESCAPE"]},

    {"id": "D04", "title": "Lateral pedestrian crossing",
     "capability": "Predicts a pedestrian crossing the route and yields until the path is clear.",
     "mechanism": "Closest-approach / time-to-collision prediction; WAIT state with hysteresis.",
     "actors": [{"type": "pedestrian", "name": "pedestrian",
                 "traj": {"kind": "linear", "x0": 1.3, "y0": -1.4, "vx": 0.0, "vy": 0.45, "t_start": 1.0, "t_end": 9.0}}],
     "goal": [2.6, 0.0], "checks": ["state_any:WAIT|PREDICT"]},

    {"id": "D05", "title": "Moving forklift",
     "capability": "Times a crossing through a forklift lane, choosing a safe gap in its patrol.",
     "mechanism": "Oriented-footprint prediction of a periodic actor; progress vs clearance scoring.",
     "actors": [{"type": "forklift", "name": "forklift", "half": [0.30, 0.20, 0.35],
                 "traj": {"kind": "patrol", "x0": 1.4, "y0": 0.0, "axis": "y", "span": 1.2, "speed": 0.4, "phase": 0.0}}],
     "goal": [2.6, 0.0], "checks": []},

    {"id": "D06", "title": "Active escape while stationary",
     "capability": "Parked rover awaiting dispatch sees a cart heading for it; it reverses, turns 90 deg out of the lane, then completes its mission when dispatched.",
     "mechanism": "Waiting is evaluated like any maneuver; when the stationary footprint is predicted to be hit, an escape is executed.",
     "dispatch_t": 9.0,
     "actors": [{"type": "cart", "name": "cart", "half": [0.18, 0.15, 0.25],
                 "traj": {"kind": "linear", "x0": 2.4, "y0": 0.0, "vx": -0.32, "vy": 0.0, "t_start": 0.5, "t_end": 18.0}}],
     "goal": [2.0, 0.0], "max_t": 40.0, "checks": ["state:ACTIVE_ESCAPE"]},

    {"id": "D07", "title": "Blind-spot resolution",
     "capability": "Slows before an occluded area, moves to a viewpoint, looks behind the wall, discovers the hidden obstacle and replans.",
     "mechanism": "Spatial memory of unobserved zones; information-gathering viewpoint; line-of-sight reveal (simulated camera FOV).",
     "statics": [_box(1.1, 0.45, 0.05, 0.45, 0.3, WALL), _box(1.75, 0.42, 0.15, 0.15, 0.15, hidden=True)],
     "occluded_zones": [{"x0": 1.16, "x1": 2.2, "y0": 0.0, "y1": 0.95, "viewpoint": [0.95, -0.35]}],
     "goal": [2.3, 0.5], "checks": ["state:ACTIVE_SCAN", "revealed"]},

    {"id": "D08", "title": "Narrow chicane",
     "capability": "Passes a two-baffle chicane (0.60 m gaps in a 1.26 m corridor; rover 0.16 m wide) without touching walls.",
     "mechanism": "Footprint-inflated A*, turn-in-place when heading error is large, static clearance checks.",
     "statics": [_box(1.5, 0.66, 1.25, 0.03, 0.25, WALL), _box(1.5, -0.66, 1.25, 0.03, 0.25, WALL),
                 _box(1.0, -0.30, 0.03, 0.33, 0.25, WALL), _box(1.8, 0.30, 0.03, 0.33, 0.25, WALL)],
     "goal": [2.45, 0.0], "checks": []},

    {"id": "D09", "title": "Camera blackout in darkness",
     "capability": "Camera drops out at night; the rover abstains (stops) while blind and resumes only after fresh frames return.",
     "mechanism": "Sensor-health monitor on onboard frame validity/age; SENSOR_ABSTENTION then VERIFY_CLEARANCE.",
     "lux": 25, "camera_fault": {"kind": "drop", "t0": 3.0, "t1": 6.0},
     "statics": [_box(1.4, 0.0, 0.15, 0.2)], "goal": [2.6, 0.0], "checks": ["state:SENSOR_ABSTENTION", "abstained_in_fault"]},

    {"id": "D10", "title": "Frozen camera detection",
     "capability": "Camera keeps delivering an old frozen image; the rover detects the stale timestamps and stops.",
     "mechanism": "Frame-age monitor (capture timestamp not advancing) independent of image content.",
     "camera_fault": {"kind": "freeze", "t0": 2.5, "t1": 5.0},
     "statics": [_box(1.2, 0.25, 0.12, 0.15)],
     "actors": [{"type": "pedestrian", "name": "pedestrian",
                 "traj": {"kind": "linear", "x0": 1.9, "y0": -1.4, "vx": 0.0, "vy": 0.5, "t_start": 5.5, "t_end": 12.0}}],
     "goal": [2.5, 0.0], "checks": ["state:SENSOR_ABSTENTION", "abstained_in_fault"]},

    {"id": "D11", "title": "Heading disturbance and recovery",
     "capability": "A physical knock rotates the rover by ~63 deg; it detects the disturbance, re-orients and continues.",
     "mechanism": "Commanded-vs-observed heading change detector; RECOVER state; replanning from the new pose.",
     "disturbance": {"t": 3.0, "dyaw": 1.1, "dy": 0.05},
     "statics": [_box(1.8, 0.35, 0.12, 0.15)], "goal": [2.6, 0.0], "checks": ["state:RECOVER", "disturbance_detected"]},

    {"id": "D12", "title": "Non-threatening motion",
     "capability": "People walk nearby but never toward the route; the rover keeps going without needless stops.",
     "mechanism": "Prediction-based threat test (not motion-triggered braking).",
     "actors": [{"type": "pedestrian", "name": "walker_parallel",
                 "traj": {"kind": "linear", "x0": -0.3, "y0": 0.95, "vx": 0.3, "vy": 0.0, "t_start": 0.0, "t_end": 20.0}},
                {"type": "pedestrian", "name": "walker_behind",
                 "traj": {"kind": "linear", "x0": -0.7, "y0": -1.2, "vx": 0.0, "vy": 0.4, "t_start": 2.0, "t_end": 10.0}}],
     "goal": [2.6, 0.0], "checks": ["no_wait"]},

    {"id": "D13", "title": "Multiple dynamic obstacles",
     "capability": "Two pedestrians and a patrolling cart; the rover selects speeds and gaps that keep all of them clear.",
     "mechanism": "Joint swept-footprint check against every predicted actor for each candidate trajectory.",
     "actors": [{"type": "pedestrian", "name": "ped_a",
                 "traj": {"kind": "linear", "x0": 1.0, "y0": -1.4, "vx": 0.0, "vy": 0.45, "t_start": 1.0, "t_end": 10.0}},
                {"type": "pedestrian", "name": "ped_b",
                 "traj": {"kind": "linear", "x0": 1.9, "y0": 1.4, "vx": 0.0, "vy": -0.5, "t_start": 3.0, "t_end": 10.0}},
                {"type": "cart", "name": "cart", "half": [0.18, 0.15, 0.25],
                 "traj": {"kind": "patrol", "x0": 2.7, "y0": 0.0, "axis": "y", "span": 1.1, "speed": 0.35, "phase": 0.0}}],
     "goal": [3.3, 0.0], "max_t": 40.0, "checks": []},

    {"id": "D14", "title": "Escape then mission recovery",
     "capability": "While driving, a cart cuts diagonally across; the rover escapes, then replans and finishes the original mission.",
     "mechanism": "ACTIVE_ESCAPE followed by RECOVER (replanning from the escape pose) and NAVIGATE.",
     "actors": [{"type": "cart", "name": "cart", "half": [0.18, 0.15, 0.25],
                 "traj": {"kind": "linear", "x0": 2.6, "y0": 0.8, "vx": -0.304, "vy": -0.152, "t_start": 1.5, "t_end": 16.0}}],
     "goal": [2.8, 0.0], "max_t": 35.0, "checks": ["state:ACTIVE_ESCAPE", "state:RECOVER"]},

    {"id": "D15", "title": "Uneven terrain",
     "capability": "Rough, low-grip ground with rocks; the rover limits speed and keeps controlled motion.",
     "mechanism": "Terrain-roughness speed limit from onboard terrain estimate; same planner and tracker.",
     "bump_std_m": 0.012, "friction_mu": 0.45,
     "statics": [_box(1.0, 0.3, 0.1, 0.1, 0.08, [0.45, 0.42, 0.4, 1]), _box(1.7, -0.25, 0.12, 0.1, 0.08, [0.45, 0.42, 0.4, 1])],
     "goal": [2.6, 0.0], "checks": []},
]

BY_ID = {s["id"]: s for s in SCENARIOS}



