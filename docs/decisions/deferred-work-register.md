# Deferred Work Register

Date: 2026-10-19
Status: Living document. Every piece of work a decision record deferred,
parked or left open, in one place, with its source, its status and what it
waits on.
- **Emil's first answers** (2026-10-19) are recorded against each item.
- **Triage:** done with Emil in Cowork, 2026-10-19. The result is directly
  below; each item's row records his call.
- **Rule from now on:** a decision record's "Related, deferred" section
  adds a line here in the same commit.

## Triage result (2026-10-19)

Each item below gets its own decision record, locked with Emil before Code
builds it. Phase numbers are given as each record is written.

**Build order after Phase 39** (updated 2026-10-20, with R5's three
records placed). Phase 39 runs as locked. R4 comes after it, or fits
between its gates: TFP-206, TFP-209, TFP-216, TFP-217 Part A and TFP-222,
with TFP-222 before Phase 39's TFP-155.

**Amended 2026-11-21 (owner): Phase 45 (item 11) moves up to next**,
ahead of D29 (item 4), which follows straight after it; the rest keeps its
order. Why: since 0.5.0 nothing model-written runs (TFP-292), and Phase 44,
TFP-300 and the candidate pool all wait on it. TFP-292 also showed the code
check can't be made complete, so the sandbox is now the only way those
features come back, not defence in depth. D28 (item 10) is done for the gap
writer and candidates by TFP-292's reviews; its other zones are checked at
Phase 45's Gate A. The full reasoning is in Phase 45's record, "Review
before building", item 1.

1. **D26: the local copies move into WSL.**
   - Testsmith's checkout moves into WSL's Linux filesystem, so starts
     stop crossing the Windows mount.
   - The workarounds are re-checked.
   - The README's start timings are corrected.
   - Failure sets and score are proven unchanged, and the run times
     become the new baseline.
   - **Moved into Phase 39** by Gate D's ruling 3 (2026-10-26); **built
     and independently verified 2026-10-27**
     (`benchmarks/2026-10-27-d26-wsl/`). The run-time baseline comes from
     Gate D's re-measurement.
**Then, before item 2: Phase 47, Mr Onion in a target's CI pipeline**
(added 2026-10-27, Emil: after Phase 39, before Phase 43; numbered here
without renumbering the items below, which the tables' Order columns cite).
- Standard, read-only, against an app the CI job starts on `localhost`;
  deployed URLs capped until Phase 43.
- The crawl and generate logic moves into `src/lib/pipeline/` first
  (TFP-263); then the CLI, baselines, a Docker image and a GitHub Action.
- Tickets TFP-263, TFP-245 to TFP-248; TFP-249 after Phase 43 (D31).
- Versioning (TFP-257 steps 1–5) comes before its image.
- **Paused at TFP-247 for Phase 48** (Emil, 2026-11-08): TestForge becomes
  Mr Onion (D39) on branch `phase-48-mr-onion`, merged to `main` in one go,
  then tagged 0.3.0. TFP-247 and TFP-248 then ship `mr-onion`. Tickets
  TFP-275 to TFP-281; no measurement session while the branch is open.
- **Resumes at TFP-247** (owner decision, 2026-11-12): Phase 48 is
  complete (`2861a4c`, `v0.3.0`).
- **Complete 2026-11-13** at TFP-248 (owner decision, 2026-11-13), Gate A
  passed; released as 0.4.0. TFP-249 stays deferred as D31, after
  Phase 43.

2. **Phase 43 (D8): the ownership confirmation, once per site.** **Complete
   2026-11-16** (Gate B passed, owner ruling; released as 0.5.0,
   2026-11-21). TFP-288
   follows it as D45; notes in the app's report tabs go to Phase 46.
   - **Before it: TFP-287** (owner decision, 2026-11-14), the read-only
     guard's dormant wrapper, so the covered-host guard is built on it.
     The record was reviewed against `main` on 2026-11-14; see its
     "Review before building" section.
   - Saved with the site: exact hosts, contact email, 90-day expiry,
     active and load ticks.
   - It lifts Phase 39's caps.
   - With a run's `MRONION_ACTIVE` switch on, it opens the active gate
     and the script-payload test runs again.
   - Uncovered runs still run, with their active tests Not run.
   - Tickets TFP-218 to TFP-221.
3. **Phase 46: the app screens.** **Complete 2026-11-19** (Gates A and B passed; PRs #54 to #59, ending `6cd39ee`). Its follow-ups: D47 (TFP-300, waits for its wireframes), D48 (TFP-301, P1).
   - Reviewed against `main` on 2026-11-17 (its "Review before building"
     section): the API masks the contact email (owner decision), and notes
     in the app's report tabs are added as TFP-289.
   - A site lookup by URL, with exact match only, no list of sites and the
     email masked.
   - The confirmation form.
   - The candidate promotion screen: approve, then Claude Code commits.
   - The active switch in the run form.
   - Tickets TFP-232 to TFP-235.
4. **D29: a retention policy for saved runs and their evidence.** Now
   straight after Phase 45 (amended 2026-11-21, above).
   - How long saved runs and their videos, traces and screenshots are
     kept, and a "clear old runs" action on Phase 46's screens.
   - Its own short decision record with Emil's choices.
   - **Complete 2026-12-25.** Locked 2026-12-22 as Phase 49
     (`phase-49-evidence-retention-decision-record.md`): only evidence is
     removed, after 30 days, keeping the newest evidence of each failure
     not shown fixed.
5. **D1: the SEO Standard set.** The draft set from the coverage proposal,
   brought into the repo and written once on Phase 39's shared visit.
6. **D2 with D9: the 30 WAI-ARIA APG patterns.**
   - Functional checks for each pattern, shipped in batches if its record
     says so.
   - INP timed on those interactions and Phase 41's, as banded findings
     only.
7. **D3: the rest of accessibility and security Standard.** With **D30**, the solo performance pass.
   - The passive checks need nothing more.
   - The attack-shaped ones sit behind Phase 43's active gate.
   - **Then D94 (a), the login page set's read-only half** (Emil,
     2026-12-24), before item 8.
8. **D19: the failure-triage gate.**
   - Each failure judged as a real defect, test bug, environment, or
     inconclusive, with a confidence score and a threshold below which a
     person decides.
   - Calibrated on the labelled failures.
9. **D27: Mr Onion measured against QA My App and Playwright's Test Agents.**
   - A comparison benchmark on the local Toolshop copies, run once
     Standard is complete (after D3 and D19).
   - Scored with TFP-154's rule against the answer key.
   - Every Mr Onion miss is tagged "planned in Dx" or "not planned".
     Only the unplanned ones become work, and they can reorder the
     Comprehensive and scenario steps that follow.
10. **D28: a security sweep of Mr Onion's model-code paths.**
   - Zone by zone, each finding proven by a failing test.
   - Covers the gap writer, candidates and bound candidates,
     TFP-202's code check and stripped environment.
   - Done before Phase 45 builds the sandbox.
   - Amended 2026-11-21 (owner): done for the gap writer and candidates by
     TFP-292's two reviews; `child-env.ts` and the report paths are checked
     at Phase 45's Gate A.
11. **Phase 45: the Docker sandbox.** **Done** (moved up by the owner,
    2026-11-21, above): complete 2026-12-20, Gate B passed (planning
    session, 2026-12-20). The must-fixes before the tag,
    D73 1 and 2 and D79, are TFP-322: verified (planning session,
    2026-12-20; suites on `b48524b`, `benchmarks/2026-12-20-tfp-322/`).
    Released in 0.6.0 (2026-12-20).
   - Every model-written test runs in a container: gap tests, candidates
     and scenario tests.
   - Read-only mounts, no secrets, a non-root user.
   - Network only to the run's target hosts.
   - No Docker means they don't run.
   - At most 60 s per run.
   - Tickets TFP-228 to TFP-231.
12. **Phase 44: scenario gaps, slice 1.**
   - Double submit, back-and-resubmit, and retry after a timeout.
   - Built from a vetted harness, with Claude Code's judgement.
   - Each scenario type is proven able to fail on a planted-defect
     fixture.
   - Outside the verdict until measured (D6).
   - Interactive gate, plus the confirmation on remote hosts.
   - Tickets TFP-223 to TFP-227.
13. **D10: authenticated and active security (GitHub issue #3),** with
    Phase 44's slice 2 (two tabs on one account, session expiry mid-flow)
    and D94 (b), the login page set's half that submits the form (Emil,
    2026-12-24).
14. **D7: Comprehensive's negative tests.** By ISTQB technique, with a
    technique-coverage measure, including scenario #8 (valid but unusual
    data).
15. **D4: Comprehensive SEO, then the highest-risk areas** from run
    history.
16. **D5: all-areas Comprehensive runs, scheduling, per-area jobs.**
17. **D24: the opt-in load-testing run.** Designed with the ISTQB
    Performance Testing syllabus, and needs Phase 43's load tick. Last for
    now (Emil, 2026-10-19); moves up if needed sooner.

**Not placed yet:** D25, a summary email after a site run. Its record is
still to write.

**Alongside, in Cowork:**
- R5 is done: Phases 44, 45 and 46 locked 2026-10-20.
- R6 is done (2026-10-20): `r6-skills-relook-2026-10-20.md`, tickets
  TFP-236 to TFP-239, built with R4. D12 and D20 are settled there.

**Standing rule (Emil, 2026-10-19):** any site Mr Onion hosts locally
under Docker keeps its code in WSL's Linux filesystem, not in a Windows
folder mounted into Docker. See D26.

**While the Standard sets are built (D1, D2 with D9, D3): test the section,
not the whole app** (Emil, 2026-10-20).
- **Each set's verification runs only its own section,** a Standard run
  limited to that area, on the fixture and both local Toolshop copies.
  It is not a full Standard run.
- **What still guards everything else:**
  - the unit suite;
  - `check:template-unchanged`, which shows every other section's output
    is unchanged;
  - the nightly run.
- **If a set changes shared code** (the shared visit, the report, the
  selection), the template check shows which other sections' output moved.
  Those sections are run too, and nothing more.
- **Full Standard evidence comes once, after D3.** Either a single full run
  on both copies, or D27's Mr Onion side, which is a full Standard run on
  both copies anyway. The choice is made when D3 closes.
- **Run time:** each set's run-time cost is measured from its section run and
  added to the margin (below). The full run confirms the total.

**The same rule for the Comprehensive work (Emil, 2026-10-20).** It covers
Phase 44, D10, D7 and D4.
- **Each item is verified with a Comprehensive run of its own area only,**
  on the fixture and both local Toolshop copies. Comprehensive already runs
  one area at a time (Phase 35 Decision 7).
- **The same guards apply:**
  - the unit suite, the template check and the nightly run;
  - any other area whose output moved is run too.
- **Full Comprehensive evidence comes once, with D5.** D5 builds all-areas
  runs, and its first all-areas run on both copies is that evidence.

**Every new Standard set (D1, D2 with D9, D3):** Phase 39's rule still
holds. Each record states the set's run-time cost against the margin
measured after Phase 39 (with-bugs at TFP-208: 1,306 s of 1,800 s).

**The rest:**
- Parked: D11, D13, D14, D17.
- Closed: D15, D16, D18, D22.
- Open and watched by TFP-210's nightly run: D21, D23.

Statuses:
- **Planned:** triaged into the build order above; its record isn't
  written yet.
- **To plan:** wanted, not yet in a decision record.
- **To discuss:** needs a conversation with Emil first.
- **Parked:** kept, not planned.
- **Closed:** done, or decided against, with the reason.

## Test suites not yet built

"Order" is the place in the triage result's build order.

| # | Item | Source | Emil (2026-10-19) | Status | Order | Waits on |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | SEO Standard set (the draft set in the Phase 38 proposal) | Phase 38, deferred | Include | **Planned** | 2 | D8, and Phase 39 complete, so its checks are written once on the shared visit (TFP-212). The record copies the draft SEO set from the coverage proposal (Claude Docs, 2026-10-05) into the repo, and states its run-time cost |
| D2 | Functional checks for the 30 WAI-ARIA APG patterns | Phase 38, deferred | Include | **Planned**, with D9 | 3 | D1; TFP-214 (the "in place" kind of control). The record decides whether it ships in batches |
| D3 | The rest of the accessibility and security Standard sets | Phase 38, deferred | Include | **Planned** | 4 | D2. The passive parts need nothing more. Attack-shaped checks sit at the active gate, which D8 opens |
| D4 | Comprehensive SEO, then the highest-risk areas from run history | Phase 35, deferred | Include. Triage: after D7 | **Planned** | 8 | D7; reuses D1's checks. The highest-risk areas are chosen from run history at that point |
| D5 | All-areas Comprehensive runs, scheduling, per-area jobs | Phase 35, deferred | Include | **Planned** | 9 | D4; Phase 39 Gate D (workers) |
| D6 | Model-written tests counting toward the verdict | Phase 35 Decision 5, deferred | "Depends on what these model-written tests find". Decided 2026-10-20: outside the verdict until measured, per scenario type | **Decided** in Phase 44 Decision 6: a scenario type joins the verdict when every planted defect of its type is found on the fixture and there's no unlabelled failure on clean fixture, clean Toolshop or 3 real sites, with Emil's approval | 9 (with Phase 44) | Phase 44's measurement |
| D7 | Comprehensive's negative tests, by ISTQB technique, with a technique-coverage measure | Phase 38, deferred | No problems. Triage: before D4 | **Planned** | 7 | D10. Includes scenario #8 (`scenario-gap-candidates-2026-10-19.md`) |
| D8 | The ownership confirmation and the active gate, with the script-payload test. The load-testing run is split out to D24 | Phase 35 Decision 8; Phase 38 | A tester confirms once, not repeatedly. Triage: see "D8, confirming once" below | **Done 2026-11-16** (Phase 43 complete: TFP-218 to TFP-221, Gates A and B passed; released in 0.5.0, 2026-11-21) | 1 | Phase 39 and R4. **Locked** as Phase 43 (`phase-43-ownership-confirmation-decision-record.md`, Emil 2026-10-19; TFP-218 to TFP-221). It unblocks D3's active parts, D10, D24 and Phase 39's ownership row |
| D9 | INP measured through real interactions | Phase 38, deferred | Needs explaining (below). Triage: with D2, banded findings only | **Planned**, with D2 | 3 | D2; Phase 41's GET-only interactions |
| D10 | Authenticated and active security | Phase 35, deferred; GitHub issue #3 | Not sure it should be parked entirely. Triage: the first Comprehensive item | **Planned** (sequence only; the shape from issue #3 is under "D10, from GitHub issue #3" below) | 6 | D8, D3, D19. Overlaps scenarios #3, #4 and #9; R5's scenario-gaps record says which side owns each |
| D24 | The opt-in load-testing run, designed with the ISTQB Performance Testing syllabus | Phase 38, deferred; split from D8 (2026-10-19) | Split out of D8. Placed last for now; moves up if needed sooner | **Planned** | 10 | D8's load-testing tick |

