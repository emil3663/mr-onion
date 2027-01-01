# Phase 50 (proposal): the approved suite

Date: 2027-01-01
Status: **Discussed with Emil on 2027-01-01; all six questions are answered.
For the planning session to turn into a decision record, with wireframes for
Emil to approve. Nothing is built.** It replaces TFP-338 and comes before
TFP-337 and the next version tag. What is marked (Emil, 2027-01-01) is
decided; the rest is description, or is listed under "Left for the decision
record".

## In short

Today Mr Onion changes a site's saved tests to match the site. So a broken
publish can change the tests that should have caught it.

This turns that round. **The saved suite is an approved suite, and
only a person changes it.** After a publish the same suite runs first. Then
Mr Onion shows what it would add, change and remove, each with a reason, and
you decide.

## How we got here

Phase 42 was meant to stop Mr Onion writing a whole new suite for every run.
Its Decision 1 (2026-10-12) did that, but with three rules that go against a
regression suite:

| Rule today | What goes wrong |
| --- | --- |
| A page's structure changed: its tests are written again before the run | The new tests describe the new page, right or wrong |
| The generator no longer writes a test: it is dropped and only counted | A form that vanished by mistake takes its test with it |
| A reused test fails on a changed page: it is written again and re-run, and only the new result is reported (TFP-191) | A real failure can become a pass |

The thinking was that a test written for the old page fails for no good
reason on a new one. That happens, but only a person can tell it from a real
defect. The report should help them decide, not decide for them.

Tests you edit by hand are already kept as you left them. This gives every
test the same protection.

## The rule

1. **The same approved suite runs first** on every run, with the same tests
   and the same expected results (Emil, 2027-01-01).
2. **Then the report lists the differences:** tests to add, to change and to
   remove, each with its reason (Emil, 2027-01-01).
3. **Changing or removing a test waits for you,** one at a time or with
   "Accept all" (Emil, 2027-01-01). Until then the old test stays, and fails
   if the page no longer matches it.
4. **Adding is fine without asking** (Emil, 2027-01-01). A new test is listed
   and marked as new.
5. **Mr Onion's own updates to its checks aren't listed** (Emil, 2027-01-01).
   They may improve how a check works, never what it expects of your site.
   Any difference from the approved page is reported, not only the kinds
   named here (Emil, 2027-01-01).
6. **A test is either approved or "not approved yet", and the report shows
   which** (Emil, 2027-01-01). A suite that isn't approved yet can still be
   used.

| | Not approved yet | Becomes approved |
| --- | --- | --- |
| A site's first suite | From the first scan | When you approve it, after a run |
| A test you changed, or whose change you accepted | From the moment it changes, until it has run | Once it has run and passed (Emil, 2027-01-01) |
| A new test | From the moment it is added | When you approve it, after a run |

   The report names each changed test and what changed in it, whether the
   change came from the site or from an edit (Emil, 2027-01-01). So two things
   are needed: your decision, and a run that proves the test works.

```
Publish -> run the approved suite -> see what fails
                                  -> see what would be added, changed, removed
                                  -> you decide -> new approved suite -> next publish
```

## What happens in each case

| What changed on the site | The approved test | What the report says | Your choices |
| --- | --- | --- | --- |
| The newsletter form is gone | Runs and fails | To remove: "Newsletter" is no longer on `/` | Remove the test, or keep it, so it fails until the form is back |
| The title, a heading or other text is worded differently | Runs, and shows "changed, waiting for you"; it doesn't block a release (Emil, 2027-01-01) | To change: old words, new words | Accept the new words, or keep the old |
| A link goes somewhere else | Runs, and fails where it checks the address | To change: old address, new address | Accept, or keep |
| A new section or form | No test yet | Added: new on the page | Keep it, or delete it |
| A page is gone | Its tests run and fail | To remove: the page and its tests, as one item | Remove them together, or keep |
| A page didn't load, or wasn't in this run | Fails, or isn't run | Nothing is proposed: the page wasn't read | None needed |
| A whole redesign | Much of the suite fails | The list, grouped by page | "Accept all" for a page or the site |
| A button's size changed (50 px to 500 px, or to 5 px) | A new check, as size isn't compared today: fails past 20% (question 5) | To change: old size, new size | Accept, or keep |
| Mr Onion was upgraded, the site is the same | Runs, with the improved check | Nothing | None needed |

## What the testing standards say

**Which one we use:** ISTQB, the international board. ISEB was the British
exam board (BCS), and the UK has used the ISTQB syllabus since 2005, so the
two names lead to the same place. The quotes below are from the ISTQB
Foundation syllabus, v4.0.1 (2024-09-15).

