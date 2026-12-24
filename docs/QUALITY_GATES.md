# Quality Gates and Evidence Rules

Status: living document, started 2026-10-01.

*Last reviewed 2026-12-25 (Phase 49 Gate B's second living-docs check); before that 2026-12-23 (its first), 2026-12-20 (the 0.6.0
living-docs check); §4's nightly rule added 2026-12-22.*

This page brings together, in one place:
- what counts as evidence in this repo;
- which gates stand between generated output and a verdict;
- how a piece of work is checked before it is called done.

It links to the records that hold the reasoning and does not restate it.
When a rule changes, change it at its source and update the link here in
the same commit (standing execution policy, rule 2).

## 1. What counts as evidence

- **A measurement, not an assertion.** A claim carries a number someone else
  can re-measure. See `docs/WORKING_AGREEMENTS.md`, "On measured evidence":
  "the repo should meet the bar it sells".
- **Raw evidence is committed.** `benchmarks/<date>-<name>/` holds the
  outputs and the script that produced them. `examples/` is committed too.
  `comparisons/` and `runs/` are gitignored, so anything a decision rests
  on is copied into `benchmarks/` or summarised in the decision record.
- **What an evidence folder keeps** (owner decision, 2026-12-20, when
  `benchmarks/` had reached 295 MB, most of it October's traces, screenshots
  and video). Committed evidence proves a claim; it isn't every byte a run
  produced.
  - **Always:** a README with the commit, the commands run and the counts;
    each failure's raw output; the summary data a decision rests on.
  - **Full raw logs:** for gate runs and for any run that failed, gzipped
    when a file is over 5 MB.
  - **Not committed:** traces, videos, screenshots in bulk, and repeated
    per-run logs that add nothing a summary doesn't. One a decision rests on
    is kept outside git (a GitHub release attachment), and its README gives
    where it is and its SHA-256, so it can still be checked.
  - **A folder over 10 MB** says in its README why.
  - What is already committed stays: removing it would mean rewriting the
    repo's history.
- **Every hand-classified failure is labelled.**
  `docs/decisions/data/labelled-failures.md` holds the verdict for each one
  (real, template error, model error, unclear), with its evidence, source
  run and status. A failure on a real site counts as explained only once it
  is recorded there.
- **The decide-before-measuring rule.** Before a measurement is taken, the
  rule for keeping or reverting the change is written down. That rule is
  then applied exactly as written and the result recorded either way.
  Nothing is tuned after the numbers are seen. The model is Phase 37
  Decision 4; Phase 36 Decision 7 is another example.
- **A test counts only if it could have gone red** (owner decision,
  2026-11-02). Three tiers, by kind of change:
  1. **Bug fixes: red first.** A test that reproduces the bug is written
     before the fix and shown failing on the unfixed code; the commit body
     quotes that failure, then shows the same test passing with the fix.
     Several of this project's defects (TFP-264's carry-over, the cap's
     early release in `4b7120b`) would have been caught sooner this way.
  2. **New or changed behaviour: proven red.** Test-first is encouraged. At
     minimum, each new test is shown failing with the change removed or on
     the previous commit (a mutant, a revert, a `git stash`), and the
     commit body says how and what it printed.
  3. **Exceptions are stated, never silent.** When a test can't be made to
     fail — unreachable code behind another check, docs, measurement
     sessions, behaviour-preserving refactors (which have
     `check:template-unchanged` and `behavior-preservation-verification`
     instead) — the commit body says so and names what checks the change
     instead.
  A test that has never been seen to fail is not evidence for the change it
  was written with. The `dont-stub-what-you-prove` skill covers the related
  trap: a test that stubs what it is meant to prove.
- **Standards references are copied from the source.** ASVS 5.0
  requirement IDs come from `github.com/OWASP/ASVS` (the 5.0 release), with
  the file and version recorded. They are never written from memory (Phase
  35 Decision 3).

### What the product reports, so its own reports stay honest

| Rule | Where it is set | Test plan |
| --- | --- | --- |
| A test that skipped itself, with a reason, is "Not run". It counts toward neither the pass ratio nor the recommendation (Option C). | Phase 34 Decision 7 | RPT-10, RPT-12 |
| If no test ran, there is no release recommendation and the badge is neutral. | Phase 34, GEN-44 follow-up | RPT-14 |
| A suite with nothing to run says "Nothing to run" and why, not "run failed". | Phase 36 Decision 3 | RPT-15 |
| Findings (hardening gaps, optional items) are not failures. | Phase 34 Decision 3; Phase 36 Decision 2 | RPT-11, GEN-52 |
| Coverage is honest: a gap is named, never rounded up to 100%. | Discovered-coverage report (`src/lib/report/discovered-coverage.ts`) | RUN-10, RUN-11 |
| A Comprehensive report ends with a fixed statement of what it did not test. | Phase 35 Decision 6 | RPT-16 |
| Generation gate verdicts are saved with the run and shown in its report. | Phase 34 Decision 8 | RPT-13 |

