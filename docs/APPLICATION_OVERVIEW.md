# Mr Onion — what it actually does

*Living doc. Last reviewed 2026-12-25, against `tfp-306` at `72bf643`, in Phase
49 Gate B's second living-docs check; before that 2026-12-23 (its first), 2026-12-20 (Phase 45's Gate B), 2026-11-21 (Phase 46 complete,
a claim audit) and 2026-10-31 (Phase 39). Reviewed at every phase completion
([`WORKING_AGREEMENTS.md`](WORKING_AGREEMENTS.md)). Point new readers here
first; `README.md` is the how-to, `docs/decisions/product-roadmap.md` the
phase-by-phase ledger, `docs/test-plan/` the case-by-case status (indexed
from `TEST_PLAN.md`).*

## In one paragraph

Mr Onion is a test automation assistant for websites. Give it a base URL
and it crawls the site, groups its pages into page types, inspects one page
of each type, writes a Playwright TypeScript suite from what it actually
found, runs it in Chromium, and returns a report that says what was tested,
how, and — just as prominently — what wasn't tested and why. The suite is
plain Playwright you can keep and run without Mr Onion. The core needs no
AI and no API key. It is a local, single-user tool today: a Next.js app on
the tester's machine, not a hosted service.

## The ideas it is built on

- **Honest coverage.** The coverage denominator is everything the crawl and
  inspection found (every link, control, form and outbound dependency), not
  the tests that happened to be generated. The report's gap list names what
  no test touched (Phase 17; element-level coverage map, Phase 42).
- **Deterministic first.** A template generator writes every test from
  inspection data. The same site gives the same suite; the template's output
  is checked byte-for-byte against a recorded baseline on fixed inputs
  (`npm run check:template-unchanged`, nightly).
- **Evidence over claims.** Every capability is measured against targets
  with known defects — local Docker copies of the Toolshop practice site
  (clean and with-bugs) and The Internet — and results are kept under
  `benchmarks/` (`docs/QUALITY_GATES.md`).
- **Safe by default.** Tests are read-only unless a run turns on more.

## What a run does

1. **Crawl and select.** Pages are grouped into page types by address
   pattern, split only by form signature; Standard tests one page per type,
   up to 8 (Phase 40).
2. **Inspect.** Each selected page is read in a real browser so every check
   targets real elements: controls, forms, links, landmarks, outbound
   requests.
3. **Generate.** The template writes the suite. Optionally, a local model
   (Ollama) fills areas the template left empty, and, opt-in per site,
   Claude Code or a local model writes tests for coverage gaps; model-written
   tests are labelled, kept apart and run only in the Docker sandbox
   (Phase 45).
4. **Run.** Chromium only, at one of three gates:
   - **read-only** (default): nothing that changes data; a request guard
     blocks non-GET traffic;
   - **interactive**: forms and flows, when the run switches it on;
   - **active**: data-changing and attack-shaped tests, only behind an
     ownership confirmation with its active tick, or on a local host, and
     only when the run asks for them (Phase 43, released in 0.5.0).
5. **Report.** Execution, defects, coverage, performance, accessibility,
   usability and SEO, with an HTML export. Runs persist and two runs of the
   same site can be diffed test by test.

## Two kinds of run

- **Standard** — the critical working path, not intrusive: functional
  controls (sorts, filters, steppers, links), every link on the selected
  pages, layout and overlap, spelling, keyboard order, WCAG 2.2 A/AA via axe,
  passive security headers and probes, baseline SEO, and Core Web Vitals
  graded in bands (a miss that isn't poor is an improvement, not a failure).
- **Comprehensive** — one area in depth: negative and edge-case tests
  that try to break fields and flows. Security and
  accessibility have Comprehensive sets today; SEO, functional negatives and
  all-areas runs are in the build order
  (`docs/decisions/deferred-work-register.md`).

Measured: on the local Toolshop copies, with 37 known bugs in reach,
Standard alone finds 30 (TFP-207, 2026-10-16); Standard plus Comprehensive
security and accessibility finds 33 (Phase 41 Gate B).

## Reuse instead of regeneration (Phase 42)

- **Site suites.** A site's Standard suite is saved with a structural
  fingerprint per page type. Later runs reuse unchanged page types,
  regenerate changed ones, retire removed ones and keep hand-edited tests.
  A reused test that fails on a changed page is regenerated and re-run
  before it counts.
- **Library.** Comprehensive tests written against component patterns,
  in the repo (`src/lib/library/`), applied to any site with that pattern.
- **Gap tests and candidates.** Opt-in per site: uncovered elements get a
  test written (by Claude Code, tools disabled, or a local model). Passing
  ones join the site suite and become candidates; a candidate that passes
  every run and catches a real defect or runs clean on 3 sites is offered
  for promotion to the library, which needs the tester's approval
  (confirmation required).

Site suites, run history and candidates hold one site's details, so they
live in Mr Onion's local data folder (`%LOCALAPPDATA%\MrOnion` on
Windows; `MRONION_DATA_DIR` overrides), never in the repo.

## Architecture

