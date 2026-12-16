"""DemoEnv: curated demonstration worlds built on the frozen RealWorldEnv (subclass; the frozen file is untouched).

Additions over RealWorldEnv (documented, demo-only):
  * scene config passed directly (statics, scripted actors, start pose, lighting, terrain, camera faults);
  * continuous drive command (v [m/s], w [rad/s]) including reverse; the frozen 5-action strings still work;
  * whisker safety brake blocks forward motion only (turning / reversing away from contact stays possible);
  * optional scripted physical disturbance (yaw kick) for the heading-recovery scenario.
Physics, motor model, terrain, camera pipeline and sensor noise are the RealWorldEnv implementations.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

import numpy as np
import pybullet as pb

import real_world_env as rwe

ACTION_TABLE = {"forward": (0.35, 0.0), "slow": (0.12, 0.0), "brake": (0.0, 0.0), "left": (0.0, 1.0), "right": (0.0, -1.0)}
ROVER_HALF = (0.10, 0.08)
ROVER_RADIUS = math.hypot(*ROVER_HALF)  # 0.128 m circumscribed


# ------------------------------------------------------------------------------------------------ trajectories
class Trajectory:
    """Analytic scripted actor motion. Kinds:
    linear : start (x,y), velocity (vx,vy), active between t_start and t_end (holds position outside)
    patrol : triangle wave along axis around (x0,y0) with half-span `span`, `speed`, phase offset (s)
    static : never moves
    """

    def __init__(self, spec: dict):
        self.s = dict(spec)
        self.kind = spec["kind"]

    def pos(self, t: float) -> Tuple[float, float]:
        s = self.s
        if self.kind == "static":
            return s["x0"], s["y0"]
        if self.kind == "linear":
            ts, te = s.get("t_start", 0.0), s.get("t_end", 1e9)
            tau = min(max(t, ts), te) - ts
            return s["x0"] + s["vx"] * tau, s["y0"] + s["vy"] * tau
        if self.kind == "patrol":
            period = 4.0 * s["span"] / s["speed"]
            ph = ((t + s.get("phase", 0.0)) % period) / period  # 0..1
            u = 4 * ph - 1 if ph < 0.5 else 3 - 4 * ph            # triangle wave in [-1, 1]
            d = u * s["span"]
            return (s["x0"] + d, s["y0"]) if s["axis"] == "x" else (s["x0"], s["y0"] + d)
        raise ValueError(self.kind)

    def heading(self) -> float:
        s = self.s
        if self.kind == "linear":
            return math.atan2(s["vy"], s["vx"])
        if self.kind == "patrol":
            return 0.0 if s["axis"] == "x" else math.pi / 2
        return 0.0

    def vel(self, t: float, h: float = 0.05) -> Tuple[float, float]:
        a, b = self.pos(t - h), self.pos(t + h)
        return (b[0] - a[0]) / (2 * h), (b[1] - a[1]) / (2 * h)


class ScriptedActor:
    """Kinematic actor (pedestrian capsule or box vehicle) following a Trajectory; a solid body for contacts."""

    def __init__(self, client, spec: dict):
        self.client = client
        self.kind = spec.get("type", "cart")          # pedestrian | cart | forklift
        self.name = spec.get("name", self.kind)
        self.traj = Trajectory(spec["traj"])
        self.t = 0.0
        x, y = self.traj.pos(0.0)
        if self.kind == "pedestrian":
            self.radius = spec.get("radius", 0.14)
            shape = pb.createCollisionShape(pb.GEOM_CAPSULE, radius=self.radius, height=1.2, physicsClientId=client)
            vis = pb.createVisualShape(pb.GEOM_CAPSULE, radius=self.radius, length=1.2, rgbaColor=[0.95, 0.55, 0.1, 1],
                                       physicsClientId=client)
            self.z = 0.74
            self.geometry = {"shape": "cylinder", "radius_m": self.radius, "height_m": 1.48}
            self.footprint_r = self.radius
        else:
            half = spec.get("half", [0.18, 0.15, 0.25] if self.kind == "cart" else [0.30, 0.20, 0.35])
            shape = pb.createCollisionShape(pb.GEOM_BOX, halfExtents=half, physicsClientId=client)
            vis = pb.createVisualShape(pb.GEOM_BOX, halfExtents=half, rgbaColor=[0.9, 0.7, 0.1, 1] if self.kind == "forklift"
                                       else [0.85, 0.2, 0.15, 1], physicsClientId=client)
            self.z = half[2]
            self.geometry = {"shape": "box", "half_extents_m": list(half)}
            self.footprint_r = math.hypot(half[0], half[1])
        self.half_xy = (spec.get("half", [0.18, 0.15])[0], spec.get("half", [0.18, 0.15])[1]) if self.kind != "pedestrian" else None
        self.body = pb.createMultiBody(0, shape, vis, [x, y, self.z], pb.getQuaternionFromEuler([0, 0, self.traj.heading()]),
                                       physicsClientId=client)
        tr = self.traj.s
        self.motion_spec = {"kind": "linear_patrol", "axis": tr.get("axis", "x" if abs(tr.get("vx", 0)) >= abs(tr.get("vy", 0)) else "y"),
                            "speed_m_s": tr.get("speed", math.hypot(tr.get("vx", 0.0), tr.get("vy", 0.0))),
                            "span_m": tr.get("span"), "direction": 1}

    def update(self, dt: float) -> None:
        self.t += dt
        x, y = self.traj.pos(self.t)
        yaw = self.traj.heading()
        pb.resetBasePositionAndOrientation(self.body, [x, y, self.z], pb.getQuaternionFromEuler([0, 0, yaw]),
                                           physicsClientId=self.client)

    @property
    def body_id(self):
        return self.body


# ------------------------------------------------------------------------------------------------ env
class DemoEnv(rwe.RealWorldEnv):
    def __init__(self, cfg: dict, seed: int = 0):
        key = f"__demo_{cfg['id']}"
        rwe.SCENES[key] = {  # in-memory registration only (real_world_env.py on disk is unchanged)
            "bump_std_m": cfg.get("bump_std_m", 0.002), "friction_mu": cfg.get("friction_mu", 0.7),
            "statics": [(s["pos"], s["half"], s.get("rgba", [0.55, 0.57, 0.6, 1])) for s in cfg.get("statics", [])],
            "dynamics": [], "lighting_lux": cfg.get("lux", 400),
        }
        fault = cfg.get("camera_fault")
        super().__init__(scene=key, seed=seed, fault=fault["kind"] if fault else "none",
                         fault_start_s=fault["t0"] if fault else 0.2, fault_end_s=fault["t1"] if fault else 0.5)
        self.cfg = cfg
        self.static_specs = [dict(s) for s in cfg.get("statics", [])]
        # Demo-only chassis model: the frozen env's rover is a sliding box that, under per-substep horizontal velocity
        # forcing, can pivot onto its tail on heightfield micro-bumps (observed up to 78 deg tilt during demo verification,
        # no obstacle contact). A 4-wheel chassis resists that, so pitch/roll inertia is raised; yaw inertia is unchanged.
        pb.changeDynamics(self.rover, -1, localInertiaDiagonal=[1.0, 1.0, 0.0055], physicsClientId=self.client)
        sx, sy, syaw = cfg.get("start", (0.0, 0.0, 0.0))
        pb.resetBasePositionAndOrientation(self.rover, [sx, sy, 0.05], pb.getQuaternionFromEuler([0, 0, syaw]),
                                           physicsClientId=self.client)
        self.actors: List[ScriptedActor] = []
        for a in cfg.get("actors", []):
            act = ScriptedActor(self.client, a)
            self.actors.append(act)
            self._dynamic_objs.append(act)
            self._static_bodies.append(act.body)
        self.solids = list(self._static_bodies)
        self._disturb = cfg.get("disturbance")
        self._disturb_done = False
        self.last_command = (0.0, 0.0)
        self._packet = None
        self._queue = []
        self._update_camera()

    # continuous-command step (mirrors RealWorldEnv.step; physics/sensor models reused)
    def step(self, action):
        if isinstance(action, str):
            v_cmd, w_cmd = ACTION_TABLE[action]
        elif hasattr(action, "v"):
            v_cmd, w_cmd = float(action.v), float(action.w)
        else:
            v_cmd, w_cmd = float(action[0]), float(action[1])
        v_cmd = float(np.clip(v_cmd, -0.25, 0.35))
        w_cmd = float(np.clip(w_cmd, -1.3, 1.3))
        if any(self.whiskers()) and v_cmd > 0:
            v_cmd = 0.0  # tactile protection: no forward motion into contact
        self.last_command = (v_cmd, w_cmd)

        dt_ctrl = 1.0 / self.CTRL_HZ
        prev_speed = self._prev_speed
        actual_speed = self._motor.update(v_cmd, dt_ctrl)
        self._prev_speed = actual_speed
        ang_acc = np.zeros(3)
        for _ in range(self.STEPS_PER_CTRL):
            _, yaw = self.pose()
            pb.resetBaseVelocity(self.rover, [actual_speed * math.cos(yaw), actual_speed * math.sin(yaw), 0], [0, 0, w_cmd],
                                 physicsClientId=self.client)
            pb.stepSimulation(physicsClientId=self.client)
            _, av = pb.getBaseVelocity(self.rover, physicsClientId=self.client)
            ang_acc += np.asarray(av, dtype=float)
            touching = any(pb.getContactPoints(self.rover, o, physicsClientId=self.client) for o in self.solids)
            self._events += int(touching and not self._touch)
            self._touch = touching
        av_mean = ang_acc / self.STEPS_PER_CTRL
        _, yaw = self.pose()
        gz = float(av_mean[2])
        gy = float(-math.sin(yaw) * av_mean[0] + math.cos(yaw) * av_mean[1])
        ax = (actual_speed - prev_speed) / dt_ctrl
        if self._sensor_model is not None:
            self._last_imu = self._sensor_model.imu(gz, ax, dt_ctrl, true_gyro_y_rad_s=gy)
            el = self._sensor_model.encoder(actual_speed, 0.032, dt_ctrl, side="left")
            er = self._sensor_model.encoder(actual_speed, 0.032, dt_ctrl, side="right")
            self._last_enc_speed = 0.5 * (el["delta_rad"] + er["delta_rad"]) * 0.032 / dt_ctrl
        else:
            self._last_imu = {"gyro_z_rad_s": gz, "gyro_y_rad_s": gy, "accel_x_m_s2": ax}
            self._last_enc_speed = float(actual_speed)
        for obj in self._dynamic_objs:
            obj.update(dt_ctrl)
        self._tick += 1
        self._apply_disturbance()
        self._update_camera()
        return self.observe()

    def _apply_disturbance(self) -> None:
        d = self._disturb
        if not d or self._disturb_done or self._tick / self.CTRL_HZ < d["t"]:
            return
        (x, y, z), yaw = self.pose()
        pb.resetBasePositionAndOrientation(self.rover, [x, y + d.get("dy", 0.0), z],
                                           pb.getQuaternionFromEuler([0, 0, yaw + d["dyaw"]]), physicsClientId=self.client)
        self._disturb_done = True

    # ---- helpers for the (simulator-state-assisted) demo executive and the verifier ----
    def true_pose(self) -> Tuple[float, float, float]:
        (x, y, _), yaw = self.pose()
        return x, y, yaw

    def min_clearance(self) -> float:
        best = 9.0
        for b in self.solids:
            pts = pb.getClosestPoints(self.rover, b, 1.0, physicsClientId=self.client)
            for p in pts:
                best = min(best, p[8])
        return best

    def tilt_rad(self) -> float:
        _, q = pb.getBasePositionAndOrientation(self.rover, physicsClientId=self.client)
        r, p, _ = pb.getEulerFromQuaternion(q)
        return max(abs(r), abs(p))
