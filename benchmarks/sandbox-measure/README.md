# TFP-231: the sandbox's measurement harness

Measures Phase 45's sandbox against the host for Decisions 6 (the cost) and 7
(the same results), per TFP-231's design check in the Phase 45 record
(`docs/decisions/phase-45-docker-sandbox-decision-record.md`). It is outside the
product. Nothing in `src/` imports it, and `.dockerignore` keeps it out of the
release image, which is the app's only package: `package.json` is private, so
it's never packed or published. All three are tested.

## What it runs

Only its own committed stand-in specs in `specs/`, each matched by its exact
SHA-256 (`specs/hashes.json`). It refuses any spec the product's own split
(`splitSuite`) would mark as model-written, even one whose hash is listed.
`make-specs.mts` builds them from the product's generators, and the tests check
the committed bytes still equal what it builds. A change to the template or to
`gapSpec` therefore needs `make-specs.mts` run again and the new hashes
committed.

| Spec | Built from | Measures |
| --- | --- | --- |
| `run-pass.spec.ts` | `mockGenerate` for the local Toolshop (fast, Functional, no page data), plus three stand-in checks | per run; Decision 7 |
| `gap-check.spec.ts` | `gapSpec` with one stand-in check inside the read-only guard, with no model marker | per check; Decision 7 |
| `refused-host.spec.ts` | one test calling `localhost:4471`, a server the harness starts in a separate process | Decision 7's one expected difference |

Each pair runs every spec once on each side:
- **The host:** the executor's own Playwright command, config and environment
  (`runEnv`), with 1 worker, no retries and a 30 s timeout. Its reporters match
  the sandbox route it's compared with: the executor's progress, timing and
  JSON reporters for a run's pass, JSON only for the gap check, as
  `runGapSpec`'s config has.
- **The sandbox:** the product's own route for each figure:
  - `run-pass.spec.ts` and `refused-host.spec.ts` go through `runSandboxPass`,
    as `startSandboxPass` calls it;
  - `gap-check.spec.ts` goes through `runGapSpec`.

The Toolshop's data is reset before every run, and the side that goes first
alternates between pairs.

A pair stops (`stopped.json`) in any of these cases:
- **Different bytes.** The two sides received different spec bytes. The host's
  bytes are read from the file it ran. The sandbox's are read from the file its
  route wrote into the folder it mounts in the container, while the call ran.
- **An incomplete side.** A side didn't run, or its report doesn't hold exactly
  the spec's tests, as the product's `parseTestUnits` lists them. Results are
  keyed by spec, describe path and title.
- **Not a test result.** A gap check's verdict isn't one: no sandbox, no
  report or one cut short, a breach, or an invalid spec. The gap check's host
  side is compared as pass or fail, which is all `runGapSpec` reports.
- **No target in the allowed set.** The sandbox's proxy config, read while the
  call ran, doesn't hold the Toolshop's page (`:4200`) and its API (`:8091`).

Ruling 7 is checked, not only recorded. So are all the settings the tests really run
with. Both configs are loaded, and each side's chromium project settings (its
top-level `use` merged with the project's) must match key by key. The test
timeout, retries and `expect` must match too. The runner's own settings are
the only allowed differences:
- the sandbox's proxy;
- the host's download switch (TFP-292);
- a session;
- the browser-type key, which must be Chromium on both sides.

The host's run-folder config may add only its folder.
At start-up, each spec must equal what `make-specs.mts` builds. The host's command, and the config
each sandbox call wrote for its container, must show 1 worker, no retries and a 30 s timeout, or the
harness stops.

## How the two sandbox callers set up `runInSandbox` (third review, ruling 1)

Read from the code at the build's base. Both build the allowed set the same way: the target, the
crawl record's pages and requests, and Mr Onion's own ports refused. The harness
seeds that crawl record (`crawl-profile.json`: the Toolshop's page and its API on
`:8091`) in its temporary data folder, as a crawl would have left it.

| | `runSandboxPass` (per run) | `runGapSpec` (per check) |
| --- | --- | --- |
| Spec file | `sandbox.spec.ts` | `gap-test.spec.ts` |
| Support files | the progress reporter, and the timing reporter (the executor passes a timing file) | none |
| Config reporters | JSON, timing, progress | JSON only |
| Time limit | the run's remaining budget (the harness: 10 minutes) | 3 minutes |
| Environment | the interactive switch under both names, and the timing file's name | the interactive switch under both names |
| Output folder | its own temporary folder | its own temporary folder |
| Request cap | when the host is capped (never on a local host) | never |
| What it returns | the report, notes and refusals | a verdict only |

## The split

