# Phase 49 Decision Record — Evidence Retention: Old Videos, Traces and Screenshots Are Cleared, Reports Stay

Date: 2026-12-22
Scope: what Mr Onion keeps of a saved run, for how long, and who clears it.
- An automatic clean-up of old evidence, on only after the tester approves
  its first run.
- A way to clear one site's evidence on purpose, after a warning.
- A configuration option for `mr-onion run`, off by default.

Status: **Complete (2026-12-25): Gate A passed 2026-12-23, Gate B passed
2026-12-25. In 0.7.0.** Locked by Emil, 2026-12-22; amended by the review items below.
- This is D29's decision record (`deferred-work-register.md`), next in the
  build order since Phase 45 completed (amended 2026-11-21).
- The decisions marked (Emil, 2026-12-22) were made one at a time in the
  planning session, and the screens were approved the same day.
- Decisions 8 and 9 were the planning session's proposals, accepted by the
  owner the same day with the acceptance criteria and tickets.
- Tickets TFP-325 to TFP-332 (highest before: TFP-324).

## Review before building (2026-12-22)

A fresh-context reviewer read this record against `aec7655` before any
code (`QUALITY_GATES.md` §4) and reported 21 findings, 6 High. The
planning session checked them against the code and measured the ones that
could change the numbers. The decisions stand. These amendments apply and
override older wording below. Numbers in brackets are the findings.

**The rule**
1. **What one failure is** (4, 5, 14): the same suite, browser and full
   title.
   - **The same suite** is the site, areas and run type (`suiteIdentity`)
     and also the audit mode, the interactive switch and the login, as
     `sameTestsAs` (`src/cli/baseline.ts`) compares them: those change
     which tests a run has. Two sites never share a failure.
   - **Failing** is Failed or Blocked, as `diff.ts` has it.
   - A title that both passed and failed in the newest run is not fixed.
   - Titles are compared as written. A page id that changes on every
     reseed makes a new failure each time and keeps more than it must.
     Accepted: matching looser titles freed only 27 MB more here, and a
     wrong match would delete evidence.
   - Measured again this way: 1,513 runs, 1,300 MB, would go; 88 runs,
     333 MB, are kept by the rule. Decision 3's figures used
     `suiteIdentity` alone (1,516 and 84).
2. **"Has files" is read from the disk** (6), never from the record's
   lists alone: at least one file that failing test names is inside that
   run's `evidence/`. An archived run, a baseline copied in as `run.json`
   only, or a failed move never counts as the newest evidence.
3. **A `finishedAt` that is unreadable or in the future** (13): the run is
   kept, and it is never its suite's newest.

**The delete**
4. **The folder's name is the run's id everywhere** (1, 17). A record whose
   `runId` isn't its folder's name, ignoring case, is not judged, not
   cleared and not written to. Attack 1 also checks the other run's
   `run.json` is byte for byte unchanged.
5. **Links** (7): a run folder, or its `evidence/`, that is a symbolic link
   or a junction is skipped, checked by its real path. Attack 3 covers
   both, on Windows junctions too.
6. **Removed is checked on the disk after the delete** (9), since
   `removeRunFolder` hides its errors.
7. **A run whose evidence is partly outside `evidence/`** (8: a failed move
   leaves it in `.playwright-runs/artifacts-<id>`) keeps its record's file
   list and isn't cleared, so the start-of-run sweep doesn't delete what
   was never counted.
8. **Each run is read again just before it is cleared** (12) and judged
   again: a pin set meanwhile wins. The write changes only the fields the
   clean-up owns.
9. **An approval removes what the card showed** (12). It sends back a
   fingerprint of the set. If the set has changed, nothing is removed and
   the card shows the new counts. The fingerprint names no run or site.

**When and by whom**
10. **The shared run code never decides to clean up** (3). `mr-onion run`
    calls the same `startRunJob` as the app, on the same folder by default,
    so a clean-up inside it would run on the app's approval. The app's
    route asks for it with the app's approval; the command asks for it with
    its own option. Attack 9 moves to TFP-326.
11. **One clean-up at a time, and none while a run is going** (11), in this
    process. Two processes on one `runs/` folder stay outside what Mr Onion
    supports (README).
12. **It runs after a run is saved, not when one starts** (21; Emil,
    2026-12-22, amending Decision 4). It then sees the newest results and
    adds nothing to a run's start. Decision 9's 5-second rule and its
    measurement go. The card says "after a run".
13. **The two unused API actions are removed** (2, 21; Emil, 2026-12-22):
    `PATCH /api/runs` with `archive: true`, and `POST /api/runs` with
    `action: "sweep"`. The first deletes any run's evidence at once, pinned
    or not, with no approval or warning, so Decision 5 isn't true while it
    exists. Nothing in the app, the command or the scripts calls either.
    The cost: a script of someone's own that does stops working; the
    CHANGELOG says so. Pinning stays.

**Smaller corrections**
14. **Cleared links** (10): both of the artifact route's 404 answers say the
    evidence was cleared, for a run still in memory too, and the report
    shows "Evidence cleared" in place of the Download button
    (`ArtifactLinkList.tsx`).