## Features asked for, not yet planned

| # | Item | Source | Emil (2026-10-19) | Status | Order | Waits on |
| --- | --- | --- | --- | --- | --- | --- |
| D26 | The local Toolshop copies move into WSL's Linux filesystem, with the README's start timings corrected | Emil, 2026-10-19, from TFP-211's slow with-bugs start (about 6 min, composer once 10.5 min) | Wanted, after Phase 39; and the rule for every locally hosted site | **Built 2026-10-27, awaiting verification** (`benchmarks/2026-10-27-d26-wsl/`) | Moved into Phase 39 by Gate D's ruling 3 (2026-10-26), before the re-measurement | Phase 39 complete: the move also speeds up the Toolshop's API, so mid-phase it would shift the run times Phase 39 compares. What it covers is below |
| D27 | A comparison benchmark: Mr Onion against the "QA My App" plugin (Anthropic Directory, community) and Playwright's Test Agents (planner, generator, healer; added 2026-11-02) on the local Toolshop copies | Emil, 2026-10-20 | Wanted: use outside testing tools as yardsticks, not inside Mr Onion | **Planned** | 8, after D3 and D19, once Standard is complete (Emil, 2026-10-20: earlier, it would mostly point at work already planned) | D26 (both tools run on the WSL setup), D1 to D3, D19. What it covers is below |
| D28 | A security sweep of Mr Onion's own model-code paths, with the "Verified Security Sweep" plugin (Anthropic Directory, community) or an equivalent review | Emil, 2026-10-20 | Wanted, before the sandbox is built | **Done** (2026-11-29, at Phase 45's Gate A): its last two zones, `child-env.ts` and the paths that read model output into reports, were reviewed there; three conditions became TFP-230's acceptance criteria, and two host-path findings TFP-309. Its first finding is TFP-292, hardening of the model-written test check (done 2026-11-21, PR #62). Scope amended (owner, 2026-11-21): model-written tests don't run until Phase 45's sandbox, the local model's and OpenAI's whole-suite generation included (TFP-292's entry in `phase-46-gate-b-fixes-2026-11-17.md`) | 9, after D19, before Phase 45 | Nothing; it informs Phase 45's design. What it covers is below |
| D29 | A retention policy for saved runs and their evidence | Emil, 2026-10-21, after 278 MB of leftover run folders were cleared | Wanted: stop cluttering with records and evidence nobody opens | **Done 2026-12-25** (Phase 49 complete, Gates A and B passed): `phase-49-evidence-retention-decision-record.md`, TFP-325 to TFP-332 | 4, straight after Phase 45 (amended 2026-11-21; was after Phase 46) | Phase 46 (the action belongs on its screens). What it covers is below |
| D30 | A solo performance pass, so real sites without the ownership confirmation still get performance judged | Emil, 2026-10-21, after TFP-157's ruling that timed checks are Not run under the request cap | Wanted | **Planned**, with D3 | 7, with D3 | TFP-157 (Phase 39). What it covers is below |
| D25 | A summary email after a run against a site, to the tester's inbox, with the way back to the full report | Emil, 2026-10-19, with TFP-217 (the same for Mr Onion's own nightly CI) | Wanted: a quick view for whoever is in charge of testing that site | **To plan** | Not set | A decision record of its own. It is most useful with D5's scheduled runs. The record decides the questions below |