## 2. Model output gates

**Principle: detect and fall back, never rewrite** (Phase 30; restated in
Phase 37 Decision 3).
- A local-model suite that fails a gate is replaced by the template suite.
- The result is labelled `generatedBy: "fallback"` with a `fallbackReason`.
- The first rejection ends the check.
- Model output is never edited to make it pass.

**Every gate records a verdict** in one shape: `GateVerdict` in
`src/lib/generate/gates.ts` (Phase 34 Decision 8).
- Fields: gate, bar, measured, verdict (`kept` or `rejected`), evidence.
- Evidence is capped at 5 lines of 300 characters.
- Every bar today is zero (`countGate`). The same shape takes a score and a
  threshold if a calibrated gate is added later.

The gates run in this order, in `src/lib/generate/local-generation.ts`:

| Gate (as recorded) | What it rejects | Code | `fallbackReason` | Introduced | Test plan |
| --- | --- | --- | --- | --- | --- |
| time budget | No answer within `MRONION_OLLAMA_TIMEOUT_MS` (default 180 s) | `ollamaTimeoutMs`, `local-generation.ts` | `timeout` | Phase 30 (TFP-105) | GEN-24 |
| type check | Any TypeScript error against the project's Playwright types | `findTypeErrors`, `validate.ts` | `invalid_output` | Phase 30 (TFP-103 follow-up) | GEN-26 |
| unawaited assertions | A web-first assertion that is never awaited, so it never runs | `findUnawaitedAssertions`, `validate.ts` | `unawaited_assertion` | Phase 33 (TFP-110) | GEN-31 |
| promise to plain matcher | `expect(<Promise>)` followed by a matcher that doesn't retry. `.resolves` and `.rejects` are exempt. | `findPromisesToPlainMatchers`, `validate.ts` | `promise_to_plain_matcher` | Phase 37 Decision 2 (TFP-129) | GEN-56 |
| duplicate tests | Two or more tests with the same body after whitespace and comments are normalised | `findDuplicateTests`, `validate.ts` | `duplicate_tests` | Phase 37 Decision 3 (TFP-130) | GEN-57 |

Once a suite passes them, `src/lib/pipeline/generate.ts` merges it and records two more: **model code in its block** (the model's code, as placed, must be one function body, so it can't close its block and run outside the block's `test.skip`, and may hold nothing that runs as the file loads, which the skip doesn't reach; `invalid_output`; TFP-319, GEN-113), then **merged suite type check** (`invalid_output`).

Some fallbacks happen before any gate runs:
- `ollama_unreachable` (GEN-22);
- `ollama_model_missing` (GEN-23);
- `ollama_error` and `empty_completion` (GEN-25).

### The quality bar the gates don't cover

The gates catch failures that are mechanical. Quality is judged by reading.
- **Phase 33's category bar**, applied by reading each suite by hand. The
  current result for each category on the adopted model is GEN-54.
  `benchmarks/2026-09-30-gap-fill-fix/` holds the gap-fill result.
- **Known failures that need judgement, not yet gated:**
  - titles that don't match the test body (GEN-32's naming half);
  - a database test that never reloads;
  - guessed destinations such as `/dashboard`.

  These are left to the failure-triage gate deferred in Phase 34. That gate
  will be built on the labelled failure set.
- **Model tests in a Comprehensive run are kept outside the verdict**
  (Phase 35 Decision 5). They can count only after the labelled failure set
  shows they are trustworthy for that area. That will be a separate
  decision.

## 3. Template and run gates

- **Standard output stays unchanged.** A change that claims not to alter
  the template's output is checked by measurement: the output on fixed
  inputs must be byte-identical before and after. The regression policies
  of Phases 34, 36 and 37 set this, and so does Phase 35 Acceptance
  Criterion 1. Reading the diff does not count as a check. The check is
  `npm run check:template-unchanged -- <base-ref> [<head-ref>]` (TFP-137,
  GEN-58): 172 fixed inputs, 28 of them with page data, each ref's own
  generator, compared byte for byte. Exit 0 only when all are identical.
  Two of them run Comprehensive's generator, so a change to Comprehensive
  alone shows as different there. Every helper the generator can write into
  a suite is reached by at least one, and a unit test fails if a new one
  isn't (TFP-258, GEN-107); comments between a helper's declarations are
  the known exception.