| ISTQB says | What it means here |
| --- | --- |
| "If the configuration item is approved for testing, it becomes a baseline and can only be changed through a formal change control process." (5.4; test cases and scripts are configuration items) | The approved suite, and your accept or remove. **Today's rules go against this** |
| "It is possible to revert to a previous baseline to reproduce previous test results." (5.4) | Earlier approved suites are kept, so "Accept all" can be undone |
| "Regression testing confirms that no adverse consequences have been caused by a change" (2.2.3) | The old suite has to run against the new site. Tests written from the new site can't confirm that |
| "Regression test suites are run many times and generally the number of regression test cases will increase with each iteration or release" (2.2.3) | Adding tests freely is normal. Quietly dropping them isn't |
| "Actual test results are compared with the expected results." (1.4.1) | The expected result has to come from before the publish |
| "the reported anomalies may turn out to be real defects or something else (e.g., false-positive result, change request)" (5.5) | A failure has three possible answers: the site is broken, the change was meant, or the test is wrong. A person picks |
| "good traceability makes it possible to determine the impact of changes" (1.4.4) | Each item names the page, the element and the reason |
| "Tests wear out" (1.3) | Running only the same tests finds fewer new defects, so new tests keep being offered. The syllabus names automated regression as a case where repeating tests helps |

**ISO/IEC/IEEE 29119** covers the same ground: part 1 has a section on
retesting and regression testing (4.4.6). Its text has to be bought, so it
isn't quoted here. Part 3 (test documentation) is already used for our
reports.

**One place the standard pulls against a choice already made.** ISTQB wants a
record whenever a baseline changes, and rule 5 says nothing about Mr Onion's
own updates. So they are left out of the report and written in the
suite's history with the version, where an auditor can find them (Emil, 2027-01-01).

## How it would work

- **Approving keeps two things:** the tests, and what each page said at that
  moment.
- **The run uses what you approved.** The current Mr Onion writes the checks
  from the approved page data, so they still expect the approved words.
- **The list comes from a comparison.** The same Mr Onion writes a second
  suite from today's page. What differs between the two is the list, so its
  own updates drop out by themselves.
- **Reasons come from plain page facts:** titles, headings, link addresses,
  and what is on the page.
- **Security doesn't change.** Only text Mr Onion wrote itself runs on the
  host. Edited and model-written tests stay in the sandbox.

**The hard part.** Sometimes an update changes how Mr Onion reads a page, as
TFP-333 did with switches. The approved page data then lacks the new fact, and
the site must not be blamed for the difference. That needs its own rule and
tests.

## In a CI pipeline

- The approved suite runs, and a failure fails the build as today.
- The list is in the report and the summary. It never fails the build by
  itself.
- Nothing is accepted in CI. You accept in the app, or with a command that
  says so.
- "Baseline" already means something else there: the known failures of an
  earlier run. So this is called the *approved suite* everywhere.

## What it costs

- **More failures after a planned change,** until you accept them. That is the
  point, but a redesign will look alarming, so grouping matters.
- **Lists can be long.** In one test, changing a single link's address touched
  16 tests. They must show as one item, "the Home link moved", with 16 tests
  under it.
- **Content that changes daily,** such as products or news, would fill the
  list. Otherwise people press "Accept all" without reading, and we are back
  where we started.
- **More to compare means more to approve.** Every text and every size of a
  control becomes something a planned change can trip. The grouping decides
  whether the list stays readable.
- **CI and your own computer may need approving separately for sizes,** as
  their fonts can differ.
- **Repeatable doesn't mean identical results.** The tests and expectations
  stay the same. A slow server or changed data can still change a result.

## What happens to other work

| Item | Effect |
| --- | --- |
| Phase 42, Decision 1 (TFP-190) | The saved suite stays. Rewriting and dropping tests stops |
| TFP-191, the re-check after a run | Stops changing results. It can still explain a failure: "this page changed" |
| TFP-338 (D69) | Replaced. Its plan review's findings carry over, above all keeping the approved page data |
| TFP-337 (D101) | Waits, as it changes what saved tests check |
| The next version tag | Waits. TFP-333's fixes don't reach saved suites yet |

## The questions, and Emil's answers

1. **The first suite. Answered (Emil, 2027-01-01):** it is marked "not
   approved yet" and can be used. It takes whatever the site says that day as
   correct, mistakes included, so a person approves it. See rule 6.
