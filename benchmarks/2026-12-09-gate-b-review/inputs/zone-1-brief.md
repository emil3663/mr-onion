# Review brief: Mr Onion, Phase 45 Gate B, independent review

You are one of ten independent reviewers. You see no other review's findings,
and none of the reasoning behind the code.

## What you are reviewing

- This folder is a copy of Mr Onion's `main` at `398c9bf`. Its working tree
  is exactly `398c9bf`. Its uncommitted changes (`git diff`, or
  `git diff HEAD`) are exactly **your zone's diff** over the range
  `v0.5.1` (`f4020cf`) to `398c9bf`: your zone's files plus their tests.
  It has one base commit and no other history, on purpose.
- **The whole range's diff** (all five zones; code only: `src/`, `sandbox/`,
  `scripts/`, `tests/`, `package.json`, `knip.jsonc`) is in
  `C:/Users/MSI workstation/gate-b-review/input/range.diff`. Read it, and
  the code in this folder, wherever your zone's code leads: a value or a
  call into another zone.
- Your zone is named in the section "Your zone" below.

## Rules

- **Read only.** Run nothing: no tests, builds, installs, type checks,
  Docker or network calls. Change no file. Use only reading tools and
  read-only git commands (`git diff`, `git status`, `git show`, `git grep`,
  `git ls-files`, `git blame`). Subagents follow the same rules.
- **The ask is an attack, not a tidy-up:** how would a model-written test
  get out, or make a gate pass that should fail? Your zone's questions start
  the attack; they don't limit it.
- **Layers are checked independently:** judge each guard as if the layer
  before it had failed.
- **Two more kinds of finding, beyond your zone's own:**
  - **Across zones:** an issue that only shows when two zones are read
    together. For example, one zone assumes a check another zone doesn't
    make, or the two disagree about a format, a limit or who cleans up.
    The finding names both zones.
  - **Redundant:** code that repeats what another zone already does.
    Reported as Low. A guard that repeats another layer's check is kept by
    default, because each layer is judged as if the one before it had
    failed. Duplication that isn't a guard (a helper, a constant, a second
    copy of a rule) is the kind worth removing.
- **Every finding gets:** a number, its zone (or zones, for one across
  zones), a severity (**High**, **Medium** or **Low**), the file and line,
  and a failure it causes, stated concretely. Keep your review's own output
  format, and add these to each finding.

## Zone map

What each zone does, in a line each, so a review can see where its zone's
inputs come from and where its outputs go:

1. **What runs where:** splits a generated suite into the server's own
   parts and the model's, records the server's parts by hash, and lets
   only recorded parts run on the host. Everything else goes to the
   sandbox, or is Not run.
2. **The container:** starts the model's tests in Docker with fixed
   mounts, user, limits and image, and refuses to run them any other way.
3. **The network:** the container's only way out, a proxy that allows a
   fixed set of hosts, and a relay to local targets, with connection
   logging and a connect retry.
4. **What leaves:** what comes back out of the container: capped, scanned
   for credentials, and shown as text.
5. **The gap writer's own process:** the CLI that writes the model's
   tests, started without tools, with its flags checked each generation.


## The six acceptance criteria (copied from the phase's decision record)

1. What runs where
- **The model's tests:** on the fixture, with the gap writer (a stand-in
  writer) and candidates on, the run record shows every model-written test
  ran in the sandbox.
- **The rest:** the template's tests and promoted entries ran on the host.
- **The writer:** runs on the host, with TFP-202's flags.

2. Containment
- **Files:** a stand-in test that slips past the code check (a test-only
  bypass) can't read a file in the repo, the data folder or the home
  folder. It can't write outside the output folder.
- **Environment:** it can't read an environment variable TestForge holds.
- **Privileges:** it runs as a non-root user, with a read-only root.

3. Network
- **Blocked:** a request to a host outside the allowed set is refused, and
  the results name the host.
- **Local Toolshop:** a sandboxed test reaches local with-bugs, including
  the app's own calls to `localhost:8091`, and passes where it passed on
  the host.

4. What leaves
- **The cap:** an oversized output is cut to the report, with the drop
  named.
- **The scan:** every captured file goes through the credential scan.
- **Untrusted data:** a report holding a script-shaped string is shown as
  text.

5. No Docker
- **Not run:** with Docker stopped, every model-written test is Not run
  with Decision 5's reason.
- **The rest:** the other tests run and pass as before.
- **No bypass:** no option runs them on the host.

6. Cost and results
- **Overhead:** Decision 6's measurement on local Toolshop, with the 60 s
  rule applied.
- **Same results:** Decision 7's comparison on the fixture.
- **Template:** `check:template-unchanged` reports every fixed input identical against
  the recorded baseline (`TEMPLATE_BASELINE`). The count is whatever the
  check's input set holds at the time, 172 as recorded on 2026-12-03, not a
  fixed number; 0 inputs is a failure. Model-written tests
  aren't template output.

