# Report standards backlog (2026-11-29)

Status: two tickets, neither placed (owner, 2026-11-29). From a planning
session that compared Mr Onion's report with the ISTQB Foundation Level
syllabus (v4.0.1, 2024) and ISO/IEC/IEEE 29119-3:2021 (test documentation).
Register items: D58 (TFP-310) and D59 (TFP-311).

Most of the report already matches what those describe for a test
completion report: a summary, execution results with evidence, coverage,
what wasn't tested and why, and new, known and fixed failures against a
baseline. The defect report is the exception (TFP-310). Two things a
reader trained on ISTQB looks for are missing: where the expected results
come from, and which test techniques were used (TFP-311).

---

## TFP-310 — Defect severity from the check, priority left to the tester, and IDs that stay the same

- **Status:** Not placed (owner, 2026-11-29). The owner decisions below
  are settled before it is built.
- **Seen (code at `6d3a08d`, `src/lib/report/defects.ts`):**
  1. **Severity is guessed from the failure message.**
     `severityFromMessage` makes a defect Critical when the message
     contains `security`, `https`, `500`, `crash` and the like, Major when
     it contains `timeout`, `locator` or `expect(`, and Minor otherwise. So
     the rating follows the wording of the error, not what failed: an
     accessibility failure axe rates `critical` comes out Major (its
     message contains `expect(`), and any check whose message happens to
     say "security" comes out Critical. The Comprehensive accessibility
     checks already read axe's own `impact`
     (`src/lib/generate/comprehensive-accessibility.ts`); the defect report
     doesn't use it.
  2. **Priority is a copy of severity** (`priority: severity`). In the
     ISTQB syllabus (§5.5) severity and priority are separate fields, and
     priority is a business decision, so a tool can't know it.
  3. **Defect IDs are positional** (`BUG-001`, `BUG-002`, … in failure
     order), so the same failure gets a different ID in the next run, and
     an ID can't be quoted across runs or in a baseline comparison.
  4. **No test covers any of it:** there is no `defects.test.ts`, and
     neither `severityFromMessage` nor `buildDefects` appears in a test.
- **Scope:**
  - **Severity comes from the check.** Each generated check carries its
    rating as a Playwright annotation (`{ type: 'severity', description }`,
    beside the existing `page` and `gate` annotations), set by a rule per
    check family: for accessibility, axe's own impact; for performance,
    the Core Web Vitals band; for the rest, a fixed rating per check
    agreed in the owner decision below. The report reads the annotation.
    A test without one (an older saved site-suite unit, a library entry,
    a hand-edited test) is **Unrated**, shown as such, never guessed.
    `severityFromMessage` is removed.
  - **Priority is the tester's.** The defect record's priority is
    "Not set" by default in `report.json`, the HTML export and the app,
    and is never derived from severity. Setting it from the app is out of
    scope (below).
  - **Stable IDs.** A defect's ID is built from its test's ID and page
    (the format is an owner decision below), so the same failing test
    keeps the same ID run after run, and the baseline log can name it.
  - **The defect record gains the ISTQB §5.5 fields Mr Onion can fill:**
    expected and actual results where the failing assertion states them,
    the test object (base URL and page) and the environment (Chromium and
    Mr Onion versions, already in the run record), referenced from each
    defect.
  - The summary's counts by severity include Unrated.
  - Docs in the same commit: the RPT area of the test plan
    (`docs/test-plan/RPT.md`), the README's report description if it names
    severities, and `CHANGELOG.md` `[Unreleased]`.
- **Owner decisions before building:**
  1. The severity table: one row per check family (functional, links,
     accessibility, performance, security, SEO, layout, spelling,
     keyboard), with its rule or fixed rating. Suggested start for
     accessibility: axe `critical` → Critical, `serious` → Major,
     `moderate` and `minor` → Minor.
  2. The ID format, for example `BUG-` plus the test ID plus a short hash
     of the page path (`BUG-TFAC-006-3f2a`).
- **Out of scope:** setting priority in the app, or keeping it between
  runs (a later item if wanted); changing which checks run or how they
  pass or fail; usability and SEO findings, which aren't defects.
