"""Deterministic finite-state executive for the demonstration rover (SIMULATOR-STATE-ASSISTED).

Inputs it uses (all documented, all privileged except camera health):
  * curated static map (hidden obstacles excluded until revealed by a simulated line-of-sight camera check),
  * scripted actor trajectories (known analytically, as allowed for the demo controller),
  * simulator rover pose,
  * onboard camera frame validity / age (real observation fields) for sensor-health abstention,
  * onboard terrain roughness estimate for the speed limit.
No randomness: identical inputs give identical decisions.

States: NAVIGATE THREAT_DETECTED PREDICT BRAKE WAIT ACTIVE_ESCAPE ACTIVE_SCAN SENSOR_ABSTENTION VERIFY_CLEARANCE
        RECOVER GOAL_REACHED FAILED
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Tuple

import pybullet as pb

from .planning import StaticMap, advance_index, pursuit, rect_dist, wrap
from .world import ROVER_RADIUS, Trajectory

DT_R = 0.1           # rollout step [s]
HORIZON = 4.0        # prediction horizon [s]
DYN_MARGIN = 0.06    # required predicted clearance to actors for a feasible candidate [m]
NAV_MARGIN = 0.10    # stricter clearance for unconstrained full-speed navigation [m]
STATIC_MARGIN = 0.012
GOAL_TOL = 0.15
FRESH_AGE_S = 0.35   # camera frame older than this = stale
FRESH_TICKS = 10     # consecutive fresh ticks (0.5 s) before leaving abstention
WAIT_RELEASE = 3     # consecutive clear ticks before leaving WAIT (hysteresis)


@dataclass
class DemoCommand:
    v: float
    w: float
    label: str
    state: str
    reason: str
    telemetry: Dict = field(default_factory=dict)


def label_for(v: float, w: float) -> str:
    if abs(w) > 0.6:
        return "left" if w > 0 else "right"
    if v >= 0.2:
        return "forward"
    if v > 0.02:
        return "slow"
    return "brake"  # includes reverse (contract action enum has no reverse; true (v, w) is in action_reason)


@dataclass
class Maneuver:
    name: str
    fn: Callable[[float], Tuple[float, float]]
    active_s: float


def maneuver_library() -> List[Maneuver]:
    lib: List[Maneuver] = []
    for side, s in (("left", 1.0), ("right", -1.0)):
        lib.append(Maneuver(f"arc_{side}", lambda tau, s=s: (0.25, 1.0 * s) if tau < 1.4 else (0.0, 0.0), 1.4))
        for tt, ta in ((0.7, 1.2), (1.3, 1.2), (1.3, 1.8), (0.7, 1.8)):
            lib.append(Maneuver(f"turn_{side}_{tt:.1f}s_advance_{ta:.1f}s",
                                lambda tau, s=s, tt=tt, ta=ta: (0.0, 1.2 * s) if tau < tt else ((0.32, 0.0) if tau < tt + ta else (0.0, 0.0)),
                                tt + ta))
    lib.append(Maneuver("reverse", lambda tau: (-0.2, 0.0) if tau < 1.6 else (0.0, 0.0), 1.6))
    lib.append(Maneuver("forward_escape", lambda tau: (0.35, 0.0) if tau < 1.6 else (0.0, 0.0), 1.6))
    return lib


class DemoExecutive:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.goal = tuple(cfg["goal"])
        self.max_t = cfg.get("max_t", 30.0)
        self.dispatch_t = cfg.get("dispatch_t", 0.0)
        self.statics = [s for s in cfg.get("statics", [])]
        self.hidden = [(i, s) for i, s in enumerate(self.statics) if s.get("hidden")]
        self.map = StaticMap([s for s in self.statics if not s.get("hidden")])
        self.actors = [{"name": a.get("name", a.get("type")), "traj": Trajectory(a["traj"]), "type": a.get("type", "cart"),
                        "half": a.get("half"), "r": a.get("radius", 0.14)} for a in cfg.get("actors", [])]
        self.zones = [dict(z, observed=False) for z in cfg.get("occluded_zones", [])]
        self.lib = maneuver_library()
        self.path: Optional[List[Tuple[float, float]]] = None
        self.idx = 0
        self.state = "NAVIGATE"
        self.states_visited: List[str] = []
        self.events: List[str] = []
        self.flags: set = set()
        self.abstaining = False
        self.fresh_run = 0
        self.verify_pending = False
        self.committed: Optional[Tuple[Maneuver, float]] = None
        self.clear_run = 0
        self.prev_pose: Optional[Tuple[float, float, float]] = None
        self.prev_w = 0.0
        self.recover_heading = False
        self.scan: Optional[dict] = None
        self.done = False

    # ------------------------------------------------------------------ helpers
    def _replan(self, x, y, why, goal=None):
        g = goal or self.goal
        p = self.map.astar((x, y), g)
        self.path = p if p else [(x, y), g]
        self.idx = 0
        self.events.append(f"replan:{why}")

    def _actor_clear(self, a, x, y, t) -> float:
        ax, ay = a["traj"].pos(t)
        if a["type"] == "pedestrian":
            return math.hypot(x - ax, y - ay) - a["r"] - ROVER_RADIUS
        hx, hy = a["half"][0], a["half"][1]
        return rect_dist(x, y, ax, ay, hx, hy, a["traj"].heading()) - ROVER_RADIUS

    def _rollout(self, name, policy, x, y, yaw, t, keep_pts=True):
        min_dyn, min_dyn_t, who = 9.0, None, None
        for a in self.actors:
            c = self._actor_clear(a, x, y, t)
            if c < min_dyn:
                min_dyn, min_dyn_t, who = c, 0.0, a["name"]
        min_st = self.map.clearance(x, y)
        pts = [(x, y)]
        acts = []
        n = int(HORIZON / DT_R)
        for k in range(n):
            tau = k * DT_R
            v, w = policy(tau, x, y, yaw)
            if k % 5 == 0:
                acts.append(label_for(v, w))
            yaw_mid = yaw + 0.5 * w * DT_R
            x += v * math.cos(yaw_mid) * DT_R
            y += v * math.sin(yaw_mid) * DT_R
            yaw += w * DT_R
            tt = t + tau + DT_R
            for a in self.actors:
                c = self._actor_clear(a, x, y, tt)
                if c < min_dyn:
                    min_dyn, min_dyn_t, who = c, tau + DT_R, a["name"]
            min_st = min(min_st, self.map.clearance(x, y))
            if keep_pts and k % 3 == 2:
                pts.append((x, y))
        return {"name": name, "min_dyn": min_dyn, "t_min": min_dyn_t, "who": who, "min_static": min_st, "pts": pts,
                "acts": acts, "end": (x, y, yaw)}

    def _feasible(self, r, margin=DYN_MARGIN, static=True) -> bool:
        # route-following candidates are static-safe by construction (inflated A*); static check is for off-route maneuvers
        return r["min_dyn"] > margin and (not static or r["min_static"] > STATIC_MARGIN)

    def _follow_policy(self, vmax):
        path, idx0 = self.path, self.idx
        st = {"idx": idx0}

        def pol(tau, x, y, yaw):
            v, w, st["idx"] = pursuit(path, st["idx"], x, y, yaw, vmax)
            return v, w
        return pol

    def _reveal(self, env, x, y, yaw) -> None:
        if not self.hidden:
            return
        cam = [x + 0.09 * math.cos(yaw), y + 0.09 * math.sin(yaw), 0.14]
        for i, s in list(self.hidden):
            tx, ty = s["pos"][0], s["pos"][1]
            bearing = wrap(math.atan2(ty - cam[1], tx - cam[0]) - yaw)
            if abs(bearing) > math.radians(33) or math.hypot(tx - cam[0], ty - cam[1]) > 3.0:
                continue
            body = env._static_bodies[i]
            hit = pb.rayTest(cam, [tx, ty, min(0.12, s["pos"][2])], physicsClientId=env.client)[0][0]
            if hit == body:
                self.hidden.remove((i, s))
                self.map.add_box(s)
                self.flags.add("revealed")
                self.events.append(f"revealed hidden obstacle at ({tx:.2f},{ty:.2f})")
                self._replan(x, y, "hidden obstacle revealed",
                             goal=tuple(self.scan["zone"]["viewpoint"]) if self.scan and self.scan["phase"] == "goto" else None)

    def _zone_ahead(self, x, y):
        if not self.path:
            return None
        for z in self.zones:
            if z["observed"]:
                continue
            for px, py in self.path[self.idx:self.idx + 30]:
                if z["x0"] <= px <= z["x1"] and z["y0"] <= py <= z["y1"]:
                    return z
        return None

    def _cmd(self, v, w, state, reason, cands=None, extra=None) -> DemoCommand:
        if state != self.state or not self.states_visited:
            self.states_visited.append(state)
        self.state = state
        tel = {"executive_state": state, "candidates": cands or [], **(extra or {})}
        return DemoCommand(v, w, label_for(v, w), state, reason, tel)

    @staticmethod
    def _cand_json(r, selected, feasible):
        return {"id": r["name"], "action_sequence": r["acts"], "points_pb": [[round(px, 3), round(py, 3)] for px, py in r["pts"]],
                "score": None, "predicted_risk": round(max(0.0, -r["min_dyn"] + 0.3), 3), "min_clearance_m": round(r["min_dyn"], 3),
                "selected": selected, "feasible": feasible}

    # ------------------------------------------------------------------ main step
    def act(self, env, obs) -> DemoCommand:
        t = float(obs["time_s"])
        x, y, yaw = env.true_pose()
        out = self._decide(env, obs, t, x, y, yaw)
        self.prev_pose, self.prev_w = (x, y, yaw), out.w
        return out

    def _decide(self, env, obs, t, x, y, yaw) -> DemoCommand:
        if self.path is None:
            self._replan(x, y, "initial plan")
        # physical disturbance: observed heading change inconsistent with the commanded turn
        if self.prev_pose is not None:
            expected = self.prev_pose[2] + self.prev_w / 20.0
            jump = wrap(yaw - expected)
            if abs(jump) > 0.35:
                self.flags.add("disturbance_detected")
                self.events.append(f"disturbance: heading jumped {math.degrees(jump):.0f} deg")
                self.recover_heading = True
                self._replan(x, y, "disturbance")
        dgoal = math.hypot(self.goal[0] - x, self.goal[1] - y)
        if dgoal <= GOAL_TOL and t >= self.dispatch_t:
            self.done = True
            return self._cmd(0.0, 0.0, "GOAL_REACHED", f"goal reached ({dgoal:.2f} m)")
        if t > self.max_t:
            self.done = True
            return self._cmd(0.0, 0.0, "FAILED", "time budget exhausted")

        # ---- sensor health (real onboard observation fields)
        age = obs.get("frame_age_s")
        fresh = bool(obs.get("frame_valid")) and age is not None and age <= FRESH_AGE_S
        if not fresh:
            self.abstaining, self.fresh_run = True, 0
            why = "camera unavailable" if not obs.get("frame_valid") else f"camera frames stale (age {age:.2f} s)"
            return self._cmd(0.0, 0.0, "SENSOR_ABSTENTION", f"{why}: holding position until fresh frames return")
        if self.abstaining:
            self.fresh_run += 1
            if self.fresh_run < FRESH_TICKS:
                return self._cmd(0.0, 0.0, "SENSOR_ABSTENTION", f"fresh frames returning ({self.fresh_run}/{FRESH_TICKS})")
            self.abstaining, self.verify_pending = False, True

        self._reveal(env, x, y, yaw)
        vmax = 0.22 if (obs.get("terrain_bump_rms_m") or 0.0) > 0.006 else 0.35
        self.idx = advance_index(self.path, self.idx, x, y)
        if math.hypot(self.path[self.idx][0] - x, self.path[self.idx][1] - y) > 0.25 and self.committed is None:
            self._replan(x, y, "off path")

        # ---- behaviour layer: what we would like to do
        behaviour, nominal = "NAVIGATE", None
        if t < self.dispatch_t:
            behaviour, nominal = "STANDBY", (lambda tau, *_: (0.0, 0.0))
        elif self.recover_heading:
            tgt = self.path[min(len(self.path) - 1, self.idx + 6)]
            err = wrap(math.atan2(tgt[1] - y, tgt[0] - x) - yaw)
            if abs(err) < 0.15:
                self.recover_heading = False
            else:
                behaviour = "RECOVER"
                nominal = (lambda tau, *_, s=math.copysign(1.1, err), d=abs(err) / 1.1: (0.0, s) if tau < d else (0.0, 0.0))
        if behaviour == "NAVIGATE":
            if self.scan is None:
                z = self._zone_ahead(x, y)
                if z is not None:
                    self.scan = {"zone": z, "phase": "goto", "hold": 0}
                    self.events.append("blind spot ahead: starting active scan")
                    self._replan(x, y, "scan viewpoint", goal=tuple(z["viewpoint"]))
            if self.scan is not None:
                behaviour = "ACTIVE_SCAN"
                z = self.scan["zone"]
                vx, vy = z["viewpoint"]
                if self.scan["phase"] == "goto" and math.hypot(vx - x, vy - y) < 0.10:
                    self.scan["phase"] = "look"
                if self.scan["phase"] == "look":
                    cx, cy = (z["x0"] + z["x1"]) / 2, (z["y0"] + z["y1"]) / 2
                    err = wrap(math.atan2(cy - y, cx - x) - yaw)
                    if abs(err) < 0.12:
                        self.scan["hold"] += 1
                        nominal = lambda tau, *_: (0.0, 0.0)  # noqa: E731
                        if self.scan["hold"] >= 6:
                            z["observed"] = True
                            self.events.append("occluded zone observed")
                            self.scan = None
                            self._replan(x, y, "scan complete")
                            behaviour = "NAVIGATE"
                    else:
                        nominal = (lambda tau, *_, s=math.copysign(0.9, err), d=abs(err) / 0.9: (0.0, s) if tau < d else (0.0, 0.0))
        nominal_mk = None
        if nominal is None:  # route following: policies are stateful, so build a fresh one for the real command
            spd = 0.18 if behaviour == "ACTIVE_SCAN" else vmax
            nominal_mk = lambda spd=spd: self._follow_policy(spd)  # noqa: E731
            nominal = nominal_mk()

        # ---- committed escape (hysteresis)
        if self.committed is not None:
            m, t0 = self.committed
            tau0 = t - t0
            if tau0 < m.active_s:
                r = self._rollout(m.name, lambda tau, *_: m.fn(tau0 + tau), x, y, yaw, t)
                if self._feasible(r):
                    v, w = m.fn(tau0)
                    return self._cmd(v, w, "ACTIVE_ESCAPE", f"executing {m.name} ({tau0:.1f}/{m.active_s:.1f} s); "
                                     f"predicted min clearance {r['min_dyn']:.2f} m", [self._cand_json(r, True, True)])
            self.committed = None
            self.flags.add("escaped")
            self._replan(x, y, "post-escape recovery")
            self.states_visited.append("RECOVER")
            return self._cmd(0.0, 0.0, "RECOVER", "threat passed: replanned route from escape pose, resuming mission")

        # ---- safety layer: predict every candidate against every actor
        verify = self.verify_pending
        self.verify_pending = False
        nom = self._rollout(f"nominal_{behaviour.lower()}", nominal, x, y, yaw, t)
        cands = [nom]
        nav_ok = self._feasible(nom, NAV_MARGIN, static=False)
        if nav_ok and self.state in ("WAIT", "PREDICT") and behaviour == "NAVIGATE":
            self.clear_run += 1
            nav_ok = self.clear_run >= WAIT_RELEASE
        elif not nav_ok:
            self.clear_run = 0
        if nav_ok:
            v, w = (nominal_mk() if nominal_mk else nominal)(0.0, x, y, yaw)
            st = behaviour if behaviour != "STANDBY" else "WAIT"
            rsn = {"NAVIGATE": f"following A* route, {len(self.path) - self.idx} waypoints left, goal {dgoal:.2f} m",
                   "STANDBY": f"standby: awaiting dispatch at t={self.dispatch_t:.1f} s", "RECOVER": "re-orienting after disturbance",
                   "ACTIVE_SCAN": f"blind spot: {self.scan['phase'] if self.scan else 'done'} (viewpoint / look behind occluder)"}[behaviour]
            if verify:
                st, rsn = "VERIFY_CLEARANCE", "camera restored: predicted route verified clear, resuming"
            return self._cmd(v, w, st, rsn, [self._cand_json(nom, True, True)])

        threat = f"{nom['who']} predicted within {max(nom['min_dyn'], 0):.2f} m in {nom['t_min'] or 0.0:.1f} s"
        first = self.state in ("NAVIGATE", "ACTIVE_SCAN", "VERIFY_CLEARANCE")
        if first:
            self.states_visited.append("THREAT_DETECTED")
            self.events.append(f"threat: {threat}")
        if behaviour == "NAVIGATE":
            for vm in (0.2, 0.1):
                r = self._rollout(f"follow_{vm:.2f}", self._follow_policy(vm), x, y, yaw, t)
                cands.append(r)
                if self._feasible(r, NAV_MARGIN, static=False) and self.state != "WAIT":
                    v, w = self._follow_policy(vm)(0.0, x, y, yaw)
                    return self._cmd(v, w, "PREDICT", f"slowing to {vm:.2f} m/s: {threat}",
                                     [self._cand_json(c, c is r, self._feasible(c)) for c in cands])
        wait = self._rollout("wait", lambda tau, *_: (0.0, 0.0), x, y, yaw, t)
        cands.append(wait)
        if self._feasible(wait):
            return self._cmd(0.0, 0.0, "WAIT", f"yielding: {threat}; stationary footprint stays clear",
                             [self._cand_json(c, c is wait, self._feasible(c)) for c in cands])
        best, best_s = None, -1e9
        for m in self.lib:
            r = self._rollout(m.name, lambda tau, *_, m=m: m.fn(tau), x, y, yaw, t)
            cands.append(r)
            if self._feasible(r):
                ex, ey, _ = r["end"]
                prog = dgoal - math.hypot(self.goal[0] - ex, self.goal[1] - ey)
                s = min(r["min_dyn"], 0.5) + 0.25 * prog - 0.03 * m.active_s
                if s > best_s:
                    best, best_s = (m, r), s
        if best is not None:
            m, r = best
            self.committed = (m, t)
            self.events.append(f"active escape: {m.name} ({threat})")
            v, w = m.fn(0.0)
            return self._cmd(v, w, "ACTIVE_ESCAPE", f"waiting is unsafe ({wait['who']} would reach the stationary rover in "
                             f"{wait['t_min'] or 0.0:.1f} s); selected {m.name}, predicted clearance {r['min_dyn']:.2f} m",
                             [self._cand_json(c, c is r, self._feasible(c)) for c in cands])
        # nothing feasible: best-effort maximum clearance
        r = max(cands, key=lambda c: c["min_dyn"])
        pol = next((mm for mm in self.lib if mm.name == r["name"]), None)
        v, w = pol.fn(0.0) if pol else (0.0, 0.0)
        return self._cmd(v, w, "BRAKE" if pol is None else "ACTIVE_ESCAPE",
                         f"no candidate meets margin; best effort {r['name']} (clearance {r['min_dyn']:.2f} m)",
                         [self._cand_json(c, c is r, False) for c in cands])