2. **Can a test that isn't approved yet fail a CI build? Answered (Emil,
   2027-01-01):** new tests run and show their results, and still need
   approval. Whether one can fail the build depends on where its expected
   result comes from, not on its age.

   | A new test that checks | Its expected result comes from | If it fails |
   | --- | --- | --- |
   | Security | A standard or a fixed rule | Fails the build |
   | A broken page, link or form | What any working page must do | Fails the build |
   | Accessibility failures | WCAG | Fails the build |
   | Spelling, a misspelt brand name included | A dictionary, and the site's own list of names | Fails the build (Emil, 2027-01-01); a finding today |
   | Grammar | A grammar checker, which Mr Onion doesn't have yet | Fails the build (Emil, 2027-01-01), once there is a checker, below |
   | Wording or an address copied from the page | The page itself | Can't fail on its first run; needs approval before it means anything |

   A site's first suite follows the same rule. Hardening gaps (Phase 34) stay
   findings.

   **Brand names.** The dictionary doesn't know them: "Unsplash", spelt right,
   was reported on both Toolshop copies (T32), and it can't know that
   "Unspalsh" is wrong. So each site has a list of its names. A name
   on the list is never reported, and a near miss of it fails (Emil, 2027-01-01).

   **Wording and grammar,** in two parts (Emil, 2027-01-01): (a) text that differs
   from the approved text fails, whatever is wrong with it, with no false
   alarms. Today only titles, descriptions and headings are compared, so this
   is new for the rest. (b) A grammar checker for text nobody has approved yet
   (a first suite, a new section). It needs a tool chosen and measured first,
   as they report correct sentences too.
3. **A failing test you kept on purpose. Answered (Emil, 2027-01-01):** it
   still shows as Failed, with "you chose to keep this on <date>".
4. **Content that changes all the time. Answered (Emil, 2027-01-01):** you can
   mark a part of a page as "changes often". Mr Onion may propose it when a
   list keeps changing; only a person turns it on.

   | In a part marked "changes often" | Checked? |
   | --- | --- |
   | The list is there and isn't empty | Yes |
   | Each item has what it should: a name, a price, a picture, a working link | Yes |
   | Spelling, security and accessibility | Yes |
   | The exact words, prices and number of items | No |

   A wrong price there isn't noticed, as Mr Onion can't know which is right.
   Where that matters, the part is left unmarked. Elsewhere, changes are still
   grouped by kind ("12 product links changed").
5. **Button size. Answered (Emil, 2027-01-01):** a changed size is reported,
   in this phase, and a single pixel can matter: it can move the text or the
   layout. Two checks, on a desktop and a phone screen:
   - **Breaks a rule,** whatever was approved. WCAG 2.2 has two sizes: at least
     24 x 24 CSS pixels (2.5.8, level AA, with exceptions such as enough space
     around it, or a link inside a sentence), and at least 44 x 44 (2.5.5,
     level AAA). The accessibility scan checks 2.5.8 today.
   - **Different from approved.** Any change of 1 pixel or more is reported
     (Emil, 2027-01-01). No standard found gives a tolerance: WCAG sets smallest sizes, and
     the tools leave it to each team.

   **Why 1 pixel can work. Measured 2027-01-01:**

   | Nothing changed on the page | Difference |
   | --- | --- |
   | Mr Onion's own page, 39 controls, 4 fresh browsers, desktop and phone | 0 |
   | The same page, Windows against Linux | 0 |
   | A test button in the system's own font, Windows against Linux | about 2 to 3 px |
   | A test button in a font Linux doesn't have | about 3 px |

   So the noise comes from comparing two kinds of computer, not from the page.
   Playwright's guide says the same: "run tests in the same environment where
   the baseline screenshots were generated". So the approved sizes
   keep the system and browser they were measured on. On another one, sizes
   are "not compared", and the report says why (Emil, 2027-01-01).

   This was one real page and two test pages. **Before building,** it is
   measured again on real sites with web fonts, animation and adverts, and the
   standards are read again (Emil, 2027-01-01).

   **What blocks a build. Answered (Emil, 2027-01-01):** a change of more than
   20% blocks it; a smaller one is only reported. The 20% is our choice, not a
   standard.

   | Change in width or height | Result |
   | --- | --- |
   | More than 20% | Failed, and blocks the build until accepted |
   | From 1 pixel up to 20% | Reported as changed, waiting for you; doesn't block |
   | Any size that breaks a rule or the page (too small to click, overlapping, its text cut off) | Failed, and blocks, whatever the percentage |

   It is always measured against the **approved** size, never the last run's,
   so several small changes add up and can't creep past 20% (Emil, 2027-01-01).