Each sandbox call's time is split from Docker's own events for its containers
and network (by name, `mr-onion-sandbox-*`). The events are taken in the order
they arrive, because the Docker VM's clock needn't match the host's.
- **Set-up:** from the network being made to the test container's creation.
- **Container start:** from the container's creation to its start.
- **Tests:** the test container's life.
- **Removal:** from the container's end to the network's removal.
- **Other:** the rest of the call's wall time.

Each network event is matched by the call's own name (`<container>-net`), so
an older network that the call's prune removes isn't counted. A missing event
stops the pair: no part is ever recorded as 0. So does a container end or network
removal that arrives after the call returned, or events that run more than
500 ms past it. Either means part of the cost fell outside the timed call.

Decision 6 is judged only when every kept pair, extra pairs included, gave the
same results on both sides, apart from the expected difference. Each pair's
sandbox result is compared with the host's majority, so a host-side flake
doesn't count: that pair is kept, and `verdict.json` records the flake against
it (`hostFlakes`; ruling 1, 2026-12-04). Otherwise the
times could come from a sandbox that failed fast, so `verdict.json` records
Decision 6 as not judged. A dry run (`--pairs`) gives figures only, no verdict.

Decision 6's two limits (amended 2026-12-08, TFP-317):

- **Per run:** a median of at most 60 s more (`perRunPasses`).
- **Per check, a regression gate:** the median may be no more than 10 % above
  this machine's recorded baseline. The baseline is in `baseline.json`: the
  per-check median, the machine's CPUs, the sandbox's CPU limit and the date.
  The result is `verdict.json`'s `decision6.perCheck`.

The baseline is read before any pair runs, and a broken file stops the run. A
run on another machine, or at another sandbox CPU limit, isn't compared. Its
per-check figure is recorded as `notJudged`, to be kept as that machine's own
baseline. `perGenerationMs` (the per-check median × 15) is still recorded, but
it is no longer judged.

Decision 7: a test consistent in the sandbox but not the host's majority is a
difference, even when the host was inconsistent. It is flaky, not a
difference, only when the sandbox matches the host's majority (ruling 2,
2026-12-04).

## The load rule

Amended 2026-12-04, mid-build ruling 1:
- Before a pair starts, a 10 s window must show the CPU under 15%, read from
  `os.cpus()` idle-time deltas.
- After the pair, another 10 s window is measured, starting 20 s after the
  pair ends (TFP-314), so the pair's own teardown isn't judged as background
  load. If it's busy, the pair is repeated.
- The pair's own CPU is recorded, but not gated.
- The harness stops (no result) after 30 minutes without a quiet window, or
  after 3 pairs in a row are repeated.

## TFP-314's diagnostic

`overnight.ps1 -Out <folder> -Cpus 2,4,6` runs one ungated series per
CPU limit, in that order, and nothing else. A variant whose per-check median
× 15 falls in 54-66 s gets 5 more pairs. After each kept pair, the harness
times the readiness check (`sandboxReady`) and the stale-network sweep
(`sandboxPruneArgs`). It runs them itself, because the product's routes give
no hook inside a call; `verdict.json` reports their medians under
`readinessAndSweep`.

## TFP-315's investigation

`investigate.mts` (started by `investigate.ps1 -Out <folder> -Keep <folder>`,
as its own process) runs three steps, all on the run route, ungated:

1. **repro:** Part 1. 100 runs of the stand-in spec at the product's CPU
   setting (2), host and sandbox in the same loop, alternating which goes
   first. A failed side's whole folder (trace, video, report) is copied to
   `-Keep` before the harness removes it. `results.json` tallies each test's
   failures per side and reads them by ruling 6.
2. **pairs:** Part 2(a). 6 pairs of the traced copy
   (`specs/run-pass.traced.spec.ts`, on its own list, `traced-hashes.json`)
   at 4 CPUs, under the load rule. The copy is the stand-in plus a
   `requestfinished` listener that attaches each request's `request.timing()`
   to its test; there's no Playwright tracing. `answer.json` gives the rule's
   answer and the medians.
3. **proxy-1:** variant (b), the same with the proxy's CPU limit at 1, with
   `docker stats` sampled (`docker-stats.json`).

The rule's figures come from the stand-in tests only. The template's two
shared-visit tests open their own browser context, which the listener doesn't
see. All five tests' summed durations are recorded beside them.

`-Keep` must be outside the repo: traces and kept folders never go into it.

## TFP-316's connection logs

The proxy and the relay log every connection (owner decision, 2026-12-08:
permanent). `runSandboxPass` stores the two logs with the run's evidence, as
`sandbox/connections.json` and `sandbox/relay-connections.json`, and the
sandbox side reads them before its folder is removed.