15. **The new actions are JSON writes under `/api`** (15), never a GET or a
    Server Action: `src/proxy.ts` covers only those.
16. **`no-listing.test.ts` is extended** (16) to the preview's and the
    approval's answers; today it asks GETs only.
17. **"Not now" is kept by the server until it restarts** (20), so a reload
    keeps the card's state.
18. **GitHub Action users get `cleanEvidence` with the release that has it**
    (19). `CI_INTEGRATION.md` says so.

**Added at TFP-325's verification (planning session, 2026-12-22, on
`7e22956`)**
19. **A read error is never "not there".** Only a missing file or folder
    (`ENOENT`) counts as absent. Any other error reading a run's evidence
    keeps that run. If any run's `run.json` can't be read for another
    reason than being missing or corrupt, the clean-up removes nothing this
    time and says so: a suite can't be judged with a run missing. Found by
    making `evidence/` unreadable: the only evidence of an open failure was
    judged "clear".
20. **Runs are read a few at a time.** Read all at once, 1,500 runs with a
    limit of 256 open files gave 1,266 "unreadable".
21. **One badly shaped record doesn't stop the others,** the same as a
    corrupt one (attack 6): it is kept, and the rest are judged.
22. **Only a video, trace or screenshot counts as evidence** when deciding
    which run holds the newest. Playwright's `error-context.md` alone
    doesn't.
23. **Two newest runs with the same `finishedAt`** are read together: a
    test is shown fixed only if it passed in both.
24. **A newer run saved between the decision and a delete** needs no check
    of its own: no clean-up works while a run is going (item 11).
25. **What TFP-326 inherits:**
    - a run whose evidence is gone but whose `run.json` wasn't marked
      archived is found and marked by the next clean-up;
    - the preview and the result say how many runs couldn't be read, and
      how many have evidence that couldn't be read, since the first stops
      the whole clean-up and the second is kept quietly today;
    - clearing one site on purpose (Decision 5) sets aside only the 30 days
      and the unfixed-failure rule. Every other reason to keep a run (a
      pin, a link, another run's id, an unreadable read, evidence outside
      its folder) still holds, in the same function.

**Added at TFP-326's verification (planning session, 2026-12-22, on
`f032055`)**
26. **A site's warning never leaves a failure out quietly.**
    - A run whose `finishedAt` is unreadable or in the future is cleared
      with its site: its date is only an age, which Decision 5 sets aside
      (this corrects item 25's list). Its failures are named in the
      warning, as not shown fixed. Today it is cleared and they aren't.
    - The warning says how many saved runs couldn't be read, since a
      missing newest run can make an open failure look fixed. The clear is
      still allowed.
27. **Accepted as built:** "once a day" is 24 hours; a site's clear isn't
    blocked by another run's unreadable `run.json`; "mark" ignores age and
    pins, as it deletes nothing; the run being cleared when another starts
    is finished first; "Not now" and the lock belong to one server process.
28. **The approved daily clean-up is tested end to end in TFP-327's
    regression cases:** a real run from the app, then old evidence gone.
    TFP-326 checks the route's call only by reading its source.

**Added at Gate A (planning session, 2026-12-23), for TFP-327**
29. **What the screens say where the wireframes are silent.** Same places,
    plain words, no new controls:
    - **The card, runs that couldn't be read:** "<n> saved runs couldn't be
      read, so nothing is cleared for now." The approve button isn't
      offered.
    - **The card, evidence that couldn't be read:** "<n> runs are kept
      because their evidence couldn't be read."
    - **The card, stopped early:** "Stopped when a run started: <runs>,
      <size> removed so far. It carries on after the next run."
    - **The card, a run going:** "A run is going. You can clean up when it
      has finished."
    - **A site's warning, runs that couldn't be read:** "<n> saved runs
      couldn't be read, so this list may be missing failures."
    - **The set changed since the card was shown:** "This has changed since
      you opened it, so nothing was removed. Here are the new numbers."
30. **The owner's first look** (`QUALITY_GATES.md` §4) is at TFP-327, before
    TFP-328, on a temporary runs folder with sample runs, so every button
    can be pressed safely. The real folder waits for Gate B.

**Added at TFP-327's check (planning session, 2026-12-23, on `18b484a`)**
31. **The screens never say more than they know, and never contradict
    themselves.** Found reading the code and the screenshots:
    - **No answer isn't "nothing was removed".** If the connection drops
      while clearing, some evidence may be gone. Both screens say: "Mr
      Onion didn't answer. Some evidence may have been removed." and read
      the numbers again (Decision 8).
    - **"Nothing saved for <site>"** shows above a site's reports and
      evidence. It isn't shown for a site that has either.
    - **With runs that couldn't be read,** the card leaves out its table
      and "After this, it runs by itself": every row reads 0, which looks
      like an answer.
    - **"Nothing is old enough to remove yet"** also shows when old
      evidence is there and kept. It reads "There's nothing to remove right
      now."
    - **Changed, and already on:** "Here are the new numbers" has none. It
      reads "The clean-up is already on, so nothing more was removed."
    - **A site's clear refused because its runs changed** reads "This
      site's saved runs have changed, so nothing was removed. Look again
      before clearing." The API's own sentence stays in the API.
    - **After a site is cleared,** the card's numbers are read again.
32. **The first look removes its temporary folder on Ctrl+C,** trying again
    while Windows still holds a file, and says so if it can't.

**The owner's first look (Emil, 2026-12-23, on `bc5b99a`, in his own Chrome,
on sample runs)**