6. **Who accepted what? Answered (Emil, 2027-01-01):** each decision keeps its
   date, the IP address if there is one, and a name in the note. User accounts
   come later (below).
   - **The IP address says little today:** the app only answers on the computer
     it runs on, so it would always be that computer's own (127.0.0.1).
     So there is a name box that remembers the last name typed, and the IP
     address is kept only when it isn't the computer's own (Emil, 2027-01-01).
   - In CI, the name can come from the pipeline (who started the run).
   - Names and IP addresses are personal information: kept in the suite's
     history, left out of exported reports.

## Emil's reasons, and the options not taken

Added from the conversation of 2027-01-01, where the sections above gave the
answer without its reason, or without what it replaced.

**Reasons**

- **Why tests may not change by themselves:** a suite has to be 100%
  repeatable. A lot can go wrong with a page on publish, and tests that always
  change would never catch it (Emil, 2027-01-01).
- **Why the list matters:** to someone updating their site it is valuable
  information. They run the same suite first and see what fails, then what
  needs to be added, changed and removed. It also shows at once that their
  changes were noticed, and that parts are gone (Emil, 2027-01-01).
- **The list comes with a run on any page,** not only a run of the whole site
  (Emil, 2027-01-01).
- **Phase 42's rule is reversed on purpose:** rewriting tests when a site
  publishes doesn't make sense (Emil, 2027-01-01).
- **The testing standards apply to how suites are written and used,** so flows
  like this one are checked against them (Emil, 2027-01-01).
- **Why spelling, grammar and brand names count as failures:** a misspelt
  brand name is a big issue for a company, and wrong syntax or grammar can
  cause problems too (Emil, 2027-01-01).
- **Why size counts:** a clickable area that goes from 50 px to 500 px, or to
  5 px, hurts the site's usability. One pixel can upset text alignment and
  typography, which is why a manual tester reports it (Emil, 2027-01-01).
- **Why new tests can fail a build before they are approved:** so that a
  security problem or a broken page in a new section doesn't go out (Emil,
  2027-01-01).

**Options not taken**

| Option | Why not |
| --- | --- |
| Name every test that Mr Onion's own update changed | It isn't a change on the site, so it isn't noted (Emil, 2027-01-01) |
| Update saved tests by themselves, and name them in the report | Tests may not change without a person's yes (Emil, 2027-01-01) |
| When something is gone, don't run its test, and ask, without counting it as failed | Replaced by running the same suite first, so the test fails (Emil, 2027-01-01) |
| Approve a site's first suite automatically | A mistake on the page that day would become the correct version (Emil, 2027-01-01) |
| A new test can never fail a build until it is approved | A real problem in a new section wouldn't stop a release (Emil, 2027-01-01) |
| Show spelling mistakes without blocking | They are failures (Emil, 2027-01-01) |
| Leave button size to a later phase | It is part of this one (Emil, 2027-01-01) |
| Report a size change only past 20% and 8 px | One pixel can matter, and nothing in the standards or the measurement called for a tolerance (Emil, 2027-01-01) |
| Block only on sizes that break a rule | 50 px to 500 px would have gone out. So more than 20% blocks (Emil, 2027-01-01) |
| Block on every size change | Under 20% is only reported (Emil, 2027-01-01) |
| Keep this inside TFP-338 | It is a phase of its own, before TFP-337 and the next release (Emil, 2027-01-01) |

## Related, for later

- **User accounts and access** (Emil, 2027-01-01): who may approve, and who
  only looks. To be added to the deferred-work register. It has to come before
  Mr Onion is opened to more than one computer.

## Left for the decision record

- **An update that changes how Mr Onion reads a page** (the hard part, above):
  the rule, and the tests that prove the site isn't blamed for it.
- **The grammar checker:** which one, measured on real pages for how often it
  flags a correct sentence. It may be a ticket of its own.
- **Sizes on real sites:** measured with web fonts, animation and adverts, and
  the standards read again, before that part is built.
- **Suites saved before this phase. Answered (Emil, 2027-01-01):** they are
  kept and marked "not approved yet", as nobody can know whether the user is
  happy with them until they approve. The user looks through each one once;
  from then on only a person changes it. Hand-edited tests stay as they are.
  Rejected: treating them as approved straight away, as a mistake already
  saved would become the approved version unseen. For the record to settle:
  their page data is from the last run, not from when each test was written,
  so the two can disagree.