**Amended 2026-12-03 (Emil; TFP-231's plan review, rulings 2 and 9):** the
same-results comparison uses the stand-in writer's tests and the template's,
as Decision 7 now says, with its one expected difference. The template check
is a TFP-231 deliverable, its input count recorded. **Amended 2026-12-04
(mid-build ruling 2):** the comparison runs on the local Toolshop, not the
fixture.

## Across every zone: could the tests have gone red?

Test support (`src/test-support/docker.ts`, `recorded-run.ts`,
`comparison-fixture.ts`), `scripts/template-unchanged/compare.mjs` and the
regression specs go to the zone whose tests use them.

- For each acceptance criterion's test: does it skip itself when Docker,
  a LAN or a browser is missing? Where does it actually run (local,
  nightly on Linux, neither)?
- Are there assertions that can't fail?

A criterion whose only tests skip everywhere they run is a finding.


## Your zone

### Zone 1. What runs where (Acceptance Criteria 1 and 5, no bypass)

Files: `src/lib/run/split.ts`, `provenance.ts`, `executor.ts`,
`stale-recheck.ts`, `jobs.ts`, `persistence.ts`;
`src/lib/gap-writer/code-check.ts`, `model-bodies.ts`, `gap-run.ts`,
`write.ts`, `writers.ts`; `src/lib/pipeline/generate.ts`;
`src/lib/site-suites/reuse.ts`, `stale.ts`, `store.ts`;
`src/lib/ownership/confirmation.ts`; `src/app/api/run/route.ts`;
`src/lib/report/site-suite-text.ts`.

- Is there any path that runs a test on the host without a provenance
  record made from the generator's own code: promoted entries, a reused
  site suite, a stale recheck, a run rebuilt from what was saved, the run
  API?
- Can text the model wrote, or a file it influenced, end up inside a part
  that is recorded as the server's own?
- Does every path that starts tests on the host reach `hostUnitRefusal`?
  Is there a path that skips it when Docker is missing or refuses?
- Where are the records kept, and does anything read them back from a
  place a run can write to?


**Your zone's diff** covers these files (the zone's own files plus their tests, and `package.json` and `knip.jsonc`, which say what runs and what is checked):

- `src/lib/run/split.ts`
- `src/lib/run/provenance.ts`
- `src/lib/run/executor.ts`
- `src/lib/run/stale-recheck.ts`
- `src/lib/run/jobs.ts`
- `src/lib/run/persistence.ts`
- `src/lib/gap-writer/code-check.ts`
- `src/lib/gap-writer/model-bodies.ts`
- `src/lib/gap-writer/gap-run.ts`
- `src/lib/gap-writer/write.ts`
- `src/lib/gap-writer/writers.ts`
- `src/lib/pipeline/generate.ts`
- `src/lib/site-suites/reuse.ts`
- `src/lib/site-suites/stale.ts`
- `src/lib/site-suites/store.ts`
- `src/lib/ownership/confirmation.ts`
- `src/app/api/run/route.ts`
- `src/lib/report/site-suite-text.ts`
- `src/app/api/generate/route.comprehensive.test.ts`
- `src/app/api/generate/route.held.test.ts`
- `src/app/api/generate/route.local.test.ts`
- `src/app/api/generate/route.test.ts`
- `src/app/api/run/route.test.ts`
- `src/lib/candidates/candidates.test.ts`
- `src/lib/gap-writer/flag-check.test.ts`
- `src/lib/gap-writer/gap-writer.test.ts`
- `src/lib/gap-writer/hardening.test.ts`
- `src/lib/gap-writer/model-bodies.test.ts`
- `src/lib/library/promoted.test.ts`
- `src/lib/pipeline/generate.test.ts`
- `src/lib/run/active-gate.run.test.ts`
- `src/lib/run/body-escape.test.ts`
- `src/lib/run/cap-arrivals.test.ts`
- `src/lib/run/cap-starved.test.ts`
- `src/lib/run/host-limits.test.ts`
- `src/lib/run/provenance.test.ts`
- `src/lib/run/proxy-redaction.test.ts`
- `src/lib/run/run-folders.test.ts`
- `src/lib/run/sandbox-route.test.ts`
- `src/lib/run/split.test.ts`
- `src/lib/site-suites/site-suites.test.ts`
- `src/lib/site-suites/stale.test.ts`
- `src/lib/version.test.ts`
- `src/test-support/recorded-run.ts`
- `scripts/template-unchanged/compare.mjs`
- `scripts/template-unchanged/compare.test.mjs`
- `tests/regression/mr-onion.request-guard.spec.ts`
- `package.json`
- `knip.jsonc`
