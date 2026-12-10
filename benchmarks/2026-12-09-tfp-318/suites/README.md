# The final suites, quiet

TFP-318, 2026-12-10 20:05–20:47 local, HEAD `18697a0`, clean tree, as their own process on a quiet machine
(a temporary LOCALAPPDATA; the real browsers). The logs are as written, converted from PowerShell's UTF-16 to
UTF-8 and redacted (home paths to `<home>`).

| Step | Time | Exit | Counts |
|---|---|---|---|
| `npm run test:unit` | 25.0 min | 1 | 1,184 tests: 1,181 passed, **1 failed**, 2 skipped, 0 cancelled |
| `npm run test:regression` | 17.2 min (build included) | 0 | 141 passed (12.4 min) |
| `npm run check:template-unchanged` | – | 2 | Not run: the launcher gave it no base ref, so it stopped at its usage line |
| the same, `-- main`, run after (`check-template-unchanged-main.log`) | – | 0 | 172 inputs, 172 identical, 0 different |
| `npm run check:old-name` | 1 s | 0 | 25,738 hits in 1,261 files, all allowed by 53 of 53 entries |

- **The failure:** `src/lib/run/cap-arrivals.test.ts:207` (D51), run 1 of its 3: "Ends: passes while its images
  wait" and "Times out: while its images wait" Failed with `TypeError: fetch failed` (761 ms and 887 ms in). The
  failing fetch is the product's slot request (`src/lib/run/request-cap-fixture.ts`, `slot()`), not the test's
  own: `ea1b3dd` removed the test's worker fetch, not this cause. Moved to TFP-319 (planning session, 2026-12-10).
- **The skips:** "off Windows, a timeout ends whatever a wrapper command started" (POSIX only) and "TFP-228: a
  symbolic link in the output folder is never followed" (this machine can't make one).
