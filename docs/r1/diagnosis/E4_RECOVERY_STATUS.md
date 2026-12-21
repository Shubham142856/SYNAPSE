# R1.1 E.4 recovery status

**Rule applied.** A recovered file is accepted only if its SHA-256 equals the hash recorded in that run's own manifest. Nothing reconstructed or edited later is presented as the original.

## Background
- The R1.0 integrity check found 3 content changes among 898 hashed files. All three are E.4 scripts:
  - `e4_g1_search.py`
  - `e4_g41_eval.py`
  - `test_e4_g41.py`
- The G4.1 run recorded `git_head = 3ec8e0dd` in `runs/g41-20261203-004000/environment_and_freeze.json`. Its `git_status` lists **every E.4 script as untracked** (`??`).
- The executed versions were therefore never committed.
- The only committed versions (dc172f10, 2026-12-03 02:21) were edited after the runs. They are the versions in the working tree now.

## Search performed
1. Every committed version of each file on all refs, including the stash: one version per file, and none matches.
2. Unreachable and dangling git objects (`git fsck --unreachable --no-reflogs --full`): no unreachable blobs.
3. Every same-named file, `.patch`/`.diff` file and `*snapshot*` directory under the workspace parent and `~/Downloads`: 468 files hashed. Each was hashed as-is and with LF↔CRLF variants.

## Results

| File | Hash recorded by the run | Current file | Recovered | Status |
|---|---|---|---|---|
| `VIGIL_NEURO_FINAL/e4_g41_eval.py` | `a197b851…` (g41 manifest) | `28785a22…` | `runs/g41-source-snapshots/a197b851a9f5…`, byte-exact | **Recovered original** |
| `VIGIL_NEURO_FINAL/test_e4_g41.py` | `3292e02b…` (g41 manifest) | `70ad0b6d…` | `runs/g41-source-snapshots/3292e02b3aa2…`, byte-exact | **Recovered original** |
| `VIGIL_NEURO_FINAL/e4_g1_search.py` | `e91470a4…` (`runs/e4-g1/SHA256.json`) | `9e1d0b33…` | not found anywhere | **Unreproducible source** |

How the later edits differ from the originals:
- `e4_g41_eval.py` (current): 8 insertions, 7 deletions. It replaces `git diff` archiving with `archive_source`, and adds per-feature freshness fields to the episode log.
- `test_e4_g41.py` (current): checks hashes against the snapshot folder.

Neither change alters which episodes run or how outcomes are scored. That conclusion comes from reading the diff, not from executing anything.

## Status by experiment

| Experiment | Outputs | Generating source | Can it be re-executed? | Classification |
|---|---|---|---|---|
| E.4 G4.1 (`runs/g41-20261203-004000`) | hash-intact | executed sources recovered byte-exact; every other hashed dependency matches (R1.0) | in principle yes, from HEAD 3ec8e0dd + `source_diff.patch` + snapshots; **not re-executed in R1.1** | partially attributed, recoverable |
| E.4 G1 (`runs/e4-g1`) | hash-intact (search.json, ledgers, replays) | **lost** | no. The current `e4_g1_search.py` is a later revision and must not be treated as the original | insufficient evidence for regeneration; archived outputs remain citable as archived |

## Recommendations
1. Keep `runs/g41-source-snapshots/` read-only. It is the only copy of the executed G4.1 sources.
2. Label E4-G1 numbers "archived, generating source unavailable" wherever they are cited.
3. Before any re-execution of G4.1, check out 3ec8e0dd in a separate worktree. Then:
   - apply `source_diff.patch`;
   - copy in the snapshot files under their original names;
   - verify every hash in the g41 manifest;
   - only then run it.

   Not done in R1.1, per the diagnostic-phase limits.
4. Future runs should archive executed sources by hash at run time. G4.1 already does this; G1 did not.