- **A Dependabot pull request is merged only when it is measured like any
  other change** (TFP-273, `.github/dependabot.yml`). PR Validation (lint,
  dead code, the old-name check, build, smoke) and CodeQL pass on it; checked out locally after `npm ci`,
  `npm run test:unit` and the regression suite (`npm run test:regression`,
  which CI runs only by hand) pass, with their counts in the merge commit.
  A failure is either explained there, with the output, or the pull request
  is closed and the update ticketed. `check:template-unchanged` is not
  evidence here: both refs link the working tree's one `node_modules`, so
  for a pull request that changes only `package.json` and the lockfile it
  compares the same code against itself and is always identical. A major
  update gets its own pull request and is judged on its own. A Next.js
  minor or patch arrives in a pull request of its own, with `react`,
  `react-dom` and `eslint-config-next`, and gets a ticket; a Next.js major
  isn't proposed at all (it needs a decision record). What each
  held-back update waits on is the watch list in
  `docs/decisions/dependency-upkeep-2026-11-08.md`.
- **Form-submitting tests run only with `MRONION_INTERACTIVE=1`** (GEN-44).
- **A healthy real site doesn't turn red because of the template's own
  mistakes** (Phase 36 Decision 1, GEN-50). Every false failure found goes
  into the labelled failure set.
- **The run stays polite on other people's hosts.** On any host that isn't
  a local development host and has no ownership confirmation, a run uses at
  most 3 workers sharing 5 requests per second, counted at the site's
  server (Phase 39 Decision 10, RUN-42; it replaced Phase 35 Decision 2's
  one worker). A Comprehensive run covers 20 pages by default (Phase 35
  Decision 2, RUN-23).
- **The passive security level sends only page loads**, plus one probe for
  a page that cannot exist. A test that records every request proves this
  (Phase 35 Decision 3, TFP-133).
- **A read-only test that interacts sends only safe requests (GET, HEAD,
  QUERY) and submits no form.** It runs its interaction under the request
  guard, which aborts anything
  else and fails the test as a guard breach, naming the request or the form
  (Phase 41 Decision 3, amending Phase 38 Decision 1; TFP-181, RUN-27).
- **Active security testing needs a typed confirmation of ownership or
  permission** (Phase 35 Decision 8): built in Phase 43 as the active gate,
  released in 0.5.0; each active test is Not run unless the host is local
  or covered by the site's confirmation with its active tick.

## 4. Phase and ticket gates

### Screens (owner decision, 2026-11-19, from Phase 46's Gate B walkthrough)

Red-first tests prove a screen does what was specified. Phase 46's
walkthrough found 13, then 10 more, things nobody had specified, or that
no automated browser shows. Three rules catch those earlier:

1. **Wireframes before building a new screen.** The planning session
   draws each new screen, low-fidelity, in each of its states (empty,
   filled, refused, loading, done), and the owner approves them with the
   decision record. A small change to an existing screen needs none.
2. **A first look after the first screen ticket** of a phase: the owner
   walks that screen in his own Chrome before the next screen is built.
3. **Every screen ticket answers the screen checklist** in its
   acceptance criteria, and names which items only the owner's Chrome can
   show:
   - **getting around:** the shared header, the way back, and whether a
     link leaves the page (and loses work) or opens over it;
   - **state:** what survives a refresh or a trip to another page;
   - **errors:** shown beside the field and next to the action, in the
     screen's own words, never an API name;
   - **required fields:** marked, and checked by the browser before
     sending;
   - **autofill:** off where a suggestion is wrong or would list sites;
     checked in the owner's Chrome, since automated Chrome doesn't
     autofill;
   - **layout:** at a normal window size, each field beside the action it
     belongs to, dialogs centred;
   - **keyboard and screen reader:** reachable, named, focus moved to
     what needs attention;
   - **cost:** anything shown during a run (animation, blur) checked
     for its effect on the run's own timing in a visible browser
     (TFP-301).

