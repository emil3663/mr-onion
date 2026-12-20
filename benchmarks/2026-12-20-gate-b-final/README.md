# Gate B's final suites (TFP-319, TFP-320, TFP-321)

Phase 45, 2026-12-20 02:58–03:32 local. HEAD `def283d` (= `main`, after TFP-321), clean tree. Each step ran
once, as its own process, one after another, with its full output in its own file and no retries
(`status.txt` has the start, end and exit code of each). The machine: Windows 11 (10.0.26300), i5-12450H, 12
logical CPUs, Docker Desktop 29.4.0, host Node v24.14.1, `PLAYWRIGHT_BROWSERS_PATH` set to the real browsers
(`environment.txt`). The logs are as written, redacted (home paths to `<home>`).

| Step | Time | Exit | Counts |
|---|---|---|---|
| `npm ci` | 39 s | 0 | (`npm-ci.log`) |
| `npm run test:unit` | 21.9 min | 1 | 1,226 tests: 1,220 passed, **1 failed**, 5 skipped, 0 cancelled |
| `npm run test:regression` | 11.6 min (build included) | 0 | 142 passed (10.5 min), on Next.js 16.5.2 |
| `npm run check:template-unchanged -- main` | 4 s | 0 | 172 inputs, 172 identical, 0 different |

- **The failure:** `src/lib/sandbox/sandbox-pass.test.ts:45`, "TFP-319 (finding 17): tests whose titles carry an
  id (`TFFU-001: ...`) keep their live progress, and after a stop a finished one keeps its result". Its live
  progress (line 64) held. Its stored results (line 65) came back as `'TFFU-001: first completes before stop:
  passed (progress-lines)'` and `'TFFU-002: second is interrupted by stop: skipped (skip)'`, where it expects the
  titles without their ids. `dafec50` (TFP-319 part 4, 2026-12-11 21:25) made the finished-before-the-stop and
  Not run entries keep the id on purpose, and updated `run-pass.test.ts` and `sandbox-route.test.ts`, but not
  this Docker-only test (last changed in `724de27`, before it). Read from the history; not re-run.
- **The skips:** "off Windows, a timeout ends whatever a wrapper command started" (POSIX only); TFP-319 finding 21
  (folder permissions don't stop a read on Windows); TFP-228's symbolic link test (this machine can't make one);
  TFP-319 finding 20 (the race needs Linux); TFP-229's local Toolshop test (the Toolshop wasn't running).
- **The template check** compared `def283d` with an unchanged worktree of the same commit: with `main` as its base
  on `main`, it couldn't find a difference.
- **Turbopack** printed 14 file-pattern warnings in the regression run's build. The same 14, at the same source
  lines, on Next.js 16.4.6 and 16.5.2 on this tree, and 14 on 16.4.6 on 2026-12-09 (TFP-318's log); each line's
  code predates 2026-11-17, when TFP-290 recorded 13. Most likely the 14th is `src/lib/run/persistence.ts:117:12`,
  the evidence-folder pattern (14,922 files now; 8,316 of today's evidence files are older than 2026-11-17, the
  only pattern then under 10,000). That reads Turbopack's threshold as 10,000, which wasn't confirmed: it's in the
  native binary, and no 13-warning log was kept.
