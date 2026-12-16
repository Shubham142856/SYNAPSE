"""Deterministic planning primitives: inflated grid, A*, path smoothing, pure pursuit, footprint geometry."""
from __future__ import annotations

import heapq
import math
from typing import List, Optional, Sequence, Tuple

import numpy as np

from .world import ROVER_RADIUS

INFLATE = ROVER_RADIUS + 0.12  # > whisker reach hypot(0.20, 0.07)=0.212 m, so tactile brake never trips on a planned route


def rect_dist(px: float, py: float, cx: float, cy: float, hx: float, hy: float, yaw: float = 0.0) -> float:
    """Distance from a point to a (rotated) rectangle; 0 inside."""
    dx, dy = px - cx, py - cy
    if yaw:
        c, s = math.cos(-yaw), math.sin(-yaw)
        dx, dy = c * dx - s * dy, s * dx + c * dy
    return math.hypot(max(abs(dx) - hx, 0.0), max(abs(dy) - hy, 0.0))


class StaticMap:
    def __init__(self, boxes: Sequence[dict], bounds=(-1.2, 4.2, -2.0, 2.0), res: float = 0.04):
        self.boxes = list(boxes)
        self.x0, self.x1, self.y0, self.y1 = bounds
        self.res = res
        self.nx = int(round((self.x1 - self.x0) / res)) + 1
        self.ny = int(round((self.y1 - self.y0) / res)) + 1
        xs = self.x0 + np.arange(self.nx) * res
        ys = self.y0 + np.arange(self.ny) * res
        self.X, self.Y = np.meshgrid(xs, ys, indexing="ij")
        self.dist = np.full(self.X.shape, 9.0)
        for b in self.boxes:
            self._add(b)

    def _add(self, b: dict) -> None:
        (cx, cy, _), (hx, hy, _) = b["pos"], b["half"]
        d = np.hypot(np.maximum(np.abs(self.X - cx) - hx, 0.0), np.maximum(np.abs(self.Y - cy) - hy, 0.0))
        self.dist = np.minimum(self.dist, d)

    def add_box(self, b: dict) -> None:
        self.boxes.append(b)
        self._add(b)

    def clearance(self, x: float, y: float) -> float:
        """Exact distance from point to nearest static box (rover centre), minus rover radius."""
        best = 9.0
        for b in self.boxes:
            (cx, cy, _), (hx, hy, _) = b["pos"], b["half"]
            best = min(best, rect_dist(x, y, cx, cy, hx, hy))
        return best - ROVER_RADIUS

    def free(self, i: int, j: int) -> bool:
        return 0 <= i < self.nx and 0 <= j < self.ny and self.dist[i, j] > INFLATE

    def cell(self, x: float, y: float) -> Tuple[int, int]:
        return int(round((x - self.x0) / self.res)), int(round((y - self.y0) / self.res))

    def xy(self, i: int, j: int) -> Tuple[float, float]:
        return self.x0 + i * self.res, self.y0 + j * self.res

    def _nearest_free(self, c: Tuple[int, int]) -> Tuple[int, int]:
        if self.free(*c):
            return c
        for r in range(1, 25):
            best = None
            for di in range(-r, r + 1):
                for dj in (-r, r) if abs(di) != r else range(-r, r + 1):
                    n = (c[0] + di, c[1] + dj)
                    if self.free(*n):
                        d = di * di + dj * dj
                        if best is None or d < best[0]:
                            best = (d, n)
            if best:
                return best[1]
        return c

    def astar(self, start: Tuple[float, float], goal: Tuple[float, float]) -> Optional[List[Tuple[float, float]]]:
        s, g = self._nearest_free(self.cell(*start)), self._nearest_free(self.cell(*goal))
        openq = [(0.0, 0.0, s)]
        came = {s: None}
        cost = {s: 0.0}
        moves = [(1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0), (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414)]
        while openq:
            _, c0, cur = heapq.heappop(openq)
            if cur == g:
                break
            if c0 > cost.get(cur, 1e18) + 1e-9:
                continue
            for di, dj, w in moves:
                n = (cur[0] + di, cur[1] + dj)
                if not self.free(*n):
                    continue
                # mild preference for larger clearance keeps paths away from walls
                pen = 0.35 * max(0.0, 0.30 - float(self.dist[n])) / 0.30
                nc = c0 + w * (1.0 + pen)
                if nc < cost.get(n, 1e18):
                    cost[n] = nc
                    came[n] = cur
                    h = math.hypot(n[0] - g[0], n[1] - g[1])
                    heapq.heappush(openq, (nc + h, nc, n))
        if g not in came:
            return None
        cells = []
        c = g
        while c is not None:
            cells.append(c)
            c = came[c]
        cells.reverse()
        pts = [self.xy(*c) for c in cells]
        pts[0] = start
        pts[-1] = tuple(goal)
        return self.smooth(pts)

    def segment_free(self, a, b) -> bool:
        n = max(2, int(math.hypot(b[0] - a[0], b[1] - a[1]) / (self.res * 0.5)))
        for k in range(n + 1):
            x = a[0] + (b[0] - a[0]) * k / n
            y = a[1] + (b[1] - a[1]) * k / n
            i, j = self.cell(x, y)
            if not (0 <= i < self.nx and 0 <= j < self.ny) or self.dist[i, j] <= INFLATE + 0.01:
                return False
        return True

    def smooth(self, pts):
        out = [pts[0]]
        i = 0
        while i < len(pts) - 1:
            j = len(pts) - 1
            while j > i + 1 and not self.segment_free(pts[i], pts[j]):
                j -= 1
            out.append(pts[j])
            i = j
        return densify(out, 0.05)


def densify(pts, step):
    out = [pts[0]]
    for a, b in zip(pts[:-1], pts[1:]):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        n = max(1, int(L / step))
        for k in range(1, n + 1):
            out.append((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n))
    return out


def wrap(a: float) -> float:
    return (a + math.pi) % (2 * math.pi) - math.pi


def advance_index(path, idx: int, x: float, y: float, window: int = 30) -> int:
    best, bi = 1e9, idx
    for k in range(idx, min(len(path), idx + window)):
        d = (path[k][0] - x) ** 2 + (path[k][1] - y) ** 2
        if d < best:
            best, bi = d, k
    return bi


def pursuit(path, idx: int, x: float, y: float, yaw: float, vmax: float, lookahead: float = 0.28):
    """Differential-drive pure pursuit; rotates in place when the heading error is large. Returns (v, w, idx)."""
    idx = advance_index(path, idx, x, y)
    tgt = path[-1]
    for k in range(idx, len(path)):
        if math.hypot(path[k][0] - x, path[k][1] - y) >= lookahead:
            tgt = path[k]
            break
    err = wrap(math.atan2(tgt[1] - y, tgt[0] - x) - yaw)
    dgoal = math.hypot(path[-1][0] - x, path[-1][1] - y)
    if abs(err) > 0.6:
        return 0.0, math.copysign(1.1, err), idx
    v = vmax * max(0.35, math.cos(err) ** 2)
    v = min(v, 0.7 * dgoal + 0.06)
    return v, float(np.clip(2.4 * err, -1.2, 1.2)), idx


