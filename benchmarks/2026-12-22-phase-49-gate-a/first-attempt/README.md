# Phase 49 Gate A, first attempt, on `a83b92f`: stopped, the unit suite failed

2026-12-22, 22:04–22:27 (+02:00), on branch `tfp-326` at `a83b92f` (the commit the planning session checked and
nightly run 94 tested), with the owner's go-ahead that the machine was quiet. Planned: the full unit suite, the full
regression run, and `check:template-unchanged` against `v0.6.0`, each once, as its own process, full output in its
own file, no retries, stopping at the first failure. **The unit suite failed, so the run stopped there: the regression
run and the template check were not run.** Nothing was rerun or fixed.

Machine (`environment.txt`): Windows 11 (10.0.26300), 12 logical CPUs, Docker Desktop 29.4.0 (started for this run:
it was off), host Node v24.14.1, npm 11.11.0, `PLAYWRIGHT_BROWSERS_PATH` the real browsers. No `npm ci`: the lockfile
is unchanged since TFP-323's suites (`c50f2aa`). The logs were written outside the repo while the suites ran (tests
read `git status`; the tree had 0 changed files) and copied here afterwards, home paths redacted to `<home>`; nothing
else is changed. The runner is a shell script run from outside the repo; its steps and times are `status.txt`.

| Step | Time | Exit | Counts |
|---|---|---|---|
| Manifest of the real `runs/`, then the clean-up's preview (read only) | 7 s (22:04:56–22:05:03) | 0 | `preview.txt` |
| `npm run test:unit` | 22.1 min (22:05:06–22:27:10) | **1** | 1,357 tests: **1,349 passed, 1 failed**, 7 skipped, 0 cancelled (`unit.log` lines 2047–2054) |
| `npm run test:regression` | not run | – | – |
| `npm run check:template-unchanged -- v0.6.0 a83b92f` | not run | – | – |

## The failure (`unit.log` lines 1393 and 2056–2060, raw)

```
test at src\lib\run\evidence-cleanup-stops.test.ts:212:1
✖ code review 4: the approval file being replaced at that moment (Windows: EPERM, briefly) is read again, not an error (6.0299ms)
  [Error: ENOTEMPTY: directory not empty, rmdir '<home>\AppData\Local\Temp\mr-onion-evidence-cleanup-stops-test-mykD9l\runs'] { errno: -4051, code: 'ENOTEMPTY', syscall: 'rmdir', path: '<home>\\AppData\\Local\\Temp\\mr-onion-evidence-cleanup-stops-test-mykD9l\\runs' }
```

The error is the file's `beforeEach` emptying its own temporary RUNS_ROOT, before code review 4's test body ran; the
test before it is code review 3 (`unit.log` line 1392, passed). **Inferred, not verified:** code review 3's clean-up
that carries on after a run (started with `setImmediate`, not awaited by the test) was still writing into the
temporary folder when the next test emptied it. The same test passed in nightly run 94 on Linux
(`../nightly-94-unit.log`) and in each local run of the file on this machine before.

## The 7 skips, each with its reason (`unit.log`)

- Line 543: off Windows, a timeout ends whatever a wrapper command started: "POSIX only".
- Line 1557: TFP-319 finding 21, a folder the scan can't list: "folder permissions don't stop a read on Windows or for root".
- Line 1575: review item 20, 1,500 runs under `ulimit -n 256`: "set on Linux and macOS only" (it ran and passed in nightly run 94).
- Line 1797: TFP-322, a link counts as itself: "symbolic links need extra rights on Windows".
- Line 1805: TFP-228, a symbolic link in the output folder: "this machine can't make a symbolic link (EPERM)".
- Line 1811: TFP-319 finding 20, a live writer swapping a folder for a link: "the race needs Linux".
- Line 1848: TFP-229, the local with-bugs Toolshop: "needs the local with-bugs Toolshop … never in CI".

## The real `runs/`: the preview, and its manifest before and after

The preview (`previewCleanup` alone; no approval, no clear, no write) on the repo's real `runs/`, with no approval
file present: state **waiting**; it would clear **1,513 runs, 1,299.6 MB**; it keeps **70 runs, 321.9 MB** as the
newest evidence of failures not shown fixed; 0 pinned, 0 not read, 0 evidence unreadable; no run going; 3.0 s. The
same at the record's moment (2026-12-22T14:00Z) and now (`preview.txt`).

The manifest is one line per entry (`find runs -printf '%y %P %s %T@\n'`, sorted), gzipped here:

| Manifest | Run folders | Files | Bytes | SHA-256 of the manifest |
|---|---|---|---|---|
| `runs-before.txt.gz` (22:04:56) | 3,779 | 23,222 | 2,356,595,608 | `603196d6…` (the same as each check this day) |
| `runs-after-preview.txt.gz` (22:05:06) | 3,779 | 23,222 | 2,356,595,608 | `603196d6…`: unchanged by the preview |
| `runs-after.txt.gz` (22:27:13) | 3,779 | 23,222 | 2,356,595,608 | `28461235…` |

**After the unit suite, one line differs: the `runs/` folder's own modified time**, from 1797764924.6 to
1797970541.7 (22:15:41 +02:00, about 10.5 minutes into the unit suite). Every entry inside it is identical: no run,
file, size or time changed, and no approval file was left. A folder's time changes when an entry is made in it or
removed from it, so something made and removed an entry directly in the real `runs/` during the unit suite. **Not
identified.** Earlier gate checks counted the folders only (TFP-323: 3,779 before and after), so this may not be new.
A read-only search of the unit test files that don't set `MRONION_RUNS_ROOT` found none that writes under `runs/`;
`src/proxy.test.ts`'s attack 5 test imports the clean-up's routes but calls only `proxy()`.

## Also here

- `../nightly-94-unit.log`: nightly run 94 (GitHub Actions run 51147553146) on `a83b92f`, the unit job on Linux with
  Docker: 1,357 tests, 1,351 passed, 0 failed, 6 skipped. 243 KB, so not gzipped.

## Why this folder is 2.6 MB

The three manifests (4.3 MB each as text) are gzipped. Not committed at the time: the folder stayed uncommitted
until the owner decided, since the run failed; it was committed with the third attempt, which passed (`../README.md`).
