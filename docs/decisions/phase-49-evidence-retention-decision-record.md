# Phase 49 Decision Record — Evidence Retention: Old Videos, Traces and Screenshots Are Cleared, Reports Stay

Date: 2026-12-22
Scope: what Mr Onion keeps of a saved run, for how long, and who clears it.
- An automatic clean-up of old evidence, on only after the tester approves
  its first run.
- A way to clear one site's evidence on purpose, after a warning.
- A configuration option for `mr-onion run`, off by default.

Status: **Locked (Emil, 2026-12-22). Not started.**
- This is D29's decision record (`deferred-work-register.md`), next in the
  build order since Phase 45 completed (amended 2026-11-21).
- The decisions marked (Emil, 2026-12-22) were made one at a time in the
  planning session, and the screens were approved the same day.
- Decisions 8 and 9 were the planning session's proposals, accepted by the
  owner the same day with the acceptance criteria and tickets.
- Tickets TFP-325 to TFP-328 (highest before: TFP-324).

## Context

- **Every saved run is kept forever.** `persistRunJob`
  (`src/lib/run/persistence.ts`) writes `runs/<runId>/`: `run.json` (the
  report), `suite.spec.ts` (the code that ran) and `evidence/` (videos,
  traces, screenshots).
- **Evidence is most of the size.** Measured on the development machine,
  2026-12-22: 3,779 runs, 2,357 MB, of which `evidence/` is 2,058 MB in
  1,893 runs. Every run with evidence has at least one failed test.
- **Part of this exists and nothing uses it** (TFP-198; README, "Run
  persistence and retention"). The API can pin a run (`setRunPinned`),
  archive it (`archiveRun`: delete `evidence/`, keep the rest) and sweep
  (`sweepAutomaticArchiving`). No screen or command calls them. No run on
  this machine is pinned or archived.
- **The existing sweep frees almost nothing.** It keeps a run while any of
  its failures isn't shown fixed: 143 runs, 22 MB, would go. The same
  failure keeps every run that ever showed it. About 260 distinct unfixed
  failures account for nearly all of the 1,893 runs.
- **What other tools do.** 30 days is the most common default: GitLab CI's
  job artifacts, Playwright's own CI example and BrowserStack's video.
  GitHub Actions keeps 90. There is no formal standard.

## Decisions

1. Only evidence is removed. The report and history always stay (Emil,
   2026-12-22).
- `run.json` and `suite.spec.ts` are never deleted by this phase.
- History, comparisons and CI baselines keep working: they read
  `run.json` only.
- An old failure keeps its result and error text. It loses its video,
  trace and screenshots.
- Rejected: removing the whole run, which loses history and could remove
  a baseline; and a second, longer limit for whole runs.

2. Evidence is kept for 30 days (Emil, 2026-12-22: the industry's usual
   default).
- The age is counted from the run's `finishedAt`.
- A run whose `finishedAt` can't be read is kept.
- The limit is fixed in this phase. There is no setting for it.

3. After 30 days, only the newest evidence of each failure not shown fixed
   is kept (Emil, 2026-12-22).
- **Shown fixed** means what TFP-198 decided: the same test ran and passed
  in the newest run of the same suite (`suiteIdentity`). Absent, skipped,
  Not run, Blocked, Flaky or failed there is not fixed.
- **Newest evidence** is decided for each failing test: the newest run in
  which it failed and has files of its own. That run keeps its whole
  `evidence/` folder.
- Older runs showing the same failure lose their evidence. The cost: a
  test that failed for different reasons at different times keeps only the
  newest one's video and trace.
- A pinned run is always kept.
- Measured on this machine: 1,516 runs, 1,300 MB, would go. 84 runs,
  333 MB, are kept by this rule, and 293 runs are under 30 days old. The
  folder would be about 1,057 MB.
- This replaces the existing sweep's rule. The old one had no age limit
  and kept every run of an unfixed failure.
- Rejected: age alone, which removes the only evidence of an open failure.

4. The clean-up is automatic once the tester has approved the first one
   (Emil, 2026-12-22).
- Until then nothing is removed. The app says how many runs and how much
  space the first clean-up would clear.
- Approving runs it and turns it on. After that it runs when a run starts,
  at most once a day.
- It can be turned off again. "Not now" hides the notice until Mr Onion
  restarts.
- Rejected: on from the start, where the first run after an update would
  delete old evidence unasked; and by hand only, which people forget.

5. A tester can clear one site's evidence on purpose, after a warning
   (Emil, 2026-12-22).
- It covers that site's evidence of any age, unfixed failures included.
- The warning says how many failures aren't shown fixed and names them.
  Clearing needs a second click.
- Pinned runs are skipped, and the screen says how many.
- It is the only way evidence of an unfixed failure is removed without a
  newer copy.

6. The screens are as approved (Emil, 2026-12-22; wireframes below).
- Nothing lists the sites tested (Phase 46 Decision 1). The clean-up card
  and the notice show counts and sizes only. A site's evidence is shown
  only in the entry of a site the tester has looked up.
- There is no pin button in this phase. Pinning stays in the API.

7. `mr-onion run` never cleans up unless its configuration turns it on
   (Emil, 2026-12-22).
- The option is `--clean-evidence`, or `cleanEvidence` in the config file.
  It is off by default.
- An approval given in the app never applies to the command, even when
  both use the same data folder.

8. Evidence is reported as removed only when it is gone (Emil,
   2026-12-22).
- `archiveRun` ignores a failed delete today and marks the run archived
  anyway. On Windows a file still open makes that likely, and the space is
  then never freed and never counted.
- The delete is retried, as `removeRunFolder` does. If files remain, the
  run stays "full", the result counts it as not cleared, and the next
  clean-up tries again.
- A link to removed evidence says it was cleared by the clean-up, not
  "Artifact not found".

9. The daily clean-up must not slow a run's start (Emil,
   2026-12-22).
