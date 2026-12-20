# TFP-323's suites on `main`

2026-12-20, 12:57–13:31, on `main` at `c50f2aa` (TFP-323, PR #153, and its register PR #154), with the owner's
go-ahead: the full unit suite, then the full regression run, each once, as its own process, one after the other, full
output in its own file, no retries. Also the repo's own `runs/` folder counted before and after, the check on D84.

Same machine as TFP-322's runs (`../2026-12-20-tfp-322/`): Windows 11 (10.0.26300), 12 logical CPUs, Docker Desktop
29.4.0, host Node v24.14.1, `LOCALAPPDATA` the real one (so the browsers are in their default place). No `npm ci`: the
lockfile is unchanged since TFP-322's round 2. The logs were written outside the repo while the suites ran (so the
working tree stayed clean for the tests that read git) and copied here afterwards, redacted (home paths to `<home>`);
nothing else is changed.

Files: `environment.txt`, `status.txt` (each step's start, end and exit code, and the `runs/` counts), `unit.log`,
`regression.log`.

| Step | Time | Exit | Counts |
|---|---|---|---|
| `npm run test:unit` | 22.6 min (12:57:53–13:20:29) | 0 | 1,254 tests: **1,248 passed, 0 failed**, 6 skipped, 0 cancelled (`unit.log` lines 1916–1922) |
| `npm run test:regression` | 11.3 min, build included (13:20:29–13:31:47) | 0 | **142 passed** (10.5 min; `regression.log` line 541) |

- **1,254 tests, 11 more than TFP-322's round 2** (1,243): TFP-323's new tests, one per item and its review fix:
  1 gap limit, 1 server stop, 4 parser, 2 suite isolation, 1 finished runs, 1 finished crawls, 1 coverage map.
- **The 6 skips are TFP-322's**, each with its reason (`unit.log` lines 526, 1477, 1667, 1675, 1681, 1718):
  POSIX-only or Linux-only cases, symbolic links Windows won't make without Developer Mode, and the local with-bugs
  Toolshop not running.
- **D84: the repo's `runs/` folder didn't grow.** 3,779 folders before, 3,779 after the unit suite, 3,779 after the
  regression run (`status.txt`). TFP-322's round 1 regression run, 07:32–07:43 the same day on `1095432`, had added
  about 35. The regression tests that now read the run records from the configured folder ran and passed
  (`mr-onion.auth.spec.ts:216` and `:333`, `mr-onion.login-ui.spec.ts:110`).
- **The build's Turbopack file-pattern warnings: 11** (`regression.log`; they print as code frames, not test errors).
  Recorded as measured; Gate B's final build recorded 14. Not investigated here.
- Afterwards: the working tree clean, no sandbox container left (`status.txt`).
