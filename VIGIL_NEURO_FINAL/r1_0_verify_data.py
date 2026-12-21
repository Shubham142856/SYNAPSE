#!/usr/bin/env python3
"""R1.0 data integrity check: re-hash every file listed in runs/**/SHA256.json, check git/LFS state,
record the environment and the hashes of frozen reference artifacts. Read-only except for its own output file.

Output: runs/r1-0-repro-v1/data_integrity.json
"""
from __future__ import annotations

import hashlib
import json
import os
import platform
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "runs" / "r1-0-repro-v1" / "data_integrity.json"

# Frozen artifacts the research rules say must not change. Globs are relative to ROOT.
FROZEN_GLOBS = {
    "p710_checkpoints": "runs/p710-gpu/**/p710_weights.npz",
    "malecns_graph_caches":"data/male-cns-v1.0/cache/*.npz",
    "stage5_checkpoints": "runs/e5-stage5-full-v1/ckpts/*/weights_v2.npz",
    "stage5_dataset": "runs/e5-stage5-full-v1/e5_stage5_sequences.npz",
    "e7_looming_dataset": "runs/e7-looming-benchmark-v1/looming_sequences.npz",
    "relaydn_build": "runs/e6-relaydn-build-v1/build.json",
    "simulator_env": "VIGIL_NEURO_FINAL/real_world_env.py",
    "studio_neuroai_weights": "data/neuroai/*.npz",
}


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def git(*args: str) -> str:
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)
    return (r.stdout + r.stderr).strip()


def resolve(manifest_dir: Path, key: str) -> Path | None:
    k = key.replace("\\", "/")
    for base in (ROOT, manifest_dir):
        p = base / k
        if p.is_file():
            return p
    return None


def check_manifests() -> dict:
    out = {}
    for m in sorted((ROOT / "runs").rglob("SHA256.json")):
        if "r1-0-repro-v1" in m.parts:
            continue
        rel = m.relative_to(ROOT).as_posix()
        try:
            entries = json.loads(m.read_text(encoding="utf-8-sig"))
        except Exception as e:  # noqa: BLE001
            out[rel] = {"error": f"unreadable: {e}"}
            continue
        if not isinstance(entries, dict):
            out[rel] = {"error": "not a path->hash mapping"}
            continue
        ok, eol, bad, missing = [], [], [], []
        for key, want in entries.items():
            if not isinstance(want, str) or len(want) != 64:
                continue
            want = want.lower()
            p = resolve(m.parent, key)
            if p is None:
                missing.append(key)
            elif sha256(p) == want:
                ok.append(key)
            else:
                # Git on Windows may rewrite LF <-> CRLF on checkout; that changes bytes but not content.
                b = p.read_bytes().replace(b"\r\n", b"\n")
                if want in (hashlib.sha256(b).hexdigest(), hashlib.sha256(b.replace(b"\n", b"\r\n")).hexdigest()):
                    eol.append(key)
                else:
                    bad.append(p.relative_to(ROOT).as_posix())
        out[rel] = {"listed": len(ok) + len(eol) + len(bad) + len(missing), "match": len(ok),
                    "match_after_line_ending_normalisation": eol, "content_changed": bad, "missing": missing}
    return out


def p710_source_snapshot() -> dict:
    """Compare the current source with the frozen P7.10 snapshot (runs/p711-safety/p710-reference.{json,zip})."""
    import zipfile
    ref = json.loads((ROOT / "runs/p711-safety/p710-reference.json").read_text(encoding="utf-8"))
    z = zipfile.ZipFile(ROOT / "runs/p711-safety/p710-reference.zip")
    res = {"files": len(ref), "identical": 0, "line_endings_only": 0, "changed": [], "missing": [], "zip_matches_index": True}
    for e in ref:
        zb = z.read(e["path"])
        res["zip_matches_index"] &= hashlib.sha256(zb).hexdigest() == e["sha256"]
        p = ROOT / e["path"]
        if not p.exists():
            res["missing"].append(e["path"])
            continue
        b = p.read_bytes()
        if hashlib.sha256(b).hexdigest() == e["sha256"]:
            res["identical"] += 1
        elif b.replace(b"\r\n", b"\n") == zb.replace(b"\r\n", b"\n"):
            res["line_endings_only"] += 1
        else:
            res["changed"].append(e["path"])
    return res


def frozen_hashes() -> dict:
    res = {}
    for name, pat in FROZEN_GLOBS.items():
        files = sorted(ROOT.glob(pat))
        res[name] = {p.relative_to(ROOT).as_posix(): {"sha256": sha256(p), "bytes": p.stat().st_size} for p in files}
        if not files:
            res[name] = {"_note": f"no files match {pat}"}
    return res


def environment() -> dict:
    env = {"python": sys.version.split()[0], "executable": sys.executable, "platform": platform.platform(),
           "processor": platform.processor(), "logical_cpus": os.cpu_count()}
    for mod in ("numpy", "scipy", "pybullet", "psutil"):
        try:
            m = __import__(mod)
            env[mod] = getattr(m, "__version__", "unknown")
        except Exception:  # noqa: BLE001
            env[mod] = None
    try:
        import psutil
        env["ram_gb"] = round(psutil.virtual_memory().total / 2**30, 1)
    except Exception:  # noqa: BLE001
        pass
    return env


def main() -> int:
    t0 = datetime.now()
    manifests = check_manifests()
    def n(v, k):
        x = v.get(k, 0)
        return len(x) if isinstance(x, list) else x
    tot = {k: sum(n(v, k) for v in manifests.values())
           for k in ("listed", "match", "match_after_line_ending_normalisation", "content_changed", "missing")}
    tracked_changes = [ln for ln in git("status", "--porcelain", "--untracked-files=no").splitlines() if ln.strip()]
    res = {
        "checked_at": t0.isoformat(timespec="seconds"),
        "git_head": git("rev-parse", "HEAD"),
        "git_tracked_changes": tracked_changes,
        "git_lfs_fsck": git("lfs", "fsck"),
        "git_lfs_files": git("lfs", "ls-files", "-s").splitlines(),
        "environment": environment(),
        "manifest_totals": tot,
        "manifests": manifests,
        "frozen_artifacts": frozen_hashes(),
        "p710_source_snapshot": p710_source_snapshot(),
    }
    res["elapsed_s"] = round((datetime.now() - t0).total_seconds(), 1)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(f"[R1.0 data] manifests {len(manifests)}: {tot}; tracked changes {len(tracked_changes)}; "
          f"lfs fsck: {res['git_lfs_fsck'].splitlines()[-1] if res['git_lfs_fsck'] else 'n/a'}; {res['elapsed_s']}s")
    s = res["p710_source_snapshot"]
    print(f"  P7.10 source snapshot: {s['identical']}/{s['files']} identical, changed {s['changed']}")
    for rel, v in manifests.items():
        if v.get("error") or v.get("content_changed") or v.get("missing"):
            print(f"  {rel}: {v.get('error') or ''} content_changed={v.get('content_changed', [])} missing={v.get('missing', [])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
