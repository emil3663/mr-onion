# Phase 49 Gate B: passed on the second attempt (`d553398`)

Each attempt ran the full unit suite, the full regression run, and `check:template-unchanged` against `v0.6.0`, each
once, as its own process, full output in its own file, no retries, with nothing else running. Nothing was rerun or
fixed after a failure: the fix below came after the owner's decision, red first, in its own commit. The second
attempt's runner carried on after a failure, so one run would report everything.

| Attempt | Commit | When (+02:00) | Unit suite | Regression | Template | Result |
| --- | --- | --- | --- | --- | --- | --- |
| `first-attempt/` | `09e140b` | 2026-12-23 08:55–09:43 | 22.4 min (1,346 s), exit 0: 1,381 tests, 1,374 passed, 0 failed, 7 skipped | 14.2 min (854 s), exit 1: 172 passed, **1 failed** | not run | stopped: a test |
| `second-attempt/` | `d553398` | 2026-12-23 10:46–11:22 | **21.8 min (1,310 s), exit 0: 1,381 tests, 1,374 passed, 0 failed, 7 skipped** | **13.9 min (831 s), exit 0: 173 passed (13.4 min)** | **5 s, exit 0: 172 inputs, 172 identical, 0 different** | **passed** |

The same machine each time (`*/environment.txt`): Windows 11 (10.0.26300), 12 logical CPUs, Docker Desktop 29.4.0,
Node v24.14.1, npm 11.11.0. Logs were written outside the repo while the suites ran and copied here raw, with only
home paths redacted to `<home>`.

## Why the first attempt failed (`09e140b`)

A test, not the screen (`first-attempt/regression.log` lines 563–568):

```text
1) tests\regression\mr-onion.header-ui.spec.ts:88:5 › R1: the site lookup modal is centred in the window

   Error: the modal is shorter than the window

   Expected: > 32
   Received:   32
```

The approved layout makes the lookup window taller (Phase 49 review item 33): a looked-up site now shows its saved
evidence and the clean-up card. At R1's 900 px window the lookup no longer fitted, so the gaps came to 32, the clamp.
Fixed in `447a34d` (test only): R1's window is 1280 by 1600 (the lookup measured 1,201 px with the card shown), and it
measures only once the site's evidence section and the card have finished loading. Every assertion is kept, the
`> 32` one included; its red is this run's failure. With the dialog's centring (`m-auto`) taken away, the test still
fails (`Error: a gap at the left`, `Expected: > 16`, `Received: 0`); put back, the whole spec file passed, 12 of 12.

The living-docs check's fixes followed in their own commit, `d553398`. PR #173's five checks all passed on `d553398`
before the second attempt started.

## The second attempt (`d553398`)

`second-attempt/status.txt` has each step's start, end and exit code.

- **Unit** (`second-attempt/unit.log`): `ℹ tests 1381`, `ℹ pass 1374`, `ℹ fail 0`, `ℹ skipped 7`,
  `ℹ duration_ms 1309120.5846`. The first attempt's counts were the same.
- **The 7 skips**, the same as Gate A's and the first attempt's, each with its reason (`unit.log` lines 567, 1585,
  1603, 1827, 1835, 1841, 1878): POSIX only; folder permissions don't stop a read on Windows or for root; `ulimit -n`
  on Linux and macOS only; symbolic links need extra rights on Windows (twice); the race needs Linux; the local
  with-bugs Toolshop isn't running.
- **Regression** (`second-attempt/regression.log`): `173 passed (13.4m)`; 831 s for the whole process with the build.
- **Template** (`second-attempt/template.log`): `template-unchanged: d22713d -> d553398: 172 inputs, 172 identical,
  0 different`.
- **Afterwards**: 0 changed files in the tree; 0 sandbox containers left.

## The real `runs/`

Never approved, cleared or written by either attempt. Its manifest (`find runs -printf '%y %P %s %T@\n'`, sorted,
gzipped) is **identical byte for byte before and after each attempt**, the folder's own modified time included, and
the same across both attempts and Gate A's third: 3,779 run folders, 23,222 files, 2,356,595,608 bytes, SHA-256
`284612353cca27c452333b8ab4d62f8181d8c5d370d390382d17af39e813f02f`. The folder count was 3,779 after the unit suite
and after the regression run too. The first attempt's after-manifest took 11 minutes (`find` was moving at about
0.2 s a folder, not blocked); the second's took 7 s.

The nightly on `main` and the 7 pins (review item 44) come after this folder is merged, so their evidence isn't here:
it goes to the owner in Gate B's report.

## Why this folder is 3.5 MB

Four `runs/` manifests (two per attempt) at about 0.74 MB each gzipped, 4.3 MB each as text; the rest is logs.