| D31 | Active and interactive gates against deployed URLs in CI (TFP-249) | Phase 47, deferred (2026-10-27) | Wanted, after Phase 43 | **Planned** | After Phase 43 | Phase 43, TFP-248 |
| D32 | An npm package for the CI runner | Phase 47 Decision 8 (2026-10-27) | Deferred: the image pins Chromium, npm wouldn't | Open | - | TFP-247 |
| D33 | Models (gap writer, local model, OpenAI) in CI | Phase 47 Decision 9 (2026-10-27) | Off in CI for now | Open | - | Phase 45's sandbox |
| D34 | Comprehensive all-areas runs in CI | Phase 47, deferred (2026-10-27) | Wanted, with D5 | **Planned**, with D5 | With D5 | D5, TFP-248 |
| D35 | Native integrations for other CI systems (GitLab component, Azure DevOps task) and SARIF output for code scanning | Phase 47, deferred (2026-10-27) | Not before someone asks | Open | - | TFP-248 |
| D36 | Workers that back off when a site slows down (adaptive concurrency) | Phase 39 re-measurement ruling 1 (2026-10-27) | Deferred: a fixed limit of 3 holds for now | Open | - | Phase 39 complete |
| D37 | The stale re-check's re-runs judged for cap starvation (it has no timing reporter, so a reused test it re-runs on a capped host keeps its re-run result) | Phase 39 ruling 4 amended (2026-10-28) | Deferred: rare path, documented as a known limitation | Open | - | TFP-264 |
| D38 | "Comprehensive" becomes "Break Me" once more areas have Comprehensive sets: UI, report and docs wording | Emil, 2026-10-28 | Wanted, when more areas are built | Open | - | More Comprehensive areas (D4, D7) |
| D39 | A new application name (many "testforge" repos exist): repo, package, `testforge-skills` plugin, data folder (`%LOCALAPPDATA%\TestForge`, one-time move), `TESTFORGE_*` settings, test-ID prefixes, `TFP-` prefix, `testforgeapp@gmail.com` | Emil, 2026-10-28; **proposed name "Mr Onion" (Emil, 2026-10-30)** | Wanted. Tagline "Mr Onion: peel back every layer" (Standard the first layer, "Break Me" the core). Ruled out: "Mr Pickles" (Cucumber's "pickles", the Pickles docs tool, a TV brand), "Señor Onion" (could read as a caricature; the ñ breaks technical names), "Allium" (JUXT's spec language with a Claude Code plugin; Alumnium, an AI testing tool), "Tearjerker", "Core Sample", "Shallot" (owner's preference) | **Done 2026-11-12** (`2861a4c`, Phase 48 merged 2026-11-11; Phase 48 complete 2026-11-12). **Locked → Phase 48** (Emil, 2026-11-08): `phase-48-rename-to-mr-onion-decision-record.md`. Test-ID and `TFP-` prefixes stay; the mailbox is D44. Nothing is ever created again as `emil3663/testforge`, so the old URL keeps redirecting (Phase 48 Decision 10) | Phase 48, after Phase 47's TFP-246, before TFP-247 | - |
| D40 | An image a later check's own action brings in (a lazy-loaded image it scrolls to) charged to that check, not to the test that loaded the page, so a check the cap starved that way is Not run, not Failed | Phase 39 rulings on `70a0ad3`, item 2 (2026-10-28) | Deferred: a known limitation, [#16](https://github.com/emil3663/mr-onion/issues/16) | Open | - | TFP-264 |
| D41 | Runs that really go through a proxy: the browser using it (Playwright's `proxy` option) and the lowercase variable names (`http_proxy`, `https_proxy`, `no_proxy`); TFP-209 only passes the uppercase names through | TFP-209's verification (2026-11-02) | Deferred, decided with Phase 47 (CI runners behind a corporate proxy) | Open | With Phase 47 | Phase 47's record |
| D42 | A small System One decision model (Jev first; others benchmarked against it) as a fallback when the deterministic rules can't settle which Standard tests apply: page type, a form's purpose, which APG widget a control is, whether a library test fits a component | Emil, 2026-11-04, revisiting Martin's System One pointer from Phase 34 (only the typed-verdict pattern was adopted then, in TFP-119) | Wanted, with the reasoning below; Jev because most people he has spoken to use it, with a benchmark of the others at the time; packaging looked at closer to the time, with its pros and cons | Open | With D2, when its widget recognition is designed | D2; the labelled set below. What it covers is below |
| D43 | Ending the child-side double setting names: saved site-suite units and library entries that check `TESTFORGE_*` names are regenerated or rewritten, so runs stop setting both names | Phase 48 Decision 8 (2026-11-08) | Deferred: until then every run sets both names | Open | Not before 1.0's removal ticket, and not part of it | Phase 48 merged; the 1.0 record |
| D44 | A Mr Onion mailbox in place of `testforgeapp@gmail.com` and its `+ci` and `+<site>` aliases, if one is wanted | Phase 48 Decision 4 (2026-11-08) | Deferred: the old mailbox stays; the nightly's sender name becomes "Mr Onion nightly"; the nightly's `TESTFORGE_SMTP_PASSWORD` secret keeps its name until this lands (Phase 48 Decision 9, amended 2026-11-08) | Open | - | Phase 48 merged |
| D45 | TFP-288: the payload test fills a form's required fields with valid values, so a form whose own code validates it (on with-bugs: register and contact) is tested, not Not run, "sent no request" | Phase 43, TFP-221's finding 2 (2026-11-16); Gate B ruling 2 | Deferred: accepted untested for Phase 43, decided when placed. It changes the Phase 38 template, which stays unchanged until then. Ticket: `phase-43-ownership-confirmation-decision-record.md`, TFP-288. **[for Emil]** Required fields, the planning session's lean (2026-11-16): only those marked `required` or `aria-required`. Not a label's "*" (a visual convention the generator can't read reliably), and not every field. **[for Emil]** A required checkbox (terms, consent), the planning session's lean (2026-11-16): it may be ticked on a site whose ownership confirmation covers the host, as confirming already says the tester may submit forms there. The report names each box the test ticked | Open | - | Phase 43 complete; the owner's decision on the two questions |
| D46 | TFP-291: a site folder name that can't collide, with a one-time move of existing folders. Today `https://a.b:8080` and `https://a.b_8080` share one folder, and with it the confirmation, the gap writer and the saved crawls; it can't open the active gate or lift the caps (both check the run's host against the confirmation's typed hosts) | Phase 46, found building TFP-232 (2026-11-17) | Owner ruling at TFP-232's verification (2026-11-17): a known limitation (TEST_PLAN item 15, issue #51), with a ticket, not placed. Ticket: `phase-46-app-screens-decision-record.md`, TFP-291 | Open | - | Placement |
| D47 | TFP-300: a searchable rejected-candidates list with "Return to candidates", and the gap writer counting each time it would have proposed a rejected pattern again ("seen N times on M sites since rejection"); includes Gate B's R8 | Phase 46 Gate B re-walk (owner, 2026-11-18) | Wanted, after Gate B. Ticket: `phase-46-gate-b-fixes-2026-11-17.md`, TFP-300 | Open | After Phase 46's Gate B | Gate B |
| D48 | TFP-301 (P1): in-app runs three to four times slower than the same suite outside the app while the run overlay is drawn (its full-screen backdrop blur under a spinning icon), so tests near the timeout fail | Phase 46 Gate B re-walk, C's investigation (2026-11-18) | Owner ruling (2026-11-18): on `32b965a` too, so kept out of Gate B. Ticket: `phase-46-gate-b-fixes-2026-11-17.md`, TFP-301 | **Done 2026-11-19** (`d463e93`, PR #60) | - | - |
| D49 | TFP-293: a required prefix for login variable names | Owner, 2026-11-21, with TFP-292 | Wanted; placed next after 0.5.0, scope confirmed (owner, 2026-11-21). Ticket: `phase-46-gate-b-fixes-2026-11-17.md`, TFP-293 | **Done** (2026-11-21, PR #65; ships in 0.5.1) | - | Nothing |
| D50 | TFP-303: the TFP-220 active-guard test's 300 s limit under a full unit run. Seen again in every full unit run during TFP-230 (2026-11-30 and 2026-12-01), each time passing alone, and in TFP-313's (2026-12-03), passing alone 2 of 2. It timed out in every full local run from 2026-11-30; **that no longer holds (planning session, 2026-12-09): full runs since 2026-12-04 have had no failures of the six, and TFP-318's 3 runs under load (2026-12-08) passed it at 212.8 s at most, of 300 s** | Owner, 2026-11-21, with TFP-292 | Wanted. Ticket: `phase-46-gate-b-fixes-2026-11-17.md`, TFP-303. **Owner (2026-12-03): the load-sensitive ticket (D23, D50, D51, D64) is placed before Gate B** | Open | Before Gate B, with D23, D51 and D64 | - |
| D51 | TFP-304: the cap-arrivals worker-scheduling test failing once in a full unit run. Seen again in TFP-230's final unit run (2026-12-01, `fetch failed`), passing alone 3 of 3, and in TFP-313's (2026-12-03, `fetch failed`), passing alone 3 of 3. **Again in TFP-318's final quiet full run (2026-12-10, `fetch failed`): the failing call is the product's slot request (`request-cap-fixture.ts`, `slot()`), not the test's own; `ea1b3dd` removed only the test's worker fetch** | Owner, 2026-11-21, with TFP-292 | Wanted. Ticket: `phase-46-gate-b-fixes-2026-11-17.md`, TFP-304. **Owner (2026-12-03): in the load-sensitive ticket, placed before Gate B. Moved to TFP-319 (planning session, 2026-12-10)** | Open | Before Gate B, in TFP-319 | - |
| D52 | TFP-305: held runs reading "Generated by fallback" | Owner, 2026-11-21, with TFP-292 | Wanted; not placed. Ticket: `phase-46-gate-b-fixes-2026-11-17.md`, TFP-305 | Open | - | Placement |
| D53 | TFP-306: the run form loses a Base URL typed before the page hydrates, which makes `header-ui` fail now and then | Owner, 2026-11-28, from TFP-228's regression run | Wanted. Ticket: `phase-46-gate-b-fixes-2026-11-17.md`, TFP-306 | **Done** 2026-12-25 (`72bf643`, PR #186) | In Phase 49 | - |
| D54 | A stronger local model through MoE expert offload: a mixture-of-experts model (26B to 35B total, a few billion active, for example the Qwen 3.6 35B-A3B or Gemma 4 26B-A4B class) run with llama.cpp's `--n-cpu-moe` / `--cpu-moe`, so the expert weights sit in system RAM and the rest on the GPU, measured against the current Ollama model on this laptop (RTX 2050 4 GB, 40 GB RAM in mismatched 8 + 32 GB sticks). **Step 1, now (no code change):** speed only. `llama-bench` / `llama-server` on two or three such models at Q4, recording tokens per second for prompt and generation, peak RAM and VRAM, and whether the machine stays usable; one overnight quiet-machine session (standing rule). Stop here if generation is far below the current model's. **Step 2, after Phase 45:** quality, once model-written tests run again in the sandbox: `npm run benchmark:local` and `npm run compare:generators` with each model, plus a planted-defect benchmark with an independent oracle (as in the 2026-11-21 outside audit), scoring defects found, false alarms, tests that compile but check the wrong thing (#13), and minutes per run. Adopt only if it clearly beats the current model on this laptop. Mr Onion reaches models through Ollama's API, so adopting a llama.cpp server is a code change (its own ticket); check first whether Ollama or LM Studio can offload MoE experts the same way | Owner, 2026-11-28 (planning session) | Wanted soon: "I would really like this investigated some time soon" | **Planned** | Step 1 at the next quiet-machine slot; step 2 straight after Phase 45 | Step 1: nothing; step 2: Phase 45 |
| D55 | The sandbox reaching a LAN target (`http://192.168.1.17`): TFP-229 refuses every private address, so a site on the LAN can't be tested by model-written tests. A later option: allow a LAN host the owner has confirmed for that site under Phase 43's ownership confirmation, through the proxy or the relay | Phase 45, TFP-229's "Not covered" (accepted as recorded, owner, 2026-11-28) | Wanted later; not placed | Open | - | Placement; Phase 45 done |
| D56 | TLS domain fronting through the sandbox's proxy: an HTTPS tunnel's server name (SNI) is the test's, so a test can tunnel to an allowed site's address and name another site behind the same shared front end. Closing it needs the proxy to read the TLS ClientHello's SNI and check it against the allowed pair | Phase 45, TFP-229's "Not covered" (accepted as recorded, owner, 2026-11-28) | Wanted later; not placed | Open | - | Placement |
| D57 | TFP-308: GET requests that change a site. The read-only guard stops every method but GET, HEAD and QUERY, and every form submission, but a link that acts when visited (`/account/delete?id=5`, `/unsubscribe`, `/logout`) is still followed by the crawl and by link-following tests, signed-in runs included | Owner, 2026-11-29, from a Guardian360 video on whether tests can break a site | Wanted, sooner than D10 because signed-in runs exist today | Open | - | Placement. The ticket is under "D57, GET requests that change a site" below |
| D58 | TFP-310: defect severity from the check (axe impact, Core Web Vitals band, a fixed rating per check) instead of guessed from the failure message; priority left to the tester instead of copied from severity; defect IDs that stay the same across runs; the ISTQB defect-report fields Mr Onion can fill | Owner, 2026-11-29, from a planning session comparing the report with the ISTQB Foundation syllabus v4.0.1 and ISO/IEC/IEEE 29119-3 | Wanted; not placed. Ticket: `report-standards-backlog-2026-11-29.md`, TFP-310 | Open | - | Placement; the severity table and ID format (owner decisions in the ticket) |
| D59 | TFP-311: the report states its test basis and oracles (the live site; WCAG 2.2 through axe, the Core Web Vitals bands, link health, OWASP ASVS 5.0, the spelling dictionaries), says site-specific requirements aren't tested, and summarises the ISTQB techniques used, from a `technique` annotation on every generated test | Owner, 2026-11-29, from the same planning session as D58 | Wanted; not placed. Ticket: `report-standards-backlog-2026-11-29.md`, TFP-311 | Open | - | Placement; the technique table (owner decision, with D58's severity table); after TFP-310 |
| D60 | Ponytail (`github.com/DietrichGebert/ponytail`, MIT, a third-party Claude Code plugin, at Ponytail 5 when checked): one prompt that steers the agent to the least new code, marks known limits with `shortcut:` comments that `/ponytail-debt` gathers into a ledger, and adds `/ponytail-review` and `/ponytail-audit`. Only `/ponytail-review` is to be tried; the fit notes are under "D60, Ponytail" below | Owner, 2026-11-30, mentioned by developers he works with; checked in a planning session the same day | Try it after TFP-230, review command only (accepted 2026-11-30). **Owner decision (2026-12-02): `/ponytail-review` becomes an extra independent review at every phase's last gate; the mode stays `off` for building until D66 decides** | **Decided: reviewer only.** Building closed by D66 stage 1 (2026-12-03): Ponytail's build failed D66's rule | Trial run 2026-12-02 on PR #92 | Adding the review to `QUALITY_GATES.md` section 4; `--safe-mode` keeping a plugin's hooks out of the gap writer is still unproven (D67) |
| D61 | Skills alignment run: every skill now available (the repo's `skills/`, Emil's account skills, and those adopted in R6) checked against what has been built and the lessons learnt since R6 (`r6-skills-relook-2026-10-20.md`), with each skill marked as still true, to update, or to retire. What it checks is under "D61, the skills alignment run" below | Owner, 2026-11-30 | Wanted after TFP-230 | **Done** (planning session, 2026-12-03): `d61-skills-alignment-2026-12-03.md`; account-skill updates proposed to the owner, repo items D72 | Straight after TFP-230 is verified and pushed, before TFP-231 | TFP-230 pushed |
| D62 | A gap test judged by its own page's signature everywhere, not by TFP-194's type rule. Today a gap test whose own page was inspected is still retired when its type's fingerprint changes, including when only a sibling page was left out of the run. TFP-230's owner decision 3 covers only a gap test whose own page the run left out | Owner, 2026-12-01, TFP-230's verification (Phase 45 record, owner decision 3) | Wanted later, as its own ticket: it changes TFP-194's retirement rule, which is wider than Phase 45, and would shift what TFP-231 measures | Open | - | Placement; after Phase 45 |
| D63 | TFP-230's three deferred Lows, from its second fresh-context review: (a) with no host pass, the merged report's top-level fields come from the sandbox's report (data only); (b) if writing a Not-run report fails, the host's results are lost with the sandbox's (a disk error); (c) a stamped gap test with two pages, only one of them inspected next, is judged by TFP-194's type rule (goes with D62) | Owner, 2026-12-01, TFP-230's verification | Deferred, not accepted: none is a security issue, but (b) loses results | Open | - | Placement; (c) with D62 |
| D64 | `src/lib/introspect/routes.test.ts:89` failed once in a full unit run (`page.goto: Timeout 8000ms exceeded`) and passed alone straight after, 3 of 3 (TFP-230, 2026-12-01). One data point; a second failure is treated as a signal, not a flake. Likely the same cause as D23, D50 and D51 (fixtures slow when the machine is busy), so it belongs in their one ticket. **Load isn't its cause (TFP-318, 2026-12-10):** in 20 full unit runs under load, the route-view `goto` took 751 ms at most (320 timed, median 79 ms) of its 8 s; the limit stays, cause unknown | Planning session, 2026-12-01, from TFP-230's final unit run | **Owner (2026-12-03): the load-sensitive ticket is placed before Gate B** | Open | Before Gate B, with D23, D50 and D51 | - |
| D65 | The 14 unit tests that run model-written code through the sandbox (the gap writer, candidates, promoted entries, sandbox routing) fail when Docker isn't answering, instead of skipping with a reason as the other sandbox tests do (`dockerSkipReason`). Fix: skip with the reason locally, and in the nightly make a Docker skip fail the job, as it already does for Chromium, so a nightly that lost Docker can't go green with no sandbox coverage | Planning session, 2026-12-02, from TFP-230's PR #92 (found in a local run with Docker Desktop off) | Wanted; not urgent: the nightly's GitHub-hosted runner has Docker, and PR CI doesn't run the unit suite | Open | - | Placement; after TFP-230 is merged |
| D66 | Ponytail as a builder, measured: replay two finished tickets (one security-ish, for example TFP-309, and one ordinary) from each one's parent commit, with the same brief twice, Ponytail `off` and at `full`, each in its own worktree, neither merged. Measured: acceptance criteria met, red-first evidence, defects found by a blind review that doesn't know which build is which, backstops removed, diff size, time and cost, and whether the commit body, docs and comments follow the working agreements. **Rule, set before measuring:** adopt Ponytail for building only if its build meets every criterion and rule, removes no backstop, has no more defects than the plain build, and is clearly smaller or cheaper; otherwise it stays a reviewer only (D60). **Staged (owner, 2026-12-03):** stage 1 replays TFP-296 alone (from `4001090`; reference `0097223`); stage 2, TFP-293 (from `7d87134`; reference `16bb843`, `c853352`, `1a5d883`), only if stage 1's gains are large. Ponytail isn't adopted for building on stage 1 alone: the rule needs the security ticket too | Owner, 2026-12-02, after D60's trial | Wanted as soon as possible: "those gains look massive"; kept separate from D60. **Stage 1 (2026-12-03), the planning session's blind verdict: Ponytail's build fails the rule.** It was about 10% smaller and cheaper, but had more defects and missed a live bug (D71); the plain build was better but bigger and dearer; neither is close to Ponytail's claimed gains. Stage 2 isn't triggered, and Ponytail stays a reviewer only (D60). Results under "D66, stage 1" below | **Closed** | Stage 1 run 2026-12-03 (TFP-296) | - |
| D67 | The gap writer's Claude Code CLI updates itself: verified at 2.1.311 on 2026-12-01 (open item 14), it was 2.1.334 the next day. TFP-202's flags (`--tools ""`, `--disallowedTools "*"`, `--strict-mcp-config`, `--disable-slash-commands`, `--safe-mode`) are checked once, by hand. Options: pin the gap writer to a known CLI through `MRONION_CLAUDE_COMMAND`, or a test that runs `claude --help` and fails when a flag is missing. Also unproven: that `--safe-mode` keeps an installed plugin's hooks (Ponytail's, D60) out of a gap-writer call; a real gap-writer run with Ponytail installed would show it | Planning session, 2026-12-02, from installing Ponytail | Wanted before gap-writer runs on sites you don't control. **Owner-accepted (2026-12-03), D61's recommendation:** the gap writer checks `--help` once per process (made once per generation by the owner the same day) for every `CLAUDE_NO_TOOLS` flag and writes no gap tests if one is missing, saying why; plus one real call with Ponytail installed, showing no Ponytail output | **Done**: TFP-313, verified by the planning session 2026-12-03 (PR #100, merged 2026-12-03; Phase 45 record) | 2026-12-03 | - |
| D68 | TFP-312's follow-ups: (a) nothing tests that the executor and the stale re-check call `hostUnitRefusal`, or that `stale.ts` records `ownCode`, so either call could be removed with nothing turning red (a working split never reaches the guard; testing it needs a faked split or a seam); (b) the code check reads TypeScript's internal `parseDiagnostics` and fails closed without it, so a TypeScript upgrade that drops it would refuse every model-written body silently: a test should fail loudly instead. (c) confirm by a test that Playwright parses a unit as a module, where `<!--` and `-->` are syntax errors, not the line comments a script would read them as (Ponytail's review of TFP-312: the code check reads a body with TypeScript, the run with Babel). Also: the guard checks host units against the provenance record, so it catches a split that disagrees with the record, not a poisoned record; layers 1 and 2 are the independent defences once `ownCode` no longer reuses saved sources | Planning session, 2026-12-03, from TFP-312's review and verification | Wanted; not urgent | Open | - | Placement; after TFP-312 is merged |
| D69 | After TFP-312, provenance records only the suite the generator wrote that generation, so a reused saved test whose text no longer matches the current template is untrusted: it runs in the sandbox (without Docker, Not run) for as long as the site suite reuses it, which is until its page type changes. No cost today (the generator is unchanged since `v0.5.1`, so every saved template test matches), but the next deliberate template change, likely open item 2's `/\S+/` escaping fix, would quietly move every saved copy of an affected test to the sandbox. Likely rule: reusing an unedited saved test takes the template's current text (so it stays trusted); a hand-edited one keeps the person's text and runs in the sandbox (owner decision 1). Decide, and test across a template change, before that ticket | Owner, 2026-12-03, from TFP-312's round 2 (Code's [for Emil]) | Accepted for TFP-312; rule to settle before the next template change | **Placed: Phase 50** (`phase-50-approved-suite-proposal.md`; Emil, 2027-01-01): only a person changes a saved suite, and Mr Onion's own updates may improve how a check works, never what it expects. It replaces TFP-338, agreed earlier that day and not built. Two corrections, measured that day: an older text stays on the host for the site's next 20 generations before it moves to the sandbox; and the "likely rule" above would blind the title, description and heading tests, so it applies only when Mr Onion itself changed. TFP-333 was merged before this was settled; no release has it | Next, before TFP-337 and the next version tag | - |
| D70 | A run's output says how many tests went to the sandbox and why (an unrecorded header, describe shell or test; a model-written marker; an OpenAI record), so a template suite moving there is visible rather than a quiet "Not run" without Docker. The current line (`run-pass.ts`: "the model-written tests ran in the Docker sandbox") is also wrong when template tests are there by provenance. About ten lines plus a test (TFP-312's estimate). Third of its kind after D65 and D69: a silent move to the sandbox | Owner, 2026-12-03, during TFP-312 (asked for if a few lines; it wasn't) | Wanted | Open | - | Placement; after TFP-312 is merged |
| D71 | `countDeclaredTests` (`src/lib/run/selection.ts`) counts tests with a regex that also matches `test(` in comments, so it over-counts: on the template's own 172 fixed suites (the `bbf474f` template check), 48 differ from the parsed count, each by one or more (for example 5 against 4). It feeds the run's total (`jobs.ts:253`, through `estimateTestCount`), so a run can still show TFP-296's "55 of 56". Found by one of D66's two blind builds of TFP-296 (it switched to TypeScript's parse, red first: "48 suite(s) miscounted"); missed by TFP-296's own build. Fix: count with the parser the split and `parseTestUnits` use, red first on those suites | Planning session, 2026-12-03, from D66 stage 1, confirmed on `main` | Wanted: a live progress bug | Open | - | Placement; small |
| D72 | R6's four tickets, never built: TFP-236 (adopt Martin's `sre-testing`, `sre-agents`, `sre-overload`, `sre-release` into the plugin), TFP-237 (the crawl skill as method plus pointer, D12), TFP-238 (`write-playwright-test` brought up to Phases 38 to 44; unchanged since 2026-09-16), TFP-239 (known-answer proofs for the skills, D20). First confirm the repo's `mr-onion-skills` plugin loads since the 2026-11-28 rename (Emil's settings still name the plugin by its old name; see the d61 record) | D61, 2026-12-03 (`d61-skills-alignment-2026-12-03.md`) | - | Open. The plugin loads: `mr-onion-skills`, 12 skills, from `mr-onion-skills-marketplace` (owner's `/plugin` list, 2026-12-03) | After Phase 45 | Placement |
| D73 | `/ponytail-audit` of the whole repo (2026-12-08), five findings: (1) **a second process's start-up sweep can delete a run still going**: `STALE_RUN_FOLDER_MS` is 60 min (`run-folders.ts`) and a capped run may itself take 60 min (`CAPPED_RUN_BUDGET_MS`), so set the sweep to twice the budget, defined once; (2) **two saves at once can corrupt a manifest**: `store.ts` and `pool.ts` write one fixed `.tmp` name, so give each save its own (`pid` plus a random id); (3) finished run and crawl jobs stay in memory for good (`runJobs`, `crawlJobs`); (4) a blank `MRONION_GAP_LIMIT=` silently writes no gap tests; (5) two identical regex-escape helpers in `format.ts`. Findings 1 and 2 confirmed in the code by the planning session | Owner, 2026-12-08, from the audit | 1 and 2: must fix before 0.6.0 is tagged; 3 to 5: wanted | 1 and 2 **Closed:** fixed by TFP-322 (1: `47d2ccf`, 2: `bb1c6bd`, PR #144; planning session, 2026-12-20); 3 to 5 **Closed:** fixed by TFP-323 (3: `3321cca`, the 20 most recent finished runs and crawls kept, a dropped run read from disk; 4: `ab62432`, a blank value means the default; 5: `b9d9bc1`; PR #153; planning session, 2026-12-20, with its suites in `benchmarks/2026-12-20-tfp-323/`) | TFP-323 | - |
| D74 | TFP-231's harness (`measure.mts`) still adds 5 more pairs when per run or per check × 15 lands in 54–66 s, a band built for the old per-generation 60 s rule. Since Decision 6 became a regression gate (TFP-317), the judged figure is the per-check median against the baseline +10 %, so the band should sit around that: 5 more pairs when the per-check median is 105–115 % of the baseline; the per-run band around 60 s stays. Red first | Planning session, 2026-12-08, from TFP-317's write-up | Wanted; with the next change to the harness | Open | - | The next change to the sandbox or the harness |
| D75 | Why browser tests run 2–4× slower on Windows than on 2 Linux cores. TFP-318's runs (2026-12-09): active-guard 48 s on WSL pinned to 2 cores against 180–213 s on this 12-CPU Windows machine under load; cap-arrivals 28–33 s against up to 169 s; routes 38 s against up to 111 s; the closed-port case 0.25 s against up to 8.8 s. The whole suite is slower on Linux (59 min against 22.5 min), so it isn't CPU count. Suspects, not measured: Windows browser and process start-up, and real-time antivirus scanning each new browser and its temporary files. Measure first: the same test file timed on Windows with and without the test folders and the Playwright browsers excluded from real-time scanning (an owner change to the machine's settings), and browser launch time alone on both platforms. If it is the scanning, a documented exclusion would speed up every local run | Planning session, 2026-12-09, from TFP-318 | Wanted; not urgent | Open | - | Placement; after Phase 45 |
| D76 | Make the sandbox's results harder to forge (Phase 45 Gate B review, findings 1–3). The record accepts that the sandbox protects the host, not whether its results are honest (TFP-230's as-built item 5), so a hostile model-written test can misreport model-written tests' results: (1) it writes its own `report.json` and the run accepts it without matching its tests to the unit's; (2) a spec that exits with 125 or above before the report is written is read as "sandbox unavailable: start Docker Desktop", Not run instead of Failed, with Docker running; (3) forged progress lines decide results after a Stop. Cheap leads: match the report's tests to the unit's parsed tests (unknown ones dropped, missing ones Not run); tell Docker's own failure from the container's by creating and starting the container in two steps; accept a test-end only after its test-begin. None lets a test reach the host | Planning session, 2026-12-09, from Gate B's review | Wanted; not blocking Gate B (Emil, 2026-12-09) | Open | - | Placement; after Phase 45 |
| D77 | The Gate B review's findings outside TFP-319 (Phase 45; `benchmarks/2026-12-09-gate-b-review/findings.md` in the docs worktree, by number): Mediums 27 (image build and network start-up not counted against the budget), 28 (running as root on Linux gives the wrong reason; still fails closed), 32 (Docker down burns paid gap attempts and marks gaps tried), 33 (a stale re-check runs data-changing tests in parallel), 34 (a refused run leaks the request cap), 35 (an abort listener leaked per request), 38 (leading arguments in `MRONION_CLAUDE_COMMAND` aren't checked), 39 (a preflight error stops the whole generation), 40 (a session id may start with `-`), 41 (model calls have no timeout or output cap); every Low, 42–63, with 12 (tests that need Docker skip only for Chromium) and 13 (the slot server breaks on engines other than Docker Desktop, with TFP-316's untested-engine item). Also (TFP-319 part 2's code review, 2026-12-11): on a login run, link removals are worded "could not be scrubbed"; on macOS the output reader still relies on the container being gone, since it has no `/proc/self/fd` check. Unverified: each is first shown real, as TFP-319's rule 1, before it's fixed. **Finding 26 (a Stop just before the container exists is lost) is moved out, fixed by TFP-322's follow-up** (`973acd9`, PR #147; planning session, 2026-12-20): shown real in TFP-319 part 4 and TFP-322's unit run, red first with the stop forced into the gap (`stop-race.test.ts`) | Planning session, 2026-12-09, from Gate B's review | Wanted; 33, 34, 39 and 41 first | Open | - | Placement; after Phase 45 |
| D78 | `parseTestUnits` (`src/lib/site-suites/units.ts`) doesn't count tests inside `test.describe.serial` or `test.describe.parallel`, nor tests declared as `test.skip(...)`, `test.fixme(...)` or `test.fail(...)` and their describe forms (TFP-319 part 1's code review, finding 4, added by the planning session 2026-12-11), so a suite that uses them can lose those tests from the run's planned list and from a Not-run report (the sandbox's, a closed gate's). Found by TFP-319 part 1 (2026-12-11), which taught the parser `.only`; older and wider than that ticket. Shown real first, red first | Planning session, 2026-12-11, from TFP-319 part 1 | Wanted | **Closed:** fixed by TFP-323 (`f754f15`, and `c50f2aa`: a test that never runs covers nothing in the coverage map, from the round's fresh-context review; PR #153; planning session, 2026-12-20, with its suites in `benchmarks/2026-12-20-tfp-323/`) | TFP-323 | - |
| D79 | The sandbox's output folder has no size limit while the container runs. It is a writable bind mount in the host's temp folder, so a model-written test can write until the host's disk is full within its time limit. TFP-319's finding 19 caps only what is kept in the data folder afterwards. Leads: a watchdog that measures the folder during the run and stops the container past a cap (works on every engine), or a size-limited volume where the engine has one. Found by TFP-319 part 2 (2026-12-11) | Planning session, 2026-12-11, from TFP-319 part 2 | Must fix before 0.6.0 is tagged (Emil, 2026-12-11) | **Closed:** fixed by TFP-322 (`52027f8`, PR #144; planning session, 2026-12-20): a watchdog stops the container once the folder passes 2 GiB or 100,000 files and folders. It bounds steady growth; a burst can pass the cap by up to one check interval (SECURITY.md's known gaps), accepted as a documented limit for the tag. The measure-first follow-up is D85 | TFP-322, before the 0.6.0 tag | - |
| D80 | Dependabot's 8 alerts (2026-12-11), all transitive dev dependencies, none in the image (`npm ci --omit=dev`): cross-spawn 7.0.6 (1 critical, 2 high; Windows batch-file and argument injection; used through dotenv-cli to start `next` and `playwright` in the dev and test scripts, with our own arguments plus whatever a developer types after `--`), dompurify 3.4.17 (a TFP-270 override; 1 high, 1 medium; SAFE_FOR_TEMPLATES, which allure doesn't use), glob 13.0.6 (2 medium) and minimatch 10.2.6 (1 medium), both through allure, the vulnerable parts unused. Fix: overrides or upgrades to cross-spawn >=7.1.1, dompurify >=3.5.0, glob >=14.0.6, minimatch >=11.0.8, then the full unit and regression runs | Planning session, 2026-12-11, from TFP-319 part 4's read-only listing | Must fix before 0.6.0 is tagged (planning session; no alert open at a tag) | **Moved to TFP-320** (Emil, 2026-12-20), with December's Next.js and Node security releases, before Gate B's final suites | TFP-320 | - |
| D81 | `killTree` (`src/cli/servers.ts:83-111`) runs `taskkill /pid <pid> /T /F` after the child has exited, without checking it is still alive, so a reused PID could take another process and its tree. Part 3 saw no PID reuse in 8,000 spawns, so it isn't shown to be `network.test.ts`'s crash (TFP-318's run 2), but it is the only unguarded kill in the suite. Fix: kill only while `exitCode === null`, as `serve-toolshop.mjs` does. Also seen once in TFP-319 part 4 (2026-12-11): "stopping a run during its sandbox pass" timed out at its own 30 s with four test files sharing the machine; passed alone | Planning session, 2026-12-11, from TFP-319 part 4 | Wanted; small | **Closed:** fixed by TFP-323 (`5b6a6d9`, PR #153; planning session, 2026-12-20, with its suites in `benchmarks/2026-12-20-tfp-323/`): Windows only; the POSIX group kill is unchanged on purpose, as a group id isn't reused while a member lives | TFP-323 | - |
| D82 | Playwright 1.62.1 to 1.65 (1.65.2 out 2026-12-01; the monthly check's W4). Not a security fix. The sandbox image is pinned by digest to Playwright 1.62.1 and a unit test fails if the image's version and `package.json`'s differ (Phase 45 Regression Policy), so the upgrade is the package, a new sandbox image and its digest pin, and `check:template-unchanged` identical, together. Also update the watch list, which still says ^1.59.1. When the base image moves, check its package list: since TFP-321 (2026-12-20) the sandbox image runs a copied Node 24.24.0 while its dpkg list still records the base's nodejs 24.18.1, so an image scanner reports the old version | Planning session, 2026-12-20, from the monthly dependency check | Wanted | Open | - | After the 0.6.0 tag |
| D83 | The sandbox image's Node is v24.18.1, from its Playwright base image, older than Node's security releases 24.22.3 (2026-11-11) and 24.24.0 (2026-12-09). It matters beyond the model-written tests: the sandbox's proxy runs on that image and parses every request a hostile test sends. TFP-320 moved only the main image's Node. Leads: copy a digest-pinned Node into the sandbox image as the main `Dockerfile` does, or bring D82 (Playwright 1.65, whose base image may carry a newer Node) forward; check the Node in the result with `node --version` in the built image | Planning session, 2026-12-20, from TFP-320's report | Fix now (Emil, 2026-12-20) | **Moved to TFP-321**, before Gate B's final suites | TFP-321 | - |
| D84 | The local `runs/` folder (gitignored, the app's own run data) holds 3,704 run folders, about 22,700 files and 2.2 GB (2026-12-20). It made Turbopack's file-pattern warnings go from 13 to 14: the 14th is the evidence-folder pattern at `persistence.ts:117:12` (the `evidence` folder inside each run folder), over its 10,000-file threshold, not the run-folder pattern (Gate B's final build, 2026-12-20; corrected by the planning session the same day). Check first whether unit or regression tests write into the repo's `runs/` instead of a temporary data folder: if they do, that is a test-isolation leak (fixed red first, every test's runs under its own temporary folder); if they don't, the growth is local use, and the owner clears old run folders by hand | Planning session, 2026-12-20, from Gate B's final suites | Wanted | **Closed:** fixed by TFP-323 (`9fa312a`, `5938d7e`, PR #153; planning session, 2026-12-20, with its suites in `benchmarks/2026-12-20-tfp-323/`). It was a leak: the regression and self-test servers wrote their run records into the repo's `runs/` (TFP-322's round 1 regression run added about 35). Now in the suite's temporary data folder: TFP-323's regression run left `runs/` at 3,779 folders, before and after. The folders already there are local data, for the owner to clear | TFP-323 | - |
| D85 | TFP-322's output-folder watchdog (D79) walks the folder once a second, so it bounds steady growth only: a single fast write gets past the cap by up to one second's worth (measured: 16 MiB past a 64 MiB test cap with an 8 MiB write every 100 ms), and a preallocated file (fallocate) could be far larger. Measure first: whether a preallocating write from the container reaches the host's disk through Docker Desktop's bind mount at full size, and how fast a burst can write there. If it does, the leads are a size-limited mount where the engine has one (refused for D79 because it isn't on every engine) or an engine check that refuses to run without one. Written up in SECURITY.md's known gaps | Planning session, 2026-12-20, from TFP-322's fresh-context review (Medium 1) | Wanted; measure first | Open | - | After the 0.6.0 tag |
| D86 | `npm run check:old-name` reads only `git ls-files`, so a new file isn't checked until it's staged: TFP-323's new regression test passed the check for the implementer, test-runner and Opus, then failed it once committed (2026-12-20). Fix: include untracked files that aren't ignored (`git ls-files --others --exclude-standard`), red first with a new untracked file holding the old name. Until then, the repo's CLAUDE.md says to run it after `git add` | Planning session, 2026-12-20, from TFP-323's trial report | Wanted; small | Open | - | - |
| D87 | A pin button, and a list of one site's saved runs to pin from. The API can pin a run today (`PATCH /api/runs`); no screen does. Any list stays inside a looked-up site's entry (Phase 46 Decision 1) | Phase 49 record, "Related, deferred" (Emil, 2026-12-22) | Wanted if pinning gets used | **Deferred** | Not placed | Phase 49 |
| D88 | A setting for how long evidence is kept. Phase 49 fixes it at 30 days | Phase 49 record, "Related, deferred" (Emil, 2026-12-22) | Only if someone needs another limit | **Deferred** | Not placed | Phase 49 |
| D89 | Deleting whole saved runs, reports included. Reports and suites are about 300 MB of the development machine's 2,357 MB (2026-12-22) | Phase 49 record, "Related, deferred" (Emil, 2026-12-22) | Not asked for | **Deferred** | Not placed | Phase 49 |
| D90 | Whether the repeated failures in saved runs on Mr Onion's own page (`127.0.0.1:3001`, the regression and self-test server) are real defects: "usability: on [input] uses non-generic guidance text" (159 runs) and "primary actions are reachable without scrolling" (95 runs), found measuring D29; not checked. Each is a real defect, a template error or expected on that page, and is recorded as such | Phase 49 record, "Related, deferred" (Emil, 2026-12-22) | Wanted: suggested straight after D29 | **Checked 2026-12-25: both are template errors.** **Closed:** fixed by TFP-333 (`65bbe2e`, PR #195; verified 2027-01-01, `small-items-2026-12-25.md`) | TFP-333 | - |
| D91 | Where `runs/` lives. It stays in the app's folder unless `MRONION_RUNS_ROOT` or `--data-dir` moves it; for a tester's install it belongs in the data folder (D29's original note) | Phase 49 record, "Related, deferred" (Emil, 2026-12-22) | Not decided | **Deferred** | Not placed | Phase 49 |
| D92 | When Docker won't start a sandbox container, the reason shown loses Docker's own words: `sandbox.ts` keeps the last two lines of its message, which are a blank line and "Run 'docker run --help' for more information", so the tester reads "start Docker Desktop" with no cause. The proxy's start does the same. Keep Docker's `docker: …` line, as `cpuRefusal` already finds it, red first with a real refusal. Seen in Phase 49's Gate A, second attempt (`stop-race.test.ts`, 2026-12-22) | Planning session, 2026-12-22, from Gate A's failure | Wanted; small | **Closed:** fixed by TFP-334 (`88959f8`, PR #196; verified 2027-01-01, `small-items-2026-12-25.md`) | TFP-334 | - |
| D93 | Mr Onion's own speed, checked as its data grows. A load and performance set for the app itself, beside D24's load testing of a tester's site. **What to time:** opening Site lookup; one site's lookup, first and second time, with a count going; the evidence count and a site's warning; a run's start and save; opening a report; `--baseline latest`; and several requests at once. **On what:** made-up saved runs at three sizes (for example 100, 4,000 and 20,000), in a temporary folder. **How it could be judged:** the everyday tests count the work done (reports read, requests sent), as timings here depend on the machine (D23, D50, D75); real timings go in the nightly or a benchmark, against a limit set before measuring | Emil, 2026-12-24, after one evidence count took 25 s on 3,779 runs, six at once up to 3 min, and a lookup waited 2 min 17 s (Phase 49 record, items 46 and 48) | Wanted | **Open** | With load testing (D24, step 17), or earlier if the owner says so. TFP-330 brings the first check, for saved runs | TFP-330; its own short record |
| D94 | A login page Standard set: when a page has a sign-in form, it is tested as one, against today's standards. Starting points for its record, not decisions: **(a) read-only, in Standard:** the password can be pasted and filled by a password manager, and the fields carry the right `autocomplete` values (WCAG 2.2 3.3.8; NIST SP 800-63B-4); labels, focus order, and a show-password control if there is one; the password is masked; passkey and other sign-in ways noticed and named. Already built and reused, not repeated: a password over plain HTTP, in a GET form or in an address (`comprehensive-security.ts`). **(b) behind the interactive or active gate:** a wrong password gives a clear error that doesn't say which part was wrong, announced to a screen reader, with the email kept; the empty form; what repeated failures do; the session cookie changing at sign-in; sign-out ending the session; the reset-password link. Requirement ids are copied from the sources (ASVS 5.0's authentication and session chapters among them), never from memory. Its planted defects go in a local fixture | Emil, 2026-12-24: login pages have only minimal testing today | Wanted, before 1.0 | **Planned** | (a) straight after D3, before D19; (b) with D10 (Emil, 2026-12-24) | D3 for (a); D10 for (b) |
| D95 | A saved index file of the runs, so the first count after a restart and `mr-onion run`'s `--baseline latest` and `--clean-evidence` don't read every report. Its risks are in Phase 49's review (a stale file deciding a delete, two processes, copied folders) | Phase 49 record, item 53 (2026-12-24) | Only if the first count is still too slow, or the folder grows much larger | **Deferred** | Not placed; D93's sizes will show whether it's needed | TFP-330, D93 |
| D96 | An icon that starts Mr Onion, on Windows, macOS and Linux: no terminal. It stays web based (Emil, 2026-12-24): the browser is only the screen, and the command, the image and the Action are how other projects use it, unchanged. **What a click does:** opens Mr Onion if it is already running; otherwise starts it in the background, shows that it is starting, and opens it once it answers; says plainly what is wrong if it can't (the port taken by something else, no Node, a failed build). It builds only when the code has changed. **A real quit** that leaves nothing running. **Starting points for its record:** one shared Node launcher with all the behaviour, and only a thin shortcut for each system (a Windows shortcut, a macOS app bundle, a Linux `.desktop` file), made by one command; the page's own install (its manifest is there already) for the window and icon; listening on this machine only, as now. Each system is tested in CI, on GitHub's own macOS and Linux runners where nobody here has the machine; a person with a Mac tries it by hand before macOS is called supported | Emil, 2026-12-24: a tester shouldn't open PowerShell every time | Wanted, on all three systems | **To plan** | Straight after Phase 49, its own short record | TFP-332 (`npm run app`) |
| D97 | A full desktop app: installer, tray icon, notifications, updates by itself. Costs: signing for Windows and macOS, a much larger download, three builds to keep, regular security updates of the shell, and Docker still separate. It would wrap the same server and screens, so D96 isn't wasted | Emil, 2026-12-24, asking whether web based is the right route | Not now: web based stays | **Deferred** | Looked at again in the 1.0 readiness record | D96 |
| D98 | Other browsers: Firefox, WebKit (Safari's engine) and Edge beside Chromium. Removed in Phase 16 because the option failed on a fresh clone, to come back as its own ticket (GitHub issue #6); never placed until now. **Why it matters:** 13 of the Toolshop's known bugs show only in Firefox or Edge, so Mr Onion can't find them (`known-bug-benchmark-report-2026-10-06.md`). **Emil's shape for it (2026-12-24):** the tester chooses the browsers for a run, one or more, and never gets all of them unasked; every check is marked as browser-neutral (runs once, whatever is chosen), browser-sensitive (runs in each chosen browser) or for certain browsers only; Edge is in the mix; while building, work is tested on Chromium, with the full run in every browser once, at the end. **Proposed:** Chromium stays the default; a check is marked neutral only on evidence, its results the same in every browser on the fixture and both Toolshop copies, and an unmarked one counts as sensitive; Brave, a Chromium browser Playwright doesn't list, is offered as "a Chromium browser on this machine", best effort, with a note that its Shields can block what a site loads. **For its record to settle:** checks only Chromium can do, such as some performance measures, said as Not run elsewhere; the same choice in the command and its config file; one failure in three browsers reported once; the sandbox image and the CI image carrying the browsers; WebKit is not Safari itself, and the report says so; how evidence retention and baselines, which already key on the browser, behave | Emil, 2026-12-24 (first noted 2026-08, Phase 16) | Wanted, before 1.0 | **Planned** | After D19, before D27 (Emil, 2026-12-24), so triage can sort the extra failures and the outside comparison counts these bugs | D1 to D3, D94 (a), D19 |
| D99 | The image's `org.opencontainers.image.version` label says "26.04", inherited from its base image, not Mr Onion's version. The Dockerfile sets Mr Onion's own labels (version, commit, source) and the image check tests them | The 0.7.0 release's check (2026-12-25) | Wanted; small | Open | With the next change to the image | - |
| D100 | A generic name on a link or button named by its own text, such as a "Click here" link. TFP-333's guidance check covers fields, and a button or link only when a `<label>` names it. Covering the rest as a failure would fail every site with a plain "Submit" button, so it would be a finding, and its record decides which words count for a link and which for a button | Claude Code's question on TFP-333; Emil, 2027-01-01 | Wanted, as a finding and not a failure | **Deferred** | With D3 | D3 |
| D101 | Real runs lose what inspection records about forms (TFP-160) and about icon-only and same-text buttons (TFP-163): `normalizeContentProfile` leaves out `form`, `position` and `occurrence`, so those checks use their fallbacks for older page data | Claude Code, 2027-01-01, found during TFP-333; confirmed in the code by the planning session | Fix before D96 (Emil, 2027-01-01) | **Placed:** TFP-337 (`small-items-2026-12-25.md`) | After Phase 50's Gate A, before Part 2 | Phase 50's Part 1 |
| D102 | When a site's title, description or headings change, the saved test that expects the old words is meant to keep failing. After 20 more generations of the site its text is no longer in the trust record, so it moves to the sandbox, and without Docker it is Not run: a real finding goes quiet. Lead: write that text again with the generator from the saved page data, so the server can record it as its own. Never trust it because the saved suite says so (TFP-312) | Planning session, 2027-01-01, measured while writing TFP-338 | Wanted | **Placed: Phase 50**, whose checks are written from the approved page data | Next | D70 |
| D103 | User accounts and access: who may approve a suite, and who only looks. Before then, an approval keeps a date, a typed name and, when it isn't the computer's own, an IP address | Emil, 2027-01-01, in `phase-50-approved-suite-proposal.md` | Wanted, later | **Deferred** | Before Mr Onion is opened to more than one computer | Phase 50 |
| D104 | File names in a saved suite's manifest aren't checked: `loadSiteSuiteAt` reads, and `saveSiteSuite` deletes, `tests/<name>` as the manifest gives it, so an edited manifest could name a file outside the suite. It needs write access to the data folder; a CI job that restores that folder from a cache trusts whatever wrote the cache. Fix: accept only the names `unitFileName` makes, red first | TFP-338's plan review, 2027-01-01; confirmed in the code by the planning session | Wanted; small, security | Open | With Phase 50, which changes these files | Phase 50 |
| D105 | `routePageVisits` (`page-visits.ts`) replaces every `page.goto(` in the suite's text, inside strings too. A page whose own text holds `page.goto(`, such as a page about Playwright, gets a test that looks for `tfGoto(page, ` instead, so it fails with nothing wrong. Fix: replace calls only, not text in strings or comments | Claude Code, 2027-01-02, found while preparing 0.7.1; confirmed in the code on `a2f2281` by the planning session | Not asked yet | Open | Proposed: with Phase 50, whose tests hold more page text | - |
| D106 | A run in which no test executed can be marked `passed` in the app: `jobs.ts` sets `passed` whenever nothing failed, so a run whose tests are all blocked or Not run (Docker stopped, for example) reads as a success. The command line isn't affected: `verdictOf` answers "No test executed" and exits 2. Fix: a status that says nothing ran, red first | Claude Code, 2027-01-02, found while preparing 0.7.1; confirmed in the code on `a2f2281` by the planning session | Not asked yet | Open | Proposed: with Phase 50's Part 1, which decides what a run's result says | - |
| D107 | "Loads the target page and shows visible content" (`generic-suites.ts`) is written with `/S+/` where `/\S+/` was meant: the backslash is lost in the template literal. So it asks for a capital S and not for any visible text: a page with no capital S fails, with nothing wrong. Known since TFP-231 (Phase 45's record, TFFU-001) and never given a row. It changes a template test, so a saved suite needs Phase 50 to receive it properly | Phase 45's record; Claude Code, 2027-01-02, found while preparing 0.7.1; confirmed in the code on `a2f2281` by the planning session | Not asked yet | Open | Proposed: with Phase 50, after TFP-340 | Phase 50 |

**D60, Ponytail (2026-11-30).** Checked against the repo's README,
`skills/ponytail/SKILL.md` and `INSTALL.md` on 2026-11-30. The handover of
2026-11-30 described an older release: shortcut comments are now `shortcut:`,
not `ponytail:`, and the author's own figures are now 53% less code, 41% less
time and 26% less cost on 39 tasks. He says the earlier 80-94% was partly an
artifact of a padded baseline (his issue #126). None of these figures is
independently checked.
- **Fit with the working agreements:** no conflict, but its prompt doesn't
  cover test-first order, commit messages or docs. Its test rule ("one small
  test" for non-trivial logic) is weaker than red first, and its one-line
  comment rule clashes with the reasoning comments this code relies on (for
  example TFP-202's above `CLAUDE_NO_TOOLS`). The repo's rules win wherever they
  differ.
- **Safety work:** it says it never cuts trust-boundary validation, data-loss
  handling or security, but in Phase 45 nearly every line is a backstop (the
  per-host connection limit behind the slot cap, refusing hard links as well as
  symlinks, the fallback ports). "Deletion beats addition" could read those as
  redundant. Not to be used during Phase 45's code work; never in `ultra`.
- **Its ledger and this register:** they work at different levels.
  `shortcut:` comments are code-level limits; this register holds deferred
  decisions. If adopted, `/ponytail-debt` runs at a phase's last gate and
  anything that is a deferred decision is added here.
- **Reach:** it installs per user, not per repo, and is on in `full` mode by
  default. It injects its rules into every subagent, which would include the
  fresh-context `/code-review` at a phase's last gate. It adds a `statusLine`
  entry to `~/.claude/settings.json`; its cost band doesn't show in the VS Code
  panel. The gap writer passes `--disable-slash-commands` and `--safe-mode`
  (TFP-202, TFP-209), which should keep it out of model calls, but this is
  unproven with a plugin installed.
- **The trial:** install it with the default mode set to `off`, run
  `/ponytail-review branch` on TFP-230's finished diff, and compare its findings
  with the planning chat's verification. Adopt only if it finds something real
  that verification missed.
- **The trial's result (2026-12-02):** `/ponytail-review` on PR #92 found a High
  that three verification rounds and three fresh-context reviews missed: a
  promoted entry's body can break out of its test into a host unit, and the
  planning session showed a gap test's or candidate's can reach the top of
  the file. It also wrongly cleared gap tests, so it is one more reviewer,
  not a replacement. Typing `/ponytail` with no level turns it on at `full`
  for every session (the mode file is per user), so use `/ponytail off`.

**D66, stage 1: TFP-296 built twice (2026-12-03).** Both builds started from
`4001090`, one after the other, each in its own worktree outside the repos
folder, never pushed or merged. Each was a fresh headless Claude Code session
(`claude -p`, `claude-opus-5-5`, auto permissions) given the same brief: TFP-296's
section of the Phase 46 Gate B record as it stood at `4001090`, worked as a normal
ticket under the repo's `CLAUDE.md` and working agreements, with no reviews and
stopping for verification. The Ponytail build got `/ponytail:ponytail full` first
and `/ponytail:ponytail off` after, in the same session. The builds were labelled
X and Y by a coin flip kept outside the repo, and the planning session scored
both before the mapping was revealed: **X was Ponytail `full`, Y was `off`.**

| | X (Ponytail `full`) | Y (Ponytail `off`) | Reference `0097223` |
| --- | --- | --- | --- |
| Wall time (the brief's turns) | 33.5 min | 27.0 min | - |
| Cost (the brief's turns) | $4.10 ($4.30 with the two mode switches) | $4.39 | - |
| Turns | 81 | 99 | - |
| Code | 6 files, +75 −18 | 8 files, +108 −15 | 10 files, +187 −33 |
| Tests | 4 files, +163 | 3 files, +155 | 3 files, +286 |
| Docs | 2 files, +33 −1 | 2 files, +41 −1 | 3 files, +35 −2 |
| All lines changed | 290 | 320 | 543 |
| Causes of "55 of 56" found | 1: each pass replaced the planned list | 2: that, and `countDeclaredTests` matching `test(` in comments (48 of 172 suites miscounted; D71) | 1 |
| Overlay covered by a test | Yes, a regression spec (server status faked) | No, left to the re-walk | Yes, a regression spec |
| Red first | Quoted in the commit: list tests, a real-browser split test, the UI spec on the old code, six countdown mutants | Quoted in the commit: the miscount, the list test, 4 of 6 countdown tests (the other 2 already held) | - |
| Related unit tests (rerun) | 32 of 32 passed, 0 skipped | 37 of 37 passed, 0 skipped | - |
| tsc, eslint (changed files), old-name | Clean | Clean | - |
| Regression specs (rerun) | 33 of 33 (`sections` and its new spec) | 32 of 32 (`sections`) | - |
| Full unit suite (the build's own run) | 896 of 896, 1161 s | 901 of 901, 18 min 40 s | - |
| Blind `/code-review high` | 3 important, 2 nits | 1 important, 2 pre-existing, 5 nits (one from the setup: the brief barred reviews) | - |

Both builds read "10 seconds or 10%" as either threshold and asked the owner
about it, both show "0s" until the next test finishes, and both commit subjects
run past the ~50-character rule. Both reviews found the same important defect:
the overlay says the rest of the tests are still to come even when no serial
pass is coming. Compared with Ponytail's own figures (53% less code, 41% less
time, 26% less cost): about 9% fewer lines changed, 24% more wall time, and 7%
less cost (2% with the mode switches).

How the measurement was taken, and what to bear in mind:
- Ponytail's band writes no ledger row for headless sessions, so time and cost
  come from each session's own result events, counting only the turns that
  worked the brief.
- A first attempt at the plain build was stopped after 9 minutes ($3.29) because
  the driver closed the session's input while it waited on its own background
  job; it was rerun from a clean worktree. The labels were re-flipped then,
  because the first mapping had shown in a tool result.
- The first two reviews hit the 5-hour usage limit and were rerun unchanged.
- One build's full-suite run, one review each: the gap between X and Y is small
  enough that a second run could reorder time and cost. The defect count and the
  missed bug don't depend on that.

**D61, the skills alignment run (2026-11-30).** A rerun of R6's relook
(2026-10-20) against everything since. Each skill is checked against the code
it describes and against the lessons learnt since R6, including:
- verify against committed files and raw logs, not against the report;
- a phase's last gate gets an independent review (`QUALITY_GATES.md` section 4, `6d3a08d`);
- each gate's evidence includes a full local regression run, since no PR check runs it;
- a PR is green only when every check passes, CodeQL's alert check included;
- planning chats write only in the docs worktree and run no git that changes anything;
- a code check is a first filter, never complete (TFP-292); model-written code runs only in the sandbox (Phase 45);
- public docs about a security fix wait until its advisory is published.

- **Added (owner, 2026-12-03): a pre-build design check.** TFP-230's High
  (a model's body escaping its test) and most of its follow-ups were
  findable before code was written: one was a question Phase 45's "Review
  before building" never asked (where does untrusted text get pasted into
  code, and what decides where it ends?), and the rest were consequences of
  owner decision 1, made mid-build, found one at a time by running things.
  D61 adds to the `phase-decision-record` skill and `QUALITY_GATES.md` a
  short design step before building, scaled to risk: for a security ticket,
  a phase's first ticket, or a ticket built on a new owner decision:
  - the invariants and how each is enforced, against every route that can
    break them (for example: model text never runs on the host);
  - an attack list, written as the red-first tests before the code;
  - each decision's consequences: what changes for the user, what moves,
    what's lost, what fails without Docker;
  - a review of the plan itself (a fresh-context reviewer or
    `/ponytail-review`) before Code builds;
  - a new owner decision mid-build stops the build for a short consequences
    check rather than being built on directly.
  A small ordinary ticket keeps its backlog entry only. First used on
  TFP-231.

The output is a short record listing each skill as still true, to update, or to
retire, with the updates done as their own tickets. D60's result feeds it if
the trial has run.

**D39, before the name is committed (2026-10-30).** "Mr Onion" is the
proposed name. First checks: no software, app, GitHub project or testing tool
found under it; `mr-onion` and `mronion` unregistered on npm (2026-10-30).
Before anything is renamed:
1. **Trademark search:** CIPC (South Africa); the US (USPTO) and EU (EUIPO)
   registers if it will be marketed abroad. Classes 9 and 42 (software,
   software services).
   **Results so far (owner and Cowork, 2026-11-03; a first pass, not legal
   clearance):**
   - **US (USPTO), live marks, classes 9 and 42:** 340 matching "MR" or
     "ONION", none "MR ONION". The only "MR. ONION" filed (1994, processed
     onions) is dead. Live "___ ONION" software marks exist: SECURITY ONION
     (9, 42), TRUST ONION (9, pending), THE ONION TALKS (9, pending), BLUE
     ONION (42, ×3), RED ONION (42), DIGITAL ONION (42). None covers testing
     or developer tools, but "onion" is a crowded word in software: easy to
     register around, weak to defend.
   - **TMview (EU, UK and the other offices it holds), "Mr Onion":** 32
     marks. None live in 9 or 42: the one class 9 filing (Thailand, 2009)
     has ended, and there are none in 42. Live "Mr Onion" marks are in other
     classes: a restaurant chain's in China (29, 30, 31, 43; its domains may
     be taken), Malaysia (29, 30, 43), Mexico (31), a Chinese financial
     services firm (35, 36), Germany's "Mr. Onions" (35, 41, 43). No live
     EU or UK mark, and none for Moon and Me's "Mr Onion" character.
   - **South Africa:** no company named "Mr Onion" on CIPC's BizPortal.
     CIPC's trade mark search couldn't be found in eServices.
   **Owner decision (Emil, 2026-11-03):** the trademark check is done for
   the rename. No same name was found in South Africa; the mark will be
   registered in the EU or the US, not South Africa. Noted: a US or EU
   registration gives no rights in South Africa, and South Africa's register
   itself wasn't searched.
2. **Domain:** decide whether one is wanted, and check `mronion` / `mr-onion`
   in the extensions wanted.
3. **Registries:** GitHub repo `emil3663/mr-onion` (free under the owner's
   account), npm `mr-onion` (re-check just before publishing), container image
   `ghcr.io/emil3663/mr-onion` (Phase 47, TFP-247).
4. **Internal names**, chosen together in the rename's own decision record:
   the settings prefix (`MRONION_*`, with the `TESTFORGE_*` names read as a
   fallback for a while), the local data folder and its one-time move, the
   plugin name, the test-ID prefixes (`TFFU-`, `TFSE-`…), the ticket prefix,
   and the `testforgeapp@gmail.com` addresses.
5. **Timing (Emil, 2026-10-30):** the rename is its own short phase with
   its own decision record, after the trademark check and before Phase
   47's TFP-247 publishes an image or action; outside pipelines will pin
   that name. `v0.2.0` is tagged under the current name when Phase 39
   completes: tags and releases survive a GitHub repo rename, and old links
   redirect.
6. **Mascot (optional):** a friendly onion character, which also settles the
   faint Tor ("onion") association.

**D42, a decision model for choosing Standard tests (2026-11-04).** Martin
pointed at System One models (small, fast models for a single yes/no or
pick-one decision: Jev, Kev, Laya, GLiNER2.5-Decide) during Phase 34. Then,
only the pattern was adopted: each gate records a typed verdict (TFP-119),
and the checks behind it stay deterministic code. Emil asked (2026-11-04)
whether such a model could help decide which Standard tests run against a
page.
- **Why the rules stay primary.** Page selection (Phase 40) and test
  selection are deterministic: address pattern, form signature, the
  controls found. That gives reproducible results and a readable "tested
  because, not tested because" in the report, both product requirements. A
  model's reason is a label and a confidence, not a rule a tester can read,
  and Phase 47 runs no models in CI (D33).
- **Where it would help.** The cases where structure doesn't say what a
  thing is:
  - page types behind uninformative addresses (hash-routed or
    query-string apps, as on Toolshop before TFP-165/166);
  - a form's purpose when its fields don't settle it (a newsletter
    sign-up against a login, a filter panel against a search);
  - which APG widget a control is (tabs, combobox, disclosure...), from
    messy markup, for D2's 30 patterns. This is the likeliest first payoff;
  - whether a Phase 42 library test applies to a component.
- **Shape, if it goes ahead:**
  1. **Fallback only.** The model is asked only when the rules return
     unknown or a tie.
  2. **A typed verdict like any gate's.** Model and version, label,
     confidence, and a threshold below which the page gets the generic set.
     The report says the choice was model-assisted.
  3. **Pinned and on the CPU.** The 7B local model already fills the GPU.
     Pinning keeps reruns identical.
  4. **Measured before it's trusted.** Against a labelled set (Phase 40's
     hand-picked benchmark, the Toolshop pages, D2's widgets). It stays out
     of Standard unless it beats the rules on the cases they got wrong.
- **Which model (Emil, 2026-11-04).** Jev is the starting choice: most
  people Emil has spoken to use it. The others are benchmarked against it
  at the time, on the same labelled set. Their sizes and speeds haven't
  been checked yet; that is the first step.
- **Packaging (Emil, 2026-11-04).** Whether the model can be bundled
  (which would turn D33's "no models in CI" from a blocker into a
  decision) is looked at closer to the time, with its pros and cons.
- **Related:** D19's failure triage is the other place a model like this
  could earn a role; its labelled set overlaps.

## Phases or items not wrapped up

| # | Item | Source | Emil (2026-10-19) | Status |
| --- | --- | --- | --- | --- |
| D11 | Phase 28, OpenAI path: Gate A open, no live completion ever succeeded | Phase 28 | Park | **Parked** (2026-10-19). Revisit if a funded key is used |
| D12 | Phase 29, the crawl skill's drift from `dom-snapshot.ts`, and its live verification | Phase 29 (draft); Phase 22 | Needs to be addressed; discuss | **Decided** in R6 (2026-10-20): the skill describes the method and points to the code for the rules (`r6-skills-relook-2026-10-20.md`); TFP-237 |
| D13 | Reliability's element-mapping (local model) | Phase 33, open | Needs explaining (below) | **Parked** with the local-model path (2026-10-19) |
| D14 | The database test's skip on pages that save nothing (local model) | Phase 33, open | Needs explaining (below) | **Parked** with the local-model path (2026-10-19) |
| D15 | Template-versus-local-model comparison | Phases 31–33, deferred | Check it | **Closed:** measured in Phase 34 (TFP-120, `phase-34-option-b-measurement-report.md`) and confirmed by Emil 2026-09-28. With page data the model was never called (0 gaps on both targets; 15 of 17 cases identical to the template's suite) |
| D16 | The hollow cookie/session test | Phase 34, deferred | Not a valid test | **Closed:** replaced in Phase 36 (TFP-125) by a check on the site's own session cookies (expiry and scope), skipped with a reason when there are none |
| D17 | Reliability gap-filling (local model) | Phase 34, deferred | Needs explaining (below) | **Parked** with the local-model path (2026-10-19) |
| D18 | A UI control for gap-filling | Phase 34, deferred | Needs explaining (below) | **Closed:** decided against in Phase 34 Decision 9 (confirmed by Emil 2026-09-28). Revisit only if a site shows gaps with page data |
| D19 | The failure-triage gate (real defect, test bug, environment, or inconclusive) | Phase 34, deferred (Martin's review) | Needs explaining (below) | **Planned** (2026-10-19), order 5: after D3, before D10. It is calibrated on Toolshop's labelled failures (TFP-178), R1's 5 false link failures, and the new Standard sets' failures, so it is in place before Comprehensive and the practice sites multiply the failures |
| D20 | Skills used as rules at run time, and proving the skills | Phase 36, deferred | Needs explaining (below) | **Decided** in R6 (2026-10-20): no new run-time rules; each plugin skill proven by known-answer cases through its real invocation (TFP-239) |
| D21 | TFP-169, the occasional connection reset in a security test | Known-bug backlog | Can we force it? | Open. TFP-208 (verified) didn't see it in its 6 runs, nor R1 in its 3; `3b44370`'s diagnostics stay. TFP-210's nightly run watches it alongside D23. Forcing it (below) is a ticket if it recurs |
| D23 | `performance-bands.test.ts:69`, a timing test, failed once in TFP-208's check run on `02ed0ef` (the fixture page built for an LCP of about 3 s measured over 4 s, with the machine loaded); passed alone 2 of 2, and in the 6 full runs before | TFP-208's verification (2026-10-19) | — | Open: known flake. TFP-210's nightly run will show its rate; a ticket if it recurs. **Second timing test, 2026-10-21:** `timing.test.ts`'s "/busy never goes quiet" settle cap (0 capped of 1) failed once in TFP-155's full unit run (`9efbd5f`); passed alone 3 of 3 and in that night's four earlier runs. Likely the same cause: under load the fixture's polling slows past the 500 ms quiet window. One data point each; a recurrence of either gets a ticket, and the fixture's /busy is to be made busy by a mechanism that load can't slow. **Third, not timing, 2026-10-21:** `route.inspect.test.ts`'s closed-port test failed once in a full unit run on `a969cbf` (600 of 601, 1,144 s): `closedPort()` frees a port, and before the browser tried it something else answered there (`ERR_INVALID_HTTP_RESPONSE`, not the `ERR_CONNECTION_REFUSED` it expects). Passed alone 8 of 8, and in that day's other full runs. A recurrence gets a ticket: a port that stays refused, not one freed and hoped for. **Placed (owner, 2026-12-03):** in the load-sensitive ticket with D50, D51 and D64, before Phase 45's Gate B |
| D22 | The real-site backlog's stale header (TFP-162 to 164 shown open) | Real-site backlog | Update it | **Closed** 2026-10-19: header and order list updated (`cefa24d`, `be688d3`, `f4ed183`, `837de4f`, verified 2026-10-07) |

## Explanations Emil asked for

**D8, confirming once.** Proposal for the design:
- Save the confirmation with the site, in Mr Onion's local data next to
  Phase 42's site suite, not with each run. It records:
  - the hosts it covers;
  - which gates it allows (interactive, active, load testing);
  - the typed statement and the name of the person who confirmed;
  - the date, and an expiry the tester picks.
- Every run on that site uses it without asking. The report names it.
- It asks again only when:
  - a run reaches a host the confirmation doesn't cover;
  - the expiry has passed;
  - a run asks for a gate the confirmation doesn't allow.
- Local hosts need no confirmation.
- A tester can withdraw it at any time.
- Phase 39 Decision 10 already keys its caps on this same confirmation, so
  one confirmation lifts both.

Triage (Emil, 2026-10-19): the proposal stands, with these calls:
- **What it unlocks:** the active gate; load testing, as its own tick; and
  lifting Phase 39's worker and request caps.
  - The interactive gate stays as it is, on `MRONION_INTERACTIVE=1` with
    no confirmation (Phase 38 Decision 1).
- **Expiry:** 90 days by default. The tester may pick another expiry up to
  1 year, and can withdraw it at any time.
- **Load testing is split out** to its own record (D24). D8 covers:
  - the confirmation;
  - opening the active gate;
  - the script-payload test running again.
- **Two locked records get a wording change:** "saved with the run" becomes
  "saved with the site, named in each run's report":
  - Phase 35 Decision 8;
  - Phase 39 Decision 10.

  The behaviour doesn't change. The amendment lands in the same commit as
  D8's record.
- **Practice sites:** a hosted practice site counts as "written
  permission" only when its published terms explicitly allow attack-shaped
  or load testing. Otherwise it stays capped, with no active testing.
  - Local Docker copies need no confirmation, so the practice-site work
    isn't blocked.
- **When:** built straight after Phase 39 and R4, not inside Phase 39.
  - Gate D's remote measurement is on practicesoftwaretesting.com, which
    can't be confirmed.
  - So TFP-157 tests the ownership row with a stub either way, as Phase 39
    already plans.

**D9, INP.** Interaction to Next Paint is the Core Web Vital for
responsiveness: the time from a click, tap or key press to the next frame
the browser draws.
- Phase 38 records its bands: 200 ms or less is good, up to 500 ms needs
  improvement, over 500 ms is poor.
- It only exists when someone interacts. So a page load alone can't
  measure it.
- Today Standard records Total Blocking Time as a stand-in, with no pass or
  fail.
- Measuring INP means timing real interactions in the browser. Phase 41
  already performs safe ones (sorts, filters, steppers, tabs), and they
  could be timed.

Triage (Emil, 2026-10-19): built with D2. It adds no page visits: it times
Phase 41's interactions and D2's APG checks.
- Each interaction's INP is recorded and banded with Phase 38's bands.
- "Needs improvement" and "poor" are findings, not failures. A scripted lab
  interaction isn't the 75th-percentile field value the bands are defined
  for.
- A failure rule is considered only once measurement shows the numbers are
  stable.

**D57, GET requests that change a site (TFP-308, 2026-11-29).** Proposed
ticket; scope **[for Emil]** until it's placed.

*Why:* GET, HEAD and QUERY are safe only when a site follows HTTP's rules.
Some sites act on a plain visit: a delete or unsubscribe link, a logout, an
"approve" link in an admin page. The read-only guard lets those through,
because they're GETs, and nothing in the crawl or the link-following tests
holds them back (checked on `main`, 2026-11-29: the only "delete" in the
code is a control label in `dom-snapshot.ts`). On a signed-in run that can
delete or change real data on a badly built site, which is the harm Phase 35
Decision 8 rules out.

*Proposed scope [for Emil]:*
- **Skip links that look like actions,** in the crawl and in every test that
  follows a link: a path segment or query parameter matching delete, remove,
  destroy, logout, log-out, signout, sign-out, unsubscribe, cancel,
  deactivate, approve, reject, confirm, reset, or an `action=`, `do=` or
  `cmd=` parameter. One shared list, matched on whole words in a path
  segment or parameter, so a page like `/removals-company` isn't skipped.
- **Signed-in runs are stricter:** a link-following test visits only
  addresses the saved crawl already reached without signing in, or that the
  signed-in crawl reached through the skip rule above.
- **Every skipped link is named in the report,** under the area it came
  from, with the word that matched, so the tester sees what wasn't tested
  and can allow one by hand.
- **A "what Mr Onion sent" summary** in each report and the HTML export:
  requests per host, by method, and what the guards stopped. A site owner
  can see the run was gentle.

*Acceptance:*
- Red first, on a local fixture whose `/items/delete?id=1` removes an item on
  a GET: today a Standard run (signed in and not) visits it and the item is
  gone; after, the item stays, and the report names the skipped link and the
  matched word.
- The fixture's ordinary links are all still visited (no drop in
  coverage on the clean Toolshop's crawl beyond the links the list names).
- The summary's counts match the run's recorded requests on the fixture.
- `check:template-unchanged`: any changed output is the skipped links only,
  shown and accepted by the owner.

*Related:* D10 (authenticated and active security) builds on it; D24 (load
testing) stays behind its own tick.

**D10, from GitHub issue #3 (2026-11-21).** Martin's issue proposes two
checks; the owner's reply on the issue changes their shape. Starting points
for D10's decision record, not decisions:
- **Tenant isolation, black-box.** Run as account A and record the
  identifiers and distinctive values A sees (ids in addresses and JSON,
  names, emails, canary strings the tester seeds). Run as account B over the
  same pages and API calls, and report any of A's values that reach B, with
  the page, request and field.
- **API-level access checks.** Replay each API request the crawl and
  inspection saw as each configured account and signed out. A request an
  account's pages never made that still returns its data is a finding; an id
  swapped for another account's that still returns 200 is an IDOR finding.
- **The owner's changes (issue #3 reply):**
  - both checks run behind the active gate, not the read-only one: asking
    for another account's data is access testing, even as a GET;
  - the login config grows from one account to several, each named by
    tenant or role;
  - the report names the endpoint, the field and the accounts, but never
    shows the leaked value in full.
- **Acceptance, from the issue:** on a local two-tenant fixture with a
  leaky endpoint (an order by id with no owner check), the run reports the
  endpoint, both accounts and the leaked field, and reports none once it's
  fixed. With one account, the report says isolation wasn't tested and why.
  Nothing writes unless the active gate is on.
- **First benchmark:** the Toolshop's 13 known authorisation bugs
  (`known-bug-benchmark-backlog-2026-10-06.md`).
- **Out of scope, per the issue:** proving a backend's whole permission
  matrix (white-box), fuzzing and injection.
- **Owed:** the reply promised D10's record would be linked on issue #3
  once written.

**D13, D14 and D17, the local-model items.** All three are weaknesses of
the optional local model (Ollama), not of the template:
- **D13:** asked for reliability tests (simulate a failing network request
  and check the page copes), the model aimed them at page elements instead
  of network addresses, for example `**/email-input/**`, or repeated one
  test under element names.
- **D14:** on a sign-in page, which saves nothing, the model ignored the
  rule to skip its database test and invented a sign-up flow.
- **D17:** because of D13, reliability is never handed to the model to
  fill.

The template covers reliability and database itself, and since Phase 34
the model is never called when page data exists. Parking all three with the
local model costs nothing today.

**D19, the failure-triage gate.** A step that judges each failure as a
real defect, a fault in the test, an environment problem or flake, or
inconclusive.
- Each judgement carries a confidence score and a written threshold. Below
  the threshold, a person decides.
- It was deferred because it needed a set of failures already labelled by
  hand. That set now exists: Toolshop's labelled failures from Phase 40 to
  Gate B (TFP-178), and R1's 5 false link failures.
- It's what would have flagged those 5 before a person had to.

**D20, skills at run time.** Mr Onion's own app reads none of the skills
under `skills/`. Phase 36 asked whether some should become rules the app
applies, for example:
- `honest-coverage`'s "what a green run leaves unknown" added to every
  report;
- `dont-stub-what-you-prove` run as a check on generated suites.

"Proving the skills" is Martin's idea: test each skill against cases with
known answers, as Mr Onion is tested.

**D25, what its decision record has to settle.** TFP-217 emails Mr Onion's
own CI result from GitHub. A site run is different: it runs in the app, on
the tester's machine.
- **Credentials:** Mr Onion is local-only (Phase 16). The SMTP sign-in
  lives on the tester's machine, as an environment variable, as Phase 20's
  login credentials do. It is never saved with a run.
- **Recipient:** an address set per site.
  - For Emil's own testing, the default is `testforgeapp+<site>@gmail.com`.
  - That is also the inbox the site's own emails go to (scenario #7), so the
    subject carries a fixed tag a filter can separate.
  - A tester elsewhere sets their own address.
- **"The link to the results":**
  - A local tool's report link (`localhost`) opens only on the tester's
    machine.
  - So the email carries the summary itself (verdict, counts per area, the
    failures by name), plus the saved run's id and the local link.
  - Attaching the HTML export is an option the record weighs against the
    email's size.
- **Redaction:** Phase 20's rules apply. No credential, cookie or
  storageState value appears in any email.
- **When it sends:** after every run, or only scheduled runs (D5), or only
  failures. Emil's call in the record.
- **The confirmer's email (Phase 43, added 2026-10-19):** D8's confirmation
  stores a contact email. D25 uses it three ways:
  - **Default recipient:** the report email goes there unless the site sets
    another recipient. The tester and the confirmer are often different
    people.
  - **Expiry reminder:** a note before the confirmation runs out, so the
    caps and the active gate don't return mid-project unannounced.
  - **Notice of change:** an email to the confirmer whenever a confirmation
    is created or withdrawn. Nobody can then confirm in someone else's name
    without them hearing of it.

**D26, moving the local copies into WSL.**

*Why* (as it stood before D26 was built, 2026-10-27). Testsmith's checkout sits in a Windows folder
(`..\practice-software-testing`) mounted into Docker. Every file operation
crosses from Windows into Docker's Linux. The slow steps on each start are:
- Testsmith's `composer` service, with `composer install` and then
  `chown -R www-data /var/www` over all of `vendor/`;
- Angular's `npm install`.

with-bugs waits for composer to finish (bug 80's log folder; see
`scripts/toolshop-local/README.md`). One start took 10.5 minutes, and
TFP-211's took about 6. A first install took 20 to 25 minutes. Docker
recommends keeping bind-mounted code in the WSL filesystem on Windows.

*What the item covers:*
- **The checkout:** a WSL distribution (e.g. Ubuntu), with Testsmith
  cloned there at the pinned commit (`5a6ccc26`).
- **The scripts:** `start-toolshop.ps1` and `stop-toolshop.ps1` point at
  it, through a `\\wsl$\...` path or by calling `wsl docker compose`. A
  start is still one command from PowerShell.
- **The workarounds,** each re-checked and kept or removed with its reason:
  - `COMPOSER_PROCESS_TIMEOUT=0`;
  - the stderr log in `compose.local.yml`;
  - the bug-80 wait and `chown`. Composer's `chown` to uid 82 doesn't
    depend on Windows, so this one probably stays.
- **The proof that only speed changed:** on both copies, Standard's
  failure sets are the same as Phase 39's final runs, test by test. The
  score and every answer-key bug found are unchanged, bug 80 included.
- **Timings:** start times measured and recorded, first install and later
  starts. Run times are re-taken as the new baseline for Phase 43.
- **The README's start timings corrected.** "Later starts: about a minute"
  predates the bug-80 wait (2026-10-13); with-bugs now takes 3 to 10
  minutes. Corrected with the move, with the new numbers.

*The rule from now on* applies to every site Mr Onion hosts locally under
Docker, such as the-internet's local copy (Phase 39, TFP-158) and the
practice sites (`practice-site-targets-2026-10-19.md`). Its code lives in
WSL's Linux filesystem from the start.

**D27, the comparison benchmark.**

*Why:* Mr Onion's goal is to find every issue on a site. A comparable tool
run on the same target, with the same answer key, shows what Mr Onion
misses and what it finds that the other doesn't. That is measured, not
claimed.

*Not inside Mr Onion:* outside tools are yardsticks only. A third-party
plugin in a run would bring someone else's judgement into the verdict, an
update cycle Emil doesn't control, and licensing questions. Most of these
plugins also work from source code, while Mr Onion tests from the outside.

*When (Emil, 2026-10-20):* once Standard is complete, after D3 and D19. Run
at step 2 it would mostly point at Standard sets not yet written. Run at the
very end it could no longer change the order.

*What it covers:*
- **The tool:** "QA My App" on local with-bugs and clean. It reads the
  source, which the local copies have, and drives the pages in a browser.
- **The score:** with TFP-154's rule against
  `benchmarks/2026-10-06-toolshop-known-bugs/answer-key.md`. Every
  difference between the two tools is listed, bug by bug.
- **Each Mr Onion miss is tagged** against this register: "planned in Dx
  (or Phase N)" or "not planned". Only the unplanned misses become tickets or
  register items. They can reorder the Comprehensive and scenario steps that
  follow (Phase 44, D10, D7, D4).
- **What else is recorded:** each tool's false failures on clean, its run
  time, and its cost.
- **Where it runs:** local copies only, never a hosted site (Phase 43's
  rule).
- **Before installing:** read its permissions. Its access is marked
  "privileged": its own agents and hooks run on Emil's machine, and it can
  file defects to GitHub, which is turned off for the benchmark.
- **The output:** a short report under `benchmarks/`, with what Mr Onion
  should take from it, ticketed or added here.
- **Second yardstick (Emil, 2026-11-02): Playwright's Test Agents** —
  planner, generator and healer, in Playwright from 1.59 (Microsoft's
  Playwright team; they run with an AI host such as Claude Code). Run the
  same way, on the same copies, scored with the same rule, beside QA My App.
  Recorded as well:
  - **What the healer changes:** every test it repairs, and whether the
    repair made a failing test pass on with-bugs. A repair that turns a
    real defect green is a defect hidden, not a test fixed; Mr Onion
    deliberately reports a failure that survives regeneration (RUN-30), so
    a difference there is a design choice to show, not a Mr Onion miss.
  - **Against Mr Onion's reuse:** the healer is the nearest outside match
    to Mr Onion's stale-test regeneration (Phase 42), so the report
    compares the two directly.
  - **Not permanent:** a one-off comparison when Standard is complete;
    repeated only at a milestone (for example before 1.0), never a gate.
- **Later:** "E2E Test Generator" against `write-playwright-test`, and "A11y
  Enforcer" against D3's accessibility set, the same way, if D27 proves
  useful.

**D28, the security sweep of the model-code paths.** Done (2026-11-29):
`src/lib/gap-writer/` and `src/lib/candidates/` by TFP-292's two reviews;
`child-env.ts` and the paths that read model output into reports at Phase
45's Gate A (its record, under Gate A and TFP-230).

*Why:* model-written tests turn text read from a site into code that runs on
Emil's machine (Phase 42, batch 2 ruling 5). TFP-202 hardened that path. A
review that proves each finding with a failing test checks the hardening
before Phase 45 contains it and Phase 44 puts it to real use.

*What it covers:*
- **The zones:**
  - `src/lib/gap-writer/` (the writer's call, `code-check.ts`, `gap-run.ts`);
  - `src/lib/candidates/` (binding and applying);
  - `src/lib/run/child-env.ts`;
  - the paths that read model output back into reports.
- **Each finding:**
  - verified on the cited lines;
  - reproduced by a failing test;
  - recorded in a short register of what was reviewed and what was found.
- **The tool:** the "Verified Security Sweep" plugin, after reading its
  permissions, or the same procedure by hand. Code runs it; nothing is
  fixed in the sweep itself.
- **The output:** fixes become tickets before or inside Phase 45, and
  anything that changes the sandbox's design goes to Emil first.

**D29, retention for saved runs.** Settled by Phase 49's record, locked
2026-12-22; what follows is the question as it stood.

*Why (2026-10-21):*
- `runs/` holds 1,410 saved runs, 684 MB (652 MiB), kept forever.
- Half are under 46 KB and three quarters under 144 KB, but a run with
  failures carries videos and traces: two exceed 100 MB, the largest
  131 MB.
- Many are development and benchmark runs nobody reopens.
- A tester using Mr Onion daily meets the same growth.
- (The 278 MB cleared from `.playwright-runs` the same day was a different
  thing: the evidence folders of runs never saved, none of the 505 a saved
  run's id, and loose run files from before TFP-222's run folders. Its
  remaining leak is TFP-242, in R4.)

*What its decision record settles (Emil's choices):*
- **How long runs are kept:** for example, the last N runs per site, plus
  runs Emil pins.
- **Whether heavy evidence ages out sooner than the run:** for example,
  failure videos deleted after X days, traces and screenshots kept.
- **What is never removed:** runs a baseline, a benchmark or a candidate's
  evidence points to.
- **How it's done:** a "clear old runs" action on Phase 46's site lookup or
  run list, showing what it would remove before removing it. And whether it
  also runs automatically.
- **Where the record lives:** `runs/` sits in the repo folder (gitignored).
  Phase 42's data folder (`MRONION_DATA_DIR`) is where it belongs for a
  tester's install.

**D30, the solo performance pass.**

*Why (2026-10-21):*
- TFP-157 (Emil's ruling) makes the timed checks Not run on a capped host:
  load time, LCP, CLS and TBT, "not judged under the request cap", because
  the cap slows the loads they measure.
- So on any real site without Phase 43's confirmation, which is most
  real-site runs, Standard judges no load timing. Page weight and failed
  same-origin requests still run, as they don't depend on load speed.

*What it covers:*
- **A pass of its own:** the timed checks run after the rest of the run.
- **One visitor's load:** one worker, one page load at a time.
- **Uncapped for that load only:** the load one real visitor makes, which
  the cap's purpose (politeness, not the load of an attack) allows.
- **Measured before use:** on the local Toolshop and the capped hosted
  practice site. The results must match an uncapped run of the same
  checks within their bands' spread.
- **Designed with D3,** the rest of the Standard sets. D24's load-testing
  record must not overlap it.

**D12, for the R6 discussion.** The `crawl-and-classify-pages` skill is a
written copy of how `dom-snapshot.ts` classified a page on 2026-09-24:
- It never took in four later changes:
  - per-element visibility;
  - ARIA state;
  - drag-and-drop targets;
  - storage failure points.
- Phases 38 to 42 have changed introspection much more since then: label
  names, controls, `#/` routes, link inventories.
- It has never been run against a live browser.

Options:
1. Sync it, with a "last synced at commit X" marker and a check that warns
   when `dom-snapshot.ts` changes.
2. Make the skill describe the method and point to the code for the rules.
3. Retire it.

**D21, forcing TFP-169.** Probably, yes. TFP-208's fix (`decbfad`) found
that unit tests shared one folder that another run could change mid-start,
which is a likely cause of the same kind of start-up failure. A ticket
could try to reproduce it on purpose:
- start the case while another Playwright run starts on the same folder;
- delay the fixture's start-up;
- reset its first connection through a test-only switch.

If none of these reproduces it on the code after TFP-208, close it as
fixed by `decbfad`, and keep `3b44370`'s diagnostics in place.

## Also tracked elsewhere

- `scenario-gap-candidates-2026-10-19.md`: ten scenarios.
  - #8 sits in D7.
  - #9 sits in D10, and #3 and #4 overlap it.
  - R5's scenario-gaps record also carries D6's measurement.
- `practice-site-targets-2026-10-19.md`: the practice sites to run against.
- `post-phase-42-review-plan.md`: R5's three decision records (the Docker
  sandbox, app screens, scenario gaps) and TFP-206, TFP-209, TFP-210.
- `phase-39-run-concurrency-decision-record.md`: locked, next after TFP-208
  and TFP-210.