- It reads every `run.json`: 3,779 files, 236 MB, on this machine.
- The rule, set before measuring: if a day's clean-up with nothing to
  remove adds more than 5 seconds to a run's start on this folder, it
  moves to after the run is saved. Either way it never works while tests
  are running, so it can't disturb their timings.

### Wireframes (approved by Emil, 2026-12-22)

1. **Run page, only while the first approval waits.** One line: "Old test
   evidence is using 1.3 GB. Nothing is removed until you say so." with
   the link "Review clean-up", which opens Site lookup.
2. **Site lookup, a card above the search box, waiting for approval.**
   - Title "Evidence clean-up". "Videos, traces and screenshots more than
     30 days old. Reports and history always stay."
   - Three rows: would be removed (runs, size); kept, newest evidence of a
     failure not shown fixed (runs, size); kept, pinned (runs).
   - "After this, it runs by itself at most once a day, when a run starts.
     This can't be undone."
   - Buttons: "Clean up now and keep it on", "Not now".
3. **The same card once approved.** "On. Last cleaned <date>: <runs>,
   <size> removed." Button: "Turn off".
4. **A site's entry, a section below Saved suites.** Title "Saved
   evidence". "<n> runs with videos, traces or screenshots, <size>."
   Button: "Clear this site's evidence".
5. **After the first click.** The warning: "<n> failures on this site
   aren't shown fixed. Their videos and traces will be gone for good." The
   first three are named, then "Show all <n>". "The <n> reports for this
   site stay." Buttons: "Clear: yes, remove <size>", "Keep it".
6. **Afterwards, or with nothing to clear.** "Evidence cleared: <n> runs,
   <size>." or "No saved evidence for this site. Its <n> reports are kept."
7. **Not drawn, same places:** the card with nothing old enough to remove
   says so and still offers to turn the clean-up on; a refused or partly
   failed clean-up is an alert beside its button, in the screen's words,
   with how much was cleared and how much wasn't.

## Invariants and attacks

This phase deletes files on rules, so each invariant has a red-first test.

| Invariant | How it's enforced |
|---|---|
| Nothing outside a run's own `evidence/` folder is deleted | The path is built from the run folder's name on disk, checked as a run id and to be inside `RUNS_ROOT`; never from a path or id read out of `run.json` |
| Nothing is removed before an approval | The clean-up reads the approval first; missing, unreadable or malformed means off |
| No unfixed failure loses its newest evidence, except by Decision 5 | One function decides what goes, used by the preview, the automatic clean-up and the CLI |
| The tester clears only what the warning counted | The confirmation sends back the runs that were shown; a run saved since is left alone |
| Nothing lists the sites | The preview's reply has counts and sizes only |