Clearing a site that is all fixed, clearing one with unfixed failures and a
pinned run, and using only the keyboard all worked as expected. Two things
change, and the new layout is approved (Emil, 2026-12-23). It overrides
wireframes 1 to 4 where they differ.

33. **Site lookup's order: the search box, the site searched, the clean-up
    last.**
    - **The Run page shows nothing about the clean-up.** Its yellow line
      goes.
    - **Under the search box, one line:** "Old evidence from all sites can
      be cleaned up." with "Review". No numbers. It shows only when the
      Run page's line did: never approved, something to remove, and not
      hidden by "Not now". It is gone once approved.
    - **The card is at the bottom, below the searched site,** and shows only
      after a search, or after "Review", which opens it and moves focus to
      it. Why: its numbers showed before any search and read as a site's
      own, when they are every site's.
    - **Its title is "Clean up old evidence, all sites",** and its text says
      "more than 30 days old, from every site you've tested". Its table's
      rows stay. The site's own section reads "Saved evidence for this
      site".
    - **The lookup window opened from the Run page** has the same layout.
    - **Accepted (Emil):** once it is on, turning it off means searching for
      a site and going to the bottom. It is rarely changed.
34. **On and off can't be misread.** The owner read the "Turn off" button as
    the state. When on, a green "On" label sits beside the title, the text
    reads "Runs by itself, at most once a day. Last cleaned <date>: <runs>,
    <size> removed.", and the button reads "Turn off automatic clean-up".
35. **No answer while turning it off or choosing "Not now"** doesn't say
    "nothing was changed", which may be false (item 31's rule). It reads "Mr
    Onion didn't answer, so this may not have changed." and the state is
    read again.
36. **A short second look** by the owner, on the same command, before
    TFP-328. **Passed (Emil, 2026-12-23), on `4131a62`.**

**Added before TFP-328 (planning session, 2026-12-23): what the command
does where the record is silent**
37. **When it cleans up:** once, after its own run has finished and been
    saved, on every run that has the option. "At most once a day" belongs
    to the app's approval, which the command doesn't use. It uses
    `clearOldEvidence` (`retention.ts`), so the rule stays in one place.
    - A run that couldn't run (exit 2) or a configuration error (exit 3)
      cleans nothing.
    - It neither reads nor writes `evidence-cleanup.json`: the app's
      approval, state and last result are the same bytes before and after.
38. **It never changes the exit code.** The verdict is the tests'. A
    clean-up that fails is one printed line, and the run's reports are
    already written.
39. **What it prints,** one line for each that applies, counts and sizes
    only, naming no site or run:
    - "Evidence clean-up: <runs>, <size> removed." It prints this with
      "0 runs" too, so a pipeline's log shows that it worked;
    - what couldn't be removed, and that the next run tries again;
    - saved runs that couldn't be read, so nothing was cleared;
    - runs kept because their evidence couldn't be read.

**Added at TFP-328's verification (planning session, 2026-12-23, on
`22f62a6`)**
40. **A run that couldn't be saved cleans nothing.** Item 37 says "finished
    and been saved", but `waitForRun` (`src/cli/run.ts`) ignores a failed
    save, so the clean-up goes ahead without the newest result. A failure
    that has just come back would still look fixed, and its older evidence
    could go. The clean-up is skipped, with one line: "Evidence clean-up
    skipped: this run couldn't be saved." The exit code stays the tests'.
41. **Accepted as built:** the printed lines' exact words; an error shown
    by its code only, because its message can name a run's folder; and a
    small module of its own, `src/cli/clean-evidence.ts`.

**Added at Gate B's reviews (planning session, 2026-12-23, on `09e140b`)**
42. **The reviews' four findings are fixed,** each red first: a run whose
    report step crashed stayed "running" for good and blocked every
    clean-up (High); a `runId` that isn't text crashed every clean-up; a
    pin made during a clear was answered "pinned" while its evidence went;
    and a partly cleared run's removed files didn't say they were cleared.
    The planning session added a fifth: the crashed report's message, which
    can quote the page unredacted, is no longer printed to the log.
43. **Accepted:**
    - after a clean-up that removed only some of a run's files, the report
      still shows Download for the removed ones; the link says they were
      cleared, and the next clean-up tries the rest (put to Emil,
      2026-12-23, with no objection);
    - record changes are kept in order within one process only (item 11).
