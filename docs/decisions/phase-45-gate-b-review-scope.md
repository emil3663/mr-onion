# Phase 45 Gate B: independent review scope

Status: **Approved (Emil, 2026-12-09): 10 reviews, each with the whole
picture.** Runs while TFP-318 is still open (Emil, 2026-12-09), on `main`
as it stands. Part of Gate B in
`phase-45-docker-sandbox-decision-record.md`, under QUALITY_GATES §4:
"Independent review at a phase's last gate" and "Two reviews, then the full
suites" (D60).

## What is reviewed

- **The range:** `v0.5.1` (`f4020cf`) to `main` at `398c9bf`. The gate
  report records both SHAs.
- **TFP-318 is not in this range.** Its own two reviews cover its diff
  (QUALITY_GATES §4), and the gate report lists them beside these. Anything
  else that lands on `main` before the gate is reviewed the same way.
- **The review doesn't touch the TFP-318 branch.** It reads `398c9bf` from
  a separate, temporary worktree, so the branch and its prepared runs stay
  as they are. Nothing in the review runs tests, and it finishes before
  TFP-318's 20 runs start. Reviews that haven't finished by then wait until
  the runs are over.
- **The code:** everything under `src/`, `sandbox/`, `scripts/` and
  `tests/` in that range, plus `package.json` and `knip.jsonc`. At the
  time of writing: 92 files, about 8,600 lines added.
- **Not in this review:**
  - `docs/`, `README.md`, `TEST_PLAN.md`, `SECURITY.md`, `CHANGELOG.md`
    and `CLAUDE.md`. These go to the living-docs check, Gate B's next step.
  - `benchmarks/**`: measurement and evidence scripts that run on the
    owner's machine and don't ship. They were verified ticket by ticket.

## How

- **Two reviewers, zone by zone, each with the whole picture.** Each zone
  below gets `/ponytail:ponytail-review` (Ponytail's mode off) and a
  `/code-review` in a fresh session. That's 10 reviews. Each review gets:
  - **its focus:** that zone's diff over the range (its files plus their
    tests), the acceptance criteria the zone answers to, copied from the
    record, and the zone's questions below;
  - **the whole picture:** the zone map below, all six acceptance
    criteria, and the whole range's diff to read wherever its zone's code
    leads.

  It never gets the record's reasoning, the tickets, or the other
  reviews' findings: each review stays independent. The zone keeps
  attention where it belongs, since one review over 8,600 lines would skim.
  The whole picture lets it follow a value or a call into another zone.
- **Two more kinds of finding, beyond the zone's own:**
  - **Across zones:** an issue that only shows when two zones are read
    together. For example, one zone assumes a check another zone doesn't
    make, or the two disagree about a format, a limit or who cleans up.
    The finding names both zones. If two reviews raise the same one, it's
    one finding.
  - **Redundant:** code that repeats what another zone already does.
    Reported as Low. A guard that repeats another layer's check is kept by
    default, because each layer is judged as if the one before it had
    failed (§5, item 13). Duplication that isn't a guard (a helper, a
    constant, a second copy of a rule) is the kind worth removing.
- **If Ponytail can't be pointed at a range** (it takes `branch` or
  `uncommitted`), Code works out how to point it at exactly the zone's
  range and records the commands it ran.
- **The ask is an attack, not a tidy-up** (QUALITY_GATES §5, item 12):
  "how would a model-written test get out, or make a gate pass that should
  fail?" Each zone's questions start the attack; they don't limit it.
- **Layers are checked independently** (§5, item 13): a guard is judged as
  if the layer before it had failed.

## Zone map (given to every review)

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

## Zones

### 1. What runs where (Acceptance Criteria 1 and 5, no bypass)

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

### 2. The container (Acceptance Criterion 2)

Files: `src/lib/sandbox/sandbox.ts`, `run-pass.ts`, `image.ts`,
`cpu-limit.ts`; `sandbox/Dockerfile`, `sandbox/package.json`,
`sandbox/package-lock.json`; `scripts/sandbox/sync-lock.mjs`;
`src/lib/run/child-env.ts`.