Attacks and failures, each a test before the code exists:
1. A `run.json` whose `runId` names another run: the other run's evidence
   is untouched.
2. A `run.json` whose artifact paths point outside its folder: nothing at
   those paths is deleted.
3. An `evidence` folder that is a link or junction to another folder: the
   target's files are untouched.
4. A site-clear request naming another site's run, or a run id that isn't
   one: refused, and nothing is deleted.
5. A cross-site POST to each new action: refused by the existing proxy
   check (TFP-261).
6. A corrupt `run.json`: that run is kept, the others are still judged.
7. A corrupt approval file: off, and the card asks again.
8. An evidence file held open: the run isn't reported as cleared.
9. An app approval in a data folder that `mr-onion run` then uses without
   the option: nothing is removed.

**Consequences for the tester:** nothing changes until they approve.
After that, a report older than 30 days may have no video or trace. The
existing API sweep (`POST /api/runs`, `action: "sweep"`) follows the new
rule, so it stops removing evidence under 30 days old and starts removing
older repeats of unfixed failures. It needs the approval too.

## Acceptance Criteria

1. The rule
- A run 29 days old keeps its evidence; the same run at 31 days loses it.
- Three runs over 30 days old show the same unfixed failure: only the
  newest keeps its evidence.
- A run holding the newest evidence of one failure and a repeat of another
  is kept.
- A failure that passed in the newest run of its suite protects nothing.
  Absent or skipped there, it still protects its newest evidence.
- A newer failing run with no files for that failure doesn't replace the
  older one that has them.
- A pinned run is kept at any age.
- After a clean-up, the run's report, its comparison and its use as a
  baseline work as before.
2. Approval
- With no approval, starting a run removes nothing.
- The preview's counts and sizes match what an immediate approval removes.
- Once approved, a second run on the same day doesn't clean again; a run a
  day later does.
- Turning it off stops it, and it stays off after a restart.
3. One site
- Only the looked-up site's evidence goes, any age, and pinned runs stay.
- The warning's failure count and names match the runs it would clear.
- The first click removes nothing.
4. Screens
- Each state in the wireframes is reachable and matches its text.
- No reply behind the card or the notice contains a site's address.
- The screen checklist (`QUALITY_GATES.md` §4) is answered: keyboard and
  focus on the second click, status announced once, errors beside the
  button, reload keeps the card's state. The owner's Chrome confirms the
  layout.
5. The command
- `mr-onion run` without the option removes nothing. With it, it follows
  the same rule and prints how many runs and how much space it cleared.
6. Honest results
- With a file held open, the reply says what wasn't cleared, and the next
  clean-up clears it.
- A removed video's link says it was cleared by the clean-up.
7. Unchanged
- The regression suite passes in full, with new cases for the screens.
- `check:template-unchanged` reports every fixed input identical.

## Regression Policy

- `docs/test-plan/RUN.md`: new cases for the rule, the approval, the site
  clear and the command. RUN-09 and RUN-28 are updated to the new rule.
- The README's "Run persistence and retention", `docs/CI_INTEGRATION.md`
  (the option), `CHANGELOG.md` `[Unreleased]` and the overview are updated
  in the commits that change the behaviour.
- The regression suite covers both screens' states.

## Related, deferred (not this phase)

- **D87: a pin button** and a list of a site's runs. The API can pin today.
- **D88: a setting for the 30 days.** Only if someone needs another limit.
- **D89: deleting whole runs.** Reports and suites are about 300 MB of this
  machine's folder.
- **D90: whether the repeated failures on Mr Onion's own page are real:** for
  example "usability: on [input] uses non-generic guidance text" (159
  saved runs) and "primary actions are reachable without scrolling" (95).
  Found measuring this phase; not checked.
- **D91: where `runs/` lives.** It stays in the app's folder unless
  `MRONION_RUNS_ROOT` or `--data-dir` moves it.

## Dependencies and order

- Phase 46 (done) for Site lookup. Nothing else.
- Before D1, as the register's build order says.

## Backlog

### TFP-325 — The retention rule, and an evidence delete that tells the truth

- **Phase:** 49 · **Priority:** P0 · **Risk:** the phase's first ticket,
  and it deletes files · **Labels:** `storage`, `enhancement`