44. **What is pinned before the first real clean-up (Emil, 2026-12-23):**
    7 of the 154 cited runs whose evidence would go, all on
    the-internet.herokuapp.com, 39.5 MB, the source runs of labelled
    failures: `0a73a87b`, `f2fd9c89`, `15dbf0fd`, `04f40ce8`, `db67113c`,
    `5c1c8351` and `84094801`. The other 147 (20.3 MB) lose their
    evidence: 145 benchmark runs whose results are committed in
    `benchmarks/2026-09-29/`, and 2 that proved a finished check. The
    planning session's own count gave the same 154.

**Added at the owner's walkthrough (Emil, 2026-12-24, on `96dd4c3`)**
45. **The first real clean-up worked,** checked on the disk by the planning
    session: 1,525 runs, 1,295.5 MB, cleared in under two minutes, none
    left over, and the clean-up is on. rizonetech.com was then cleared on
    purpose: 2 runs, about 235 MB. All 3,779 reports are still there and
    the 7 pinned runs kept their evidence. The count had grown from 1,506
    to 1,525 overnight as runs passed 30 days.
    `runs/` went from 23,222 files, 2,356,595,601 bytes, to 11,709 files,
    822,191,726 bytes.
46. **The wait is too long, and nothing says what is happening** (Emil).
    Site lookup stayed blank while it counted, "Review" counted again, and
    neither click on "Clear this site's evidence" said it was working. The
    planning session's reading of the code:
    - **There is no index.** Every count, one site's included, reads all
      3,779 `run.json` files (232 MB) and checks each run's folder. In a
      sample of 60 runs, what the rule needs was under 1 KB of a report
      that averages about 60 KB.
    - **The page repeats it.** Clearing one site makes about seven such
      reads: two on the search, one for the warning, one before the delete
      and three after it. For a site with a saved suite, the search
      (`by-site.ts`) reads every report once more, as `--baseline latest`
      does (`listRunRecords`).
    - The line was built expecting about 2 seconds. The first count after
      a restart took minutes.
47. **Two tickets, inside this phase:** TFP-330, the index, is the cause;
    TFP-329, the screens, builds on it. Gate B's reviews, suites and
    nightly run again on the final code, since both change it.
48. **The lookup window, opened a second time, said "Looking up the
    site..." for 2 minutes 17 seconds** (Emil: not acceptable). The first
    time it opened at once, and the site has no saved suite, so its own
    lookup reads no reports. **The cause, from the server's log of the
    walkthrough:** closing the window doesn't stop the counts it started,
    and a browser sends only six requests to one server at a time, so the
    second lookup waits behind them. The window also shows nothing until
    all three of its answers are in. The log:
    - the site's three lookups took 0.06 to 0.7 seconds every time the
      server got them, during counts too;
    - counts finished in groups of six, two groups at 2.3 minutes (2 min
      18 s), the wait Emil timed, and others at 2.9 and 3.1;
    - one count alone took 23 to 27 seconds, two at once 50 to 74 seconds,
      six at once 1.5 to 3.1 minutes: they slow one another down;
    - the walkthrough asked for 51 counts. Many came in pairs, as `npm run
      dev` runs a page's loading step twice (React's Strict Mode).
    Still to be reproduced, as TFP-329's red test.
49. **A test's section is stored with the test** (asked by Emil). Checked
    over every saved report, 22,239 tests: all have a section, and all
    19,534 whose title carries a section code (TFSE, TFAC and so on) are
    in the matching one. A test in no named section goes to Functional:
    267, mostly Mr Onion's own test runs, some model-written. Nothing to
    fix here. What is missing is an index across runs, TFP-330.

**Added at TFP-330's design review (planning session, 2026-12-24, on
`5d98d5a`)**
50. **Measured, read only, on the real folder** (3,779 runs, 232 MB of
    reports, 366 runs with evidence), in a plain Node script: one full read
    takes 2 s on a quiet machine and 6 to 8 s on a busy one; checking only
    each report's size and time, under 0.6 s. The folder and link checks
    are the largest part, about 40%. A virus scan is not the main cost.
51. **Not explained yet:** the same count took 23 to 27 seconds in the
    owner's app, alone, with `npm run dev`. The script and the production
    build don't show that. It is measured in `npm run dev` before TFP-330
    is built, so the fix is judged where the owner waits.
52. **Item 48 is confirmed:** the browser's six-connection limit. The
    lookups were asked for at once, sent only when a count ended, and
    answered in milliseconds. Closing the window must cancel its requests,
    a page must ask for one count at a time, and counts must be fast, since
    a second tab shares the same six connections.
53. **The index is kept in memory, not in a file.** The review found that a
    stale index could remove the last evidence of an open failure (what a
    run still holds is only on the disk, not in its report) or clear
    another site's run. So:
    - **the counts on the screens** use a remembered copy of each report's
      fields, taken again when that report's details change. The list of
      runs and what evidence is on the disk are read fresh every time;
    - **anything that deletes never uses the remembered copy.** Approving,
      the daily clean-up, a site's clear and the command read every report
      and folder fresh, as today. If the set differs from what the card
      showed, nothing is removed (item 9).
    - The cost: a delete still starts with one full read, and so does the
      first count after a restart. A saved index file, which would fix
      that, is D95.