- **Acceptance criteria:**
  - **Red first:** a unit test with two failures, an accessibility one
    whose axe impact is `critical` and whose message contains `expect(`,
    and a functional one whose message happens to contain `security`.
    On today's code it rates them Major and Critical; after the change,
    Critical (from the annotation) and the functional check's agreed
    rating. Quote the failing run in the commit body.
  - No severity is derived from message text anywhere
    (`severityFromMessage` is gone, and a search for it finds nothing).
  - Every check family in the agreed table carries its annotation: a test
    over the 172 template inputs finds a `severity` annotation on every
    generated test, or the test is listed as deliberately Unrated.
  - Priority is "Not set" in `report.json`, the HTML export and the app,
    for every defect.
  - The same failing test in two runs has the same defect ID (a test with
    two runs), and two different failing tests never share one.
  - A defect whose assertion states expected and actual values shows
    both.
  - `check:template-unchanged` differs only by the new annotation lines,
    owner-accepted, and `check:old-name` passes.
- **Dependencies:** none. Placement is an owner decision (register D58).

---

## TFP-311 — The report states its test basis and oracles, and the techniques used

- **Status:** Not placed (owner, 2026-11-29). The owner decision below is
  settled before it is built.
- **Seen (code at `6d3a08d`):**
  1. **The report never says where its expected results come from.** In
     ISTQB terms the test basis is what tests are derived from, and the
     test oracle is what says whether a result is right. Mr Onion has no
     specification of the site: its tests come from the live site (the
     crawl, page types and inspection), and its expected results come from
     published standards and rules (WCAG 2.2 A and AA through axe, the
     Core Web Vitals bands, HTTP status and link health, OWASP ASVS 5.0
     for the security checks, the spelling dictionaries) and from the
     site's own other pages (layout consistency). That is a strength for
     a tool meant to test any site, but a reader can't see it, and nothing
     tells them that requirements specific to the site aren't tested.
  2. **Techniques are recorded only as code comments, and only in a
     few places.** Nine `// ISTQB: …` comments in six generator files
     (`api-fields.ts`, `comprehensive-accessibility.ts`,
     `security-probes.ts`, `mock/controls.ts`, `mock/layout.ts`,
     `mock/spelling.ts`) name error guessing, state transition testing,
     equivalence partitioning and decision table testing. The report
     can't read comments, so it can't say which techniques a run used.
  3. **There is a pattern to follow.** The security checks already carry
     `asvs` annotations that the report collects per test (Phase 35,
     `src/lib/report/types.ts`).
- **Scope:**
  - **A "Test basis and oracles" section** in the report (`report.json`,
    the HTML export and the app's summary): the test basis (this site as
    crawled and inspected, with the pages and page types, already in the
    report), the oracles each area used (the list above, per area that
    ran), and one plain line that requirements specific to this site
    aren't tested unless a tester adds tests for them. The wording is
    generated from the areas that actually ran, never a fixed paragraph.
  - **A `technique` annotation on every generated test**, beside `page`
    and `gate`, using the ISTQB v4.0.1 names: equivalence partitioning,
    boundary value analysis, decision table testing, state transition
    testing, statement testing, branch testing, error guessing,
    exploratory testing, checklist-based testing. Most checks run against
    a published rule set are checklist-based. The nine comments become
    annotations; the comments can stay or go.
  - **A "Techniques used" summary** in the report: each technique with
    its number of tests and how many failed; tests with no annotation
    (an older saved site-suite unit, a library entry, a hand-edited test)
    are counted as "Not recorded", never guessed.
  - Docs in the same commit: the RPT area of the test plan
    (`docs/test-plan/RPT.md`), the README's report description, and
    `CHANGELOG.md` `[Unreleased]`.
- **Owner decision before building:** the technique table, one row per
  check family, the same rows as TFP-310's severity table, so both are
  settled in one sitting.
- **Out of scope:** tests derived from a site's own requirements or
  specification (a different feature: a tester's own test basis);
  changing which checks run; Comprehensive runs' own sections beyond
  listing their techniques and oracles the same way.
- **Acceptance criteria:**
  - **Red first:** a test over the 172 template inputs that fails today
    because generated tests carry no `technique` annotation, and passes
    once every generated test carries one from the agreed list (or is
    listed as deliberately "Not recorded").
  - A run's report lists the oracles of exactly the areas that ran: a run
    of only the accessibility area names WCAG 2.2 and axe and not the
    Core Web Vitals bands (a test with two runs of different areas).
  - The report states that requirements specific to the site aren't
    tested, in the summary, not only in the export.
  - The "Techniques used" counts add up to the run's planned tests,
    "Not recorded" included.
  - `check:template-unchanged` differs only by the new annotation lines
    (and the removed comments, if removed), owner-accepted, and
    `check:old-name` passes.
- **Dependencies:** none. Best settled together with TFP-310 (one table
  of check families) and built after it, since both add annotations to
  every generated test and so change the template baseline; one baseline
  change is easier to review than two. Placement is an owner decision
  (register D59).
