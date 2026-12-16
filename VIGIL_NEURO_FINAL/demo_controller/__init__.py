"""VIGIL X deterministic DEMONSTRATION system (separate from research controllers).

Everything here is labelled simulator-state-assisted: the executive reads the curated scene map, the scripted
actor trajectories and the simulator rover pose. Results from this package are demonstration results and must
never be reported as sensor-only research benchmarks or as behaviour learned by MaleCNS / P7.10.
Frozen research code (real_world_env.py, P7.10, E.6/E.7 artifacts) is reused, never modified.
"""