- **A design check before building, scaled to risk** (owner decision,
  2026-12-03, D61; from TFP-230: its High, a model's body escaping its test,
  came from a question Phase 45's "Review before building" never asked, and
  most of its follow-ups from owner decision 1, made mid-build and found one
  at a time by running things). For a security ticket, a phase's first
  ticket, or a ticket built on a new owner decision, the planning session
  writes, and the owner accepts, before Claude Code starts:
  1. **The invariants and how each is enforced,** against every route that
     can break them. For example, "model text never runs on the host",
     listed against every place model text is joined into a suite.
  2. **An attack list, written as the red-first tests:** how untrusted input
     could leave its slot (close its block, break its quote, plant a part
     the record trusts) or reach where it mustn't. Each attack is a test
     before the code exists.
  3. **Each decision's consequences:** what changes for the tester, what
     moves (to the sandbox, Not run), what's lost, what fails without
     Docker or a network.
  4. **A review of the plan itself,** by a fresh-context reviewer or
     `/ponytail-review`, before any code.

  A new owner decision made mid-build stops the build for a short
  consequences check (3 above) before it's built on. A small ordinary ticket
  keeps its backlog entry only. First used on TFP-231.
- **The sandbox's overhead doesn't creep up** (owner decision, 2026-12-08,
  Phase 45's Decision 6 as amended; TFP-317). At the last gate of any ticket
  or phase that changes the sandbox, its proxy or relay, or the gap checks,
  the per-check overhead is measured again with TFP-231's harness under its
  rules, on the machine the baseline was taken on. A median more than 10 %
  above the recorded baseline fails the gate. A different machine gets a
  baseline of its own.
- **Milestone gates.** Each decision record ends with "Suggested Milestone
  Gates". Code is not pushed past a gate until the gate has been
  independently verified. The current handover in `docs/` says which gate
  is next.
- **Standing execution policy** (`docs/decisions/product-roadmap.md`, from
  Phase 18):
  - a defect found while building or verifying a ticket is fixed in that
    ticket;
  - documentation lands in the same commit as the work it describes.
- **Test-plan cases land with their code**, in their area's file under
  `docs/test-plan/` (`TEST_PLAN.md` is the index), as each record's
  Regression Policy requires.
- **Status lines match git.** When a phase closes, its record's status line
  is reconciled with what git shows. Phase 36 reconciled ten records.
- **Docs that must stay true, at every phase's last gate and before every
  version tag** (owner decision, 2026-11-21, after a claim audit found
  Phases 43, 46, 47 and 48 completed without them; extended to version tags
  2026-11-23, after 0.5.0 and 0.5.1 shipped between phases and left most of
  that week's findings). Before a phase's last gate is passed, and before a
  version is tagged, each doc
  in `WORKING_AGREEMENTS.md`'s "Docs that must stay true" table, plus
  `SECURITY.md` and `CHANGELOG.md`'s `[Unreleased]`, is read for claims the
  phase or release made false ("not built", "not started", "in progress",
  "not yet in a tagged release", a count or a default it changed), and each is fixed or its last-reviewed date says it
  was checked. Search the whole doc, not only the section the phase added
  to: a new section can leave an older line saying the opposite. The gate
  report lists the docs checked. A mechanical check for the status
  phrases, `npm run check:doc-status`, is planned (TFP-302, not built
  yet); once it exists it won't replace the read. One exception: a
  release that carries a security fix whose advisory isn't published yet
  updates the public docs about that fix when the advisory is published,
  not before; the tag's report says which docs wait for it.
- **A green nightly before a phase's last gate and every version tag**
  (owner decision, 2026-12-22, after 0.6.0 was tagged with the nightly red
  since 2026-12-08, and a stale test the nightly had caught on 2026-12-12
  was found again by Gate B's final run on 2026-12-20). The latest nightly
  on `main` has passed, on a commit with no code change after it; if there
  isn't one, it is dispatched. Otherwise the gate report names each failing
  job, its cause and the raw line that shows it, and the owner accepts each
  one by name. "The nightly is red for a known reason" without that isn't
  enough: a red night hides the next failure. Rejected: no exceptions,
  which would let an outage at GitHub or npm block a release.
- **Independent review at a phase's last gate** (owner decision,
  2026-11-29). The phase's last pull request gets an independent review
  before the gate is passed: Claude Code Review at its Deep level where the
  plan includes it, otherwise `/code-review` in a fresh session given only
  the diff and the phase record's acceptance criteria, never the reasoning
  that produced the work. The gate report lists its findings, each fixed
  or ruled on by the owner. Ordinary tickets keep the fresh-context review
  in `CLAUDE.md` ("Before reporting a ticket done"). Agents that push or
  approve on their own (PR Steward, Claude Approvals, `/ship`'s watch) are
  not used here: a fix still needs its failing test first (§1), and only
  the owner passes a gate.
- **Two reviews, then the full suites, for a phase's last gate and every
  security ticket** (owner decision D60, 2026-12-02, after
  `/ponytail-review` found TFP-312 and then a defect in TFP-312's own fix,
  each missed by fresh-context reviews). The implementing session runs both
  reviews on the diff before stopping for verification:
  `/ponytail:ponytail-review` (Ponytail's mode off) and the fresh-context
  `/code-review`. The order:
  1. both reviews;
  2. each High and Medium finding fixed, red first (§1);
  3. `/ponytail-review` again if a fix changed code;
  4. then, once, on the final code: the full unit suite, the full
     regression run and `check:template-unchanged`.

  If code changes after the reviews, the reviews run again on that change.
- **Commits** follow Conventional Commits and give the reason for the
  change, the alternatives that were rejected, and what the change does not
  do.

## 5. Independent verification checklist

Use this for every "done" report before a gate is passed. The builder's
report is a claim; this checklist turns it into evidence.

1. **The commits exist.** Run `git log` and `git show --stat` on the
   reported hashes. Check the changed files match the report and nothing
   outside the ticket changed. Run `git status -sb` to see what is pushed.
   When another agent is using the repo, use `git --no-optional-locks`, so
   no `index.lock` blocks its commits.
2. **Re-run the tests.** Count passed, failed and skipped yourself, and
   compare with the reported counts. A skip needs its reason.
3. **Type check and lint:**
   - `node node_modules/typescript/bin/tsc --noEmit -p .`;
   - eslint on the changed files.
4. **Measure output changes on fixed inputs.** For the template generator,
   run `npm run check:template-unchanged -- <base> <head>` (TFP-137).
   Where the output should not change, require byte-identical output.
   Where it should change, show the difference and check it is the
   intended one.
5. **Read model output by hand** against Phase 33's bar, and record the
   result for each category.
6. **Check that each new test could have gone red** (section 1's three
   tiers): a bug fix's reproduction failing before the fix, a behaviour
   change's test failing with the change removed, or a stated exception.
   Where the report gives no such evidence, ask for it, or produce it by
   reverting the change locally.
7. **Check each acceptance criterion separately.** Mark each one met, not
   met, or not checkable here, with the reason.
8. **Check the docs landed in the same commit:** test-plan case, record
   status, roadmap, handover.
9. **State the limits.** Say what couldn't be verified, and where it can
   be. For example, the verifier's VM has Node 22 and no Chromium, so the
   real-browser tests skip there and run on the local dev machine.
10. **Fix defects in the ticket.** Any defect found goes back to the builder
   in that ticket before the gate passes.
11. **Record the verdict** in the record's status line, the roadmap and the
    status audit, so the next session does not have to verify the work
    again.

12. **Attack a trust boundary; don't only confirm it** (D61, from TFP-230's
    verification, which tested a model's titles escaping their quotes but
    not its bodies escaping their tests). For each place untrusted text is
    joined into code, a command or a path, try to make it leave its slot,
    with the project's real functions, before passing the ticket.
13. **Check each layer of a defence on its own.** Remove one layer and show
    the others still stop the attack. A layer that checks against data the
    attack can write (a record built from the merged suite) isn't
    independent of it.
14. **The evidence postdates the last code change.** Compare the newest
    changed file's time with each full run's end; a run before the last
    change doesn't count.

The generic method behind this list is the `agent-report-verification`
skill. For refactors that claim unchanged behaviour, it is
`behavior-preservation-verification`.

## 6. Known gaps in this system

- **Closed 2026-10-01 by TFP-137: the fixed-input harness wasn't in the
  repo.** It is now `npm run check:template-unchanged` (sections 3 and 5).
  What follows is the gap as it stood: The 144-input generator
  scripts used to prove Standard output unchanged exist only on the
  verifier's side. One of them reads
  `benchmarks/2026-09-29/content-profile.json`. Until they are committed,
  nobody else can repeat that check. This is tracked as TFP-137 in the
  Phase 35 record, which names the command in sections 3 and 5 and closes
  this gap.
- **Model failures that need judgement aren't gated** (section 2).
- **The local model call is never retried.** A single timeout falls back to
  the template.
- **Live checks need the local dev machine.** Real-browser and live-site checks
  can't run in the verifier's VM.