`tfp-316.ps1 -Mode step2|clearance -Out <folder> -Keep <folder>`, as its own
process, runs two steps at the product's CPU setting (2):

1. **cost:** `investigate.mts --mode cost`. 6 pairs, one side with the logs
   on and one with them off (`setConnectionLoggingForMeasurement`, which
   nothing in `src/` calls), alternating which goes first, under the load
   rule. The cost is judged on the check route: each side runs the gap
   check (`gap-check.spec.ts`, one sandboxed check) after a Toolshop reset,
   and `answer.json` gives the median cost per check. A pair where either
   side's gap check didn't pass is not a sample: it is logged and skipped,
   and 3 such pairs in a row stop the step. More than 0.2 s means the
   design is revisited before it stays permanent. Each side then runs the
   stand-in spec on the run route, recorded beside it, not judged. The stop
   that lets the proxy write its log's last line (`docker stop --time 2`)
   is part of what's measured. If the step fails, or its answer is
   "revisit", the script stops before the runs.
2. **repro:** on the run route, `investigate.mts --mode repro`. Each sandbox
   run's logs are read by the fixed rule (`connection-reading.mts`). A
   failed side's whole folder is kept in `-Keep`, logs included.
   - `-Mode step2`: 50 runs; `results.json` gives Step 2's outcome
     (`stepTwo`) from the failing runs. 0 failures means 50 more runs.
   - `-Mode clearance`: Step 3's clearance, 100 runs with the connection
     retry in. `results.json` gives `clearance`: per run and in total, the
     drops, the retried requests (more than one connect attempt) and the
     no-connect requests (every attempt failed, the client got a 502).
   - `-NoCost` skips the cost step, so the runs start without its gate
     (owner ruling, 2026-12-08: the cost step and the stall clearance
     answer different questions).

`proxy-cost.mts --out <folder>` measures the logging's cost on the proxy
alone, without Docker's route (owner ruling, 2026-12-08). The proxy runs
in-process on the host's CPU, logging on and off, against a local test
server. Each side sends 300 requests in bursts of 50, with 10 repetitions
per side, alternating which side goes first. `answer.json` gives the
median per-repetition cost. The logging stays if it adds no more than
0.2 s per 300 requests (`proxyCostAnswer` in `rules.mts`).

The rule counts per run, per stage: logged, asked, connected, relay accepted,
relay connected onward, relay first byte, proxy first byte, answered. A drop
is a request the proxy logged with no first byte within 5 s, however it
ended. A hop is named if it is the top hop in 70% or more of the failing
runs, with no more than 30% of the drops unclassified. Since Step 3, a
request with any timed-out connect attempt is docker-route-out, and a relay
line with 0 bytes from the proxy (a retry's abandoned attempt, connected on
the host side after the proxy gave it up) is counted as `abandoned`, not
read as a relay stage.

## Running it

From the repository root, with Docker Desktop and the local Toolshop (sprint5)
up:

    node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types \
      benchmarks/sandbox-measure/measure.mts --out <folder> [--pairs N [--ignore-load]] [--cpus N] [--image-cost]

- `--pairs N --ignore-load`: a dry run with no verdict.
- `--cpus N`: the ungated series of 5 pairs at that sandbox CPU limit.
- `--image-cost`: cold, as the owner chose on 2026-12-04. It first does three
  things:
  - prunes Docker's whole build cache;
  - removes every `mr-onion-sandbox:*` image, and the base by its image ID, with
    every tag that shares it, each step checked before the next, and the build
    cache pruned last;
  - checks both are gone.

  Then it times what a new install does. It stops if anything is still
  present.

It needs a temporary `LOCALAPPDATA`, and `PLAYWRIGHT_BROWSERS_PATH` set to the
real browsers (TFP-290); it stops otherwise. The overnight run is
`overnight.ps1`, started as its own process (see its header).

**Start the run with VS Code left open, and leave it idle.** Detaching the run
from VS Code hasn't been shown to work: on 2026-12-04, TFP-314's first
diagnostic stopped without a trace when VS Code was closed during it.

Each run writes these files to its output folder:
- `set-up.json`: each side's config, environment names, request cap, and
  Playwright and Chromium versions;
- `results.json`: every pair, after each one;
- `verdict.json`: the result;
- `stopped.json`: why it stopped, if it did.

## Tests

`harness.test.mts` is part of `npm run test:unit`. Each guard was seen failing
first: the guard was removed, its test ran and failed, and the guard was put
back (52 guards, TFP-314's five included; then 16 more for TFP-315). The
evidence is in TFP-231's As-built, TFP-314's and TFP-315's.
