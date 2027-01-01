# Small items after 0.7.0

Date: 2026-12-25
Scope: small tickets before the icon (D96): D90's fix, D92, the Allure
upgrade and, added 2027-01-01, the last two audit findings, template fixes
reaching saved tests, and the page details real runs lose. One at a time.
None is a phase. TFP-338 was then replaced by Phase 50.

Status: **Proposed by the planning session; accepted when Emil sends the
pointer (2026-12-25).** TFP-336 and TFP-337 were agreed by Emil on
2027-01-01. **TFP-333 to TFP-336 are done and verified the same day, with no
defect found:** `65bbe2e`, `88959f8`, `56a40e4` and `b69edd8` (PRs #195, #196,
#197 and #199). See "Verification" below. Merged to `main` the same day
(`de64e17`); nightly #109 on `51f0b63` passed. **TFP-338 is
replaced by Phase 50** ([`phase-50-approved-suite-proposal.md`](phase-50-approved-suite-proposal.md),
Emil, 2027-01-01) and was not built. **TFP-337 waits for
that phase's Gate A.**

## TFP-333 — Two usability checks that judge the wrong thing (D90)

- **Priority:** P1 · **Labels:** `bug`, `templates`
- **Problem it solves:** D90's look (2026-12-25, read only) found both
  repeated failures on Mr Onion's own page are template errors. The
  planning session confirmed both in the code.
  - **"uses non-generic guidance text"** failed in 159 of 159 runs on a
    `role="switch"` checkbox: `getRole` (`dom-snapshot.ts`) goes by the
    input's type and never reads `role`, so the test looks for a checkbox
    that isn't there. "form element check" fails the same way (149 runs).
    The check also reads `textContent`, which is always empty for an
    input, so it could never find a generic label on one.
  - **"primary actions are reachable without scrolling"** takes the first
    five form or action elements in page order. Nothing makes them the
    primary ones: it failed on the "Fast" option, and never looked at
    "Generate test suite".
- **Scope:**
  - an element's own `role` is used when it has a valid one, else the
    role its type gives, for every element and not only inputs;
  - the guidance check reads what names the control: its label,
    `aria-label` or placeholder for a field, its accessible name for a
    button or link;
  - the scrolling check looks only at a form's submit button, and is
    written only where there is one. **It is a finding, not a failure:** a
    long form with its button at the end isn't broken, and usability
    improvements are findings (`docs/CI_INTEGRATION.md`).
- **Acceptance criteria:**
  - red first: a labelled switch with no id is found and passes; a field
    labelled "Click here" fails; a long form's submit button below the
    fold is a finding and the run still passes;
  - invalid, empty and several-valued `role` attributes behave as the
    browser treats them;
  - on Mr Onion's own page, a Standard usability and functional run in a
    temporary folder has neither false failure;
  - `check:template-unchanged` differs only in these checks, each
    difference read by hand;
  - both Toolshop copies: a usability run has no new failure that isn't
    real;
  - both patterns are recorded in `data/labelled-failures.md`.
- **Dependencies:** none.

## TFP-334 — Show Docker's own reason when a sandbox won't start (D92)

- **Priority:** P2 · **Labels:** `bug`, `sandbox`
- **Problem it solves:** `sandbox.ts` keeps the last two lines of Docker's
  message, a blank line and "Run 'docker run --help'…", so the tester
  reads "start Docker Desktop" with no cause. The proxy's start does the
  same.
- **Scope:** keep Docker's `docker: …` line, as `cpuRefusal` finds it, in
  both places. "Start Docker Desktop" is said only when Docker isn't
  answering.
- **Acceptance criteria:** red first with a real refusal from Docker (for
  example an image that doesn't exist); the reason is shown in the run's
  output and beside each Not run test; no home path or secret in it.
- **Dependencies:** none.

## TFP-335 — Upgrade Allure, clear the last two alerts

- **Priority:** P2 · **Labels:** `dependencies`
- **Problem it solves:** Dependabot's #147 (glob) and #150 (minimatch), both
  moderate and development only, wait on Allure
  (`dependency-upkeep-2026-11-08.md`, W1, W9 and W10). Allure 3.34.1 asks
  for glob 15.
- **Scope:** `allure` and what it brings, nothing else. Update W1, W9 and
  W10.
- **Acceptance criteria:** both alerts close; `npm audit` has none from
  this chain; a smoke and a regression Allure report are built and opened;
  `npm audit --omit=dev` stays at 0.
- **Dependencies:** none.

## TFP-336 — Clear the last two audit findings

- **Priority:** P2 · **Labels:** `dependencies`
- **Problem it solves:** after TFP-335, `npm audit` still has two findings,
  both development only: js-yaml 4.3.2 through ESLint (GHSA-2xrw-5p2q-h55j,
  high, fixed in 4.3.3; no Dependabot alert) and minimatch 11.0.19 through
  typescript-eslint (Dependabot #157, moderate, fixed in 11.0.25). The watch
  list (W7) makes a new high finding a ticket.
- **Scope:** the lockfile only: js-yaml to 4.3.3 or later in 4.x, and
  typescript-eslint's minimatch to 11.0.25 or later in 11.x. No override and
  no other package. It replaces Dependabot's #192. Update W1 and W9.
- **Acceptance criteria:** `npm audit` and `npm audit --omit=dev` both find
  0; `package.json` is unchanged; the lockfile diff holds only these two
  packages and what they need; eslint, knip and the build pass; #157 closes
  once it is on `main`.
- **Dependencies:** TFP-335.

## TFP-338 — A template fix reaches a site's saved tests (D69)

**Replaced by Phase 50 (Emil, 2027-01-01); not built.** Its plan review found
that many saved tests hold page content, not three, and Emil then decided
that only a person changes a saved suite. Kept as it was written, for the
record.

- **Priority:** P1 · **Labels:** `bug`, `generate`, `sandbox`
- **Order:** before TFP-337 and before the next version tag.
- **Problem it solves:** a saved test is reused until its page type's
  structure changes, so a corrected check never reaches a site that already
  has a saved suite. D69 was to be settled before the next template change;
  TFP-333 was that change, and this was missed. Measured by the planning
  session on `51f0b63`: after the template's text for a test changed, the
  saved text was still used. It stayed on the host for 20 generations of the
  site, then moved to the sandbox (Not run without Docker), as
  `provenance.ts` keeps a site's last 20.
- **Owner decision (Emil, 2027-01-01):** when Mr Onion's own version of a
  saved test has changed, the new version is used, unless a person edited the
  test. The report says how many were updated.
- **The trap in it:** three saved tests hold what the page said when they were
  saved: "keeps page title stable", "keeps meta description stable" and "keeps
  heading structure stable". Their text differs whenever the page's does, with
  the template unchanged. Taking the new text whenever it differs would make
  them pass whatever changed. So the saved text is replaced only when **Mr
  Onion** changed, never because the page did.

### Scope

- **A template stamp:** one value for the code that decides a test's text (the
  generator, inspection, and what they import), checked in. A unit test
  recomputes it from those files, without comments or line-ending
  differences, and fails with the command that updates it. The saved suite's
  manifest records the stamp it was written with.
- **Same stamp:** everything as today.
- **Another stamp, or none** (a suite saved by 0.7.0 or earlier): each
  unedited saved test whose text differs takes this generation's text and is
  counted as updated. One whose text is the same is left as it is.
- **The report** says how many tests were updated because Mr Onion changed,
  and names each updated title, description or heading test whose expected
  words changed, since a change to the site at the same moment would
  otherwise pass unseen.
- Rejected: Mr Onion's version and commit as the stamp, as every commit in a
  source checkout, docs included, would reset those three tests. Comparing
  with a suite written again from the saved page data, as it can't see a
  change in inspection, which is where TFP-333's role fix is.

### Design check (`QUALITY_GATES.md` §4)

**Invariants, and what enforces each**

1. *Only text the generator wrote this generation is recorded as Mr Onion's.*
   `generate.ts` and `stale.ts` go on recording the generator's suite before
   anything is merged in (TFP-312). This ticket doesn't touch what is
   recorded, and nothing read from a saved suite, the stamp included, can make
   a test trusted.
2. *A person's edit is never replaced.* The edited check comes first, as now,
   whatever the stamp says; an edited test stays the sandbox's.
3. *A change on the site is never hidden while Mr Onion is the same.* With an
   equal stamp, no saved text is replaced on an unchanged page type.
4. *Model-written tests gain nothing.* Gap tests, candidates and promoted
   entries keep today's rules and run only in the sandbox.

**Attack list: each is a failing test before the code**

1. A saved suite whose manifest carries the current stamp and a planted body
   under a template test's key: the body is not recorded as Mr Onion's.
2. The same with an old stamp: the planted body is replaced by the
   generator's text.
3. A manifest whose stamp is missing, empty, a number, an object or very long:
   read as "another stamp", with no error and nothing of it in the report.
4. A hand-edited test, with an old stamp: kept word for word, in the sandbox.
5. A gap test saved under a template test's key, with an old stamp: it doesn't
   reach the host.
6. The page's title changes with an equal stamp: the saved title test still
   expects the old title, and fails.
7. The title changes together with an old stamp: the test is updated, and the
   report names it.

**What changes for the tester**

- After an upgrade that changed the checks, the first run of each saved suite
  updates its tests. Results can change with no change to the site, and the
  report says so.
- Once per such upgrade, the three content tests start again from the page as
  it is then.
- Updated tests run on the host and need no Docker.
- An older Mr Onion used on the same data folder drops the stamp; the newer
  one then updates again. Nothing is lost but those three tests' saved words.

### Acceptance criteria

- the attack list above, red first;
- a suite saved by `v0.7.0` for a page with a `role="switch"` checkbox, then
  run on this code: both of TFP-333's checks pass, on the host;
- a second run straight after updates nothing;
- the re-check of failing reused tests (TFP-191) still works after an update;
- changing a generator or inspection file without updating the stamp fails
  the unit test; changing only a comment doesn't;
- `check:template-unchanged` is 172 of 172 identical;
- both reviews, as a security ticket; `SECURITY.md`, `CHANGELOG.md` and the
  test-plan cases in the same commit.
- **Dependencies:** TFP-333 to TFP-336 merged (done).

## TFP-337 — Real runs lose what inspection records about forms and buttons (D101)

- **Priority:** P1 · **Labels:** `bug`, `generate`
- **Problem it solves:** `normalizeContentProfile` (`normalize.ts`) rebuilds
  each element field by field and leaves out `form` (TFP-160), `position` and
  `occurrence` (TFP-163). Every real run goes through it, so the form checks
  use their fallback for older page data, and a button with the same text as
  an earlier one is looked up as the first. Those fixes' own tests passed
  because they gave inspection's output straight to the generator. Found by
  Claude Code during TFP-333; the planning session confirmed it in the code.
- **Scope:**
  - the three fields are kept, in the shape inspection gives them;
  - page data comes in with a request, so each is checked as the other
    fields are: wrong types are dropped, counts are whole numbers of 0 or
    more, and lists and text have a limit;
  - a test that fails when inspection records an element field that
    normalising drops without that being stated, so the next one can't be
    lost the same way.
- **Acceptance criteria:**
  - red first, through the path a run takes (inspect, normalise, generate,
    run): a form with a missing field is named in the failure, and the
    second of two same-text buttons is the one tested;
  - a form's action, method or field name holding quotes, a backslash, a
    line break or `${` can't leave its string in the generated suite;
  - older page data without the fields still gives today's fallbacks;
  - `check:template-unchanged`: each difference read by hand;
  - before and after on Mr Onion's own page and both Toolshop copies, by
    test name: each new failure is real or is fixed in the ticket, and each
    is recorded in `data/labelled-failures.md`.
- **Dependencies:** Phase 50's Gate A, as this changes what saved tests check.

## Verification, 2027-01-01 (planning session)

- **Checked:** the commits and PRs on GitHub, every workflow green; the
  tests that prove TFP-333, red on `65d0d1b` and green on `49fe480` (TFP-335
  before the rebase; the code is the same as `56a40e4`'s), in a
  real browser; the template check, 172 of 172; `tsc`, eslint and knip;
  `npm audit`, 2 findings and 0 with `--omit=dev`; DOMPurify 3.5.0 in all
  four report bundles; on a real engine, that a container's stderr no longer
  reaches what is read as Docker's words.
- **TFP-333's live runs, by test name** (`cf33392`,
  `benchmarks/2027-01-01-tfp-333-live-runs/`), recounted from the raw
  records: D90's two false failures are gone and nothing newly fails on any
  of the three sites.
- **TFP-336:** after a fresh `npm ci`, both audits find 0.
- **The full suites on `b69edd8`** (`de64e17`,
  `benchmarks/2027-01-01-small-items-full-suites/`), recounted from the
  logs: unit 1,417 passed, 0 failed, and the same 7 skips as Phase 49's
  Gate B; regression 194 passed; template check 172 of 172 against
  `v0.7.0`; the real `runs/` unchanged.
- **Not run by the planning session:** the sandbox's Docker tests, whose
  image couldn't be downloaded there. They passed in the full suites.
- **Ruled:** links and buttons named by their own text stay out of the
  guidance check for now (D100). Dropping the test container's stderr stands:
  it closes a way for a test to put words in Docker's mouth. Clearing W2
  stands.

## Checks

- Each ticket: its related tests, `/ponytail-review` and a fresh-context
  `/code-review` before its PR. A lockfile-only ticket needs no
  `/ponytail-review`.
- The full suites run once, after TFP-336 and before the merge, and the
  nightly on `main` after it.
- TFP-337 has its own run of the full suites, or shares Phase 50's.
