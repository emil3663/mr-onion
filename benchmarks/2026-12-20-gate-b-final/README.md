# Gate B's final suites (TFP-319, TFP-320, TFP-321)

Phase 45, 2026-12-20, in two rounds on `main`. Each step ran once, as its own process, one after another, with
its full output in its own file and no retries. The machine: Windows 11 (10.0.26300), i5-12450H, 12 logical CPUs,
Docker Desktop 29.4.0, host Node v24.14.1, sandbox image `mr-onion-sandbox:1.62.1-87ee6ea248b8` (TFP-321's),
`PLAYWRIGHT_BROWSERS_PATH` set to the real browsers. The logs are as written, redacted (home paths to `<home>`).

## Round 1: `def283d` (after TFP-321), 02:58–03:32

Files: `environment.txt`, `status.txt` (each step's start, end and exit code), `npm-ci.log`, `unit.log`,
`regression.log`, `template.log`.

| Step | Time | Exit | Counts |
|---|---|---|---|
| `npm ci` | 39 s | 0 | – |
| `npm run test:unit` | 21.9 min | 1 | 1,226 tests: 1,220 passed, **1 failed**, 5 skipped, 0 cancelled |
| `npm run test:regression` | 11.6 min (build included) | 0 | **142 passed** (10.5 min), on Next.js 16.5.2 |
| `npm run check:template-unchanged -- main` | 4 s | 0 | 172 identical. **Doesn't count:** it compared `main` with itself (`def283d` against an unchanged worktree of the same commit), so it couldn't differ. Round 2 replaces it |

- **The failure:** `src/lib/sandbox/sandbox-pass.test.ts:45`, "TFP-319 (finding 17): tests whose titles carry an
  id (`TFFU-001: ...`) keep their live progress, and after a stop a finished one keeps its result":

  ```text
  actual: [ 'TFFU-001: first completes before stop: passed (progress-lines)', 'TFFU-002: second is interrupted by stop: skipped (skip)' ]
  expected: [ 'first completes before stop: passed (progress-lines)', 'second is interrupted by stop: skipped (skip)' ]
  ```

  A stale expectation: `dafec50` (TFP-319 part 4) made the entries kept after a stop carry the id, as ruled there,
  and didn't update this Docker-only test. Fixed in `a922fe8` (PR #142, expected titles only), green on the
  TFP-321 image (4 of 4) before round 2.

## Round 2: `a922fe8` (after the fix), 03:52–04:18

Files: `round2-environment.txt`, `round2-status.txt`, `round2-npm-ci.log`, `round2-unit.log`,
`round2-template-v0.5.1.log`. The regression run's 142 passes (round 1) stand.

| Step | Time | Exit | Counts |
|---|---|---|---|
| `npm ci` | 36 s | 0 | – |
| `npm run test:unit` | 25.3 min | 0 | 1,226 tests: **1,221 passed, 0 failed**, 5 skipped, 0 cancelled |
| `npm run check:template-unchanged -- v0.5.1 main` | 5 s | 0 | `669d8ab -> a922fe8`: **172 inputs, 172 identical, 0 different** |

- **The template check** is Phase 45's: base `v0.5.1` (`669d8ab`, the phase's start), head `main`, each ref's own
  generator. Its two outputs (`comparisons/`, gitignored, not committed; the run writes them again) were 172
  suites each and byte-identical: `base.json` and `head.json` both SHA-256
  `36557b0d05dd6cbcb56d99941b40dd67df9ee3b8497794a989fb0336f0accae8`, 4.2 MB.
- **The skips, both rounds:** "off Windows, a timeout ends whatever a wrapper command started" (POSIX only);
  TFP-319 finding 21 (folder permissions don't stop a read on Windows); TFP-228's symbolic link test (this machine
  can't make one, EPERM); TFP-319 finding 20 (the race needs Linux); TFP-229's local Toolshop test (the Toolshop
  wasn't running). Each skip's reason is in the unit logs.

## Turbopack's 14 warnings

The regression run's build printed 14 file-pattern warnings. The same 14, at the same source lines, came on
Next.js 16.4.6 and 16.5.2 on this tree, and 14 on 16.4.6 on 2026-12-09 (TFP-318's log); every line's code predates
2026-11-17, when TFP-290 recorded 13. Most likely the 14th is `src/lib/run/persistence.ts:117:12`, the pattern
over run folders' `evidence` (14,922 files now; 8,316 of today's evidence files are older than 2026-11-17, the
only pattern then under 10,000). That reads Turbopack's threshold as 10,000, which wasn't confirmed: it's in the
native binary, and no 13-warning log was kept.

## What this folder keeps (`docs/QUALITY_GATES.md` §1, 2026-12-20)

This README (commits, commands, counts), each failure's raw output (above, and in `unit.log`), and the full raw
logs, as gate runs. The largest file is `unit.log` (about 220 KB); no file is over 5 MB, so none is gzipped, and the
folder is well under 10 MB. Nothing else was produced worth keeping: the template check's outputs are given by
their hash above.