54. **A run counts as finished before it is saved** (the review's finding
    9; confirmed in `jobs.ts`). A clean-up in that moment doesn't see the
    run, so a failure that has just come back can look fixed: item 40's
    fault, in the app. TFP-331.
55. **Item 51 is explained (2026-12-24): development mode.** Once
    `npm run dev` has shown a page, React's development code follows every
    asynchronous step in the server. One count makes about 364,000 of them.
    On the same folder, quiet, one request at a time: 1.8 s in the
    production build, 5.4 to 6.6 s in `npm run dev`, 10.4 s each for two at
    once. The rest of the way to 23 to 27 s is inferred, not measured: a
    busy machine (about 4 times slower) and five times as many runs with
    evidence before the clean-up.
56. **Two changes follow:**
    - **The reader uses synchronous file calls in small batches,** letting
      the server answer others between them, so development mode has almost
      nothing to follow. The checks and their order stay the same.
      Rejected: a worker thread, more to set up and keep working under
      Next.js; it is the fallback if the batches miss the targets.
    - **A tester shouldn't be on development mode at all.** The README
      tells them to run `npm run dev`. TFP-332.

**Added while TFP-330 was built (planning session, 2026-12-24)**
57. **Accepted, two changes to its design:**
    - **batches are cut by time, 10 ms, not by 50 runs,** which held the
      server up to 86 ms. Another request now waits about 65 ms during a
      read;
    - **a report changed less than a second ago isn't remembered.** Windows
      moves change times in ticks of a few milliseconds, so an edit within
      one tick could keep the same key.
58. **A count asked for after a delete must not share a read that began
    before it.** Shared, it would show evidence that has just been removed.
    Nothing would be deleted wrongly, as deletes read the disk, but the
    page would be wrong. A clear, a clean-up and a pin each end the
    sharing; the read under way still answers those who asked before.

**Added before TFP-329 (planning session, 2026-12-24)**
59. **What the screens say while they work,** now that a count takes about
    a second. A message shows only once a step has taken 0.3 seconds, so
    quick steps don't flicker:

    | Step | Message |
    |---|---|
    | Site lookup opens, first approval waiting | "Counting old evidence..." under the search box |
    | That count fails | "Old evidence couldn't be counted." with "Try again" |
    | A site's first click | "Checking what would be removed..." |
    | A site's second click | "Removing evidence from <n> runs..." |
    | "Clean up now and keep it on" | "Checking, then removing evidence from <n> runs..." |
    | After either | "Updating the numbers..." |
    | Any of these past 10 seconds | adds "This can take a few minutes. You can leave this page open." |

    The button pressed shows it is busy and can't be pressed twice. A
    failure replaces the message; it never stays beside one.

**Added at the owner's look at TFP-329 (Emil, 2026-12-24, on `36806cf`)**
60. **Both states work as designed** in his own Chrome: every message on
    slowed counts and deletes, the lookup window opened three times, and a
    failed count with "Try again". Not checked by anyone yet: how a real
    screen reader speaks the messages.
61. **D53 (TFP-306) is fixed before Gate B's final suites.** A Base URL
    typed before the run page is ready gets the default address added to
    it. It failed two of TFP-329's regression cases once each, so it could
    fail the final run by chance, and a tester on a slow machine can meet
    it.
62. **Gate B runs again** on the final code: both reviews on everything
    since its last ones (`96dd4c3`), the full suites, the living-docs check
    and a green nightly. The clean-up, the pins and the walkthrough stand.

**What each ticket gains** (20)
- **TFP-325:** the function that clears and returns what it did, so
  TFP-328 can print it without TFP-326; items 1 to 9, 13 and 14; the other
  readers of `listRunRecords` (`baseline.ts`, `by-site.ts`) unchanged; the
  sweep's tests rewritten; `APPLICATION_OVERVIEW.md` and the README's
  "in-memory job map" line (18, untrue since TFP-323). With item 13, `main`
  has no way to remove evidence between TFP-325 and TFP-326.
- **TFP-326:** items 9 to 12 and 15 to 17; attack 9; the approval written
  with `writeFileAtomic`.
- **TFP-327:** `SiteLookup.tsx`, `ArtifactLinkList.tsx`. Its regression
  cases approve and clear only in the regression suite's temporary runs
  folder.
- **TFP-328:** `FILE_FIELDS`, `FLAGS` and `USAGE` in `config.ts`,
  `config.test.ts`, and the field list in `CI_INTEGRATION.md`.

**More red-first tests,** beside the nine attacks:
10. A pin set between the preview and the clear.
11. A newest failing run with a file list but no files: the older run with
    the real files is kept.
12. The same title failing on two sites: each site keeps its own.
13. The set changing between the card and the approval: nothing removed.
14. Two runs finishing together: one clean-up.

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
- **Amended 2026-12-22 (Emil; review item 12):** it runs after a run is
  saved, at most once a day, not when one starts.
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
- **Amended 2026-12-22 (Emil; review item 12):** the clean-up runs after a
  run is saved, so the 5-second rule and its measurement are dropped. That
  it never works while tests are running stays (review item 11).