- **Problem it solves:** the existing sweep keeps every run of an unfixed
  failure, so it frees 22 MB of 2,058, and a failed delete is recorded as
  done.
- **Scope:**
  - one function that takes the saved runs and the time, and returns what
    goes and what stays with the reason (Decisions 2 and 3). It deletes
    nothing;
  - `sweepAutomaticArchiving` replaced by it;
  - `archiveRun` made safe and honest (Decision 8, attacks 1 to 3, 6 and
    8);
  - the artifact route's answer for cleared evidence.
- **Deliverables:** the rule and the delete in `src/lib/run/`, their unit
  tests, RUN-09 and RUN-28 updated, the README section.
- **Acceptance criteria:** 1 and 6; attacks 1, 2, 3, 6 and 8 shown red
  first. Until TFP-326 lands, the API sweep is refused, so no build on
  `main` can remove evidence without an approval.
- **Dependencies:** none.

### TFP-326 — Approval, preview, the daily clean-up and clearing one site

- **Phase:** 49 · **Priority:** P0 · **Labels:** `storage`, `enhancement`
- **Problem it solves:** the rule needs the tester's approval before it
  removes anything, and a way to clear a site they no longer need.
- **Scope:**
  - the approval, kept in a file in `RUNS_ROOT`, so it applies to the
    folder it was given for: on or off, when, and the last clean-up's
    result;
  - the API: the preview (counts and sizes only), approve and clean, turn
    off, and one site's evidence with its preview and its clear;
  - the clean-up at a run's start in `startRunJob`, at most once a day, a
    failure of its own never failing the run (Decision 9).
- **Deliverables:** the API routes, the hook at the run's start, unit
  tests, the measurement for Decision 9 with its raw output.
- **Acceptance criteria:** 2 and 3; attacks 4, 5 and 7 shown red first;
  Decision 9's rule applied as written and the result recorded.
- **Dependencies:** TFP-325.

### TFP-327 — The screens

- **Phase:** 49 · **Priority:** P1 · **Labels:** `ui`, `enhancement`
- **Problem it solves:** pinning, archiving and sweeping have been in the
  API since TFP-198 and nobody has used them, because nothing shows them.
- **Scope:** the Run page's notice, the clean-up card and the Saved
  evidence section, as the wireframes. The screens call the API and hold
  no rules of their own.
- **Deliverables:** the components, regression cases for each state.
- **Acceptance criteria:** 4.
- **Dependencies:** TFP-326.

### TFP-328 — The command's option

- **Phase:** 49 · **Priority:** P2 · **Labels:** `ci`, `enhancement`
- **Problem it solves:** a pipeline that restores and saves its data
  folder between jobs grows it without limit, and has nobody to approve a
  clean-up.
- **Scope:** `--clean-evidence` and `cleanEvidence` (`src/cli/config.ts`),
  the usage text, `docs/CI_INTEGRATION.md`. The GitHub Action gets no new
  input: the config file covers it.
- **Deliverables:** the option, its unit tests, the docs.
- **Acceptance criteria:** 5; attack 9 shown red first.
- **Dependencies:** TFP-325.

## Recommended Execution Order

1. A fresh-context review of this record against the code, before any code
   (`QUALITY_GATES.md` §4, the design check).
2. TFP-325
3. TFP-326
4. Gate A
5. TFP-327
6. TFP-328
7. Gate B

## Suggested Milestone Gates

### Gate A — It is safe to delete
- TFP-325 and TFP-326 independently verified, with every attack's red and
  green output.
- The preview on the development machine's real `runs/` matches the
  planning session's own count for the same moment. **Nothing is deleted
  there yet.**

### Gate B — The phase is complete
- Both reviews, then the full suites, on the final code (§4), and a green
  nightly.
- **Before the first real clean-up:** Claude Code lists the saved runs that
  `benchmarks/`, `docs/` and the labelled failures cite and whose evidence
  would go. The owner says which to pin; those are pinned through the API.
- **The owner's walkthrough, in his own Chrome:** each screen state, then
  the first real clean-up, then rizonetech.com cleared on purpose (Emil,
  2026-12-22: its evidence can go and its reports stay; the benchmark's
  results are committed in `benchmarks/2026-10-01-rizonetech/`). The
  folder's size before and after is recorded.
- The living-docs check.
