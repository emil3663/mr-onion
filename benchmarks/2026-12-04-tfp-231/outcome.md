# TFP-231: the sandbox measured (Gate B), 2026-12-04

Phase 45, Decisions 6 and 7, Acceptance Criterion 6. Produced by the harness in
`benchmarks/sandbox-measure/` (see its README), started as its own process by
`overnight.ps1` at 13:35:22 and finished at 14:09:46. It ran on this laptop
(12 logical CPUs) with Docker 29.4.0, against the local Toolshop (sprint5,
`:4200` and its API `:8091`), whose data was reset before every side. The
sandbox image was `mr-onion-sandbox:1.62.1-83f434a85c5d` (Playwright 1.62.1,
Chromium 151.0.7922.34, the same on both sides).

## Verdict

| Rule | Figure | Limit | Result |
|---|---|---|---|
| Decision 6, per run | median **12.8 s** more (5 pairs: 12.1–13.5 s) | 60 s | **passes** |
| Decision 6, per generation | **85.9 s** more (per check 5.72 s × 15) | 60 s | **fails** |
| Per run + per generation, for a run that does both | 98.7 s | none (recorded, ungated) | — |
| Decision 7, same results | 6 of 6 tests the same in all 5 pairs; none flaky | every test the same | **passes** |
| Decision 7, the expected difference | the refused host refused and named (`localhost:4471`, `not-allowed`) in all 5 pairs, passing on the host | refused and named every time | **seen** |
| Template unchanged | 172 inputs, 172 identical, 0 different (`a8679e4` → worktree) | every input identical, more than 0 | **passes** |

**Gate B's per-generation rule fails.** Under Decision 6 ("over 60 s: the
design is revisited before it is kept"), the design is to be revisited. It is
not changed in TFP-231 (owner ruling, 2026-12-04).

Neither figure needed the 54–66 s band's 5 extra pairs (12.8 s and 85.9 s are
both outside it), so the verdict rests on 5 pairs.

## Decision 6: the gated series (sandbox CPU limit 2, the product's setting)

Pairs alternated which side went first (host, sandbox, host, sandbox, host).

| Spec (route) | Host wall (median) | Sandbox wall (median) | Difference (median) | Min–max |
|---|---|---|---|---|
| `run-pass.spec.ts` (per run, `runSandboxPass`) | 6.85 s | 19.74 s | **12.84 s** | 12.09–13.48 s |
| `gap-check.spec.ts` (per check, `runGapSpec`) | 3.25 s | 9.40 s | **5.72 s** | 5.56–6.29 s |
| `refused-host.spec.ts` (Decision 7 only) | 1.91 s | 9.91 s | 8.05 s | — |

### Where a check's time goes (sandbox side, medians of 5)

Taken from Docker's own events for each call (network, proxy and container,
matched by the call's name):

| Part | Per check (`gap-check.spec.ts`) | Per run (`run-pass.spec.ts`) |
|---|---|---|
| Network and proxy set-up | 0.90 s | 0.93 s |
| Container start | 0.21 s | 0.21 s |
| The tests' own time, in the container | **6.84 s** | 17.29 s |
| Removal | 0.83 s | 0.84 s |
| Other (the call's own work outside Docker's events) | 0.66 s | 0.61 s |

What this shows: Docker's own steps cost about 2.6 s per check: set-up,
start, removal and other. The rest of the 5.7 s is inside the tests, which
take 6.84 s in the container against 3.25 s on the host. That is the
container's browser starting and running under a 2-CPU limit, behind the
proxy. Keeping one container warm, the example Decision 6 gives, would save
the ~2.6 s, but on its own it wouldn't bring 15 checks under 60 s (15 × about
3.1 s is about 47 s, if the tests' own extra time stayed the same). This is
an observation for the design revisit, not a measured alternative.

**Corrected 2026-12-04 (planning session):** the sentence above is wrong by its
own figures: about 47 s is under 60 s, so removing Docker's steps alone would
pass. The figures stand; the conclusion doesn't. See TFP-314 in the Phase 45
record.

