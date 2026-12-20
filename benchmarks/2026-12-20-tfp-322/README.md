# TFP-322's suites on `main`

2026-12-20, 07:09–07:43, on `main` at `1095432` (after TFP-322, PR #144, and its register PR #145), as the planning
session asked: a clean `npm ci`, then the full unit suite, the full regression run and
`check:template-unchanged -- v0.5.1 main`. Each step ran once, as its own process, one after another, with its full
output in its own file and no retries. The machine: Windows 11 (10.0.26300), 12 logical CPUs, Docker Desktop 29.4.0,
host Node v24.14.1, sandbox image `mr-onion-sandbox:1.62.1-87ee6ea248b8`, `PLAYWRIGHT_BROWSERS_PATH` set to the real
browsers. The logs are as written, redacted (home paths to `<home>`). Nothing here was re-run.

Files: `environment.txt`, `status.txt` (each step's start, end and exit code), `npm-ci.log`, `unit.log`,
`regression.log`, `template-v0.5.1.log`.

| Step | Time | Exit | Counts |
|---|---|---|---|
| `npm ci --no-audit --no-fund` | 39 s | 0 | – |
| `npm run test:unit` | 21.7 min | **1** | 1,242 tests: 1,234 passed, **2 failed**, 6 skipped, 0 cancelled |
| `npm run test:regression` | 11.3 min (build included) | 0 | **142 passed** (10.6 min) |
| `npm run check:template-unchanged -- v0.5.1 main` | 5 s | 0 | `669d8ab -> 1095432: 172 inputs, 172 identical, 0 different` |

## The two failures

### 1. `src/cli/baseline.test.ts:250`: caused by TFP-322

```text
test at src\cli\baseline.test.ts:250:1
✖ the verdict is saved with the run, and is in --out's run.json (485.9317ms)
  AssertionError [ERR_ASSERTION]: Reports written to <home>\AppData\Local\Temp\mr-onion-baseline-test-IxxrpN\out-stuck.
  1 planned: 0 passed, 0 flaky, 1 failed, 0 blocked, 0 not run.
      at TestContext.<anonymous> (file:///<home>/source/repos/testforge/src/cli/baseline.test.ts:290:12)
    actual: false,
    expected: true,
```

The test's last part makes the verdict's save fail by putting a folder at `run.json.tmp` (line 285), then expects
"The verdict couldn't be saved with the run". Since TFP-322 (`bb1c6bd`) each record write has a temporary file of its
own name, so that folder blocks nothing: the save succeeds and the line isn't said. The product does what TFP-322
meant; the test can no longer make the save fail. It is the same pattern TFP-322 changed in `persistence.test.ts`,
and TFP-322's checks didn't search the other tests for it. **Not fixed here.**

### 2. `src/lib/run/sandbox-route.test.ts:326`: TFP-230's stop during the sandbox pass

```text
test at src\lib\run\sandbox-route.test.ts:326:1
✖ TFP-230: stopping a run during its sandbox pass stops the sandbox: the run ends at once, its sandboxed test Not run, stopped (39927.6306ms)
  AssertionError [ERR_ASSERTION]: {"id":"sandbox-938300ed68fe3b47f7ef-bc2725d3dbccd06ad20d","title":"gap test: waits on /",
  ...,"status":"Failed","duration":30009,...,"rawMessage":"Test timeout of 30000ms exceeded.",...}
      at TestContext.<anonymous> (file:///<home>/source/repos/testforge/src/lib/run/sandbox-route.test.ts:348:12)
    actual: 'Failed',
    expected: 'Not run',
```

(Shortened here; whole in `unit.log`, line 1923 on.) The run ended within a minute of the stop (that assertion,
line 346, passed), but the sandboxed test came back with a report: Failed at its own 30 s timeout, not Not run,
stopped. So the container wasn't removed by the stop and ran to the test's timeout. It passed in Gate B's two final
rounds on this machine. TFP-322 didn't change the stop's path (`stop()` → `removeContainer` in `sandbox.ts`); it
added the output watchdog, which calls the same `stop()` only past the cap. **Cause not established.** Unverified
lead: the stop landing after the set-up's "stopped before the tests began" check but before `docker run` has made
the container, when `docker rm -f` finds nothing and `docker run` then starts it (the race TFP-230's review names).

## Skips (6, each with its reason in `unit.log`)

The five of Gate B's rounds (Windows or developer-machine only: lines 524, 1472, 1670, 1676, 1713) and one new,
TFP-322's link test (line 1662, "symbolic links need extra rights on Windows"; it passed on Linux in WSL before the
merge, 28 of 28 in its three files).

## Not kept

The regression run's traces and screenshots, and the template check's outputs (in the working tree's
`comparisons/template-unchanged/669d8ab-1095432`, gitignored), per QUALITY_GATES §1.