- **What the plan review of TFP-338 found** (2027-01-01, on `51f0b63`; the
  main points checked in the code again). Each still matters here:
  - Many saved tests hold page content, not three. Changing one link's address
    altered 16 tests, and removing one element altered 2, with the page type
    the same.
  - The re-check after a run (`stale.ts`) rewrites the whole suite from saved
    page data and drops the counts, so a change there is never reported.
  - `profile.json`, the saved page data, is overwritten at every generation.
  - "Generate selected" reuses page data kept in the browser tab, which can be
    from before an upgrade.
  - The generator and inspection import 66 files, and `normalize.ts` isn't one
    of them, though it decides what reaches the tests.
  - File names in a saved suite's manifest aren't checked, so an edited one
    could make Mr Onion read or delete a file outside the suite. It needs
    write access to the data folder.
  - Promoted library entries are saved like the template's own tests, so they
    need their own line in the rule.
  - No way was found for untrusted code to reach the host.
- **Added by the planning session's first read (2027-01-01, on
  `ceae648`):**
  - **Changed wording. Answered (Emil, 2027-01-01):** it is reported and goes
    on the list as "changed, waiting for you", and doesn't stop a release.
    Misspelt, missing or empty text still does. This replaces "fails" in part
    (a) of question 2. Until it is accepted it is reported on every run,
    always against the approved words. Choosing to keep the old words says
    the new ones are wrong: the test then fails, and blocks, until they are
    back.
  - **How approvals travel between a computer and CI. Answered (Emil,
    2027-01-01):** the approved suite is kept as files in the website's own
    project. Accepting in the app updates the files, and a person commits
    them. CI reads them and never changes them. A site tested only from one
    computer needs none; its approvals stay in the data folder. Rejected:
    copying the data folder to CI by hand, as a forgotten copy checks against
    old approvals. For the record to settle:
    - how a CI run's list gets into the app to be accepted (the idea: open
      that run's report there);
    - the files hold the site's page text, so whoever sees the project sees
      it, and a public project makes it public. The app says so before it
      writes them;
    - files from a project are untrusted, as anyone who can open a pull
      request can change them: only page data is read from them as data, and
      a hand-edited or model-written test runs only in the sandbox. This
      needs the design check and an attack list (`QUALITY_GATES.md` §4).
  - **How much is one phase. Answered (Emil, 2027-01-01):** one phase, built
    in two parts, with a gate after each and one release at the end.
    - **Part 1, the approved suite:** the same suite always runs, and nothing
      is rewritten or dropped; the list; accept, keep and undo; the approved
      files for CI; and the wording rule for titles, descriptions and
      headings, which are compared today.
    - **Part 2, more to compare:** all other page text, button sizes, the
      site's list of names, "changes often" and the grammar checker.
    - Rejected: two phases with a release between them.
  - **Telling the people who use it (Emil, 2027-01-01).** These changes haven't
    been announced. One message covers everything since 0.7.0's, sent once the
    phase is ready for release, and asks for feedback. It says in plain words
    what changes for them: suites saved by an earlier version and how they become
    approved, tests no longer changing by themselves, what can newly stop a
    CI build, and the files in their project. The same goes in
    `CHANGELOG.md` under "check this first if you upgrade".

## What comes next

1. The planning session writes the decision record from this.
2. It draws the screens, in each state, for Emil to approve
   (`QUALITY_GATES.md` §4, Screens): the list of changes, approving a suite,
   the site's names, and "changes often".
3. Build in this order, so nothing is hidden along the way. Part 1: first the
   same suite always runs and nothing is rewritten; then the list; then
   accepting and undoing; then CI. Part 2 after Part 1's gate.

## Sources

- ISTQB Certified Tester Foundation Level syllabus v4.0.1:
  https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf
- The UK's use of the ISTQB syllabus from 2005, and BCS, formerly ISEB (the
  introduction to *Software Testing*, 4th edition, BCS):
  https://www.oreilly.com/library/view/software-testing-4th/9781780174921/07_intro.xhtml
- WCAG 2.2, Understanding 2.5.8 and 2.5.5 (W3C):
  https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html and
  https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html
- Playwright, visual comparisons: https://playwright.dev/docs/test-snapshots
- ISO/IEC/IEEE 29119-1:2022, contents page only:
  https://standards.iteh.ai/catalog/standards/iso/9ecff7b0-b812-4c9b-a9e0-81ce4428d7ab/iso-iec-ieee-29119-1-2022
- The code: `src/lib/site-suites/reuse.ts`, `src/lib/site-suites/stale.ts`.