### Load

Every kept pair's windows were under 15%. Before: 8.8–14.0%. After:
12.1–15.0%, where 15.0 is 14.98 rounded. Each pair's own CPU was 25.5–26.4%,
recorded and ungated. Two pairs were repeated because the window after them
was busy (15.1% and 17.1%), never 3 in a row.

## Decision 7: same results

Scored on the 5 gated pairs:

- the same, passing on both sides in all 5 pairs:
  - `run-pass.spec.ts`: TFFU-001; TFFU-002; "a product page shows its name
    and price"; "the home page lists products from the API"; "the sign-in
    page has its form";
  - `gap-check.spec.ts`: "the home page lists products";
- the one expected difference, the refused-host stand-in: passed on the host,
  failed in the sandbox, its connection refused and named in all 5 pairs;
- flaky (inconsistent on the host): none. Host-side flakes recorded against a
  pair: none. Pairs whose results differed: none.

During the build's dry runs, "a product page shows its name and price" timed
out in the sandbox in 1 of 9 one-pair runs. It passed in all 5 measured pairs.
It is recorded here because a future run could still hit it.

**Known template defect, affecting both sides equally:** TFFU-001 checks
`/S+/`, not `/\S+/`, because the template literal in `generic-suites.ts`
drops the backslash. So it looks for a capital S rather than for visible
text. Both sides run the same bytes, so it doesn't bias the comparison. The
fix belongs to the generator-bug ticket (open item 2), after D69.

## The image's first-run cost (ungated; ruling 10)

**241.8 s** to build the sandbox image from nothing, as a new install would.
Before timing, every `mr-onion-sandbox:*` tag (9) and the Playwright base
image were removed, and Docker's build cache was pruned (7.34 GB), each step
checked. This is a one-time cost. It sits beside the per-run figure above
(12.8 s) and isn't part of it.

## The 4-CPU series: one pair only, ungated (mid-build ruling 3)

**One pair, not a series, and it decides nothing.** With the sandbox's CPU
limit at 4 (TFP-228 sets 2), it gave:

| | Difference |
|---|---|
| Per run (`run-pass.spec.ts`) | 6.64 s |
| Per check (`gap-check.spec.ts`) | 4.19 s, so about 63 s at 15 checks |

Split for that check: set-up 0.88 s, start 0.23 s, the tests' own time
4.99 s, removal 0.87 s, other 0.64 s.

The series stopped there: "3 pairs in a row had the CPU over 15% in the 10 s
after them". The after-pair windows that failed the load rule were 15.7%,
15.9%, 16.3% and 15.8%: all four of them just over the line, and close
together. The kept pair's window was 14.1%. The window before every pair was
quiet (11.7–13.3%). This looks like the measurement's own aftermath, the
containers' teardown still running when the after-window began, rather than
background load. **No rerun (owner ruling, 2026-12-04).**

**For the next measurement:** the after-window starts only after a settle
period fixed before measuring, so a pair's own teardown isn't judged as
background load.

## Files

All in this folder:

| File | What it holds |
|---|---|
| `overnight.log` | each step's start and exit |
| `gated/results.json` | every kept and repeated pair, with each side's wall time, statuses, hashes, split and captured configs |
| `gated/verdict.json` | Decisions 6 and 7 |
| `gated/set-up.json` | both sides' versions, configs, commands and environment names |
| `cpus-4/results.json`, `cpus-4/stopped.json` | the one 4-CPU pair, and why the series stopped |
| `image-cost/image-cost.json` | the removals and the build time |
| `gated.log`, `cpus-4.log`, `image-cost.log` | each step's console output |

Home paths are shown as `<home>` and the Windows username as `<user>`, as in
D66's pack; nothing else was changed.

**Recorded limitation (owner, 2026-12-04):** in `set-up.json`, the sandbox
side's environment variable names are rebuilt by the harness from the
product's own functions. They aren't captured from each sandbox call.
