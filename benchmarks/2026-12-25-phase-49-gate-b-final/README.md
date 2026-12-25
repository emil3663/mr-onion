# Phase 49 Gate B: the final run (`4b5b2d4`), passed

Gate B ran again on the final code (Phase 49 item 62), after both reviews on everything since `96dd4c3`, their
fixes and the living-docs check. The full unit suite, the full regression run, and `check:template-unchanged`
against `v0.6.0` ran once each, from the start, as their own processes, each with its full output in its own file,
no retries, with nothing else running. The runner carried on after a failure, so one run would report everything;
nothing failed.

| Commit | When (+02:00) | Unit suite | Regression | Template | Result |
| --- | --- | --- | --- | --- | --- |
| `4b5b2d4` | 2026-12-25 01:23–02:02 | **18.5 min (1,108 s), exit 0: 1,411 tests, 1,404 passed, 0 failed, 7 skipped** | **15.6 min (937 s), exit 0: 194 passed (15.2 min)** | **5 s, exit 0: 172 inputs, 172 identical, 0 different** | **passed** |

The same machine as the 2026-12-23 attempts (`environment.txt`): Windows 11 (10.0.26300), 12 logical CPUs, Docker
Desktop 29.4.0, Node v24.14.1, npm 11.11.0. Before it started: Docker's engine answered, the tree had one changed
file (`AGENTS.md`, rewritten by `next dev`, left uncommitted on purpose), no server or test of the implementing
session's was running, and the power plan (Balanced) had sleep and hibernate set to never on mains power, which
the machine was on. Logs were written outside the repo while the suites ran and copied here raw, with only home
paths redacted to `<home>`.

`status.txt` has each step's start, end and exit code.

- **Unit** (`unit.log`): `ℹ tests 1411`, `ℹ pass 1404`, `ℹ fail 0`, `ℹ cancelled 0`, `ℹ skipped 7`,
  `ℹ duration_ms 1107027.7661`. 30 more tests than on 2026-12-23 (1,381): TFP-329 to TFP-332's.
- **The 7 skips**, the same as Gate A's and the 2026-12-23 attempts', each with its reason (`unit.log` lines 594,
  1619, 1637, 1878, 1886, 1892, 1929): POSIX only (on Windows the hang case above covers the shell); folder
  permissions don't stop a read on Windows or for root; `ulimit -n` is set on Linux and macOS only; symbolic links
  need extra rights on Windows (twice); the link-swap race needs Linux; the local with-bugs Toolshop isn't running.
- **Regression** (`regression.log`, line 554): `194 passed (15.2m)`, 0 skipped; 937 s for the whole process with
  the build. 21 more than on 2026-12-23 (173): TFP-329's cases and D53's (TFP-306).
- **Template** (`template.log`): `template-unchanged: d22713d -> 4b5b2d4: 172 inputs, 172 identical, 0 different`.
- **Afterwards**: 1 changed file in the tree (`AGENTS.md`, as before); 0 sandbox containers left.

## The real `runs/`

Never approved, cleared or written by the run: every test used a temporary runs folder. Its manifest
(`find runs -printf '%y %P %s %T@\n'`, sorted, gzipped) is **identical byte for byte before and after**, the
folder's own modified time included: 3,779 run folders, 11,709 files, 822,191,726 bytes, SHA-256
`fd825471923f54d7c739ade194f2c18a06de3f931e59a95aff8622de935ebe62`. The folder count was 3,779 after the unit suite
and after the regression run too. It is smaller than on 2026-12-23 (23,222 files, 2,356,595,608 bytes) because of
the owner's first real clean-up and one site's clear on 2026-12-24 (Phase 49 item 45); all 3,779 reports stayed.
The before-manifest took 4.6 minutes (`find` slow, not blocked, as once on 2026-12-23); the after-manifest 1 s.

## The 7 pins before the first real clean-up (`pins/`)

Phase 49 item 44 (the owner, 2026-12-23): 7 runs on the-internet.herokuapp.com, the source runs of labelled
failures, were pinned through the app before the first real clean-up, on a build served on `localhost:3100` against
the real `runs/`. Gate B's earlier folder left this evidence for its report; it is here now.

- **`pins/field-diff.txt`:** each run's `run.json` before and after, compared field by field: the only field that
  differs is `/pinned`, `false` to `true`, and the only text lines changed are that one line, in all 7.
- **`pins/manifest-diff.txt`:** the `runs/` manifest before and after the pins: only those 7 run folders and their
  `run.json` changed (each 1 byte smaller, `false` to `true`, with a new modified time); nothing else in the folder.
- **`pins/preview.txt`:** the clean-up's preview afterwards (`GET /api/evidence-cleanup`, HTTP 200, 26.9 s, before
  TFP-330 made counts fast): `keptPinned: 7`, 1,506 runs and 1,260,050,122 bytes to clear, 70 runs kept as the
  newest evidence of a failure not shown fixed, 0 not read, state `waiting` (not yet approved).

## Why this folder is 1.2 MB

Two `runs/` manifests at about 0.42 MB each gzipped (4.5 MB as text); the rest is logs.