```
 Browser UI: src/app/page.tsx,            CLI: bin/mr-onion.mjs → src/cli
 /sites, /candidates                       (no server; also the Docker
      │  fetch                             image and the GitHub Action)
      ▼                                          │
 Next.js API routes (src/app/api/*)              │
  one Node process, loopback only                │
  crawl · introspect · generate · run · runs     │
  runs/diff · candidates · site-settings         │
  site-ownership · site-suites · save-suite      │
  evidence-cleanup · health                      │
      │                                          │
      ├──── src/lib/pipeline: crawl, inspect, generate (shared) ──┘
      │
      ├─ src/lib/introspect, selection   crawl, page types, inspection (Playwright)
      ├─ src/lib/generate                 template generator, Comprehensive sets
      ├─ src/lib/gap-writer, candidates,  gap tests, candidate pool, promotion
      │  library, site-suites
      ├─ src/lib/run                      job queue, gates, request guard, host limits,
      │                                   child Playwright runs with a minimal environment;
      │                                   splits model-written and unrecorded code off
      ├─ src/lib/sandbox                  Docker sandbox for that code: pinned image, one
      │                                   container per run, allow-listed proxy (Phase 45)
      ├─ src/lib/ownership                ownership confirmations, the hosts they cover
      │                                   (Phase 43)
      ├─ src/lib/report                   coverage, summary, diff, HTML export
      └─ src/lib/storage                  data folder: runs/, site-suites/, candidates/
      │
      ▼
 Chromium (Playwright) ──► target site          optional: Ollama (local model),
                                                 Claude Code CLI (gap writer)
```

- **No database.** Runs are folders (`run.json`, the executed
  `suite.spec.ts`, `evidence/`), written atomically; one Mr Onion process
  per data folder. Phase 49 (D29) decides which runs keep their evidence
  after 30 days (`src/lib/run/retention.ts`); reports always stay, and the
  clean-up that applies it waits for the tester's approval
  (`src/lib/run/evidence-cleanup.ts`, TFP-326), on Site lookup's card for
  all sites, at the bottom. A looked-up site shows "Saved evidence for this site"
  (TFP-327). That site's own clear, a second click after its warning,
  needs no approval and takes runs of any age, so it can remove the only
  evidence of a failure not shown fixed; pinned runs stay.
  `mr-onion run --clean-evidence` applies the same rule after its own run,
  never on the app's approval (TFP-328).
- **Async runs.** `POST /api/run` returns a job (202); the UI polls
  `GET /api/run`. Concurrency is by worker count with per-host request caps
  (Phase 39).
- **Security model.** No login and no multi-user isolation, so Mr Onion
  must never be bound to a non-loopback interface or tunnelled (Phase 16;
  `README.md`, Security model). The template's tests, as the server
  generated and recorded them, run on the host with the user's privileges,
  behind the request guard and the gates. Model-written code, and any code
  the server didn't record, runs only in the Docker sandbox (Phase 45); without
  Docker it is Not run. A sandboxed run is stopped once its output folder
  passes 2 GiB or 100,000 files and folders (TFP-322), and only Docker Desktop is tested.
- **Tests of Mr Onion itself.** Node unit tests, a Playwright self-test and
  regression suite against a built instance, Allure reports; CI runs PR
  validation, regression, self-test and the nightly unit and template
  checks (`.github/workflows/`).

## Where it's going

In order (`product-roadmap.md`, `deferred-work-register.md`):

- **Done:** Phase 39, run speed (2026-10-31, `v0.2.0`): Standard about 2.5
  times faster on the with-bugs Toolshop; at most 3 workers; capped runs
  report cap-starved tests as Not run. Phase 48, the rename to Mr Onion
  (2026-11-12, `v0.3.0`). Phase 47, Mr Onion in a target's CI pipeline: the
  `mr-onion run` command, baselines, the Docker image and the GitHub Action
  (2026-11-13, `v0.4.0`). Phase 43, ownership confirmation and the active
  gate (2026-11-16), and Phase 46, the app screens (2026-11-19), released
  with TFP-292 as `v0.5.0` (2026-11-21). TFP-293, login variables must
  start with `MRONION_LOGIN_`, released as `v0.5.1` (2026-11-22). Phase
  45, the Docker sandbox for model-written and unrecorded code (complete
  2026-12-20, Gate B passed), with TFP-322's fixes (D73 1 and 2, D79),
  released as `v0.6.0` (2026-12-20). Open, not blocking: D51's cause,
  D81, D85, engines other than Docker Desktop.
- **In progress:** Phase 49, evidence retention (D29): TFP-325 to
  TFP-332 and D53 (TFP-306) done; the first real clean-up and the owner's
  walkthrough done (2026-12-24); Gate B runs again on the final code, with
  both reviews, the full suites, the living-docs check and a green nightly
  (2026-12-25).
- **Next:** the triaged build
  order (`product-roadmap.md`): the
  remaining Standard sets (SEO, the WAI-ARIA APG patterns, the rest of
  accessibility and security); failure triage; a measured comparison with
  an outside QA tool (D27); Phase 44; authenticated and active
  security; Comprehensive negative tests and SEO; all-areas runs; load
  testing.
- **Locked, not started:** Phase 44 scenario gaps.
- **Deferred, not cancelled:** a hosted SaaS version
  (`saas-prerequisites.md`); the OpenAI path (Phase 28, parked).

## Relationship to `skills/`

A parallel track, not a replacement: `skills/` packages the testing and
engineering judgment behind Mr Onion as an installable Claude Code plugin
(`mr-onion-skills`, 12 skills under `skills/testing/` and
`skills/engineering/`), usable without the app. `skills/proposed/` holds
SRE and DORA skills under review; four of them were chosen for adoption
(TFP-236) but not yet built (D72).
Rewriting TestForge as skills only was considered and declined
(`docs/REIMAGINING.md`, `REIMAGINING-RESPONSE.md`).
