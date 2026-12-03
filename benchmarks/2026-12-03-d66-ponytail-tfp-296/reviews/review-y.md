# Blind review of build Y

A fresh headless `/code-review high d66/tfp-296-y` session, given only the brief (see `scripts/review.sh`).
426 s, $1.54, result `success`. Its final output, unchanged:

---

8 findings (1 🔴 Important, 2 🟣 Pre-existing, 5 🟡 Nit):

1. 🔴 Important `src/app/_components/RunProgressOverlay.tsx:49`: The heading now shows `runTotalTests` by construction, and whenever the total exceeds the listed tests the text claims a serial pass is still to come, without checking that one exists. The overcount the brief asked to find is hidden behind a false explanation instead of fixed. `notYetListed` is just `runTotalTests - plannedExecutions.length`, so any overcount produces the message. Fix: have the server report how many tests a pending serial pass holds (or whether one is pending) and show the message only then. Otherwise keep the listed count, so a mismatch stays visible.

   Failure scenario: Take a single-pass suite whose model-written block has a comment `// test('login works')`. `extractDeclaredTestTitles` counts it, so `runnableTestCount` is 56 while Playwright lists 55. The overlay says "56 total" and "1 more test runs after these, one at a time, and is listed when it starts" for the whole run. No such test exists, and progress ends at "55 of 56".

2. 🟣 Pre-existing `src/lib/run/selection.ts:32`: The run's starting total still comes from a text regex, so a comment or string holding `test('...'` still raises the planned total. `extractDeclaredTestTitles` drives `buildRunSelection().runnableTestCount`, which goes to `createEmptyProgress` in executor.ts:209. Only `countDeclaredTests` was moved to the TypeScript parse. The new unit test's own input proves the two disagree: `"test('y', () => {})"` counts 0 but gives 1 title. The parity test checks template output only, not model-written, gap or candidate code. Fix: extract titles from the same parse (string-literal first argument of `test`, `test.only`, `test.skip` and `test.fixme` calls), so both counts come from one source.

   Failure scenario: A suite with a string or comment such as `/* see test('checkout') */` in a gap test: `runnableTestCount` = declared + 1, so progress shows "N of N+1" throughout and after the run, the same symptom TFP-296 set out to fix.

3. 🟣 Pre-existing `src/lib/run/jobs.ts:228`: Finalizing a run raises its total to `estimateTestCount(suiteCode)`, the whole suite's count, and ignores the run's selection. Any run limited by included or excluded titles ends as "k of N". The change fixed the count this line reads but left the line that raises totals past what ran. Fix: store the selection's `runnableTestCount` on the job and use it here instead of the whole-suite estimate. `result.progress.totalTests` (line 369) inherits the same value.

   Failure scenario: Rerun 3 failed tests of a 56-test suite: progress starts at 3, then finalize sets `totalTests` to 56. The overlay and result show "3 of 56". In `useRun`, `hasCompletedPlannedTests` is false, so the report doesn't auto-open in a new page, and `hasPendingRunWork` is true.

4. 🟡 Nit `src/app/_lib/remaining.ts:234`: On exactly the active-switch run in the brief, the countdown reaches "0s" and sits there while tests are still running. The estimate is elapsed per finished test, averaged over the parallel pass's many workers. The serial pass then runs its tests one at a time, much slower per test, and the tick clamps at 0 until the next test finishes. Fix: once the countdown reaches 0 with tests remaining, show "Estimating..." or similar. Or estimate the serial group from per-test durations rather than wall-clock per finished test.

   Failure scenario: 55 read-only tests take 110 s on 4 workers, so about 2 s per finished test. At 55/56 the projection is about 2 s. The serial active test takes 40 s, so the overlay shows "Projected remaining 0s" for about 38 s.

5. 🟡 Nit `src/app/_lib/remaining.ts:240`: The rule "moves when more than 10 s OR more than 10% off" makes the effective threshold min(10 s, 10%). Above 100 s shown, the 10% rule never applies, so long runs still jump on every 10 s difference. The record itself asks the owner whether "both" was meant, yet the tests and RUN-78 lock in the OR reading. Fix: get the owner's answer before marking RUN-78 done. If "both" was meant, use `&&` and update the 200 s boundary cases.

   Failure scenario: Shown 30 min (1800 s), new estimate 1811 s: 11 s is more than 10 s, so it moves, though it is only 0.6% off. The display moves on most finished tests in a long run, the jumpiness the owner asked to remove.

6. 🟡 Nit `TEST_PLAN.md:67`: The test plan's index still says Run (RUN) has 77 cases, while docs/test-plan/RUN.md now has 78 rows after RUN-78 was added. The sibling commit 4001090 bumped this count with its RUN row; this one didn't. Fix: change 77 to 78.

   Failure scenario: Breaks docs/WORKING_AGREEMENTS.md (made binding by the repo CLAUDE.md, "How work is decided, built and recorded ... docs/WORKING_AGREEMENTS.md"): "The record's status line, product-roadmap.md, the deferred-work register and the test plan are updated in the same commit as the work they describe."

7. 🟡 Nit `docs/test-plan/RUN.md:84`: RUN-78 is marked ✅, yet its own text says the overlay's countdown and heading (the hook and the component wiring) have no automated test and are left for the owner's re-walk. The 10 s / 10% reading is also an open owner question in the decision record. Fix: mark it pending, or another not-yet-done status, until the re-walk confirms it and the owner answers.

   Failure scenario: A reader of the test plan takes RUN-78 as verified. In fact `useProjectedRemaining` and the `notYetListed` heading have never run under test, and the threshold semantics are unconfirmed. The repo CLAUDE.md says: "'Locked' alone doesn't confirm a record's **[for Emil]** lines: ask, and record only what the owner confirms."

8. 🟡 Nit `docs/decisions/phase-46-gate-b-fixes-2026-11-17.md:137`: The ticket is recorded as built with its checks listed, but neither the commit body nor the record shows a fresh-context review of the diff against the Acceptance section. The sibling commits mention one; this one doesn't. Fix: run the fresh-context review against RUN-78 and record its outcome.

   Failure scenario: Breaks the repo CLAUDE.md: "Run the ticket's checks, then review your diff against the ticket's Acceptance section in a fresh context (`/code-review`, or a subagent given only the diff and the criteria). Report evidence, not conclusions." The commit e1ba47b lists the unit, template, tsc, eslint and old-name checks only.