### Wireframes (approved by Emil, 2026-12-22; changed by review items 33 and 34, 2026-12-23)

1. **Run page, only while the first approval waits.** One line: "Old test
   evidence is using 1.3 GB. Nothing is removed until you say so." with
   the link "Review clean-up", which opens Site lookup.
2. **Site lookup, a card above the search box, waiting for approval.**
   - Title "Evidence clean-up". "Videos, traces and screenshots more than
     30 days old. Reports and history always stay."
   - Three rows: would be removed (runs, size); kept, newest evidence of a
     failure not shown fixed (runs, size); kept, pinned (runs).
   - "After this, it runs by itself at most once a day, after a run. This
     can't be undone." (Amended 2026-12-22, review item 12.)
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
**Amended 2026-12-22 (Emil; review item 13):** that sweep, and `PATCH
/api/runs` with `archive: true`, are removed instead.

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
- With no approval, a finished run removes nothing.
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

- **D95: a saved index file,** so the first count after a restart, and the
  command, don't read every report (review item 53).
- **D93: Mr Onion's own speed** as its data grows, beyond saved runs
  (Emil, 2026-12-24).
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

- **Status:** Done and verified (planning session, 2026-12-22, on
  `221a0a4`, PR #162). First refused on `7e22956`: a read error counted as
  "not there", so the only evidence of an open failure could be cleared
  (review items 19 to 23). On the fix, the planning session's own attacks
  all keep what they should; 1,500 runs are read with limits of 256 and 64
  open files; and the rule on the real `runs/`, read only, gives 1,513
  runs, 1,299.6 MB, to clear and 70 runs, 321.9 MB, kept as newest
  evidence. The other 18 of the 88 are under 30 days old and kept for
  that. Tests: 73 passed and 2 skipped on Linux; the 2 are Windows only
  and passed there (Claude Code). The full suites wait for Gate A.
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
  first, with the review's tests 11 and 12. The two API actions are gone
  (review item 13), so no build on `main` can remove evidence before
  TFP-326. **Against the real folder, read only:** the rule, run on this
  machine's `runs/` as at 2026-12-22 14:00 UTC, gives the planning
  session's figures: 1,513 runs, 1,300 MB, to clear and 88 runs, 333 MB,
  kept as newest evidence. A difference is explained, not adjusted away.
- **Dependencies:** none.

### TFP-326 — Approval, preview, the daily clean-up and clearing one site

- **Status:** Done and verified (planning session, 2026-12-22 and 23, on
  `a83b92f`; only tests changed after it, to `02a4d4c`; PR #165). First
  refused on `f032055`: a test broken on Linux, and failures left out of a
  site's warning (review item 26). Three faults were found while it was
  being built, before that: "Turn off" undone by a clean-up under way, a
  clean-up carrying on beside a new run, and the approval saved only after
  the delete.
- **Phase:** 49 · **Priority:** P0 · **Labels:** `storage`, `enhancement`
- **Problem it solves:** the rule needs the tester's approval before it
  removes anything, and a way to clear a site they no longer need.
- **Scope:**
  - the approval, kept in a file in `RUNS_ROOT`, so it applies to the
    folder it was given for: on or off, when, and the last clean-up's
    result;
  - the API: the preview (counts and sizes only), approve and clean, turn
    off, and one site's evidence with its preview and its clear;
  - the clean-up after a run is saved, asked for by the app's route and
    not by the shared run code (review items 10 to 12), at most once a
    day, a failure of its own never failing the run.
- **Deliverables:** the API routes, the call after a run is saved, unit
  tests.
- **Acceptance criteria:** 2 and 3; attacks 4, 5, 7 and 9 and the review's
  tests 10, 13 and 14 shown red first.
- **Dependencies:** TFP-325.

### TFP-327 — The screens

- **Status:** Done and verified (planning session, 2026-12-23, on
  `4131a62`; PR #169). The owner's first look changed the layout (review
  items 33 to 35) and his second look passed. Nothing under `src/lib` or
  `src/app/api` changed in that rebuild. Its last fix and one rewritten
  test came after its review, so Gate B's reviews cover them.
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

- **Status:** Done and verified (planning session, 2026-12-23, on
  `09e140b`, Gate B's review fixes included; PR #173). First refused on
  `22f62a6`: a run that couldn't be saved still cleaned up (review item
  40).
- **Phase:** 49 · **Priority:** P2 · **Labels:** `ci`, `enhancement`
- **Problem it solves:** a pipeline that restores and saves its data
  folder between jobs grows it without limit, and has nobody to approve a
  clean-up.
- **Scope:** `--clean-evidence` and `cleanEvidence` (`src/cli/config.ts`),
  the usage text, `docs/CI_INTEGRATION.md`. The GitHub Action gets no new
  input: the config file covers it.
- **Deliverables:** the option, its unit tests, the docs.
- **Acceptance criteria:** 5 and review items 37 to 39; the option's test
  shown red first, and attack 9 through the command itself: a folder with
  the app's approval on, run without the option, loses nothing.
- **Dependencies:** TFP-325.

### TFP-329 — Say what is happening, and count once

- **Status:** Done and verified (planning session, 2026-12-24, on
  `36806cf`; PR #184), and passed by the owner's look (item 60). With every
  count held, the window opened a third time showed the site in 0.1 s
  (59.8 s before).
- **Phase:** 49 · **Priority:** P1 · **Labels:** `ui`, `enhancement`
- **Problem it solves:** the owner couldn't tell whether Site lookup was
  counting, deleting or stuck, and it repeated the same slow count.
- **Scope:**
  - words for each step, announced once, as item 59;
  - the line under the search box shows that it is counting, and says so
    when the count fails. It shows nothing once the clean-up is on or off,
    or after "Not now", and then asks for no count;
  - the card uses the line's count. The approval still judges again and
    removes nothing if the set has changed (review item 9);
  - after a clear, the page is updated from one read, not three;
  - closing the lookup window, or searching another site, cancels its
    requests; a page has one all-sites count under way at most, and none
    when the clean-up is on; and the site's own details show as each
    arrives, never waiting for a count (items 48 and 52).
- **Deliverables:** the screens, regression cases with a slowed reply.
- **Acceptance criteria:**
  - no click that takes over a second leaves the screen unchanged;
  - with a count still going, closing the lookup window and opening it
    again shows the site's confirmation and settings within a second, as
    does a second tab;
  - opening Site lookup and pressing "Review" makes one count, and none
    when the clean-up is on;
  - clearing one site makes at most three: the search, the warning and the
    clear;
  - the screen checklist (`QUALITY_GATES.md` §4), then the owner's look.
- **Dependencies:** TFP-330.

### TFP-330 — An index of the saved runs, in memory

- **Status:** Done and verified (planning session, 2026-12-24, on
  `22215fc`; PR #182). On the real folder, in `npm run dev` after a page:
  the first count 2.9 s, a repeated one 0.6 to 0.7 s, one site 0.6 to
  0.8 s. All 366 daily and 252 one-site decisions are the same with and
  without the remembered copy. Its review found one more change that must
  end the sharing (item 58): a run being saved.
- **Phase:** 49 · **Priority:** P1 · **Labels:** `storage`, `performance`
- **Problem it solves:** finding one site's runs, or judging what can go,
  reads every report in full. It gets slower with every run saved.
- **Design (amended 2026-12-24 by its review, items 50 to 53):** in this
  order, each step measured:
  0. **a trial of the batches first** (item 56), in `npm run dev` after a
     page has been shown. If they can't meet the targets below on a quiet
     machine, stop and report;
  1. **the reader:** synchronous file calls, about 50 runs a batch; no
     batch holds the server for more than about 50 ms on a quiet machine,
     and one reader serves both counts and deletes. The real path of `RUNS_ROOT` is looked up once for
     each read, not once for each run. No check before a delete is
     dropped;
  2. **one read shared** by counts that ask while it is going;
  3. **the remembered fields:** the ones the rule and the lookups read,
     stored as the report has them, never a value worked out from them.
     Keyed on the report's size, modified time, change time and file id,
     shown by a test to work on Windows. A read error is never remembered,
     and still blocks the clean-up (item 19);
  4. `savedSuitesOf` uses it too. `--baseline latest` runs in its own
     process and stays as it is, but no longer opens every file at once.
- **Rejected:** an index file now (D95): a second copy on the disk that can
  be stale, shared by two processes, to save one read after a restart; a
  folder for each site, which moves every run and breaks the links to them;
  a database, a second truth to keep in step.
- **Attacks, each red first:**
  - with a count remembered, the newest evidence of an open failure is
    removed by hand: the older run's evidence stays;
  - with a count remembered, a report changes to pinned, to failing again
    or to another site: a delete follows the report;
  - a report replaced with the same size and modified time is read again;
  - a saved run removed by hand no longer counts;
  - a report that can't be read, after it was remembered: nothing is
    cleared.
- **Acceptance criteria:**
  - on a copy of this folder's reports, the decisions are identical with
    and without the remembered copy, run by run;
  - no code path that deletes reads the remembered copy, shown by a test;
  - **the targets, set before the build, in `npm run dev` on this machine
    and folder:** a repeated count and one site's count within 2 seconds;
    the first after a restart within 10. If they aren't met, the reason is
    reported and the owner decides; the targets aren't changed;
  - **a test that catches the slowness coming back** (Emil, 2026-12-24):
    with thousands of made-up saved runs in a temporary folder, a repeated
    count opens no unchanged report, and counts asked for together make
    one read. It counts reads, not seconds. The rest of Mr Onion's own
    speed is D93.
- **Dependencies:** TFP-326, and item 51's measurement.

### TFP-331 — A run is going until it is saved

- **Status:** Done and verified (planning session, 2026-12-24, on
  `302ea9c`; PR #178). Accepted: a clean-up asked for during a save is
  answered busy and stays due, as during a run; a save that never ends
  holds clean-ups until a restart, the safe direction.
- **Phase:** 49 · **Priority:** P1 · **Labels:** `bug`, `storage`
- **Problem it solves:** item 54: a clean-up can judge without the newest
  result.
- **Scope:** the clean-up waits while any run's save is under way. A run
  whose save failed doesn't block it for good.
- **Acceptance criteria:** red first, a clean-up asked for while another
  run is being saved removes nothing until that run is saved, then follows
  its result; after a failed save, clean-ups still work.
- **Dependencies:** none.

### TFP-332 — Start Mr Onion as built, not in development mode

- **Status:** Done and verified (planning session, 2026-12-24, on
  `e137db6`; PR #180), with one addition before it merges: VS Code's
  excludes name `.next-app` as they do `.next`. It builds into its own
  folder, so the regression suite can build while it runs. About 25
  seconds to start, 75 the first time.
- **Phase:** 49 · **Priority:** P1 · **Labels:** `performance`, `docs`
- **Problem it solves:** the README starts Mr Onion with `npm run dev`,
  which is for working on its code. Its counts are about three times
  slower there, and every server task pays the same cost (item 55).
- **Scope:** one command, `npm run app`, that builds and then starts it on
  `127.0.0.1:3000`, so it can never start an old build. The README's
  "Start Mr Onion" and the scripts table use it; `npm run dev` stays, named
  as the one for changing Mr Onion's code. Other docs that tell a tester to
  use `npm run dev` follow.
- **Acceptance criteria:**
  - after a code change, `npm run app` serves the new code;
  - it listens on this machine only (RUN-43 extended);
  - the start time is measured and in the README;
  - what happens if the regression suite builds while it is running is
    checked, and said or prevented.
- **Dependencies:** none.

## Recommended Execution Order

1. A fresh-context review of this record against the code, before any code
   (`QUALITY_GATES.md` §4, the design check). **Done 2026-12-22,** above.
2. TFP-325
3. TFP-326
4. Gate A
5. TFP-327
6. TFP-328
7. Gate B: the suites, the pins and the first real clean-up (done
   2026-12-24)
8. TFP-331 (built and verified 2026-12-24), and item 51's measurement
9. TFP-332
10. TFP-330
11. TFP-329
12. TFP-306 (D53)
13. Gate B's reviews, suites and nightly again, on the final code. **Done
    2026-12-25.**

## Suggested Milestone Gates

### Gate A — It is safe to delete

**Passed (planning session, 2026-12-23), on `02a4d4c`.** Evidence:
`benchmarks/2026-12-22-phase-49-gate-a/`.
- **The attacks:** all nine, and the review's tests, red then green; the
  planning session's own attacks repeated on both tickets.
- **The real `runs/`, read only:** the preview gives the planning session's
  own count, 1,513 runs, 1,299.6 MB, to clear and 70 runs, 321.9 MB, kept
  as newest evidence. The folder is identical before and after, its
  modified time included. No approval exists there.
- **The suites, more than this gate asks:** unit 1,354 passed, 0 failed, 7
  skipped; regression 142 passed; `check:template-unchanged` against
  v0.6.0, 172 of 172 identical; nightly 95 on Linux green (1,355 passed, 0
  failed, 6 skipped).
- **Two earlier attempts failed on tests, not the product:** a test that
  didn't wait for its own clean-up, and a sandbox test that allowed only
  one of the two ways Docker reports a stop. Each was reproduced, then
  fixed. The second also gave D92.

What it asked:
- TFP-325 and TFP-326 independently verified, with every attack's red and
  green output.
- The preview on the development machine's real `runs/` matches the
  planning session's own count for the same moment. **Nothing is deleted
  there yet.**

### Gate B — The phase is complete

**Passed (2026-12-25), on `4b5b2d4`; merged as `45a8705`.** Evidence:
`benchmarks/2026-12-25-phase-49-gate-b-final/`, and the first round's in
`benchmarks/2026-12-23-phase-49-gate-b/`.
- **The suites, once, nothing rerun:** unit 1,404 passed, 0 failed, 7
  skipped, each with its reason; regression 194 passed;
  `check:template-unchanged` against v0.6.0, 172 of 172 identical.
- **Nightly 99** on `45a8705`: every job green.
- **Both reviews,** on the first round and again on everything since: no
  High or Medium finding left open.
- **The owner's part:** 7 runs pinned, the first real clean-up, one site
  cleared on purpose, and his walkthrough (items 45 and 60). The folder
  went from 2,357 MB to 822 MB with every report kept.
- **The living-docs check,** twice.
- **Accepted as they are:** items 43 and 57; two display-only Lows from the
  last review (after a failed re-read the card keeps its old numbers, and
  an approval on them removes nothing; the saved suites list leaves out a
  linked or malformed run); a bare 500 when `runs/` can't be read at all.
- **Not checked:** how a real screen reader speaks the new messages.

What it asked:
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
