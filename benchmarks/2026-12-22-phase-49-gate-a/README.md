# Phase 49 Gate A: passed on the third attempt (`02a4d4c`)

Each attempt planned the full unit suite, the full regression run, and `check:template-unchanged` against `v0.6.0`,
each once, as its own process, full output in its own file, no retries. Nothing was rerun or fixed after a failure:
each fix below came after the owner's decision, red first, in its own commit.

| Attempt | Commit | When (+02:00) | Unit suite | Regression | Template | Result |
| --- | --- | --- | --- | --- | --- | --- |
| [`first-attempt/`](first-attempt/README.md) | `a83b92f` | 2026-12-22 22:04–22:27 | 22.1 min, exit 1: 1,357 tests, 1,349 passed, **1 failed**, 7 skipped | not run | not run | stopped: a test |
| `second-attempt/` | `0f73289` | 2026-12-22 22:58–23:20 | 21.9 min, exit 1: 1,359 tests, 1,351 passed, **1 failed**, 7 skipped | not run | not run | stopped: a test |
| `third-attempt/` | `02a4d4c` | 2026-12-22 23:49 – 2026-12-23 00:23 | **20.9 min (1,253 s), exit 0: 1,361 tests, 1,354 passed, 0 failed, 7 skipped** | **12.8 min (766 s), exit 0: 142 passed (11.5 min)** | **4 s, exit 0: 172 inputs, 172 identical, 0 different** | **passed** |

The same machine each time (`*/environment.txt`): Windows 11 (10.0.26300), 12 logical CPUs, Docker Desktop 29.4.0,
Node v24.14.1, npm 11.11.0; no `npm ci` (the lockfile is unchanged since `c50f2aa`). Logs were written outside the repo
while the suites ran and copied here raw, with only home paths redacted to `<home>`.

## Why the first attempt failed (`a83b92f`)

A test, not the product. Code review 3 in `evidence-cleanup-stops.test.ts` left a clean-up working that it didn't
wait for, and the next test's `beforeEach` emptied the temporary runs folder under it: `ENOTEMPTY` (code review 4).
Fixed in `cdbdb5a`: the shared `beforeEach` waits until no clean-up is working (red first with the approval's write
slowed; the file then passed 20 runs of 20 on Windows).

It also found the real `runs/` folder's modified time changed, every entry in it unchanged: `run-folders.test.ts`'s
"TFP-242 kept: a real saved run…" made and removed `runs/<id>` under the repo's working folder. Fixed in `0f73289`:
the test uses a temporary working folder, and still fails without the check it covers. Details:
[`first-attempt/README.md`](first-attempt/README.md).

## Why the second attempt failed (`0f73289`)

A test, not the product: `src/lib/sandbox/stop-race.test.ts` (`second-attempt/unit.log` lines 1897 and 2059–2072):

```text
✖ TFP-322 follow-up (D77 finding 26): a stop that lands before `docker run` has made the container still stops it (6559.0625ms)
  AssertionError [ERR_ASSERTION]: {"status":"unavailable","reason":"sandbox unavailable: start Docker Desktop","detail":"the container wouldn't run ( Run 'docker run --help' for more information)"}
    actual: 'unavailable',
    expected: 137,
```

**The cause, reproduced** (`third-attempt/cause-docker-stderr.txt`): the stop's removal can land between Docker's
create and its start. A relay between the Docker CLI and the engine held the start request; the container was removed
while it was held (`docker rm --force`: exit 0). `docker run` then exited **125**, not 137, with this full stderr:

```text
docker: Error response from daemon: No such container: f6c9b0006cdeaaa21c85dc2150b7e7c951a07da12bbd1b4f9ae59e889fa18872

Run 'docker run --help' for more information
```

The sandbox keeps only the last line as its detail, so a run stopped there read exactly as the failure above, with no
container left behind. Fixed in `02a4d4c` (test only): the stop is held at the create and at the start; either outcome
is accepted (killed, 137, or removed before it started), each still requiring the container gone, no report, and the
20 s limit; and a run stopped at the start reads "stopped", never "start Docker Desktop". Red first: the start moment
with the old expectation failed (`actual: 'unavailable', expected: 137`), as did run-pass's stop branch disabled and
the sandbox's stop made a no-op. The file then passed 10 runs of 10 (30 tests of 30, no container left).

## The third attempt (`02a4d4c`)

PR #165's five checks all passed on `02a4d4c` before it started. `third-attempt/status.txt` has each step's start,
end and exit code.

- **Unit** (`third-attempt/unit.log`): `ℹ tests 1361`, `ℹ pass 1354`, `ℹ fail 0`, `ℹ skipped 7`,
  `ℹ duration_ms 1251734.5063`. The 2 tests more than the second attempt are `02a4d4c`'s.
- **The 7 skips**, the same as both earlier attempts', each with its reason (`unit.log` lines 543, 1559, 1577, 1799,
  1807, 1813, 1850): POSIX only; folder permissions don't stop a read on Windows or for root; `ulimit -n` on Linux and
  macOS only (item 20, which ran and passed in nightly 95); symbolic links need extra rights on Windows (twice); the
  race needs Linux; the local with-bugs Toolshop isn't running.
- **Regression** (`third-attempt/regression.log`): `142 passed (11.5m)`; 766 s for the whole process with the build.
- **Template** (`third-attempt/template.log`): `template-unchanged: d22713d -> 02a4d4c: 172 inputs, 172 identical,
  0 different`.
- **Afterwards**: 0 changed files in the tree; 0 sandbox containers left.

## The real `runs/`

Never approved, cleared or written. The clean-up's preview (read only, no approval file; `third-attempt/preview.txt`)
answered as every check this day: waiting; 1,513 runs (1,299.6 MB) to clear; 70 runs (321.9 MB) kept as the newest
evidence of failures not shown fixed; 0 pinned, 0 not read, 0 evidence unreadable; 6 s.

Its manifest (`find runs -printf '%y %P %s %T@\n'`, sorted, gzipped) is **identical byte for byte before, after the
preview, and after all three suites**, the folder's own modified time included, and identical to the second attempt's:
3,779 run folders, 23,222 files, 2,356,595,608 bytes, SHA-256
`284612353cca27c452333b8ab4d62f8181d8c5d370d390382d17af39e813f02f`. The folder count was 3,779 after the unit suite and
after the regression run too.

## On Linux: nightly run 95

GitHub Actions run 51178041777, dispatched on `tfp-326` at `02a4d4c`, 21:45:59Z – 22:13:56Z, **success**. Every job
passed: audit, template-unchanged, dead-code, unit (26.9 min), issue, notify. `nightly-95-unit.log`: 1,361 tests,
1,355 passed, 0 failed, 6 skipped (1,572.8 s). Its 6 skips: Windows-only paths' case; taskkill and PID reuse; the
Windows shell's `.cmd`; a read-only `run.json` (Ponytail 2); a file held open (attack 8); the local Toolshop.

`nightly-94-unit.log` is nightly run 94 (run 51147553146) on `a83b92f`: 1,357 tests, 1,351 passed, 0 failed, 6 skipped.
Both logs are about 240 KB, so neither is gzipped.

## Why this folder is 7.7 MB

Nine `runs/` manifests (three per attempt) at about 0.74 MB each gzipped, 4.3 MB each as text; the rest is logs.
