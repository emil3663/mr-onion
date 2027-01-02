# Phase 50 Decision Record — The Approved Suite: Only a Person Changes What a Site Is Tested Against

Date: 2027-01-01
Scope: what happens to a site's saved tests when the site or Mr Onion changes.
- The same approved suite runs every time. Nothing in it is rewritten or
  dropped unless a person accepts it.
- Every difference from what was approved goes on a list with its reason.
- Approvals travel to CI as files in the website's own project.
- More is compared: all page text, button sizes, names and grammar.

Status: **Locked (Emil, 2027-01-01), with Part 1's wireframes approved the
same day. Not started.** A fresh-context review of this record comes before
any code.
- Decisions marked (Emil, 2027-01-01) were made by him, in a Claude Code
  session and then in the planning session. Reasons, options not taken,
  standards and measurements are in
  [`phase-50-approved-suite-proposal.md`](phase-50-approved-suite-proposal.md).
  Where the two differ, this record holds.
- Seven smaller points were the planning session's proposals, accepted by him
  the same day: in Decisions 9, 10 (three), 11 and 17, and TFP-337's place.
- It replaces TFP-338 (D69), amends Phase 42's Decision 1 and TFP-191, and
  takes in D102 and D104. No version is tagged before it is complete.
  **Amended 2027-01-02 (Emil; a security fix couldn't wait):** 0.7.1 was
  released ahead of it, from 0.7.0 and not from `main`. No version is tagged
  from `main` before it is complete.
- Tickets TFP-339 to TFP-350 (highest before: TFP-338).

## Context

- **Today the tests follow the site.** `applySiteSuite` (`reuse.ts`) writes a
  page type's tests again when its structure changes, and drops a test the
  generator no longer writes. `recheckStaleTests` (`stale.ts`) writes a
  failing reused test again after the run and reports only the new result.
  So a broken publish can change the tests that would have caught it.
- **A corrected check doesn't reach a saved suite.** Measured on `51f0b63`:
  after the template changed, the saved text was still used. TFP-333's fixes
  are on `main` and reach no site that already has a saved suite.
- **A kept test loses its trust.** Its text leaves the site's trust record
  after 20 more generations and it moves to the sandbox, Not run without
  Docker (D102).
- **The saved page data isn't a record of anything approved.** `profile.json`
  is overwritten at every generation.
- **CI has no way to receive an approval.** A job's data folder starts empty
  or comes from a cache that each run saves over (`CI_INTEGRATION.md`).

## Decisions

### Part 1: the approved suite

1. **The approved suite runs first, on every run,** with the same tests and
   the same expected results (Emil, 2027-01-01).
   - What is approved is the page data and the person's own edits. The
     current Mr Onion writes the tests from that page data, so a better check
     arrives with the approved words still in it.
2. **Every difference goes on a list** of what to add, change and remove, each
   with its reason (Emil, 2027-01-01).
   - It comes with a run on any page, for the pages that run read.
   - A page that wasn't read, or didn't load, proposes nothing.
   - One change on the site is one item, with its tests under it.
3. **Changing or removing a test waits for a person,** one at a time or with
   "Accept all" for a page or the site (Emil, 2027-01-01). An acceptance can
   be undone.
   - "Accept all" leaves out what a person chose to keep. When it removes
     tests, it says so in red and names what is gone (Emil, 2027-01-01).
4. **New tests are added and run without asking,** and are marked "not
   approved yet" (Emil, 2027-01-01).
5. **A test is approved or "not approved yet", and the report says which**
   (Emil, 2027-01-01).
   - A site's first suite, and a new test: approved when a person approves it
     after a run. A suite can be approved page by page; the button for a page
     shows only while its tests are open (Emil, 2027-01-01).
   - An edited test, or an accepted change: approved once it has also run and
     passed.
   - Removing a test needs no run.
6. **What a difference does to a release** (Emil, 2027-01-01):

   | Difference or problem | Result | Stops a release |
   | --- | --- | --- |
   | Changed wording | "Changed, waiting for you" | No |
   | Missing or empty text, a form or page that is gone, a link that goes elsewhere | Failed | Yes |
   | A security problem, a broken page, link or form, an accessibility failure, approved or not | Failed | Yes |
   | Spelling, names and grammar (Part 2) | Failed | Yes |
   | Size (Part 2) | Decision 13 | Over 20%, or when it breaks a rule |
   | Hardening gaps (Phase 34) | Finding, as today | No |

   It is always compared with what was approved, never with the last run.
7. **"Keep the old" means the site is wrong** (Emil, 2027-01-01). The test
   shows as Failed with "you chose to keep this on <date>", and stops a
   release, until the site matches again.
8. **Mr Onion's own updates aren't on the list** (Emil, 2027-01-01). They are
   written in the suite's history with the version.
   - **When an update reads a kind of detail differently,** as with the
     switch, Mr Onion takes the new reading once, for that kind only, and
     compares against it from then on.
   - **A real problem that only the updated check can see is reported,** such
     as a new security weakness, and counts as in Decision 6. The report says
     "found because Mr Onion was updated".
   - **Accepted cost:** a change the site made to that same kind of detail
     between the last run and the first run after the update is missed.
9. **Suites saved by an earlier version are kept, "not approved yet"**
   (Emil, 2027-01-01). The user approves each once. Hand-edited tests stay as
   they are.
   - (Accepted, Emil, 2027-01-01.) Their saved page data is the starting point. A saved test
     that expects something else than that data is named on the approval
     screen with both versions, so the person picks.
10. **Approvals live in the website's own project** (Emil, 2027-01-01).
    - Accepting in the app updates the files, and a person commits them. CI
      reads them and never changes them.
    - A site tested from one computer only needs none: its approvals stay in
      the data folder.
    - Before writing the files the app says that they hold the site's page
      text, pages behind a login included, for anyone who can see the project.
    - (Accepted, Emil, 2027-01-01.) A CI run's list is opened in the app from that run's
      report file, and accepted there.
    - (Accepted, Emil, 2027-01-01.) After an update that reads a detail differently, CI can't
      store the new reading, so Decision 8's blind spot lasts there until the
      files are updated. CI's report says so on every run: "run this site once
      in the app and commit the files".
    - (Accepted, Emil, 2027-01-01.) Approved files that are missing, damaged or for another
      site stop the CI run with a clear error. It never falls back to a fresh
      suite, which would pass on a broken site.
11. **Who decided** (Emil, 2027-01-01): each decision keeps its date, a typed
    name (the box remembers the last one) and an IP address only when it isn't
    the computer's own. They stay in the history and out of exported reports.
    They also stay out of the project's files, where git already records who
    committed (accepted, Emil, 2027-01-01).

### Part 2: more to compare

12. **All page text is compared,** under Decision 6's wording rule. A person
    can mark part of a page "changes often" (Emil, 2027-01-01).
    - There, the list must still be present and not empty, with each item
      complete and its links, spelling, security and accessibility checked.
      Exact words, prices and the number of items are not.
    - Mr Onion can propose it. Only a person turns it on.
13. **Button sizes are compared, on a desktop and a phone screen** (Emil,
    2027-01-01).
    - From 1 pixel up to 20%: changed, waiting. Over 20%: Failed.
    - Too small to click by WCAG 2.2 2.5.8, overlapping, or its text cut off:
      Failed, whatever the percentage.
    - Sizes keep the system and browser they were measured on. On another one
      they are "not compared", with the reason.
    - Measured on real sites with web fonts, animation and adverts before it
      is built. If sizes move there with nothing changed, the rule comes back
      to Emil.
14. **Each site has a list of its names** (Emil, 2027-01-01). A name on it is
    never reported, and a near miss of it fails. Spelling moves from a finding
    to a failure with it, not before.
15. **Grammar is checked in text nobody has approved yet** (Emil, 2027-01-01),
    once a checker is chosen by measurement. The rule for keeping it is
    written down before it is measured.

### The phase

16. **One phase in two parts, a gate after each, one release at the end**
    (Emil, 2027-01-01).
17. **The people who use Mr Onion get one message** when the phase is ready for
    release, covering everything since 0.7.0's, and asking for feedback
    (Emil, 2027-01-01). It goes a few days before the tag (accepted, Emil,
    2027-01-01).

### Wireframes, Part 1 (approved by Emil, 2027-01-01)

1. **What changed,** opened from the report. Three sections, in this order
   (Emil, 2027-01-01): "Stops a release", "Changed", "Not approved yet". The
   counts at the top jump to them, and a list narrows them to one page. Each
   item names its page, what was approved, what is there now and how many
   tests check it, with its own accept and keep buttons. Items a person chose
   to keep are in the first section, with the date. Pages that weren't read
   are named at the end.
2. **Approve a suite.** The last run's result, then each page closed, with its
   count and state. Opened, it shows what the tests expect, the tests, and
   "Approve these <n> tests". Progress: "1 of 5 approved". At the end: the
   name, "Approve the other <n> without opening them" (kept on purpose, for
   large sites), "Finish later".
3. **Accept all.** A dialog naming each change, the red warning when tests are
   removed, the name, "Accept" and "Cancel".
4. **History.** What was just done with "Undo" and "Run that test now", then
   each decision with its undo, and Mr Onion's own updates.
5. **A suite from an earlier version.** Tests that disagree with the saved
   page data come first, each with both versions to pick from.
6. **Where it is found.** One line at the top of the report in each state
   (changes wait, nothing changed, not approved yet); a state beside each
   saved suite in Site lookup; the project folder and its notice; opening a CI
   report; CI's notice after an update.

Part 2's screens are drawn and approved before Part 2 is built.

## Invariants and attacks

Each ticket that touches one writes its attacks first, as failing tests.

| Invariant | What enforces it |
| --- | --- |
| I1. No approved expectation changes without a person's decision | One function writes the approved suite, called only by the approve, accept, edit and undo actions. Decision 8's reading change is the one exception, for the named kind only |
| I2. Only text the generator wrote is trusted on the host | `provenance.ts` records the generator's output, as today (TFP-312). Nothing in saved or project files says what is trusted |
| I3. Edited and model-written tests run only in the sandbox | `split.ts`, as today, wherever the file came from |
| I4. Project files are data, never settings | The address tested, login, and the interactive and active switches come from the run's own configuration, never from the files |
| I5. What is accepted is what was shown | The screen sends a fingerprint of the items it showed. If they have changed, nothing is accepted and the new list is shown |
| I6. CI changes no approval | The command has no code path that writes the approved files |
| I7. Nothing is quietly skipped | A page not read, a size not compared, a reading taken over: each is said in the report |

**Attacks**

1. Page text, form actions, names and link addresses in an approved file that
   close a string, a test or a comment in the generated suite.
2. A file name in the manifest that leaves the suite's folder, for a read, a
   write and a delete (D104). The same through a symbolic link or a junction.
3. Approved files for another site, or whose address differs from the run's:
   refused, and nothing is sent to the address in the file.
4. A file that turns on active or interactive tests, or claims a test is
   trusted, approved by someone, or unedited when it was edited.
5. A file far too large, nested too deeply, of a future version, or cut short.
6. A CI report opened in the app that carries script, a false list, or items
   for pages it didn't run.
7. Accepting a list that changed after it was shown; two tabs accepting at
   once; an accept while a run is going.
8. An update's reading change used to hide another kind of change on the same
   element.
9. A broken publish (form gone, title empty, page replaced by an error page)
   run twice: both runs fail, and the approved suite is byte for byte the
   same.

**What changes for the tester**

- More failures after a planned change, until it is accepted.
- The first run after upgrading asks for one approval per saved suite.
- Results can change after an upgrade when a better check finds a real
  problem.
- Without Docker, edited and model-written tests are Not run, as today.

## Acceptance Criteria

1. Attack 9 passes on a fixture site, for Standard and Comprehensive suites.
2. Each row of Decision 6 has a fixture case that shows its result in the
   app's report, the exported report, the summary and the exit code.
3. An upgrade with no change on the site puts nothing on the list. Proved by
   going from `v0.7.0`'s reading to this one on the `role="switch"` page, where
   both of TFP-333's checks then pass on the host.
4. A check that finds a new real problem after an update is reported as
   Decision 8 says.
5. A link address used on many pages is one item, with every affected test
   under it.
6. Accept, keep, undo and "Accept all" each work from the screen, survive a
   reload, and are in the history.
7. A suite saved by 0.7.0, hand edits included, opens as "not approved yet"
   with every edit word for word.
8. With approved files committed in a project, a CI job on an empty data
   folder runs the approved suite, and the files are unchanged afterwards.
9. A kept test still runs on the host after 25 generations (D102).
10. Every attack above is a test that was seen to fail first.
11. Part 2: Decisions 12 to 15 each have fixture cases for what is reported,
    what fails and what is left alone, and the size and grammar measurements
    are in `benchmarks/`.

## Regression Policy

- Cases land with their code in `docs/test-plan/` (`TEST_PLAN.md` is the
  index). RUN-29 and RUN-30 describe the old rules and are rewritten in the
  ticket that changes them.
- `check:template-unchanged`: every input identical, except where a ticket
  says which checks it changes.
- Each part's last gate runs the full suites once, both reviews, and a green
  nightly.

## Related, deferred (not this phase)

- User accounts and who may approve: D103.
- Accepting from CI or by a command: not asked for. Accepting stays in the app.

## Dependencies and order

- Before: TFP-333 to TFP-336, merged.
- TFP-337 (D101) is built after Gate A and before the release (accepted, Emil,
  2027-01-01).
  It changes how forms and buttons are read, so it is the first real use of
  Decision 8, and the release then carries it.
- After: D96, then the roadmap's order.

## Backlog

### TFP-339 — Keep what was approved

- **Part:** 1 · **Priority:** P1 · **Labels:** `feature`, `security`
- **Problem it solves:** nothing today records what a person approved.
- **Scope:** the approved page data, the person's edits, each test's state,
  the history and earlier versions, in the data folder. Only file names that
  `unitFileName` makes are accepted (D104). 0.7.0's suites are read as "not
  approved yet" (Decision 9).
- **Acceptance criteria:** 7; attacks 2, 4 and 5; a crash in the middle of a
  write leaves the earlier version whole.
- **Dependencies:** none.

### TFP-340 — The same suite always runs

- **Part:** 1 · **Priority:** P1 · **Labels:** `feature`, `run`
- **Scope:** the suite is written from the approved page data on every route
  that makes one ("Generate selected" and the command included). Rewriting,
  dropping and TFP-191's re-check stop changing tests or results. Gap tests,
  pool candidates and promoted entries keep their own rules and the sandbox.
- **Acceptance criteria:** 1 and 9; invariants I1 to I3.
- **Dependencies:** TFP-339.

### TFP-341 — An update isn't the site's fault

- **Part:** 1 · **Priority:** P1 · **Labels:** `feature`, `inspect`
- **Scope:** page data records which reading it was made with. Each change to
  how a kind of detail is read is declared in one table. A unit test reads
  fixed pages and fails when the reading changed without an entry.
- **Acceptance criteria:** 3 and 4; attack 8.
- **Dependencies:** TFP-340.

### TFP-342 — The list, and what each difference does

- **Part:** 1 · **Priority:** P1 · **Labels:** `feature`, `report`
- **Scope:** compare the suites from the approved and today's page data, group
  by what changed on the site, give the reason, and add the result "changed,
  waiting for you" to the app's report, exports, summary, JUnit and exit code.
  In Part 1 wording means titles, descriptions and headings.
- **Acceptance criteria:** 2 and 5; invariant I7.
- **Dependencies:** TFP-341.

### TFP-343 — The screens

- **Part:** 1 · **Priority:** P1 · **Labels:** `feature`, `app`
- **Scope:** approve a suite; the list with accept, keep, "Accept all" and
  undo; the history; the name box. Built from the approved wireframes, with
  the screen checklist. The owner walks the first screen before the next.
- **Acceptance criteria:** 6; attack 7.
- **Dependencies:** TFP-342; the wireframes.

### TFP-344 — Approved files in the project, and CI

- **Part:** 1 · **Priority:** P1 · **Labels:** `feature`, `ci`, `security`
- **Scope:** write the files from the app, after the notice; read them in the
  command, the image and the Action; open a CI report's list in the app;
  `CI_INTEGRATION.md` and `SECURITY.md`.
- **Acceptance criteria:** 8; attacks 1 to 6; invariants I4 and I6.
- **Dependencies:** TFP-343.

### TFP-345 — All page text, and "changes often"

- **Part:** 2 · **Priority:** P2 · **Labels:** `feature`, `templates`
- **Scope:** Decision 12, with its wireframe.
- **Acceptance criteria:** a list whose items change daily stays quiet once
  marked, and still fails when it is empty or an item has no name or link.
- **Dependencies:** Gate A.

### TFP-346 — The site's names, and spelling as a failure

- **Part:** 2 · **Priority:** P2 · **Labels:** `feature`, `templates`
- **Scope:** Decision 14, with its wireframe.
- **Acceptance criteria:** "Unsplash" on the list isn't reported; "Unspalsh"
  fails; false reports are counted on both Toolshop copies before spelling
  starts to fail a run, and the owner sees the count.
- **Dependencies:** TFP-345.

### TFP-347 — Measure button sizes on real sites

- **Part:** 2 · **Priority:** P2 · **Labels:** `measurement`
- **Scope:** sites with web fonts, animation and adverts, repeated with
  nothing changed; WCAG 2.2 2.5.8 and 2.5.5 read again. The rule for keeping 1
  pixel is written first.
- **Acceptance criteria:** the numbers are in `benchmarks/`, and the owner has
  confirmed or changed Decision 13.
- **Dependencies:** Gate A.

### TFP-348 — Compare button sizes

- **Part:** 2 · **Priority:** P2 · **Labels:** `feature`, `templates`
- **Scope:** Decision 13, as TFP-347 leaves it.
- **Acceptance criteria:** boundary values around 1 pixel and 20%, in width
  and height; small changes that add up past 20% fail; another system is "not
  compared".
- **Dependencies:** TFP-347.

### TFP-349 — Choose and add a grammar checker

- **Part:** 2 · **Priority:** P2 · **Labels:** `measurement`, `feature`
- **Scope:** compare checkers that run on the tester's own computer, on real
  pages, for correct sentences reported and wrong ones missed. Page text is
  not sent to an outside service.
- **Acceptance criteria:** the rule is written before measuring; the owner
  chooses from the results; if none passes, grammar stays out and is said so.
- **Dependencies:** TFP-346.

### TFP-350 — Ready for release

- **Part:** 2 · **Priority:** P1 · **Labels:** `docs`, `release`
- **Scope:** `CHANGELOG.md`'s "check this first if you upgrade", the guides,
  and the facts for the owner's message: saved suites, tests no longer
  changing, what can newly stop a CI build, and the files in the project.
- **Acceptance criteria:** an upgrade from 0.7.0 follows the written steps, on
  a copy of a data folder, with nothing left unexplained. **Amended 2027-01-02
  (planning session; 0.7.1 is now the latest release):** the same from 0.7.1.
- **Dependencies:** TFP-337, TFP-345 to TFP-349.

## Recommended Execution Order

TFP-339, 340, 341, 342, 343, 344, **Gate A**, TFP-337, 345, 346, 347, 348,
349, 350, **Gate B**, the message, the release.

`main` between TFP-340 and TFP-343 keeps old tests with no way to accept a
change, so those four are stacked and merged together.

## Suggested Milestone Gates

### Before any code

- A fresh-context review of this record against the code, its findings ruled
  on here.
- The wireframes approved by the owner (Part 1: done, 2027-01-01).

### Gate A — A publish can't change the tests

- Acceptance criteria 1 to 10; both reviews; the full suites once; a green
  nightly.
- The owner walks approve, accept, keep and undo in his own Chrome, and one
  real CI run with approved files.

### Gate B — The phase is complete

- Acceptance criterion 11, and 1 to 10 again after Part 2.
- The docs that must stay true, both reviews, the full suites once, and a
  green nightly.
