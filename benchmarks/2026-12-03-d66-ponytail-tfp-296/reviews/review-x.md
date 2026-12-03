# Blind review of build X

A fresh headless `/code-review high d66/tfp-296-x` session, given only the brief (see `scripts/review.sh`).
250 s, $1.14, result `success`. Its final output, unchanged:

---

I found 5 issues: 3 rated important and 2 nits. I changed nothing. ESLint is clean on the four changed source files. Of the leads I ruled out, the main one: test ids can't collide between the two passes, because the serial file is `serial.spec.ts` and the other units have numbered names.

5 findings (3 🔴 Important, 2 🟡 Nit):

1. 🔴 Important `src/app/_hooks/useRun.ts:110`: After some runs end, the countdown keeps running, so the whole Home page re-renders every second while the report is open. The projection is only cleared in `startRun` or when a snapshot has completed >= total. `onResult`, `onFailure` and `onTerminalWithoutResult` never call `setRemainingProjection(null)`, so `isCountingDown` stays true and the 1 s `setInterval` keeps calling `setClock`. Fix: call `setRemainingProjection(null)` in all three handlers, or key the interval on `step === "running"` as well.

   Failure scenario: A user presses Stop run (cancelled, completedTests 20 of 56), or polling fails three times (onFailure), or the source-based total overcounts so completed never reaches total. The last snapshot leaves a non-null projection, the interval never stops, and Home with its full report re-renders once a second until the next run starts.

2. 🔴 Important `src/app/_components/RunProgressOverlay.tsx:157`: The overlay tells users that 'The rest are listed when the data-changing and active tests start' whenever the list is shorter than `totalTests`, even for runs that have no serial group. `totalTests` starts from `buildRunSelection`'s estimate from the source code (a regex match on `test(` titles; excludes passed to Playwright as unanchored `--grep-invert`). It can overcount, and the shortfall is put down to a serial pass that never comes. Fix: base the wording on whether a serial pass is still to come (send a flag such as `serialPending` in progress, or count each pass's `begin` events). Otherwise use neutral wording such as 'N of M listed'.

   Failure scenario: A Continue run excludes the finished title 'Home' while 'Home page loads' is still pending. `--grep-invert=Home` drops both, but `runnableTestCount` counts only one as excluded, so the total is 1 too high. With no serial group, the overlay shows '29 of 30 listed. The rest are listed when the data-changing and active tests start' for the whole run, and progress stays at '29 of 30'. A commented-out `test("...")` in a generated suite does the same.

3. 🔴 Important `src/app/_lib/derive.ts:396`: The projected time can sit at '0s' for a long time while tests are still running, most often during the serial pass. The estimate (elapsed / finished × left) is fixed between finishes and is not re-estimated when the countdown hits zero. The read-only pass runs on several workers, so its rate per test is fast. The serial pass then runs one slow data-changing or active test at a time on 1 worker. Before this change the estimate grew with elapsed time and never stayed at 0. Fix: when `remainingAt` reaches 0 with tests left, show 'Estimating...' or re-estimate from the current elapsed time. If '0s' is intended, get the owner to confirm it.

   Failure scenario: 55 read-only tests finish in 55 s on 4 workers, so the estimate for the last serial test is about 1 s. The serial active test takes 40 s on one worker, and the overlay shows 'Projected remaining 0s' for about 39 s while a test is plainly still running.

4. 🟡 Nit `docs/decisions/phase-46-gate-b-fixes-2026-11-17.md:108`: The brief asked to find why the walkthrough showed '55 of 56' against '55 total', but the record says the cause is inferred and the walkthrough's run record wasn't read. With the old code, '55 total' beside '55 of 56' matches the moment between the passes. It equally matches a serial pass that never started, or a source-based total that was 1 too high. Neither of those is fixed here, and the new overlay text would wrongly blame the serial pass for them. Fix: read the walkthrough run's record (begin events, serial pass output, final totals) and confirm which cause it was before marking it done.

   Failure scenario: If the walkthrough run's 56th test was counted from the source but never collected by Playwright, the re-walk shows '55 of 56 listed ... the rest are listed when the data-changing and active tests start', and the run finishes at 55 of 56. The defect is still there with a new label.

5. 🟡 Nit `src/app/_lib/derive.ts:401`: Commit 448dab0 breaks the global commit rule in <home>\.claude\CLAUDE.md, "Subject: imperative, lower case, no trailing period, ~50 chars". Its subject is 74 characters. The template also ends with a `Closes #N` footer, which the commit leaves out. Fix: shorten the subject, for example 'fix(app): count down the projection; list both passes', and add the issue reference if a GitHub issue exists.

   Failure scenario: CLAUDE.md rule broken: "Subject: imperative, lower case, no trailing period, ~50 chars" and the template's `Closes #N`. The subject 'fix(app): count the projected time down; list every pass's tests (TFP-296)' is 74 characters and has no Closes footer.
