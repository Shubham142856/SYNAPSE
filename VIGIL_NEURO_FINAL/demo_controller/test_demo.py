"""Demonstration system tests: scenario sanity, determinism, and real-physics runs of representative scenarios."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from demo_controller.run_demo import run_episode  # noqa: E402
from demo_controller.scenarios import SCENARIOS, BY_ID  # noqa: E402
from demo_controller.planning import StaticMap  # noqa: E402


class TestScenarios(unittest.TestCase):
    def test_fifteen_unique(self):
        self.assertEqual([s["id"] for s in SCENARIOS], [f"D{i:02d}" for i in range(1, 16)])

    def test_goal_reachable_in_static_map(self):
        for s in SCENARIOS:
            m = StaticMap(s.get("statics", []))   # including hidden obstacles: the scene must be solvable
            self.assertIsNotNone(m.astar(tuple(s.get("start", (0, 0, 0))[:2]), tuple(s["goal"])), s["id"])


class TestRuns(unittest.TestCase):
    def test_representative_scenarios_pass(self):
        for sid in ("D01", "D03", "D06", "D07", "D09", "D11", "D12"):
            r = run_episode(sid, 7000)
            self.assertTrue(r["passed"], f"{sid}: {r['checks']} {r['states']} contacts={r['contacts']}")
            self.assertEqual(r["contacts"], 0, sid)

    def test_deterministic(self):
        a, b = run_episode("D04", 7001), run_episode("D04", 7001)
        self.assertEqual(a["states"], b["states"])
        self.assertEqual(a["final_xy"], b["final_xy"])


if __name__ == "__main__":
    unittest.main()