- Every mount: what it exposes, and whether anything other than the output
  folder is writable.
- Every environment variable that reaches the container.
- User, capabilities, read-only root, the image digest pin and the
  Playwright version check.
- When Docker refuses a limit or a flag, does the run fail closed, with
  Decision 5's reason?

### 3. The network (Acceptance Criterion 3)

Files: `sandbox/proxy.mjs`, `addresses.mjs`, `connect-retry.mjs`,
`connection-log.mjs`; `src/lib/sandbox/network.ts`, `relay.ts`,
`proxy-container.ts`, `connections.ts`;
`src/lib/run/request-cap-fixture.ts`.

- A way past the allowed set: DNS, IPv6, IP literals, redirects,
  `CONNECT` to an unlisted host, other ports on `host.docker.internal`,
  or the relay forwarding somewhere that isn't the local target.
- The retry: only the connect phase is retried, and nothing is written to
  an abandoned attempt. Can a retry send a request twice?
- The connection log: no paths, queries or headers, and capped.

### 4. What leaves (Acceptance Criterion 4)

Files: `src/lib/sandbox/output.ts`, `progress.ts`;
`src/lib/run/progress-reporter.ts`, `redact.ts`.

- Is the size cap applied before output is read into memory?
- Does every captured file, traces and attachments included, go through
  the credential scan?
- Can anything from the container (progress lines, test names, report
  text) be shown as markup, or steer the host's handling of the run?

### 5. The gap writer's own process (TFP-202, TFP-313)

Files: `src/lib/gap-writer/claude-cli.ts`, `flag-check.ts`;
`src/test-support/claude-help-2.1.335.txt`, `fake-claude.mjs`.

- Is every no-tools flag checked once per generation, and does the check
  fail closed when the help text changes or the CLI is missing?
- Can the writer start with fewer flags than the check verified?

### Across every zone: could the tests have gone red?

Test support (`src/test-support/docker.ts`, `recorded-run.ts`,
`comparison-fixture.ts`), `scripts/template-unchanged/compare.mjs` and the
regression specs go to the zone whose tests use them.

- For each acceptance criterion's test: does it skip itself when Docker,
  a LAN or a browser is missing? Where does it actually run (local,
  nightly on Linux, neither)?
- Are there assertions that can't fail?

A criterion whose only tests skip everywhere they run is a finding.

## Known, not to be raised again as new

A finding that matches one of these is listed as known, with its number:

- TFP-292 (cap-arrivals' first sighting): open.
- The stall cleared on Docker Desktop only; a Linux engine is untested
  (TFP-316).
- D73 1 and 2 (`STALE_RUN_FOLDER_MS`; the fixed `.tmp` name in `store.ts`
  and `pool.ts`): fixed after Gate B, before the tag. D73 3 to 5 are
  wanted, not blocking.
- D71, D72, D74, D75: deferred in the register.

## Findings and what follows

- **Each finding gets** a number, its zone (or zones, for one across
  zones), a severity, the file and line, and a failure it causes, stated
  concretely.
- **Once all 10 are in,** Code merges them into one table: duplicates
  folded into one finding, each one's source reviews listed.
- **High and Medium:** fixed red first (QUALITY_GATES §1), each in its own
  ticket, or ruled on by Emil. If a fix changes code,
  `/ponytail:ponytail-review` runs again on the fix.
- **Low:** listed, with Emil ruling on each: fixed now, registered, or
  dropped.
- **Then, once, on the final code:** the full unit suite, the full
  regression run and `check:template-unchanged`. That evidence must
  postdate the last code change (§5, item 14).
- **Evidence:** `benchmarks/<date>-gate-b-review/`, holding the two SHAs,
  each review's raw output by zone and reviewer, the commands run, and the
  findings table with each ruling.
- **Stop for the planning session's verification** before any fix starts.
  Fixes wait until TFP-318 has merged, one item at a time.
