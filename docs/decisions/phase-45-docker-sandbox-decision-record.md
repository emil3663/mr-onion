# Phase 45 Decision Record — The Docker Sandbox for Model-Written Tests

Date: 2026-10-20
Scope: Every test a model wrote runs inside a Docker container. That means:
- gap tests (Phase 42);
- candidates (Phase 42);
- scenario tests (Phase 44).

The container can reach nothing on the machine and nothing on the network
except the run's target hosts. Only the results leave it. The template's
tests and promoted library entries, which are reviewed code, keep running
as today.

Status: **Locked (Emil, 2026-10-20). Complete (2026-12-20): Gate B passed (planning session, 2026-12-20); Phase 45 complete, in 0.6.0. History: TFP-228 done (2026-11-23, PR #68); TFP-229 done (2026-11-29, PRs #78 and #80); Gate A passed (owner, 2026-11-29); TFP-230 Verified (planning session, 2026-12-01); TFP-312, a High defect found after it, built 2026-12-02; review round 2 built 2026-12-03; TFP-312 Verified (planning session, 2026-12-03, round 2); TFP-313 (D67) added before TFP-231 (owner, 2026-12-03); TFP-313 Verified (planning session, 2026-12-03), PR #100 merged 2026-12-03; TFP-231 Verified (planning session, 2026-12-04), PR #103 merged 2026-12-04; Gate B's per-generation rule failed (85.9 s at 15 checks), the design to be revisited; TFP-314 Step 1: outcome 4, no build (planning session, 2026-12-05); TFP-315 Verified (planning session, 2026-12-05), PR #108 merged 2026-12-07: the sandbox-only stall stays open and blocks Gate B; TFP-316 Verified (planning session, 2026-12-08), PRs #111 and #113: the stall is cleared for Gate B on Docker Desktop (a Linux engine untested), and the connection logging stays permanent; TFP-317 Verified (planning session, 2026-12-08), PR #116: the CPU fix built and the per-check baseline recorded, Gate B's speed rule met; TFP-318 Verified (planning session, 2026-12-10), PR #126 merged 2026-12-10, its cap-arrivals failure moved to TFP-319; TFP-319, TFP-320 and TFP-321 Verified (planning session, 2026-12-20), with Gate B's final suites on `a922fe8` (see Gate B's result); Gate B's living-docs check run 2026-12-20 (`benchmarks/2026-12-20-gate-b-living-docs/`), its 31 findings fixed and verified (PR #143); Gate B passed (planning session, 2026-12-20); Phase 45 complete; TFP-322, the must-fixes before the tag (D73's findings 1 and 2, D79), Verified (planning session, 2026-12-20), with its suites on `b48524b` (`benchmarks/2026-12-20-tfp-322/`), PRs #144 and #147; released in 0.6.0 (PR #150). Evidence: `benchmarks/2026-12-20-gate-b-final/`, `benchmarks/2026-12-20-gate-b-living-docs/`, `benchmarks/2026-12-20-tfp-322/` and the phase's review in `benchmarks/2026-12-09-gate-b-review/`. Open, not blocking: D51's cause, D81, D85 (the output cap bounds steady growth only), and engines other than Docker Desktop (untested).** Decisions, acceptance criteria and tickets approved.
- Reviewed before building (planning session, 2026-11-21): see the next
  section. Its proposals are confirmed (owner, 2026-11-21).
- **Moved up in the build order** (owner, 2026-11-21): next, ahead of D29.
  Why: review item 1.
- This is R5's first decision record (`post-phase-42-review-plan.md`).
- Its build order: after D19, before Phase 44's writer (TFP-226)
  (`deferred-work-register.md`). Amended 2026-11-21: next, before D29
  (review item 1).
- Tickets TFP-228 to TFP-231, TFP-312 (opened 2026-12-02) and TFP-313
  (opened 2026-12-03, from D67).

## Review before building (planning session, 2026-11-21)

This record was locked on 2026-10-20, before Phases 43, 46, 47 and 48,
TFP-292 and the 0.5.0 release. Checked against `main` at `980d876`. The
design stands; these amendments apply and override older wording below.
Items 1, 2, 4 and 7 were proposals; the owner confirmed all four on
2026-11-21.

1. **Build order: Phase 45 is next (owner, 2026-11-21).** The triaged
   order put it eleventh, after D29, the Standard sets, failure triage
   (D19), D27 and D28. It moves up because several things now hinge on it:
   - since 0.5.0 nothing model-written runs (TFP-292): the gap writer,
     candidates, promoted entries, and the local model's and OpenAI's
     suites are all off until this phase lands;
   - Phase 44 (scenario tests), TFP-300 (the rejection list) and the
     candidate pool all need model-written tests running again;
   - the order was set on 2026-10-19, when the code check was thought to be
     enough and the sandbox was defence in depth. TFP-292 showed the check
     can't be made complete, so the sandbox is now the only way those
     features come back.

   Rejected: keeping the order with D29 next, as the register promised
   after Phase 46. D29 moves to straight after Phase 45; the rest keeps its
   order.
2. **D28 (owner, 2026-11-21).** D28's sweep was to come before this phase. TFP-292's
   two fresh-context reviews covered `src/lib/gap-writer/` and
   `src/lib/candidates/`. Decided: D28 is done for those zones; its
   other two (`src/lib/run/child-env.ts`, and the paths that read model
   output back into reports) are checked at Gate A, with Acceptance
   Criteria 2 and 4, rather than in a separate sweep first.
3. **What runs inside widens (TFP-292).** Decision 1's list adds:
   - the local model's gap fill on Standard and its scenarios on
     Comprehensive;
   - OpenAI's whole suite;
   - a site suite's saved gap tests.

   Where a model's tests were merged into the template's file, they run as
   their own spec in the sandbox, and the template's stay on the host.
   OpenAI's suite runs whole in the sandbox: the model wrote all of it,
   imports and `describe` bodies included, and Playwright runs those when it
   loads the file even when every test is skipped.
4. **Promoted library entries run inside too (owner, 2026-11-21).** Decision 1 kept
   them on the host as reviewed code; TFP-292 held them back because they
   began as model-written candidates. TFP-292's reviews found ways past the
   code check subtle enough that a person reading a body can miss them, and
   promotion reviews whether a test is useful, not whether it is safe. In
   the sandbox they cost nothing extra. The template's tests and the
   tester's own suites stay on the host. **Superseded** (owner decision 1,
   2026-11-29, under TFP-230): the tester's own suites run in the sandbox
   too. Only what the server generated and recorded runs on the host.
5. **The sandbox is the boundary.** Decision 3's "defence in depth behind
   the code check" no longer holds: the check is an allowlist kept as a
   first filter (TFP-230's amendment), and nothing relies on it. The
   Context's description of TFP-202's check is history.
6. **One route, not a switch.** TFP-230 replaces `MODEL_BODIES_RUN` with a
   single route: a model-written body runs in the sandbox or not at all. No
   code path runs one on the host, at any setting. A test shows the host
   runner refuses a spec marked model-written. The tests TFP-292 skipped
   with the Phase 45 reason run again through the sandbox, or are removed
   where they only tested the host path, with each named.
7. **Remote sites: the site's own hosts only (owner, 2026-11-21).** Decision 3
   allows the hosts a remote site's pages load, third parties included. A
   signed-in run mounts the session (`storageState`), so an allowed third
   party is a way out for it. Decided: allow only the site's own
   hosts, by Phase 43's same-site rule (the Public Suffix List), and refuse
   third-party requests, naming each in the results. Pages may draw less
   completely, as with the read-only guard's stubbed beacons. Rejected:
   allowing third parties on runs that aren't signed in.
8. **Where there's no Docker: CI and the release image.** Mr Onion's own
   image and the GitHub Action have no Docker inside, and mounting the host's
   Docker socket would hand the tests the host. So in CI and in the image,
   model-written tests are Not run with Decision 5's reason ("sandbox
   unavailable"), and the socket is never mounted. Decision 5's "start
   Docker Desktop" applies to a desktop only.
9. **Credentials.** Only the session (`storageState`) enters the container.
   Login passwords, under TFP-293's `MRONION_LOGIN_` names, never do.
   Acceptance Criteria 2's environment check includes them.
10. **The image pin is 1.62.1 today** (Playwright, with Chromium 151), as in
    Mr Onion's own image. Chromium 151 doesn't stop a beacon on a route
    abort (Phase 43); the proxy refuses at the network, which covers that.
11. **Containment is proven without publishing ways past the filter.**
    Acceptance Criteria 2's test-only path hands the sandbox a body without
    the code check, so no fixture needs a way past it. At Gate A, the
    verifier also runs the privately recorded gaps against the sandbox,
    outside the repo.
12. **No new screen.** The phase adds report notes only, so the Screens
    rules (`QUALITY_GATES.md` §4) don't apply.

## Context

- **Phase 42's batch 2 ruling 5 (2026-10-14).** Gap tests "turn text read
  from a site under test into code that runs on Emil's machine, and
  candidates carry that code to other sites". TFP-202 hardened them (P0),
  and "a real sandbox (the tests run inside Docker) is the follow-up".
- **TFP-202's hardening, as built:**
  - Claude Code is called with every tool off, from an empty temporary
    folder.
  - Tests run with a stripped environment (`src/lib/run/child-env.ts`).
  - The code check parses the body and refuses imports, `process`,
    `require`, network and dynamic code.

  That is a filter on the code. Nothing contains the code if the filter
  misses something.
- **Where model-written code runs today:**
  - gap tests: `runGapSpec` in `src/lib/gap-writer/gap-run.ts`;
  - candidates and bound candidates: bound into the main run
    (`src/lib/candidates/apply.ts`, TFP-203).

  Both run on the host, as the user, with the repo, the data folder and the
  home folder in reach.
- **Phase 44** makes scenario tests the gap writer's purpose. They change
  data on purpose, so containing them matters more.
- **The gap writer is off unless a site opts in.** Nothing runs model code
  by default today, so the sandbox lands before Phase 44's writer, not
  urgently now.

## Decisions

1. What runs in the sandbox, and what doesn't.
- **Inside:** every test a model wrote:
  - gap tests and their revisions;
  - candidates, bound or not;
  - scenario tests.

  It doesn't matter which run mode or which site.
- **Outside, as today:** the reviewed code:
  - the template's tests;
  - promoted library entries (Phase 42's promotion is a reviewed commit
    with Emil's approval).
- **The writer stays on the host.** Claude Code is called with every tool
  off, from an empty folder (TFP-202), and writes text, not running code.
  Running it in the container would need its sign-in inside the container.
  - The writer's revisions read the sandbox's results like any other.
- **Bound candidates leave the main run.** They move into the sandbox run
  of the same job, and their results are merged into the report's
  candidate and gap sections as today.

2. The container.
- **Image:** Microsoft's Playwright image, pinned to the exact version
  `package.json` resolves (`@playwright/test`), and to its digest.
  - A Playwright upgrade moves the pin in the same commit.
  - The tests run in Chromium only (Phase 16).
- **One container per run,** not per test. It holds every model-written
  test of that run and is removed when they finish.
- **Mounts:**
  - the run's model-written specs and their config, read-only;
  - one empty output folder, writable.

  Nothing else: not the repo, not the data folder, not the home folder.
- **Environment:** TFP-202's stripped environment. No keys, tokens or
  TestForge settings.
- **Sign-in state:** a signed-in run's `storageState` (Phase 20) is mounted
  read-only for the run and removed after. It is never written into the
  image or the output folder.
- **Limits:**
  - CPU and memory capped;
  - not privileged;
  - no added capabilities;
  - a non-root user;
  - a read-only root filesystem, apart from the output folder and a
    temporary folder.

3. The network: only the run's target hosts (Emil, 2026-10-20).
- **The way out:** the container's only route is a small forward proxy
  started with it. The proxy allows:
  - the run's target hosts;
  - for a remote site, the hosts its pages load, as recorded by the main
    run's crawl.

  Anything else is refused and named in the results.
- **The browser in the container uses the proxy.** The container sits on
  an internal Docker network with no other way out.
- **Local targets** (the local Toolshop copies, in WSL from D26) are reached
  through the host.
  - The app calls its API at `http://localhost:8091` from the browser, so
    inside the container `localhost:4200` and `localhost:8091` must reach
    the host's ports.
  - The mechanism is named in TFP-229's commit. Proven by Acceptance
    Criteria 3.
- This is defence in depth behind the code check, which already refuses
  `fetch`, `XMLHttpRequest`, `WebSocket` and `page.request`.

4. What leaves, and how it is checked.
- **Only the output folder leaves:**
  - Playwright's JSON report;
  - for failures, traces, screenshots and video.
- **Capped in size.** A run over the cap keeps its report and drops the
  largest attachments, saying so.
- **TestForge reads it as untrusted data,** like the page text in TFP-202.
  - It is parsed, never executed.
  - Every captured file goes through Phase 20's credential scan, as today.

5. No Docker, no model-written tests (Emil, 2026-10-20).
- If Docker isn't running, or the image or proxy won't start, every
  model-written test in the run is Not run, with the reason "sandbox
  unavailable: start Docker Desktop".
- The rest of the run goes ahead.
- They are never run outside the sandbox. There is no setting to allow it.

6. The cost: at most 60 seconds per run (Emil, 2026-10-20).
- **What's measured:** start, proxy, the tests' own time, and removal, on
  local Toolshop. The image pull is done once and measured separately.
- **Up to 60 s more** than the same tests run on the host today: kept.
- **Over 60 s:** the design is revisited before it is kept, for example by
  keeping one container warm between runs. Recorded either way.

**Amended 2026-12-03 (Emil; TFP-231's design check, refined the same day
after its plan reviews):** the same 60 s rule applies per generation. A
generation's gap checks, each in a sandbox of its own, may add at most 60 s,
judged at 15 checks (the defaults' maximum: 5 gaps × 3 attempts); checks are
counted, not gaps. The overhead is the sandbox side's wall time minus the
host side's on the same specs, run in pairs; per generation, it is the
per-check overhead × 15. The per-run and per-generation limits are judged
separately; for a run that does both, their sum is recorded in `outcome.md`,
ungated. Over 60 s, the design is revisited from the comparison in TFP-231's
design check.

**Amended 2026-12-08 (Emil; Gate B's speed decision, TFP-317):** the
per-generation limit becomes relative, with a ceiling. A generation's gap
checks may add at most **15 % of a real generation's total time, and never
more than 120 s**, still judged at 15 checks (per-check overhead × 15). The
per-run limit stays 60 s. Why the change: the 60 s figure was set on
2026-12-03 before any generation's length was known, and what the tester
waits through is the whole generation, of which the sandbox's checks are one
part. Made after TFP-231 and TFP-314 measured the checks (85.9 s at 2 CPUs,
68.8 s at 4), and before TFP-317 measures a real generation, which the 15 %
is taken from.

**Amended 2026-12-08, later (Emil; TFP-317's result): the per-generation
rule becomes a regression gate.** The 15 % rule failed against a measured
generation: the median generation took 208.1 s, so the limit was 31.2 s,
against 91.2 s at 2 CPUs and 68.8 s at 4 (TFP-314). Nothing designed fits
15 % without weakening isolation: removing every Docker step (options C and
D) would leave about 2.5 s per check, about 37 s, because most of the
overhead is the browser running more slowly inside a CPU-limited container.
So:
- **The baseline:** after TFP-314's CPU fix is built, the per-check overhead
  is measured with TFP-231's harness under its rules on this machine (12
  CPUs) and recorded, with the per-run overhead and a real generation's share
  beside it.
- **The gate, from then on:** at the last gate of any ticket or phase that
  changes the sandbox, the proxy, the relay or the gap checks, the per-check
  overhead is measured again the same way; a median more than 10 % above the
  baseline fails that gate.
- **Another machine** is measured and recorded as its own baseline, never
  compared with this one.
- The per-run limit stays 60 s.
Rejected: raising the percentage to fit (a second threshold set after seeing
the numbers, which would then constrain nothing); keeping 15 % (Gate B
couldn't pass without weakening isolation); fewer checks per generation (it
trades the gap tests' quality for a timing rule).

7. Results are the same.
- On the fixture, every model-written test gets the same result inside the
  sandbox as it got on the host, apart from tests that reach a host outside
  the allowed set. Those are now refused, and each is named.

**Amended 2026-12-03 (Emil; TFP-231's plan review, ruling 2):** since TFP-230
no model-written test can run on the host, so the comparison uses the
stand-in writer's tests and the template's, run on both sides. One stand-in
spec calls a host outside the allowed set, which is fixed before measuring:
a small local server on a spare port that isn't one of Mr Onion's own. It is
refused and named in the sandbox and passes on the host: the one expected
difference.

**Amended 2026-12-04 (Emil; TFP-231, mid-build ruling 2):** "on the fixture"
becomes the local Toolshop, as for Decision 6, its data reset before every
run.

## Acceptance Criteria

1. What runs where
- **The model's tests:** on the fixture, with the gap writer (a stand-in
  writer) and candidates on, the run record shows every model-written test
  ran in the sandbox.
- **The rest:** the template's tests and promoted entries ran on the host.
- **Amended 2026-12-09 (planning session, from Gate B's review, finding
  30):** promoted entries run in the sandbox, not on the host, since the
  owner's ruling of 2026-11-21 ("Review before building", item 4). This
  line wasn't updated then. The rest: the template's tests ran on the host.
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

## Regression Policy

- **`TEST_PLAN.md` cases:**
  - each mount;
  - each limit;
  - the proxy's allow and refuse;
  - the local-target route;
  - the output cap;
  - the credential scan of sandbox output;
  - Docker unavailable;
  - bound candidates leaving the main run;
  - results unchanged.
- **The image pin:** a unit test fails if the image's Playwright version and
  `package.json`'s resolved version differ.

## Related, deferred (not this phase)

- **The main run in a container.** Not planned: the template is reviewed
  code. Revisit if TestForge is ever deployed (the SaaS phase,
  `saas-prerequisites.md`).
- **The writer in a container,** if Claude Code's sign-in can be used
  there.
- **A warm container between runs,** only if Decision 6's bar is missed.

## Dependencies and order

- **D26:** the local Toolshop copies in WSL. The local-target route is
  proven against them.
- **Phase 43:** none directly.
- **Before Phase 44's TFP-226.**
- **In the build order:** after D19, before Phase 44.

## Backlog

### TFP-228 — The sandbox container and its mounts

- **Phase:** 45 · **Priority:** P1 · **Labels:** `security`, `run`
- **Status:** **Done** (2026-11-23, PR #68). Verified by the planning
  session (2026-11-23), after the output-folder fix. `src/lib/sandbox/`
  and `sandbox/Dockerfile`; RUN-92 to RUN-98. Nothing routes a test to it yet
  (TFP-230), and it has no network yet (TFP-229: `--network none` until the
  proxy). The container also enforces its own time limit, so it ends if Mr
  Onion's process dies or a test blocks Node.
  - **For TFP-230, from this ticket's review:** a signed-in run's session
    can reach the output folder (a failing test's trace holds its cookies,
    and a body can write them out), so the output must go through Decision
    4's credential scan before anything reads it, as Acceptance Criteria 4
    says; TFP-230's tests include a failing signed-in test. And "no host
    path" is checked again against the routing code there: at this ticket
    it's a check of the sandbox module's source.
  - **From the planning session's verification (2026-11-23):** the output
    folder is the container's, so anything in it may be a link. The report
    is read only as a regular file directly in it, never through a link, and
    only once Docker confirms the container is gone (RUN-98). TFP-230 reads traces,
    screenshots and video through the same reader, `readSandboxOutput`.
- **Problem it solves:** model-written code runs on the host with the repo,
  data and home folder in reach.
- **Scope:** Decisions 2 and 5. Acceptance Criteria 2 and 5.
- **Deliverables:**
  - the pinned image and its version test;
  - one container per run;
  - the mounts, environment and limits;
  - the no-Docker rule;
  - `TEST_PLAN.md` cases.
- **Dependencies:** none.

### TFP-229 — The network: target hosts only, and local targets through the host

- **Phase:** 45 · **Priority:** P1 · **Labels:** `security`, `run`
- **Status:** **Done** (2026-11-29, PRs #78 and #80). Built 2026-11-28. Verified (owner and planning session, 2026-11-28), with one fix before pushing: Mr Onion's own ports from its running process. `sandbox/proxy.mjs`,
  `sandbox/addresses.mjs`, `src/lib/sandbox/network.ts` and `relay.ts`;
  RUN-99 to RUN-103. Nothing routes a test to the sandbox yet (TFP-230).
- **Scope:** Decision 3. Acceptance Criteria 3.
- **Deliverables:**
  - the internal network and proxy;
  - the allowed set from the run;
  - the local-target route, named in the commit;
  - `TEST_PLAN.md` cases.
- **Dependencies:** TFP-228; D26.
- **From the planning session (2026-11-28), before building:**
  1. The allowed set is exact host:port pairs from the run, not hosts.
     Only the run's local ports are reachable on the host; Mr Onion's own
     server port is always refused, even if a run names it, and so are
     other local services. Red first: a sandboxed test that requests Mr
     Onion's own API is refused and named.
  2. The local-target route must work on both Docker Desktop and the
     nightly's Linux engine, or the record says plainly where the
     acceptance test runs.
  3. The proxy connects to the address it checked, with no second lookup,
     and the private-address refusal covers IPv6 and IPv4-mapped
     addresses. Hosts in the proxy's log are the test's text: read
     through `readSandboxOutput`'s rules, as data, shown escaped.
  4. The proxy's image is pinned by digest, as the sandbox image is.
- **As built:**
  - **The network.** A run given its allowed set gets its own
    `--internal` Docker network: no route out, no DNS beyond it. The
    proxy, in a second container, is on that network as `proxy` and on
    Docker's default bridge. The browser is sent to it for everything
    (`proxy` in the run's config). Playwright 1.62 also adds
    `<-loopback>` itself, so localhost goes through the proxy too. The
    test's own Node code has no way out at all. The network is made with
    no gateway (`gateway_mode_ipv4=isolated`): on a Linux engine an
    internal network's gateway is an address of the host itself. An
    engine that still gives it one makes the sandbox unavailable. Both
    containers and the network are removed after the run, each marked for
    removal before it's made. A run given no allowed set keeps
    `--network none`.
  - **The allowed set** (`sandboxAllowList`, ruling 1, review item 7):
    - the target's pair;
    - the pages the saved crawls visited and their requests, on the
      site's own hosts by Phase 43's same-site rule, each with the port
      it used.

    A page a redirect took the crawl to is a third party too. That's
    stricter than Phase 43's `ownHostsOfSite`, which counts every page's
    host. Review item 7 is about a signed-in session reaching a third
    party. Confirmed (owner, 2026-11-28).

    A local pair is allowed only for a local target. Mr Onion's own
    ports and the local model's (Ollama's) are never allowed, whatever
    the run names. Mr Onion's own ports are every TCP port its own
    process is listening on, read from the system (`/proc` on Linux,
    `netstat -ano` on Windows, `lsof` elsewhere), plus `PORT`. When
    they can't be read, 3000 and 3100 are refused too. That's from the
    planning session's verification (2026-11-28): `PORT` alone missed a
    server started without it. Red first: with `PORT` unset and the
    server on a port of its own, a sandboxed request to it reached it
    ("Mr Onion's own server: failed"); now it's refused by name. The
    Windows and Linux readers are tested; `lsof` (macOS) isn't. The proxy refuses them again
    by name. Docker's own names and third parties are left out, each
    with why. `urlsTheCrawlRecorded` reads the crawls' addresses, ports
    included; `hostsTheCrawlRecorded` now reads its hosts from it,
    unchanged.
  - **The proxy** (`sandbox/proxy.mjs`, rulings 1 and 3):
    - It passes plain HTTP as absolute-form requests, and HTTPS and
      WebSockets as CONNECT tunnels. A plain request's Host is set to the
      pair the proxy checked, so a shared front end can't be asked for
      another site.
    - A remote name is looked up once. If any address it resolves to
      isn't public unicast (`sandbox/addresses.mjs`), it's refused;
      IPv6 forms carrying an IPv4 address are judged by it. Otherwise
      the proxy connects to the address it checked.
    - Each refusal is one JSON line in the proxy's own output folder, at
      most 500, then one line saying the log is full, which the results
      report (`refusalsCapped`). Mr Onion reads it only once the proxy is
      confirmed gone,
      through `readSandboxOutput`, and checks it field by field (host
      name or IP, port, one of four reasons); anything else is counted,
      never shown. Showing the hosts escaped in the report is TFP-230's,
      where the report sections are; the values reaching it are already
      checked.
  - **The proxy's image** (ruling 4): the sandbox image itself, pinned
    by digest, with the two proxy files copied in and hashed into its
    tag. So there's no second image to pin or pull. Its container has
    the same locks as the test container, with smaller limits (0.5 CPU,
    256 MB, 64 processes) and its own time limit.
  - **The local-target route, the mechanism this ticket names**
    (ruling 2): the proxy sends `localhost:<port>` to Mr Onion's relay on
    the host (`relay.ts`). That's one relay port per local pair of the
    run, each connecting only to that port on the host's loopback. Bytes
    pass through unchanged, so the app sees `Host: localhost:<port>`.
    The relay listens where the proxy's container can reach it as
    `host.docker.internal`:
    - **Docker Desktop:** 127.0.0.1. The container reaches the host's
      loopback (probed 2026-11-23).
    - **A Linux engine on the same machine:** the default bridge's
      gateway (docker0), with `--add-host
      host.docker.internal:host-gateway` on the proxy. A service bound to
      127.0.0.1 can't be reached through the gateway, hence the relay.
      While a run lasts, another container on the default bridge could
      reach the relay too, and through it only that run's local target
      ports.
    - **A remote engine** (`DOCKER_HOST` elsewhere): no local route.
      The run's `networkProblem` says so, and local pairs are refused.
  - **Where the acceptance test runs:**
    - **Docker Desktop on Windows** (2026-11-28): every case, the local
      with-bugs Toolshop included. On the host, the home page listed 9
      products from 3 successful calls to `localhost:8091`. In the
      sandbox it listed 9 and passed. The proxy named
      `cdnjs.cloudflare.com:443`, a third party, as refused.
    - **WSL (Ubuntu) against Docker Desktop's engine:** 16 of 17 passed,
      the relay route included. The Toolshop case failed only at its
      host half: WSL's browser folder has no Chromium for Playwright 1.62.
    - **The native Linux engine** (the nightly's unit run on
      `ubuntu-26.04`, dispatched on the branch):
      - On `a363612` (run 46193942793), it failed: 988 tests, 944 passed,
        1 failed. Every local target was refused, because the relay's
        address check listed the machine's interfaces, and Node leaves out
        `docker0` while it's down (no container on the default bridge
        yet). Fixed by asking by binding to the address (PR #80).
      - On `16cda32` (run 46195726852): 989 tests, 946 passed, 0 failed,
        43 skipped (TFP-292's 40, the Toolshop case and two Windows-only
        cases).
      - Passing there: the loopback-route case (a local page and its own
        API through the relay on the bridge gateway), the gateway case,
        the own-port case and the DNS-to-private case.
      - The Toolshop case skips there (no Toolshop), so on Linux the route
        is proven by the loopback case, not the Toolshop.
  - **Not covered** (accepted as recorded, owner, 2026-11-28; both in the
    deferred-work register, unplaced):
    - **An HTTPS tunnel's TLS name (SNI):** the proxy sees only the
      CONNECT target. A test can tunnel to an allowed site's address and
      name another site inside TLS (domain fronting through a shared
      front end). Closing that needs the proxy to read TLS.
    - **A LAN target** (`http://192.168.1.17`): refused, as a private
      address, since only public addresses and the run's own loopback
      ports are reached. A route for it is a later decision.
    - **A `.test` or `.localhost` name** the host resolves itself:
      only `localhost` and loopback addresses are local pairs.
    - **A LAN-bound Mr Onion:** the CLI and the Action have no server of
      their own. A Mr Onion bound to a LAN address isn't supported, so
      only its loopback port is refused.
- **Red first (by mutation, 2026-11-28),** each check removed in turn,
  then restored:
  - the own-port rule gone from the allowed set and the proxy: the
    sandboxed test got Mr Onion's API answer;
  - the same-site check gone: two third parties allowed;
  - the IPv4-mapped rule gone: `::ffff:127.0.0.1` read "reserved";
  - a second lookup to connect: the request went to the second answer;
  - any host read from the log: a script-shaped host came back;
  - Host rewritten: the app saw the relay's address;
  - the test container on the default bridge: its Node code reached the
    host;
  - no address check: the run reached the host's server;
  - a bypass naming loopback: the local site wasn't reached.

  Removing the config's own `<-loopback>` changed nothing, since
  Playwright adds it.
- **Found by the fresh-context review and fixed (2026-11-28), red first
  where it could fail:**
  - **The proxy passed the test's own Host header.** A shared front end
    could have served another site. It's now set to the checked pair.
    Kept, the server saw `thirdparty.example`.
  - **On a Linux engine, the internal network's gateway is the host**,
    where a service on every interface would answer the test's own Node
    code. The network is now made without one, and a run whose network
    has one is unavailable. Without the option, the run was unavailable
    on Docker Desktop. The test now also tries the network's `.1`
    address against a host service on every interface. That case can
    fail only on a native Linux engine.
  - **A crawled page's host skipped the same-site rule.** It doesn't now;
    with it exempt, `login.microsoftonline.com:443` was allowed.
  - **Filling the log could hide later refusals.** A full log now says
    so; without that line, 500 lines and no sign. A host longer than 253
    characters is refused as a bad request.
  - **A local pair with no route read "not in this run's allowed set".**
    It now reads `no-local-route`.
  - Also fixed:
    - the network and proxy are marked for removal before they're made,
      and the network's removal is retried;
    - the proxy's own time limit now covers its start and readiness wait
      (run + 120 s);
    - a tunnel whose client left during the lookup isn't opened;
    - two comments were corrected.

### TFP-309 — The proxy password redacted, and the artifact route's containment check

- **Phase:** 45 (placed before TFP-230 at Gate A, owner, 2026-11-29) ·
  **Priority:** P2 · **Labels:** `security`, `run`
- **Status:** Built (2026-11-29). RUN-104 and RUN-105.
- **Problem it solves:** two host-path findings from D28's last zones at
  Gate A.
  - A proxy URL's password reaches a run's tests: `child-env.ts` passes
    `HTTP_PROXY` and `HTTPS_PROXY` on (TFP-209). But a run's redaction
    list held only the login's secrets, so a test that printed the setting
    left the password in the report.
  - The artifact route (`src/app/api/run/route.ts`) checked an artifact's
    path with `startsWith(root)`, no separator. A file in
    `.../artifacts-<id>-other` passed as inside `.../artifacts-<id>`.
    TFP-198 fixed the same thing in `persistence.ts`.
- **Scope:**
  - the proxy password, as written and decoded, is added to the run's
    redaction list (`proxySecrets`). That includes a setting without a
    scheme (`ops:secret@proxy:8080`, read as http) and a token as the user
    name. As for a login, a secret under 4 characters isn't redacted;
  - the route uses `persistence.ts`'s `isInside`: a relative path, not a
    string prefix.
- **Acceptance criteria:** red first for each.
  - A real run whose test fails with `HTTPS_PROXY` in its message keeps
    the password in neither its result nor its saved run; the message
    reads `http://ops:[redacted]@...`. Red before: the password was in
    the saved result.
  - An artifact in a sibling folder that starts with the run's folder name
    gets 400, and its content isn't served. Red before: 200, with the
    file's content.
- **Not done:**
  - **The sandbox's own environment** (TFP-230's condition 3): no proxy
    setting enters the container there at all.
  - **Gap runs** (`gap-run.ts`): they pass the proxy settings on too, and
    return a failure's message without this redaction. Not live while
    TFP-292 holds model-written bodies back; TFP-230 moves them into the
    sandbox, which gets no proxy setting.
- **Found by the fresh-context review and fixed:**
  - a setting without a scheme went unredacted;
  - a token-only user name went unredacted;
  - the 4-character minimum wasn't stated;
  - the test claimed to check the console output, which the run's
    reporters don't keep. It now checks the result's redacted message and
    the saved run.

### TFP-230 — Model-written tests run in the sandbox; results come back

- **Phase:** 45 · **Priority:** P1 · **Labels:** `security`, `run`, `report`
- **Status:** Verified (planning session, 2026-12-01). Built 2026-11-29; the
  owner's three decisions (2026-11-29), the sandbox's progress (2026-11-30),
  three fresh-context reviews' fixes and the provenance decision
  (2026-12-01) added. `src/lib/run/split.ts`
  (the sandbox's unit), `src/lib/sandbox/run-pass.ts` (the sandbox's pass),
  `executor.ts`, `gap-run.ts`, `redact.ts`, the request cap's fixture and
  `sandbox/proxy.mjs`, the server's provenance record (`src/lib/run/provenance.ts`)
  and the site suite's reuse (`src/lib/site-suites/reuse.ts`); RUN-106 to RUN-115.
- **Scope:** Decisions 1 and 4. Acceptance Criteria 1 and 4.
- **Deliverables:**
  - gap tests, candidates and bound candidates routed to the sandbox;
  - the output read as data, capped and scanned;
  - the report sections unchanged;
  - `TEST_PLAN.md` cases.
- **Dependencies:** TFP-229.
- **Acceptance criteria added at Gate A (owner, 2026-11-29),** from D28's
  last two zones (`src/lib/run/child-env.ts`, and the paths that read model
  output into reports). TFP-230 must meet all three:
  1. **(High)** An attachment path in a sandbox report maps into the output
     folder (`/sandbox/out/...` to a path relative to it) and is read
     through `readSandboxOutput`. It's never resolved on the host. Today
     `createExecutionArtifacts` (`src/lib/report/artifacts.ts`) resolves
     `attachment.path` against the host, and `persistence.ts` moves that
     file into the run's evidence. A sandbox report naming a host file would
     have it moved and served.
  2. **(Medium)** The credential scan doesn't follow links: `listFiles` and
     `scrubFile` (`src/lib/run/redact.ts`) treat a link as a file, and read
     and rewrite its target. And the sandbox's report is redacted with the
     run's secrets before it's stored; `runInSandbox` returns it as it came.
  3. **(Low)** `options.env` takes an explicit allow-list of names, not
     whatever a caller passes. `REFUSED_ENV` checks names only, so a value
     such as a proxy URL with a password would pass.
- **Added (owner, 2026-11-21, with TFP-292):** model-written bodies run
  again only inside the sandbox, with the code check's allowlist kept as a
  first filter. Until then they don't run at all
  (`src/lib/gap-writer/model-bodies.ts`). That includes the local model's
  and OpenAI's whole-suite generation (amended the same day). This ticket
  turns them back on there, and the tests skipped until then run again.
- **The owner's answers before building (2026-11-29):**
  1. **The request cap:** (a), plus a backstop.
     - Relay the slot server into the sandbox as one more allowed endpoint,
       its port only, so model-written tests share the host run's cap. A
       client may release only slots it took.
     - The proxy limits concurrent connections per capped host to 2, so a
       test that ignores the fixture is still bounded.
     - For HTTPS the proxy bounds connections, not individual requests.
  2. **Promoted entries** join the model-written set and leave the host.
- **As built:**
  - **Where each test runs** (Decision 1, review items 3, 4 and 6).
    `splitSuite` sends every model-written test to one sandbox unit:
    - by its describe (`Gap tests`, `Candidate tests`, `Local model (`,
      `OpenAI (`);
    - or by its own title (`gap test: `, `candidate <id>: `,
      `library promoted.`) or annotation (`gap-test`, `candidate`), so a
      promoted entry inside the template's Functional describe goes too;
    - or the whole suite, when its generation record says OpenAI wrote it,
      imports and top-level code included.

    The serial group keeps only the host's data-changing tests. The
    executor never writes the sandbox unit to a host folder, and checks
    every host unit again before writing it: one that still holds a
    model-written test stops the run. `MODEL_BODIES_RUN` is gone, so no
    setting runs a model-written body on the host.
  - **The sandbox's pass** (`runSandboxPass`): after the host's passes,
    inside what's left of the run's budget.
    - It's given the run's allowed set (TFP-229), its session, the run's
      selection and the interactive switch.
    - Its JSON report is merged with the host passes', so the report's
      sections are unchanged.
    - Stopping the run stops it (`job.stopSandbox`, through an abort
      signal to the container): its tests are Not run, "stopped". Red
      first: before, the stopped run's sandboxed test ran on to Failed
      after 35 s; after, Not run in 4.7 s.
    - Without Docker, each of its tests is Not run with Decision 5's
      reason, in a report built from the unit's parsed titles. The unit's
      code never loads on the host: a describe's body runs when Playwright
      loads a file.
  - **Gap checks:** `runGapSpec` runs in the sandbox. Without Docker a
    check is "failed" with Decision 5's reason, so an unchecked test is
    never saved.
  - **Gate A's three conditions:**
    1. An attachment's path is mapped from `/sandbox/out/...` into the
       output folder and read through `readSandboxOutput`, then copied
       into the run's artifacts. Any other path is dropped and never read.
    2. The credential scan removes links (symbolic links, junctions, hard
       links) as entries and never reads or rewrites what they point to.
       The sandbox's report is redacted with the run's secrets before it's
       written.
    3. The container's environment is an allow-list
       (`SANDBOX_ENV_ALLOWED`): the interactive switch, and on a capped
       host the request cap's settings, its token under a name without
       "TOKEN". Nothing else a caller holds.
  - **The request cap** (answer 1):
    - On a capped host, the slot server's port is relayed into the sandbox
      as a local pair. It's taken out of the own-port refusal, the one
      exception.
    - The cap's fixture is mounted beside the spec. In the sandbox it asks
      for its slot through the proxy, as an absolute-form request held
      open. Node's own `fetch` stays unproxied, so a test's Node code
      still has no way out.
    - A slot is its own connection, and the slot server takes no release
      request, so a client can release only its own.
    - The proxy closes its connection to the target when the client goes,
      so a held slot is handed back. It flushes a headers-only answer, so
      a slot reaches the client. It gives the run's capped pairs one pool
      of the slot count of connections at once (owner decisions below),
      the rest waiting.
  - **Mr Onion's own ports, in tests:** a fixture site a test serves from
    its own process counts as one of Mr Onion's own ports, and is refused.
    The recorded comparison fixture's recording server is one. Tests let
    such a port through with `letOwnPortThroughForTests`, as
    `setMachineLimitForTests` does; nothing outside the tests calls it.
    `mr-onion run --server`'s site is a separate process, so it isn't
    affected.
- **Removed, as they tested only the held path** (review item 6): TFP-292's
  seven held-state tests. All seven asserted the held behaviour this
  ticket ends:
  - `model-bodies.test.ts`:
    - the writer never called;
    - a saved gap test kept but not run;
    - a pool candidate not bound;
    - a promoted entry not bound.
  - `route.held.test.ts`:
    - the local model's gap fill held;
    - its Comprehensive scenarios held;
    - OpenAI's suite held.

  The 40 tests skipped with TFP-292's reason run again, through the
  sandbox. On the gap-writer, candidates and promoted files, 20 of 20
  passed (2026-11-29).
- **Owner decision (2026-11-29): the proxy's connection limit on a capped
  host is the slot count,** taken from the run's own cap
  (`requestCap.stats().perSecond`, Phase 39's
  `CAPPED_HOST_REQUESTS_PER_SECOND`, 5 today), not a number of its own. A
  test pins the two as equal, so they can't drift if Phase 39's cap is
  retuned; red first, it failed on the 2 the limit had been.
  - **Why:** the 2 was a placeholder, never measured. On an HTTP/1.1 site
    it was tighter than the slot server's 5, so a page could wait at the
    proxy and fail its assertion. The starved rule reads only slot waits
    (`x-mr-onion-cap-queued`), so that failure was reported Failed against
    the site, not Not run as starved.
  - **Now:** the slot server stays the only limit the starved rule reads,
    and the proxy bounds only a test that bypasses the fixture.
  - **Unchanged:** for plain HTTP the limit counts requests in flight (one
    connection each); for HTTPS it counts tunnels, not the requests each
    carries. The sandbox runs one worker, after the host's passes, so
    Phase 39's 3 workers never share it.
- **Owner decision 1 (2026-11-29): server-side provenance.**
  - **The ruling:** any suite or unit that differs from what the server
    generated, and recorded, runs in the sandbox whole. That includes an
    OpenAI suite with no generation record.
  - **What it means:** hand-edited suites and kept site-suite edits go to
    the sandbox too. A hand-edited suite against a LAN address is then
    refused, as the sandbox refuses private addresses, until D55 is
    decided. In CI, which has no Docker, a kept edit is Not run with
    Decision 5's reason.
  - **As built:**
    - The server records the hashes of the parts it generated
      (`recordProvenance`, `provenance.ts`, per site, the last 20
      generations): each top-level statement, each describe's shell, each
      test. A test a person edited is left out of the record.
    - The executor trusts only those parts (`trustedParts`). An untrusted
      top-level statement sends the whole suite to the sandbox; an
      untrusted describe shell, that describe's tests; an untrusted test,
      itself.
    - The earlier rules still apply as well: describes, titles and
      annotations, and an OpenAI record.
    - This answers RUN-106's open question about a header's top-level
      code: an unrecorded header now sends the suite whole.
  - **Red first:** an OpenAI suite with its record removed reached the
    host ("the suite never loaded on the host"); a template unit with one
    line changed ran on the host ("the changed test didn't run on the host", actual true). Both again by mutation, 2026-11-30.
- **Owner decision 2 (2026-11-29): the proxy's pool is keyed as the slot
  server keys its cap,** read from the same function, not a new
  "site domain" rule.
  - **What that key is today:** the slot server's cap is per run, not per
    site. One pool serves the run. A request is in it when
    `countsAgainstCap(url, siteDomain)` says so: the site's own host and
    its subdomains, by `siteDomainOf` (the last two labels, or three
    under a country's registry label), not the Public Suffix List.
  - **As built:** `cappedNetwork` gives every pair `countsAgainstCap`
    counts one shared pool (`pool: "request-cap"`), limited to the slot
    count. A pair it doesn't count has no limit. The proxy keys a pooled
    pair's connections by the pool's name, and any other by its own pair.
    A test pins the two as using the same function.
  - **The timing reporter** runs inside the sandbox: `timing-reporter.cjs`
    is mounted beside the spec and writes to the output folder. It is read
    back through `readSandboxOutput` and redacted, then merged with the
    host's timing, so the starved rule covers sandboxed failures.
  - **Red first:** with a pool per pair, two capped hosts of one site
    took more than the pool between them ("never more than the pool's 2
    across both hosts"). Without the reporter, a sandboxed test the cap
    slowed was reported Failed ("expect(locator).toHaveText(expected)
    failed Locator: locator('#state')"). After the change, it is Not run,
    "starved by the request cap".
- **Owner decision 3 (2026-11-29): a reused gap test for a page this run
  excluded is left out of this run only.**
  - It stays in the site suite, neither retired nor regenerated. It
    doesn't appear in the Not-run report, the same as other excluded
    tests.
  - **As built:** `applySiteSuite` keeps a gap-writer unit whose pages
    are all outside the run's inspected pages in the manifest as it is.
    Its code isn't added to the run's.
    - Leaving a page out changes its type's fingerprint, so TFP-194's
      rule (a gap test stays while its type is unchanged) would have
      retired it on the next full run.
    - So the kept unit carries its page's signature from the last run
      that inspected it (`pageSignatures`). The next run that inspects
      that page keeps it if that page alone is unchanged, then drops the
      stamp.
  - **Red first:** before, the run that left page 103 out retired its gap
    test ("it stays in the site suite", actual false). Once kept, the next
    full run retired it ("back when the page is", actual false).
  - **Not changed:** TFP-194's rule otherwise. A gap test whose own page
    is inspected is still retired when its type's fingerprint changes,
    including when only a sibling page was left out. That is wider than
    this decision. **Owner (2026-12-01):** whether a gap test should be
    judged by its own page's signature everywhere is a later ticket, not
    TFP-230. It's the deferred-work register's D62.
- **Owner decision (2026-11-30): a sandboxed suite's live progress, built
  in this ticket.** The regression run showed that under decision 1 every
  hand-edited or client-written suite ran with no live progress. And when
  such a run was stopped, every sandboxed test was Not run, even one that
  had passed. The owner's five conditions, each red first:
  1. **A strict schema.** Progress lines are parsed against the three
     events the reporter writes, their fields and nothing else
     (`src/lib/sandbox/progress.ts`), and a title must be one of the
     unit's parsed titles. A line is at most 200,000 characters, and the
     pass reads at most 5,000 lines. Anything that doesn't parse is
     dropped and counted ("N line(s) ... dropped, never shown"). Red, by
     mutation: with extra fields allowed, or any title, or no line cap,
     the schema tests failed.
  2. **Redacted.** Progress lines go through the run's redaction, as the
     report does (D28's condition 2), before they're shown or stored.
     After a stop they're stored with the run's artifacts
     (`sandbox/progress-lines.json`). Red, by mutation: unredacted, the
     secret reached the record.
  3. **Text only.** Titles and messages are shown as React text, never as
     HTML. The host's reader is given Mr Onion's own serialisation of each
     kept event, never the container's line. A browser test shows a
     sandboxed test titled `<img src=x onerror=...>` on the run page as
     that text, with no element made and the handler never run.
  4. **The report decides.** When the sandbox's report comes back, it
     decides the results. Progress lines decide results only after a stop,
     for the tests that finished. Those carry the annotation
     `progress-lines` ("the run was stopped, so the sandbox's report
     never came back: this result is from its progress lines"), and the
     run's output says how many. Red, by mutation: with the progress lines
     ignored on a stop, the passed test was Not run; with them deciding
     over the report, a forged "passed" line won over the failure.
  5. **Untrusted, as the report is.** The sandbox's stdout is untrusted,
     the same as its report: the sandbox protects the host, not whether
     the results are honest. A test can forge progress lines for its own
     titles. It writes them to the container's own stdout
     (`/proc/1/fd/1`), past Playwright's reporters, and they pass the
     schema. So live progress, and the results of the tests that finished
     before a stop, are only as honest as the suite.
     - **Top-level code can send the begin event first.** A spec's
       top-level code runs when Playwright loads the file, before the
       reporter's begin event. Only one begin event is read, so a forged
       one sent then is kept and the reporter's own is dropped. The
       forged one must still pass the schema: only the unit's titles, and
       a total that matches. Its ids then name the tests, so the
       reporter's later events, which use other ids, are dropped, and
       only the suite's own lines are shown. This changes nothing above:
       it can say no more than its own titles' results, and the report
       still decides when it comes back.
  - The regression test "preserves planned, interrupted, and not-run test
    states when a run is stopped" is unchanged, and passes against a
    sandboxed suite.
  - **As built:** the host's progress reporter
    (`src/lib/run/progress-reporter.ts`, moved out of `executor.ts`) is
    mounted beside the spec. `runInSandbox` streams the container's
    stdout to `runSandboxPass`, whose reader hands each kept event to the
    executor's progress, as the host's passes do.
- **The third fresh-context review (2026-11-30, `/code-review`)** checked the
  whole uncommitted change against this ticket's criteria, D28's three
  conditions and the five progress-line conditions. Its findings, rated
  here, each Medium one fixed with a test seen failing first:
  - **Medium, fixed:**
    - A stop landing after the report came back threw the report away, and
      the progress lines decided (condition 4). The report now decides
      whenever it came back. Red: `sandboxPassOutcome(true, true)` was
      "stopped".
    - The sandbox's timing (and report) could name a host test's id, so
      the starved rule could turn a host failure into Not run. The
      sandbox's ids are now `sandbox-<id>`, in its report and its timing
      alike. Red: a host id came through unchanged.
    - A progress event's id wasn't tied to the begin event, and wasn't
      redacted: it could name a host test's row, or carry a secret into
      the stored lines. Mr Onion now gives each test its own id
      (`sandbox-0`, ...) at the one begin event, and drops an event
      naming any other. Red: the forged id's event was kept, and the
      container's id was stored.
    - Nothing capped the bytes kept: 5,000 lines of up to 200,000
      characters. Only one begin event is read now, and what's kept is
      capped at 2,000,000 bytes, the rest dropped and counted. Red: a
      second begin was kept, and the kept record went past the cap.
    - After a stop, a title two tests share could give one's result to the
      other. A shared title now takes no progress result. Red: the
      describe that never ran was reported Passed.
    - An "unavailable" detail (the container's stderr) and a thrown
      error's message went into the run's output unredacted (condition 2).
      Both are redacted now. Red: the secret was in the note.
  - **Low, decided (owner, 2026-12-01): the record holds only what the
    split puts on the host.** Provenance recorded the gap, candidate and
    promoted tests the server binds as its own, so only their markers sent
    them to the sandbox. A test marked only by its describe (`Gap tests`)
    could be moved, unchanged, into a template describe and keep its hash.
    - **As built:** `recordProvenance` records `hostParts` (`split.ts`):
      the header, and the shells and tests the split puts on the host,
      read by the split's own rules (`routing`, which `splitSuite` uses
      too). A test sent to the sandbox by its title, annotation or
      describe, and a model-written describe's shell, are left out.
    - **Red first:** before, all four bound tests were in the record
      (`actual: [ 'promoted', 'gap', 'byDescribe', 'candidate' ]`). By
      mutation, with the old record, the test moved out of `Gap tests` ran
      on the host (`["001-suite.spec.ts"]`); with the fix, in no host unit.
  - **Low, not changed:**
    - Duplicated checks (the environment allow-list in two places, the
      stop in two places). A cleanup, not a defect.
- **Not covered:**
  - **A run sent without its generation record or provenance** has none of
    its parts trusted, so it runs in the sandbox whole (owner decision 1).
  - **Cost:** each gap check starts a sandbox of its own, roughly 5 to 10 s
    once the image is built (TFP-231 measures it).
  - **The release tests:** the release rule's test can fail only by
    mutation, since the slot server never had a release request.
- **The second fresh-context review (2026-11-30)** checked the diff against
  this ticket's criteria, Gate A's three conditions and the three owner
  decisions. It found these, each fixed with a test seen failing first:
  - **High: unrecorded code could stay on the host.** Provenance and the
    split counted tests and describes by different rules. A describe whose
    title isn't a literal, a test call whose title isn't one, a describe
    with an expression body, or one whose second argument isn't a function
    was marked untrusted, then left in a host unit. Both now use one rule
    (a literal title; a test's body). A describe the server didn't write
    that has no test to send sends the whole suite. Red: all five such
    inputs reached a host unit; a test inserted on a recorded test's line
    left its describe's recorded shell unchanged.
  - **Medium: a stop during the sandbox's set-up was missed.** The
    container then ran to the end of the budget. `runInSandbox` now
    returns before `docker run` when the run was stopped, and the pass is
    Not run, "stopped", not "sandbox unavailable". Red: the container ran
    (`status: 'ran'`); with the order reversed, the note read "sandbox
    unavailable".
  - **Medium: a kept hand edit could run on the host in the stale
    re-check.** It split by markers only. The server's regenerated suite
    is now recorded, its kept edits left out, and the re-check splits by
    that record. Red: the edited test was in the re-check's host files.
  - **Low:**
    - a gap check whose report was cut short ended the generation; it's
      now failed;
    - a gap test's page kept its query string, and an address on another
      origin matched the site's root page; both fixed.
  - **Found by the full unit suite after the review:** two runs started at
    once recorded provenance through one temporary file, so one failed
    (ENOENT on its rename) and a generation could be lost. Each site's
    writes now go one at a time in a process, each through a temporary
    file of its own. Red: of 10 records at once, some were rejected.
    **Not covered:** two Mr Onion processes (the app and the CLI)
    recording for one site at the same moment can still lose one
    generation. Its suite then runs in the sandbox, never on the host.
  - **Found by the full regression run (2026-11-30):** 11 of its 140 tests
    failed. Under decision 1 their suites, written by the test and not the
    server, now run in the sandbox. That showed two gaps, both fixed with a
    test seen failing first:
    - **A suite with no address** (its tests build their own pages) was
      refused ("the target isn't an http(s) address"), so all its tests
      were Not run. It now runs in the sandbox with no network at all.
    - **The sandbox ran as a different browser client** from the host's
      runs and their login. Its config didn't use `browser-context.ts`'s
      options (Desktop Chrome's User-Agent and viewport, locale en-US), so
      a site that binds a session to the client saw signed-in tests as
      signed out. It now uses the same options, read from the same object.
    - **A regression test's oracle changed** (accepted, owner, 2026-12-01): TFP-261's
      request-guard test proved "a refused request runs nothing" with a
      marker file each suite wrote on the host. A sandboxed suite can't
      write to the host, which is what decision 1 requires. The marker is
      now a visit to a path on a recording server the test runs as the
      run's (local) target; the control run's visit shows it would be seen.
  - **Low, not changed; deferred to the register as D63 (owner, 2026-12-01):**
    - With no host pass, the merged report's top-level fields come from
      the sandbox's report (data only).
    - If writing a Not-run report fails, the host's results are lost with
      the sandbox's (a disk error).
    - A stamped gap test with two pages, only one of them inspected next,
      is judged by TFP-194's type rule.
- **Red first** (2026-11-29), each check removed or the code before
  restored:
  - **Routing:**
    - the gap test ran on the host, its marker written;
    - with the sandbox unit kept with the host's, the run was refused;
    - with tests known only by describe, the promoted entry stayed on the
      host;
    - with the generation record ignored, OpenAI's suite loaded on the
      host;
    - an excluded gap test ran in the sandbox;
    - on the old gap runner, the check ran on the host.
  - **The Gate A conditions:**
    - with host paths read, a host file was copied in;
    - with the report unredacted, the secret was stored;
    - with any name allowed, a proxy setting went in;
    - the scan rewrote a host file through a hard link.
  - **The request cap:**
    - with a give-up freeing another's slot, the third waiter got one;
    - without the limit, 5 connections at once;
    - with the limit fixed at 2, not the slot count, the pinning test failed;
    - with a pool per pair, two hosts of one site took more than the pool;
    - without closing the upstream, or without flushing the headers, the
      slot was never handed back (the test hung until killed).
  - **The starved rule:** without the reporter in the sandbox, a slowed
    test was Failed.
  - **Provenance:** with the executor given no record, an OpenAI suite
    loaded on the host, and a one-line template edit ran there.
  - **A gap test for a left-out page:** the run that left its page out
    retired it; kept without its page's signature, the next full run
    retired it.

### TFP-312 — A model-written body that closes its own test early never reaches the host

- **Phase:** 45 · **Priority:** P0 (High) · **Labels:** `security`, `run`
- **Status:** Built 2026-12-02, stopped for verification before pushing.
  `src/lib/gap-writer/code-check.ts`, `src/lib/run/split.ts`,
  `src/lib/run/provenance.ts`, `src/lib/site-suites/reuse.ts`,
  `src/lib/pipeline/generate.ts`, `src/lib/site-suites/stale.ts`,
  `src/lib/run/stale-recheck.ts`, `src/lib/run/executor.ts`; RUN-116.
- **How it was found:** by `/ponytail-review` after TFP-230 was verified
  (D60's trial), and confirmed by the planning session (2026-12-02). Both
  the planning session's verification of TFP-230 (2026-12-01) and TFP-230's
  three fresh-context reviews missed it. `/ponytail-review` also found
  TFP-312's own reuse defect (review round 2, below), which this ticket's
  first fresh-context review had missed.
- **The defect (High):** a promoted entry's body can close its own test
  (`});` twice), run statements, then open two blocks again for Mr Onion's
  closing lines to close. Its middle lands in the template's Functional
  describe, a host unit. A gap test's or candidate's body that does the same
  three levels deep reaches the top of the file, so it is in every host unit.
  - `forbiddenConstruct` passed both: it checks names, not structure.
  - `hostParts` recorded the escaped code as the server's: the record was
    taken from the merged suite.
  - The executor's last guard checked markers only, and the escaped code
    has none.
- **The Gate A assumption it breaks:** that a model-written body stays inside
  the test Mr Onion wraps it in, so that the markers and the record can tell
  model-written code from Mr Onion's by its test. Acceptance Criterion 1 (no
  model-written test runs on the host) rests on it.
- **Scope:** three layers. Layers 1 and 2 each stop both attacks on their
  own (layer 2 only since the reuse fix in review round 2). Layer 3 is
  narrower: it catches a split that disagrees with the record, not a
  poisoned record.
  1. The code check refuses a body that doesn't parse as exactly one
     function body with no parse errors. That stops the attack where a body
     comes in. A body already saved in the site suite isn't checked again;
     layer 2 covers it.
  2. Provenance records Mr Onion's own code, before any model text is merged
     in: promoted entries, the site suite's saved gap tests (and kept edits),
     the gap writer's tests and candidates. Since round 2 it is the
     generator's suite as written this generation, with nothing of the site
     suite's, not even a reused unedited test. The comment in
     `provenance.ts` says what is really recorded.
  3. The executor's last guard checks each host unit against the provenance
     record, not the markers alone. The stale re-check uses the same guard.
     A record that holds model code passes it, as round 2's red run
     showed.
- **Acceptance criteria:**
  - Red first with both reproductions: a promoted entry two levels out, and a
    gap test three levels out.
  - Each layer has its own failing test.
  - Each reproduction holds every layer to the same attack, so removing any
    one layer turns both red.
  - The full unit suite (Docker answering), the full regression run and
    `check:template-unchanged` pass; an independent review (`/ponytail-review`
    on the diff and a fresh-context `/code-review`).
  - Nothing is tagged; TFP-231 waits until this is verified.
- **As built:**
  - **Layer 1.** `notOneFunctionBody` parses the body in its own function.
    The function must be the file's only statement, its closing brace the
    file's last character, with no parse errors. Otherwise the body is
    refused, naming "code outside its own function body" or "code that
    doesn't parse as a function body".
  - **Layer 2.** `generate.ts` records the generator's suite (`code`),
    taken before promoted entries are bound, so nothing a model wrote is in
    the record. The fixed helpers a merge can add at the top level (the page
    visits' and both guards') are recorded as Mr Onion's text. `stale.ts`
    records the template suite it writes again. (Round 1 had
    `applySiteSuite` return an `ownCode` with reused saved tests swapped in;
    round 2 removed it.)
  - **Layer 3.** `hostUnitRefusal` (in `split.ts`) refuses a host unit holding
    any part the record lacks.
  - **A part's hash now reads its comments and tokens.** Each token is
    marked with whether a line break comes before it, so only whitespace
    doesn't count. Every comment counts: on its own line, at a line's end,
    or inside a line. Each part is taken from its full start, so the comments
    above a statement or a test are that part's. A test is taken out of its
    describe's shell with them, as the split writes a host unit. Without
    this, a host unit's describe shell would not match the recorded one, and
    layer 3 would refuse every ordinary run.
    - The first version ignored comments. The full unit run caught it: a
      hand edit that only added a comment ran on the host (`stale.test.ts`,
      "the edited test isn't in a host file the re-check runs").
    - The second version still missed comments at a line's end, inside a
      line, and above a statement. The fresh-context review caught it.
    - Records written before this change no longer match, so a suite
      generated before it runs in the sandbox until it is generated again.
      None was ever in a release.
- **The independent review (2026-12-03).** The implementing session
  reported that `/ponytail-review` couldn't run because `/plugin` wasn't
  available, and took that to mean Ponytail wasn't installed. That was
  wrong: in the VS Code panel the command is `/plugins`, and Ponytail was
  installed and enabled. A fresh-context review, given only the diff and
  these criteria, found nothing High.
  - **Medium, fixed:** the hash still ignored comments at a line's end,
    inside a line and above a statement. So a saved template test whose
    only edit was a comment ran on the host, which goes against owner
    decision 1. Nothing escaped, since a comment doesn't run. Red first:
    6 of 7 comment positions stayed on the host; only a comment on its own
    line inside a test was caught.
  - **Low, open (D68 (a)):** removing the guard call from the executor or
    the stale re-check, or the template suite as what `stale.ts` records
    (round 1's `ownCode`), turns no test red.
    The guard can't be reached through a working split, so testing that
    wiring needs a faked split. The layer-3 tests show the guard works, not
    that those callers use it.
  - **Nit, not changed (D68 (b)):** `parseDiagnostics` is TypeScript's
    internal API. The check fails closed without it, and the allowed-bodies
    test would go red.
  - **Found sound:**
    - layer 1 against ` `, CRLF, conflict markers and `-->`;
    - `<!--` reads the same in TypeScript and Playwright's Babel, as long
      as Playwright parses a unit as a module (argued, not tested: D68 (c));
    - no token-stream collision;
    - the local model's blocks, Comprehensive and Standard candidates, and
      the gap writer: each is stopped by a layer;
    - no false refusal and no template test sent to the sandbox, over
      Standard (with reuse and with a promoted entry), all practices with
      the serial unit, and Comprehensive security and accessibility.
- **Red first (2026-12-02),** on the code before, 11 of 11 new tests failing,
  each on its own assertion:
  - both bodies passed the code check (`actual: null`);
  - the two-level escape sat in `001-functional-coverage.spec.ts`;
  - the three-level escape sat in `001-functional-coverage.spec.ts`,
    `002-page.spec.ts`, `003-page-st...`, every host unit;
  - the guard returned null for both;
  - a second generation with a kept edit, a saved gap test and a promoted
    entry merged in recorded one more part than the first
    (`shell:401995a3...`).
- **Checks on the final code (2026-12-03),** Docker answering, a temporary
  `LOCALAPPDATA`:

  | Check | Result |
  |---|---|
  | Full unit suite | 1,045 tests, 1,043 passed, 0 failed, 2 skipped (no symbolic links without Developer Mode; the local with-bugs Toolshop not running), 23.3 min |
  | Full local regression run | 141 of 141 passed, 12.3 min |
  | `check:template-unchanged origin/main` | 172 inputs, 172 identical |
  | `check:old-name` | 16,854 hits, all allowed |

- **Each layer removed** (mutation, 2026-12-02), the other two kept:

  | Removed | Reproduction 1 | Reproduction 2 | Layer 1's test | Layer 2's test | Layer 3's test |
  |---|---|---|---|---|---|
  | 1 (the code check) | red | red | red | green | green |
  | 2 (the record) | red | red | green | red | green |
  | 3 (the guard) | red | red | green | green | red |

- **Review round 2 (2026-12-03).** Emil ran `/ponytail-review` on the branch
  from a terminal. The planning session confirmed its finding, to be fixed
  in this branch, red first.
  - **The finding (High).** `ownCode` swapped in the site suite's saved
    source for every test it reused unedited, by key. The site suite is
    saved from the merged suite, promoted entries included. So a body that
    escaped its test could write a test under a template test's key, and
    on the next generation that test was recorded as Mr Onion's. On the
    reuse path, layer 2 depended on layer 1.
    - The route: on a site's first generation (or after its page type
      changed), every test is written fresh. A promoted entry's body breaks
      out three levels and writes, ahead of the template's own, a copy of
      the first test in "Page / > Functional Coverage" with a line added.
      The copy takes the template test's key (`#0`), and the save stores it
      with its own hash, so it isn't a hand edit. The next generation
      reuses it, and `ownCode` puts it in the record.
  - **The fix.** What is recorded is the generator's suite before anything
    is bound into it: `generate.ts` records `code`, and `stale.ts` the
    template suite it writes again. The swap loop, `reusedByKey`,
    `ownCode` and `applySiteSuite`'s `own` parameter are gone (the last
    two at the repeat review's request: once `ownCode` was just `own`
    passed back, it suggested the site suite decides what is trusted).
  - **Accepted cost (owner, D69).** A reused saved test whose text differs from
    what the generator writes now (one saved by an older template version)
    is no longer in the record, so it runs in the sandbox. A reused test
    keeps its saved text while its page type is unchanged (`reuse.ts`), so
    it stays in the sandbox until its page type changes and it is written
    again, not merely until the next generation. Without Docker it is Not
    run ("sandbox unavailable"). A reused test whose text matches today's
    template is unaffected: its parts are in the record. Accepted for
    TFP-312 (owner, 2026-12-03) as lasting until the page type changes.
    The rule for reused tests after a template change is register item
    D69, to be settled before the generator-bug fix (open item 2).
  - **Red first** ("with layer 1 off, a body that plants a test under a
    template test's key isn't recorded as Mr Onion's on the next
    generation", `body-escape.test.ts`). Layer 1 is turned off by calling
    generation 1's `applySiteSuite` with the escaped entry already bound,
    as `generate.ts` does when the code check lets a body through. On the
    code before the fix, 2 of 2 subtests failed:
    - layer 2: `no host unit holds the planted copy`, `actual:
      [ '002-page.spec.ts' ]`;
    - layer 3: `the guard refuses that run`, `actual: null`. With the
      poisoned record the guard passed the planted copy, which is why
      layer 3 is described above as narrower.
  - **`/ponytail-review` on the fixed branch (implementing session,
    2026-12-03).** It found nothing Must fix. The owner had all four of its
    other findings fixed in this branch before the full suites:
    1. `provenance.ts`'s header still said reused saved tests were in the
       record. Corrected.
    2. No test kept reused template tests on the host. After the fix, a
       reused test stays there only while its saved text matches the
       template's, token for token. New test: "an unchanged site generated
       twice runs every reused test on the host". It was shown red by
       making one saved test's text differ from the template's, with its
       hash updated so it isn't a hand edit: `nothing runs in the sandbox`,
       `actual: [ 'sandbox.spec.ts' ]`.
    3. `ownCode` and `own` were removed (see the fix above).
    4. The stale re-check's refusal was silent. It now writes "Site suite:
       the re-check of stale tests was refused: ..." to the run's output.
       No test covers that line: the guard can't be reached through a
       working split (D68 (a)).
    The repeat `/ponytail-review` found nothing High or Medium.
  - **The fresh-context `/code-review` (2026-12-03),** on the branch after
    the repeat review:
    - **Important, fixed: a suite's note sent the whole suite to the
      sandbox.** `withGuardHelper` put the request guard's helper just
      before the first `test.describe(` line, below the `// ...` notes the
      template writes over a suite (Security's, Reliability's and
      Database's always, Functional's with journeys). Since round 1, each part is hashed with
      the comments above it, and the record holds the bare template. So
      the note moved onto the helper, neither part matched, and every test
      went to the sandbox (Not run without Docker) whenever a saved gap
      test or kept test brought the helper in. The branch introduced it:
      `main` recorded the merged suite. The helper now goes in at the first
      test or describe's full start, above its comments. Red first (a
      real security-only generation): `only the gap test runs in the
      sandbox` failed with all 44 security tests in the sandbox unit beside
      the gap test.
    - **The test widened (owner, 2026-12-03)** to three real generations,
      each with a saved gap test that calls the request guard, each
      asserting that only the gap test runs in the sandbox: every practice
      with journeys selected; every practice but Functional; and Security,
      Reliability and Database, the noted suites without Functional. The
      bug can't fire when Functional is selected: the template then writes
      both guards' helpers at the top level itself, so the merge adds none.
      It fires only when the first describe carries a note and the merge
      adds the helper; without Functional, the first describe is
      Usability's (no note) when every other practice is chosen, and
      Security's otherwise. Red first, on the old placement: the first two
      cases passed and the third failed with 17 template tests in the
      sandbox beside the gap test (`actual: [ 'a page that cannot exist
      shows no stack trace or server file path', ..., '/notes puts no
      password or session token in a URL', 'gap test: Note on /' ]`).
    - **Both reviews again on that change (D60, 2026-12-03).** The
      repeat `/ponytail-review` found nothing High or Medium. Its one
      nice-to-have: the "every practice but Functional" case can't fail on
      this bug. It's kept as a check that the helper is still added when
      the first describe has no note. The fresh-context `/code-review`
      found nothing important. It ran the old and new placements over a
      same-line comment, CRLF, no imports and both guards at once. Two
      nits, neither changed. First, the case above. Second, `withGuardHelper`
      finds the first test by plain `test(` or `test.describe(`, so with
      only `.serial` (or `.only`, `.skip`) describes at the top level it
      appends the helper at the end. A comment at the file's end would
      then become the helper's, and the whole suite would go to the
      sandbox. Nothing writes such a suite, and the old code did the same.
  - **Final checks (2026-12-03, on the final code, once, after both reviews;
    Docker 29.4.0 up):**
    - The full unit suite: 1053 tests, 1051 passed, 0 failed, 2 skipped,
      in 25.3 min (projected 23.3). The skips: TFP-228 (this machine can't
      make a symbolic link, EPERM, without Developer Mode) and TFP-229
      (needs the local with-bugs Toolshop on :4200 and :8091).
    - The full regression run: 141 passed (12.3m), no retries.
    - `check:template-unchanged origin/main`: "bbf474f -> worktree: 172
      inputs, 172 identical, 0 different".
    - `check:old-name`: "16854 hits in 1176 files; 16854 allowed by 53 of
      53 entries".
    - **Nit, not changed: old records no longer match** (the hash reads
      tokens now). Already noted above; provenance was never in a release,
      so no user has an old record.
    - **Nit, not changed: `editedTests` means different things in the two
      callers** (the template's version of an edited test in `generate.ts`,
      the person's edit in `stale.ts`). Neither removes anything that
      matters: `trustedParts` is the union of the last 20 generations, and
      an edit's own parts are never in the template.
    - **Nit, measured, not changed: hashing cost.** On the largest Standard
      suite (all nine practices on the fixture, 594,460 characters, 14
      units): recording 472 ms, the split 451 ms, the guard 938 ms, about
      1.9 s at a run's start.
- **Not done here:**
  - A gap test's composition is not checked again when the site suite reuses
    it. Layer 2 covers that route; layer 3 only while the record is clean.
  - The gap spec's type check, which happens to reject a three-level body, is
    not counted as a defence.
  - `recordProvenance` still drops a person's edited tests, now
    redundantly.
  - A run's output doesn't say how many tests went to the sandbox, or
    why. Its one line, "The model-written tests run after them, in the
    Docker sandbox only", is wrong when template tests are there by
    provenance. The owner asked for it on 2026-12-03 if it was a few
    lines. It is about ten lines plus a test, so it's a register item
    instead: D70.

### TFP-313 — The gap writer proves its safety flags exist before it runs

- **Phase:** 45 · **Priority:** P1 · **Labels:** `generate`, `security`
- **Status:** **Verified** (planning session, 2026-12-03); PR #100, merged 2026-12-03
  (`f816cf9`, `d82c926`). Built 2026-12-03. Opened 2026-12-03 from D67
  (owner-accepted 2026-12-03, on D61's recommendation).
  `src/lib/gap-writer/claude-cli.ts` (new), `flag-check.ts` (new),
  `writers.ts`, `write.ts`; `src/lib/report/site-suite-text.ts`;
  `src/test-support/fake-claude.mjs`, `claude-help-2.1.335.txt` (new).
- **Why:** the gap writer's `claude` updates itself (2.1.311 on 2026-12-01,
  2.1.334 the next day, 2.1.335 on 2026-12-03), and TFP-202's flags were
  checked once, by hand. A CLI that drops or renames one would run the gap
  writer with a tool, a skill or a plugin's hooks back on, and nothing would
  say so. Pinning a version was rejected: it would stop updates for the
  owner's own Claude Code too.
- **Invariant:** the gap writer never calls a `claude` that lacks any flag in
  `CLAUDE_NO_TOOLS` (`src/lib/gap-writer/writers.ts`).
- **How:**
  - Once per generation, before that generation's first CLI call, the gap
    writer runs the configured command with `--help`. That's
    `MRONION_CLAUDE_COMMAND` (the program and its first arguments, with
    `--help` after them) or `claude`. It runs through the shell on Windows
    exactly as `runClaude` does. Not once per process (owner, 2026-12-03):
    the CLI updates itself while Mr Onion runs, so a result kept for the
    process would vouch for a binary that has since changed.
  - `--help` gets 30 s. A timeout fails the check closed, and the output
    says it timed out.
  - It checks that every flag in `CLAUDE_NO_TOOLS` appears in that output
    *as a flag*. Only the flags are checked: the entries starting with
    `--`, not their values (`""`, `"*"`).
  - If one is missing, it writes no gap tests and says so in the run's
    output, naming the missing flag and the CLI's version.
- **Attacks, each a red-first test before the code exists:**
  1. A CLI whose help lacks one flag.
  2. A flag renamed.
  3. A flag's description wrapping onto two lines, as `--safe-mode`'s does.
     The check matches the flag name, not its description.
  4. `--help` failing (a non-zero exit, nothing on stdout) or taking more than
     30 s. Either fails closed, named in the output.
  5. A different command set in `MRONION_CLAUDE_COMMAND`. Its help is the one
     checked, not `claude`'s.
  6. The CLI changing between generations: one generation passes the check,
     the CLI's help then loses a flag, and the next generation fails the
     check.

  Two layouts in today's help (2.1.335, checked by the planning session) that
  the matching must get right:
  - **A flag named inside another flag's description:** `--strict-mcp-config`
    appears in `--restricted`'s wrapped text (at the start of a line, column
    40) as well as on its own line. A mention in a description must not count
    as the flag. (Corrected 2026-12-03: this said `--safe-mode`'s text; the
    plan review found the mention is in `--restricted`'s.)
  - **An alias pair:** `--disallowedTools, --disallowed-tools <tools...>`.
    The flag counts when it is either name in the pair.
- **Consequences (owner-confirmed, 2026-12-03):**
  - When the check fails, no gap tests and no candidates are written (the
    generalising call uses the same CLI). The run's output says both were
    skipped and why; it never just produces none.
  - Template tests are unaffected. So is the local-model writer, which
    doesn't use the CLI.
  - Each generation checks again, so a CLI fixed after a failure is used
    from the next generation.
- **Acceptance criteria:**
  - Each attack above has its own test, seen failing first.
  - With the real CLI, the check passes and the gap writer runs as before.
  - **One proof run, recorded:** with Ponytail installed (mode `off`), one
    real gap-writer call on the local Toolshop, showing no Ponytail output in
    the model's answer. That proves `--safe-mode` keeps a plugin's hooks out
    (D67's unproven part).
  - Process per `QUALITY_GATES.md`:
    - before code, the section 4 design check, with this ticket's invariant,
      attacks and consequences as items 1 to 3, and a review of the plan
      (item 4);
    - after building, both reviews (`/ponytail-review` and a fresh-context
      `/code-review`), then the full unit suite (Docker answering), the full
      regression run and `check:template-unchanged`;
    - then stop for verification.
- **Dependencies:** TFP-312 (verified). Before TFP-231, which runs the gap
  writer.
- **As built (2026-12-03, Claude Code):**
  - **The plan review** (section 4, item 4; a fresh-context reviewer, before
    code) found two blockers in the first plan. The help parser would have
    counted `--strict-mcp-config` from `--restricted`'s description, because
    17 description lines in 2.1.335's help start with `--`. And the timeout
    would have killed only `cmd.exe`, leaving `claude.exe` running and
    holding the pipe. Both shaped the build, with 13 smaller points.
  - **The check** (`flag-check.ts`) counts a flag only on a line of the help's
    Options section that starts with exactly two spaces (perhaps a short
    alias, then the flag and its aliases), each name whole. `--help` runs
    from the calls' own empty folder, spawned through the one path the calls
    use (`claude-cli.ts`). It gets 30 s, then the whole process tree is
    killed (`taskkill /T` on Windows, the process group elsewhere). A failure
    reads, for example, "Gap tests: none written, as the Claude Code CLI
    (2.1.335) lacks --safe-mode, one of the flags that keep the gap writer's
    calls from using tools, skills, plugins or hooks, so gap tests and
    candidates were skipped."
  - **Where it sits:** `writeGapTests`, once, before the loop, and only when a
    gap will be asked for. A writer error inside the loop would be recorded
    as a tried gap. Each generation makes a new writer and checks again.
    Every call also waits for the check (a `ClaudeCliRefused` stops the loop
    with the note), so a caller that skips the preflight can't reach a
    failed CLI either.
  - **Red first:** every attack, and every test the reviews added, was seen
    failing and is quoted in the two commit bodies. That includes attack 6
    end to end ("generation 1 checked the CLI - actual: 0") and, on Linux in
    WSL, the process-group kill ("the wrapper's child was ended with it").
    That red run left the stand-in orphaned for 306 s, holding the test
    runner open, which is the failure the fix prevents. The four tests that
    held under a substring search were each seen failing against a
    deliberately broken parser.
  - **Reviews** (both before the full suites): `/ponytail-review` "Looks good.
    Ship." A fresh-context `/code-review high` found 8 nits. Six were fixed in
    `d82c926`. Two were left:
    - the TFP-197 benchmark's `claude-logger.mjs` would log `--help` as a
      call (for TFP-231's harness);
    - `f816cf9`'s subject is about 80 characters. **Owner ruling
      (2026-12-03): left as it is.**
  - **Proof run** (on `d82c926`): one real generation through
    `POST /api/generate` on the clean local Toolshop, with Claude Code
    2.1.335 as the writer and Ponytail 5.3.3 installed (mode `off`, no mode
    flags). It ran with its own data folder and `MRONION_GAP_LIMIT=1`; a
    recorder in `MRONION_CLAUDE_COMMAND` passed every call through unchanged
    and logged it.
    - One `--help` (exit 0), then two model calls carrying all five flags:
      the gap test for "Testing Guide [button] on /contact", saved after one
      attempt, and its candidate, added to the pool. 1 of 39 gaps asked,
      $0.078, 48 s.
    - Both answers were the body in one code block, with 0 mentions of
      Ponytail in the calls' full output.
    - With mode `off` Ponytail's hooks print nothing anyway, so that alone
      doesn't separate `--safe-mode` working from Ponytail being quiet.
  - **The plugin probe** (the gap writer's five flags plus
    `--output-format stream-json --verbose --include-hook-events`, from an
    empty folder):
    - With `--safe-mode`, no hook ran. Without it, `SessionStart:startup` and
      `UserPromptSubmit` ran: Ponytail's two hook events. So `--safe-mode`
      keeps a plugin's hooks out.
    - The `init` event lists `ponytail` among its plugins with `--safe-mode`
      as well, although the help says `--safe-mode` starts with installed
      plugins disabled. No other `init` field names it. **Owner ruling
      (2026-12-03): accepted.** Its hooks don't run under `--safe-mode` (the
      probe), and its skills, commands, tools and MCP servers are blocked by
      the other four flags (`--tools ""`, `--disallowedTools "*"`,
      `--strict-mcp-config`, `--disable-slash-commands`).
  - **Checks** (on `d82c926`, a temporary `LOCALAPPDATA`, Docker answering):
    - The full regression run: 141 of 141 passed, 0 skipped (12.4 min).
    - `check:template-unchanged 5552b7b`: 172 inputs, 172 identical,
      0 different.
    - tsc and eslint on the changed files: clean. The flag-check tests on
      Linux (WSL): 14 of 14.
    - The full unit suite: 1070 tests, 1065 passed, 1 failed, 1 cancelled,
      3 skipped, each with its reason (the POSIX-only test, the with-bugs
      Toolshop test, and the symbolic link this machine can't make). 42 min
      29 s. The failed test is `cap-arrivals.test.ts:218` (TFP-265: "fetch
      failed" on a test meant to pass while its images wait). The cancelled
      one is `active-guard.test.ts:74` (TFP-220: timed out after 300 s).
      Neither touches the gap writer.
    - The two files alone, straight after on the same commit:
      `active-guard.test.ts` 2 of 2 (60 s), `cap-arrivals.test.ts` 3 of 3
      (48 s). One failure each, under the full suite's load. **Owner ruling
      (2026-12-03): they are D51 (`cap-arrivals`) and D50 (`active-guard`),**
      in the load-sensitive ticket with D23 and D64, which is to be placed
      before Gate B (register).
  - Before the full suites, the targeted test runs and the proof run used
    their own data folders (`MRONION_DATA_DIR`) but not a temporary
    `LOCALAPPDATA`. The real data folder (`%LOCALAPPDATA%\MrOnion`) shows no
    file changed after 12:00 that day. **Owner ruling (2026-12-03): no
    breach;** they used their own folders, not the real one.

### TFP-231 — Measure the sandbox (Gate B)

- **Status:** **Verified** (planning session, 2026-12-04); PR #103, merged
  2026-12-04 (`fee1095`). Built and measured 2026-12-04. Gate B's
  per-generation rule **failed**: 5.72 s per check × 15 = 85.9 s, over the
  60 s limit. Under Decision 6 ("over 60 s:
  the design is revisited before it is kept"), the design is to be
  revisited, and it is not changed in TFP-231. The per-run rule passed
  (12.8 s). The split shows where the overhead comes from: the tests' own
  time inside the container (6.84 s, against 3.25 s on the host) is most
  of it, while Docker's own steps come to about 2.6 s per check. The
  evidence was redacted before committing: home paths are `<home>` and the
  username `<user>`, as in D66's pack (planning session's condition 1).
- **Phase:** 45 · **Priority:** P2 · **Labels:** `measurement`
- **Scope:** Decisions 6 and 7. Acceptance Criteria 6.
- **Deliverables:**
  - the overhead on local Toolshop;
  - the same-results comparison on the fixture;
  - an `outcome.md`, with the image's first-run cost beside the per-run
    figure (ungated; ruling 10);
  - the 60 s rule applied, per run and per generation, judged separately;
    for a run that does both, the sum recorded in `outcome.md`, ungated
    (second review, ruling 4);
  - `check:template-unchanged`, with its input count recorded; 0 inputs is a
    failure (ruling 9).
- **Dependencies:** TFP-230, TFP-312 and TFP-313 (verified first).
- **Stop at Gate B.**
- **Design check (planning session, 2026-12-03; the first under
  `QUALITY_GATES.md` section 4's pre-build check).** Accepted by the owner
  where marked; the review of the plan comes before any code.
  - **The problem it solves:** Decisions 6 and 7 compare the sandbox with
    "the same tests run on the host", but since TFP-230 no model-written test
    can run on the host (one route, no switch; Acceptance Criterion 5).
  - **Owner decision 1 (Emil, 2026-12-03): a measurement harness.** The host
    side comes only from tests that are safe there: the stand-in writer's
    tests and the template's. A harness outside the product (`benchmarks/`
    or `scripts/`, imported by nothing in `src/`) runs the same spec file
    once per pair on each side: on the host, as plain `npx playwright test`
    with the product's run config (ruling 11), and in the sandbox (second
    review, ruling 6). The sandbox side takes the product's own route for
    each figure: per run through `runSandboxPass`; per check through
    `runGapSpec` with a stand-in gap spec, with its own allowed set, output
    folder and 3-minute timeout, as the product uses it. The build reads
    `runInSandbox` for both callers and records any set-up that differs
    between them (third review, ruling 1). The stand-in gap spec is built
    with `gapSpec(baseUrl, …)`, so it gets the base-URL line and the
    read-only guard, but its test's title and annotations carry no model
    marker (fourth review, ruling 1). The sandbox's cost
    doesn't depend on who wrote the test. Rejected: comparing
    with a commit from before 0.5.0, when model tests ran on the host (a
    real baseline, but on different code, so its numbers mix the sandbox's
    cost with every other change since).
  - **Owner decision 2 (Emil, 2026-12-03): the 60 s rule per generation as
    well** (Decision 6, amended above). Rejected: a per-check limit (never
    says whether a whole generation got too slow); recording without a gate
    (decides after the numbers are seen).
  - **Revised 2026-12-03 after the plan review** (below): the owner accepted
    all twelve findings; each change is marked with its ruling. **Revised
    again the same day after the second review:** seven rulings, marked
    "second review, ruling N"; **and after the third:** four, marked "third
    review, ruling N"; **and on 2026-12-04 after the fourth:** two, marked
    "fourth review, ruling N".
  - **Invariants:**
    1. No model output runs on the host, the harness included. It runs only
       its own committed stand-in specs, each matched by its exact hash, and
       refuses everything else (ruling 1). Stand-in specs carry no model
       markers (ruling 11).
    2. Both sides run byte-identical spec text on the same machine state;
       only the runner differs. The hash is taken on the exact bytes each
       side receives (ruling 11). Both sides run with 1 worker, 0 retries
       and the same timeouts (ruling 7), and the Toolshop's data is reset
       before every run (ruling 6). Neither side has a request cap: the
       local Toolshop is a local development host, uncapped in the product
       too (third review, ruling 3). The harness runs the product's
       `isLocalDevelopmentHost` on the base URL and stops if it isn't local
       (fourth review, ruling 2).
    3. The rules are fixed before any number exists: Decision 6 (per run and
       per generation), Decision 7, the statistic and the load rule below,
       and the allowed host set for attack 7.
    4. Inputs are the local Toolshop and the recorded fixture only. The real
       gap writer, if used, gets one smoke call (TFP-313 guards its CLI).
  - **Attacks, each a red-first test or a stop in the harness:**
    1. The harness leaking into the product, or running what it shouldn't:
       - the executor still refuses a host unit holding a model-written test;
       - a test fails if any `src/` file imports the harness;
       - the harness is absent from the packed app and the release image
         (ruling 1);
         **Amended 2026-12-04 (Emil; late-morning ruling 3):** no `files`
         allowlist: the package is private and never published, and the
         image is what ships. A test checks that `.dockerignore` keeps all of
         `benchmarks/` out of the image, not only the harness;
       - pointed at a model-marked spec, the harness refuses it, seen failing
         first (ruling 1).
    2. Different specs or set-ups on the two sides: the harness compares the
       hashes of the bytes each side receives and stops if they differ. It
       records each side's config, environment variable names, request cap
       (what `isLocalDevelopmentHost` returned; third review, ruling 3;
       fourth review, ruling 2), and Playwright and browser versions. For
       Decision 7 it stops if the Playwright versions differ (ruling 7).
       Before recording a per-check time, it checks the sandbox received a
       non-empty allowed set, and a red-first test shows it refusing when
       the set is empty (fourth review, ruling 1).
    3. A cold start counted as overhead: the harness checks the image is
       present before timing. The image's first-run cost (its pull or build,
       whichever a new install does) is measured once on its own and recorded
       in `outcome.md`, ungated (ruling 10).
    4. A busy machine: the measurement runs overnight on a quiet machine (the
       standing rule). A pair starts only when the CPU has averaged under 15%
       for the 10 s before (ruling 5), sampled from Node (`os.cpus()`
       idle-time deltas) so it works the same on Windows. A pair during
       which the CPU averaged over 15% is repeated. After 30 minutes without
       a quiet window, or 3 repeats in a row, the harness stops and records
       the load: no result, and the measurement is rescheduled (second
       review, ruling 3). The load is recorded with each pair.
       **Amended 2026-12-04 (Emil; mid-build ruling 1):** a pair's own browser,
       containers and resets put the CPU near 50% on this machine (two dry
       runs: 50.2% and 48.1%), so the rule above would repeat every pair.
       Background load is judged instead in the 10 s windows just before and
       just after each pair, both under 15%; the pair's own CPU is recorded,
       ungated. The 30-minute and 3-repeats stops stay, now counting a pair
       whose window after it was busy.
    5. Noise passed off as a result: the statistic is the median of 5 paired
       differences (sandbox minus host, same specs), with the minimum and
       maximum recorded. If the figure being judged (the per-run median, or
       the per-check median × 15) falls within 54-66 s, 5 more pairs run
       and the rule is judged on all 10 (ruling 5; third review, ruling 2).
       The extra pairs serve Decision 6's timing only (second review,
       ruling 2).
    6. A same-results difference explained away (Decision 7): Decision 7 is
       scored on the first 5 pairs only, and a test's result is its majority
       over those runs on each side. A test inconsistent on the host side is
       reported as flaky, not as a difference. A test inconsistent on the
       sandbox side, or tied, counts as a difference. Every difference other
       than the expected one (attack 7) is a failure (ruling 5; second
       review, ruling 2).
       **Amended 2026-12-04 (Emil; late-morning rulings 1 and 2):** a test
       whose sandbox results are consistent and differ from the host's
       majority is a difference, and so a failure, even when the host side
       is inconsistent. It is "flaky, not a difference" only when the
       sandbox matches the host's majority. A pair whose own host result is
       a flake, while its sandbox matches the host's majority, is kept for
       Decision 6 (the median of 5 absorbs one distorted pair), and the
       flake is recorded against that pair in `verdict.json`.
    7. The refused host never exercised: one stand-in spec calls a host
       outside the allowed set, which is fixed before measuring: a small
       local server on a spare port, not an internet site, and not one of
       Mr Onion's own ports, so the recorded reason is "outside the allowed
       set". It must be refused and named in the sandbox and pass on the
       host: the one expected difference (ruling 2; second review, ruling
       5).
    8. Order and state skewing the pairs: the Toolshop's data is reset before
       every run, and the side that goes first alternates between pairs
       (ruling 6).
  - **What is measured:**
    - **The split:** each sandbox's cost, split into container start, network
      and proxy set-up, the tests' own time, and removal. The split lets the
      alternatives below be costed without building them.
    - **The overhead:** the sandbox side's wall time minus the host side's,
      on the same specs, run in pairs (ruling 4).
    - **Per run:** the overhead of one run's model-written pass, through
      `runSandboxPass`.
    - **Per check:** the overhead of one gap check, through `runGapSpec`
      (third review, ruling 1).
    - **Per generation:** the per-check overhead × 15, the defaults' maximum
      (5 gaps × 3 attempts); checks are counted, not gaps (ruling 3).
  - **Consequences:**
    - Over 60 s (per run or per generation, judged separately) fails Gate B
      until the design is revisited. For a run that does both, the sum is
      recorded, ungated (second review, ruling 4).
    - Nothing touches the real data folder: the harness uses a temporary
      `LOCALAPPDATA`. Before that, `PLAYWRIGHT_BROWSERS_PATH` is set to the
      real browsers; without it, the host side finds no browsers (TFP-290;
      ruling 8; wording, second review, ruling 7). Stand-in tests cost
      nothing to run.
  - **If the rule fails, the alternatives (costed from the split, not
    built):**

    | Design | Speed | What it costs |
    | --- | --- | --- |
    | One container per gap check (today) | A start per check | The strongest isolation: each untrusted body in a fresh container |
    | One warm container per generation, fed checks one by one | One start per generation | Untrusted bodies share a container: one could leave files or cookies to fake the next one's pass; it needs wiping between checks, and a long-lived process with a way to submit specs is new attack surface |
    | Checks for different gaps in parallel | About one start's time | Isolation kept; costs memory and CPU, and the checks share the site's request cap |
    | All checks batched at the end | One start | Breaks the write-check-revise loop (each check's result feeds the next model call), so the gap tests' quality changes |
    | A higher CPU limit per container (TFP-228 sets 2; mid-build ruling 3) | The container's own start and tests run faster | Every container stays fresh, so isolation is unchanged; each check takes more of the machine while it runs |

    **Amended 2026-12-04 (Emil; mid-build ruling 3):** after the gated series
    at the product's settings, one extra series of 5 pairs, per run and per
    check, runs with the sandbox's CPU limit at 4, recorded in `outcome.md` as
    ungated. It decides nothing; it costs the cheapest fix if Gate B fails.

    Batching isn't possible without changing the gap writer's loop, and the
    faster designs trade away the isolation this phase exists for, so they
    are worth building only if the measurement shows the cost is real.
  - **Review of the plan (2026-12-03, before any code; ruling 12):** two
    reviews of the check as first written:
    - `/ponytail-review uncommitted`, from the docs worktree: 2 must-fix, 2
      should-fix, 1 nice-to-have;
    - a fresh-context `/code-review high`, given only this section, Decisions
      6 and 7, and Acceptance Criteria 1, 5 and 6: 9 important, 1 nit.

    Three findings were raised by both. That gives twelve in all, and the
    owner accepted every one. The fixes:
    - the harness's allowlist (ruling 1);
    - Decision 7's and Acceptance Criterion 6's amendments, and the
      refused-host spec (2);
    - checks, not gaps, judged at 15 (3);
    - the overhead's definition (4);
    - the statistic and the load rule (5);
    - the reset and the alternating order (6);
    - matched set-ups (7);
    - the browsers' path (8);
    - the template check as a deliverable (9);
    - the image's first-run cost (10);
    - the host runner named (11);
    - this line (12).

  - **The second review (2026-12-03):** `/ponytail-review uncommitted` on
    the revised check: 2 must-fix, 3 should-fix, 2 nice-to-have, all
    accepted. The fixes: one per-generation rule in Decision 6 (1); Decision
    7 scored on the first 5 pairs, with sandbox-side inconsistency and ties
    as differences (2); the load rule's repeat, wait limit and Node sampling
    (3); the per-run and per-generation limits judged separately, the sum
    recorded (4, owner ruling); a local server for the refused-host spec
    (5); two wording fixes (6, 7).
  - **The third review (2026-12-03):** `/ponytail-review uncommitted` on the
    twice-revised check: 1 must-fix, 3 should-fix, 1 nice-to-have, all
    accepted. The fixes: each figure measured on the product's own route,
    per run through `runSandboxPass` and per check through `runGapSpec`, with
    any set-up difference in `runInSandbox` recorded (1); the 54-66 s band
    applied to the figure being judged (2); no request cap on either side
    (3); this entry's indentation and this line (4).
  - **The fourth review (2026-12-03):** `/ponytail-review uncommitted` on the
    changes since the third review only: 1 must-fix, 1 should-fix, 1
    nice-to-have, all accepted on 2026-12-04. The fixes: the stand-in gap
    spec built with `gapSpec` but without model markers, and a non-empty
    allowed set checked before a time is recorded (1); the request cap taken
    from `isLocalDevelopmentHost`, stopping if the base URL isn't local (2);
    two lines re-wrapped (3). The 30 s timeout matching on both sides is
    required by ruling 7, and the build shows it. No fifth review (owner).
  - **Mid-build rulings (Emil, 2026-12-04),** after two one-pair dry runs:
    1. the load rule judges the windows before and after each pair (attack
       4's amendment);
    2. Decision 7 runs on the local Toolshop (Decision 7's amendment);
    3. a fifth alternative, a higher CPU limit, with an ungated series at 4
       (the table's amendment);
    4. the overnight run starts as its own process, logging under
       `benchmarks/`, so VS Code can be closed.
  - **Late-morning rulings (Emil, 2026-12-04),** after the build's review
    rounds and nine one-pair dry runs:
    1. a pair with a host-side flake, whose sandbox matches the host's
       majority, is kept for Decision 6, and the flake is recorded against
       the pair (attack 6's amendment);
    2. sandbox-consistent but not the host's majority is a difference, even
       when the host is inconsistent (attack 6's amendment);
    3. no `files` allowlist; a test that `.dockerignore` excludes
       `benchmarks/` (attack 1's amendment);
    4. TFFU-001's `/S+/` is a known template defect, not fixed in TFP-231.
       The template literal in `generic-suites.ts` drops the backslash, so
       the check looks for a capital S, not for visible text. It affects
       both sides equally, since both run the same bytes. The fix belongs
       to the generator-bug ticket (open item 2), after D69;
    5. **Recorded limitation:** the sandbox side's environment variable
       names in `set-up.json` are rebuilt by the harness from the
       product's own functions, not captured from each sandbox call;
    6. **No more review rounds.** Ponytail's last two passes found nothing
       High or Medium. The fresh-context reviewer found new "important"
       points in each of five passes, reversed its own earlier asks, and
       contradicted owner rulings, so further rounds had stopped converging.
  - **Owner rulings on the results (Emil, 2026-12-04, afternoon):** the 4-CPU
    series is recorded as one pair only, ungated and labelled as such, with
    no rerun. `outcome.md` gives the gated series' per-check split as
    medians. It also says that the four failed after-pair windows look like
    the measurement's own teardown, so the next measurement starts its
    after-window after a settle period fixed before measuring. Gate B's
    per-generation rule is recorded as failed, with the design to be
    revisited, not changed in TFP-231.
- **As built (2026-12-04, Claude Code):**
  - **The harness** (`benchmarks/sandbox-measure/`, imported by nothing in
    `src/`, and kept out of the image with all of `benchmarks/`):
    - `make-specs.mts` builds the three committed stand-in specs from the
      product's own generators (`mockGenerate`'s Toolshop template with three
      stand-ins; `gapSpec` with one unmarked test; the refused-host spec).
      `hashes.json` pins each one's bytes.
    - `sides.mts` runs the host side as the executor does (`createRunFolder`,
      Playwright's CLI with the run config, the product's reporters, one
      worker, no retries, 30 s). It runs the sandbox side through
      `runSandboxPass` (per run) and `runGapSpec` (per check), and reads the
      spec, config and proxy config each sandbox call wrote, during the call.
    - `rules.mts` holds every judgement as a pure function: admission, the
      same bytes, Playwright versions, the request cap, the split from
      Docker's events, the allowed set, statuses keyed by describe path,
      ruling 7, the loaded settings key by key, both decisions' statistics,
      the load rule and the alternating order.
    - `measure.mts` stops, and writes `stopped.json`, on any broken
      invariant.
    - `overnight.ps1` runs the gated series, the 4-CPU series and the image's
      cold cost as their own process, keeping Windows awake for that process
      only.
  - **Also delivered:** `check:template-unchanged` now fails on 0 inputs
    (`compare.mjs`; ruling 9). RUN-117 describes the harness's tests.
  - **The measurement** (`benchmarks/2026-12-04-tfp-231/outcome.md`):
    - **Decision 6, per run:** median 12.8 s more (12.1–13.5 s), which
      **passes**.
    - **Decision 6, per generation:** 5.72 s per check × 15 = 85.9 s, which
      **fails**. The sum is recorded ungated: 98.7 s.
    - **Where a check's time goes** (medians): set-up 0.90 s, container
      start 0.21 s, the tests' own time 6.84 s (3.25 s on the host), removal
      0.83 s, other 0.66 s. Docker's own steps cost about 2.6 s; the rest is
      the tests running slower inside the 2-CPU container.
    - **Decision 7:** passes. 6 of 6 tests were the same in all 5 pairs,
      with none flaky, and the refused host was refused and named every
      time.
    - **The image's first-run cost:** 241.8 s from nothing, ungated.
    - **The 4-CPU series:** one pair only, ungated (6.6 s per run, 4.2 s per
      check). It was stopped by four after-pair windows of 15.7–16.3%.
    - **Template check:** 172 inputs, 172 identical, 0 different.
  - **Red first:** each of the harness's 46 guards was removed in turn; its
    test ran and failed, and the guard was put back. The scratchpad script
    `tfp231-red-first.mjs` logged every failure. The template check's
    0-inputs test failed before its fix ("Missing expected exception"). The
    late-morning rulings' three tests failed before their code: 39 pass, 3
    fail.
  - **Reviews:**
    - five rounds on the build, each with `/ponytail-review` and a
      fresh-context `/code-review`;
    - the code review's findings that held were fixed red first;
    - stopped by the owner (late-morning ruling 6).
  - **Full suites, once, on the final code** (2026-12-04; Docker up; a
    temporary `LOCALAPPDATA`, with the real browsers):
    - `test:unit`: 1113 tests, 1111 passed, 0 failed, 2 skipped, in 19.8 min.
      Both skips are Windows-only: "POSIX only: on Windows the hang case
      above covers the shell", and a symbolic-link test ("this machine can't
      make a symbolic link (EPERM)").
    - `test:regression`: 141 passed, in 11.2 min.
    - `check:template-unchanged origin/main`: 172 identical. The first call
      left out the base ref, printed its usage and exited 2.
    - `check:old-name`: passed.
  - **Left for the design revisit, not changed here:** the per-generation
    overhead. Keeping one container warm would save at most Docker's ~2.6 s
    per check. On its own, that wouldn't bring 15 checks under 60 s.
    **Corrected 2026-12-04 (planning session):** wrong by its own figures:
    5.72 s less ~2.6 s is ~3.1 s per check, ~47 s at 15 checks, under 60 s.
    See TFP-314.
  - **Known, not fixed here:** TFFU-001's `/S+/`, a template defect that
    affects both sides equally (late-morning ruling 4). Also the sandbox-only
    timeout of "a product page shows its name and price", seen in 1 of 9
    one-pair dry runs and in none of the 5 measured pairs.

### TFP-314 — Gap checks within the 60 s rule: measure first, then the simplest fix that reaches the target

- **Phase:** 45 · **Priority:** P1 · **Labels:** `security`, `sandbox`,
  `performance`
- **Problem it solves:** Gate B's per-generation rule fails: a gap check
  adds 5.72 s, so 15 checks add 85.9 s against 60 s (TFP-231). Most of it is
  the tests' own time inside the container (6.84 s against 3.25 s on the
  host); Docker's own steps are about 2.6 s.
- **Target (planning session, 2026-12-04):** 3.6 s or less per check, so
  54 s at 15 checks: a margin under the 60 s rule, not a scrape. Gate B is
  still judged against 60 s.
- **Owner decision (Emil, 2026-12-04, evening): measure before choosing a
  design, and choose the most stable fix that reaches the target.** Stable
  means no new containment logic and no dependence on how Docker happens to
  behave today. Two plan reviews showed the designs that remove Docker's
  steps (B, then C) need new containment logic in the most
  security-sensitive code, and that paper estimates of their savings were
  wrong twice. The CPU limit, the largest lever, touches no isolation.
- **Step 1 — a diagnostic measurement (ungated, no product code):**
  - TFP-231's harness, under its rules (quiet windows under 15 %, a 20 s
    settle before each after-pair window), run on a quiet machine.
  - Per check and per run, 5 pairs each, at the sandbox's CPU limit of 2
    (today's, re-measured the same session for a fair comparison), 4 and 6.
    If a variant's per-check median × 15 falls in 54 to 66 s, 5 more pairs
    for that variant.
  - Per check, the time spent on its readiness check and its stale-network
    sweep (the `docker` commands each check runs before its own work),
    recorded separately.
  - Results go to `benchmarks/<date>-tfp-314-diagnostic/`, redacted.
- **Outcomes, decided before measuring:**
  1. **If 4 CPUs reaches 3.6 s or less per check:** build the CPU fix at 4.
  2. **Otherwise, if 6 CPUs does:** build the CPU fix at 6.
  3. **Otherwise, if the best CPU result less the measured readiness and
     sweep time reaches 3.6 s:** build the CPU fix plus the two cheap
     savings: the readiness check once per process, and the stale-network
     sweep once per generation. Neither shares anything between checks.
  4. **Otherwise:** no build. The design comes back to the owner, with C or
     D and every finding below.
- **The CPU fix (outcomes 1 to 3):**
  - The limit comes from Docker's own count (`docker info`, NCPU), not the
    host's: `min(chosen, max(2, NCPU − 2), NCPU)`. It is never 0 (which
    Docker reads as no limit), never below today's 2 where Docker has 2,
    never more than Docker has (which Docker refuses), and leaves the app
    and the model two CPUs where it can. If Docker doesn't report a count,
    today's 2.
  - A resource cap, not an isolation control: a hostile body can use more
    CPU for up to its 3-minute timeout per check.
  - TFP-228's other limits, how output is read, and every check's own
    container, network and proxy are unchanged.
- **Design check (pre-build) for the CPU fix:**
  - **Invariants:** every untrusted body in a fresh container with its own
    network and proxy; output read exactly as TFP-228 reads it; the CPU
    limit within the bounds above.
  - **Attacks, each a red-first test:** `--cpus` on Docker reporting 1, 2,
    4 and 12 CPUs, and no count (never 0, never above Docker's count, today's
    2 when unknown); Docker refusing the value doesn't masquerade as "start
    Docker Desktop". For the cheap savings, if built: Docker stopping
    between two generations is still caught (the readiness result isn't
    trusted past a failure), and the sweep never removes a network a live
    check (the app's or the CLI's) is using.
  - **Consequences:** a run's pass gets the CPUs too (per run re-measured,
    the sum recorded); a hostile generation's extra load is bounded by the
    same 3-minute timeout per check as today.
- **Future-proofing, recorded with the result:** the machine it was
  measured on (12 CPUs), and the smallest machine it's expected to pass on;
  the 15-check bound follows the gap writer's defaults (5 gaps × 3
  attempts), so a change to those defaults means this rule is re-measured,
  not assumed.
- **The fallback, designed and reviewed, not built: options B, C and D.**
  - **B** (one network and proxy per generation): shared state between
    untrusted bodies; needs a lifetime and health rule, an owner and sweep,
    no overlapping checks, per-check refusals, a fixed allowed set and an
    amendment to Decision 3. Alone it would give about 4.8 s per check.
  - **C** (read once exited, remove in the background), from its plan
    review (2026-12-04): the test container's `--rm` must go (Docker waits
    for it); removal is three removals (container, proxy, network) and the
    whole teardown order must move; reads after background removal race
    (remember the confirmed exit, or remove only after every read and the
    credential scan); a report read before Docker Desktop has synced it can
    parse as a pass (needs a completeness check); "exited" must be exactly
    `exited` or `dead` with restart policy `no`; a container that won't exit
    is force-removed on timeout; the sweep is `docker container prune` by
    label with `until=10m`; the credential scan waits on the same exit check;
    the harness must time 15 checks back to back to show the moved cost.
  - **D** (B and C): both sets.
  - **E** (a warm container shared by bodies): ruled out.
- **Corrections:** the wrong "warm container" conclusion in TFP-231's
  results carries a dated correction in all three places.
- **Acceptance criteria (for the build Step 1 chooses):**
  1. Every attack above for the built parts is a test, seen failing first.
  2. TFP-231's harness, under its rules: the per-check median is 3.6 s or
     less over 5 pairs, and per run passes Decision 6.
  3. Decision 7 still passes on the Toolshop.
  4. TFP-228's other limits are unchanged, shown by its existing tests.
  5. Both reviews before the full suites; then the full unit suite, the
     regression run and `check:template-unchanged` on the final code.

- **Step 1's result (diagnostic, 2026-12-04, verified by the planning
  session 2026-12-05 against the raw files;
  `benchmarks/2026-12-04-tfp-314-diagnostic/`): outcome 4, no build.**

  | CPU limit | Pairs | Per check (median) | × 15 | Per run (median) |
  | --- | --- | --- | --- | --- |
  | 2 (today's) | 5 | 6.08 s | 91.2 s | 10.83 s |
  | 4 | 5 | 4.59 s | 68.8 s | 6.59 s |
  | 6 | 2 only (stopped: three busy after-windows in a row) | 3.70 s, 4.88 s | - | 6.67 s, 37.77 s |

  - Readiness and the stale-network sweep took about 0.26 s per check
    together, so outcome 3 adds little.
  - **The 6-CPU series is not rerun (planning session, 2026-12-05):** its
    two pairs don't suggest the 3.86 s outcome 3 would need; each step up in
    CPU gave less (2 to 4 saved about 1.5 s); and 6 CPUs is what kept the
    machine busy after each pair, the opposite of a stable choice.
  - **What CPU doesn't reach:** Docker's own steps stay about 2.1 s at any
    limit, and at 4 CPUs the tests still take 5.00 s in the container against
    3.25 s on the host. That remaining ~1.75 s is TFP-315's question.
  - **A second sandbox-only timeout:** in 6-CPU pair 2, "stand-in: the
    sign-in page has its form" timed out at 30 s in the sandbox and passed on
    the host, with nothing refused. The first was TFP-231's dry run ("a
    product page shows its name and price"). TFP-315.
  - **Owner (Emil, 2026-12-05):** TFP-315 first; adjusting a threshold is
    acceptable if evidence supports it, recorded as changed after measuring,
    with its reasons.

### TFP-315 — Why tests are slower in the sandbox, and why some stall

- **Phase:** 45 · **Priority:** P1 · **Labels:** `sandbox`, `investigation`
- **Status:** **Verified** (planning session, 2026-12-05); PR #108, merged
  2026-12-07. The proxy and relay aren't the cause of the slowness; the
  stall stays open and blocks Gate B.
- **Problem it solves:** at 4 CPUs a gap check still adds 4.59 s. Docker's
  own steps are ~2.1 s; the tests' own time is ~1.75 s longer in the
  container than on the host, and CPU doesn't explain it. Two stand-in tests
  have each timed out at 30 s in the sandbox only, with nothing refused: a
  correctness risk for Decision 7 as well as a cost.
- **Scope:** an investigation. No product code; benchmark code and its
  tests only, on a `tfp-315-investigation` branch. As amended by the owner's
  rulings of 2026-12-05 (below):
  1. **The two timeouts:** their traces weren't kept (the harness deleted
     each sandbox run's folder, artifacts included, `sides.mts`). Reproduce
     them on the run route (the check route's `runGapSpec` deletes its own
     folder, product code this ticket doesn't change): 100 sandbox runs of
     the stand-in specs at the product's current CPU setting (2), with the
     host side in the same loop. The harness copies a failed run's artifacts
     out before removing its folder. Traces stay out of the repo; only a
     short written extract of where each test waited is committed. Main
     evidence: the traces' per-request timings; the Toolshop API's log on
     8091 only where one exists.
  2. **The proxy and relay's share of the tests' time,** on the run route
     only, with the test container at 4 CPUs:
     - (a) **Per-request timings, both sides.** Traced copies of the
       stand-in specs record each request through a `requestfinished`
       listener using `request.timing()` (sent, response start, response
       end), with no Playwright tracing (owner ruling, 2026-12-05, after the
       dry pair: below). The listener lines are identical on both sides and
       the copies are on their own hash allow-list; no change to `src/`.
       Every side's request records are copied out before the harness
       removes its folders. Six pairs, so the rotating orders balance; TFP-231's
       rules (quiet windows, the 20 s settle).
     - (b) **One variant** with the proxy's CPU limit at 1 instead of 0.5:
       six pairs, as its own process, compared with (a) on the same figures.
       `docker stats` is sampled in this variant only, and only supports that
       comparison: it can't show whether the proxy was held back at 0.5.

     Ungated: it explains, it doesn't decide.
- **The figures:** per test, the time during which at least one request is
  in flight, from each request's interval, sent to response end (the
  "send, wait and receive" timings; not the time a request waits inside the
  browser), not the plain sum. Also
  recorded on both sides: the tests' summed durations, Playwright's own
  `stats.duration`, and the container's lifetime; the report says what share
  of the ~1.75 s (container lifetime, check route) the rule covered. The
  traced pairs are compared with TFP-314's untraced 4-CPU figures, so
  tracing's own cost shows.
- **The rule, fixed before measuring:** per pair, the ratio of the extra
  in-flight request time per run (sandbox minus host, over the same
  requests) to (sandbox minus host) in the tests' summed durations. The
  proxy and relay are "the cause" if the median of the six per-pair ratios
  is at least 50%. It applies only when sandbox minus host is above 0.
  Requests seen on one side only are listed and left out.
- **Invariants:**
  1. The listener lines and the 1-CPU proxy limit are added only in the
     harness, for its own runs; nothing in `src/` changes, and the product's
     route is otherwise as it runs.
  2. The harness runs only its hash-allow-listed stand-in specs and their
     traced copies.
  3. Its results are labelled diagnostic and never counted toward Decision
     6, Decision 7 or Gate B (apart from the stall clearance below).
- **Tests:** kept, as they are: a spec outside the allow-list refused;
  nothing in `src/` importing the harness; different bytes on the two sides
  stop the pair (which covers the traced copies). New, red first: the proxy
  gets exactly `--cpus 1` in variant (b) and exactly `0.5` everywhere else.
- **Outcomes, decided before measuring:**
  - If the rule finds the proxy or relay the cause, or they explain the
    stalls: a ticket to fix it there (isolation unchanged), then re-measure
    with TFP-231's harness, with the CPU fix at 4.
  - If not: the design comes back to the owner with these numbers: the CPU
    fix at 4 (measured, ~68.8 s), C or D with every recorded finding, or a
    threshold changed on this evidence and recorded as such.
  - **The stall, for Gate B:** cleared if:
    - its cause is found and fixed, where "fixed" means 100 clean sandbox
      runs after the fix;
    - or it is seen on the host side at least half as often as on the
      sandbox side, which makes it the Toolshop's;
    - or it doesn't happen in 100 sandbox runs (host side in the same loop)
      and Gate B's own Decision 7 pairs pass.

    The reproduction runs at the product's current CPU setting (2), and is
    repeated at the new setting before Gate B if the CPU fix changes it.
    Otherwise the stall stays open and blocks Gate B.
- **Plan reviews (2026-12-05):** the first `/ponytail-review` of this
  section found 4 High, 5 Medium and 2 Low, and the owner's first rulings
  answered them with a diagnostic container reaching the Toolshop through a
  forwarder. A second review of those rulings found 1 High, 4 Medium and 3
  Low: the container's pre-flight probe couldn't pass on a bridge network
  (the host's ports are reachable there, `relay.ts`), the forwarder had no
  stated place, the proxy and `ng serve` keep no access logs, the compared
  figure had no host side, and "not reproduced" had no outcome. The owner's
  second rulings dropped the diagnostic container, its forwarder, the
  `--internal` network and the probe, for the trace comparison and the 1-CPU
  proxy variant. A third review found 2 High, 5 Medium and 4 Low: summed
  request times overcount parallel requests; tracing had no way on in the
  sandbox without changing `src/`; the rule covered a different figure from
  the ticket's; request time included the browser's own waiting; Part 2's
  settings were incomplete; the stall's clearance had gaps; and the rule
  didn't say how six pairs become one answer.
  **Owner rulings (planning session, 2026-12-05), after the third review,
  all accepted:** as written above. This was the last plan review for
  TFP-315, an ungated investigation; its own tests and the owner's
  verification cover the rest.

  **The traced dry pair (2026-12-05, 4 CPUs, run route):** with
  `trace: { mode: 'on', screenshots: false, snapshots: false }` all ten
  traces, five a side, had empty network files: Playwright 1.62.1 records
  requests in a trace only with snapshots on. **Owner ruling (planning
  session, 2026-12-05): option B**, a `requestfinished` listener with
  `request.timing()` instead of tracing, as written in Part 2(a) above.

  The listener's dry pair (4 CPUs, run route) passed: 232 requests on the
  host and 179 in the sandbox, none with a zero response time.

- **Result (2026-12-05, verified by the planning session the same day
  against the raw files; `benchmarks/2026-12-05-tfp-315/`, PR #108):**
  - **Part 1, the stall: open, and it blocks Gate B.** 100 runs on the run
    route at the product's 2 CPUs, host in the same loop: 14 sandbox
    failures, each in a different run, and none on the host. Nothing was
    refused.

    | Test | Sandbox failures | Host failures | Ruling 6 |
    | --- | --- | --- | --- |
    | the sign-in page has its form | 7 | 0 | sandbox-only |
    | a product page shows its name and price | 5 | 0 | sandbox-only |
    | the home page lists products from the API | 2 | 0 | sandbox-only |

    Every failure had requests that never got a response, mostly during
    bursts of the dev server's chunk loads (`vite/deps`). Twice it was the
    page itself (`ERR_ABORTED`), and once two API calls on 8091. Requests
    that did get a response took at most 76–267 ms. Without a response,
    the trace has no send, wait or receive timings, so it can't say
    whether a request stalled in the browser, the proxy, the relay or the
    Toolshop. `stalls.md` is the written extract. The traces stay outside
    the repo, in `..\tfp-315-kept`, until the stall is fixed.
  - **Part 2(a), the slowness: the proxy and relay are not the cause.** Six
    pairs at 4 CPUs gave per-pair ratios of 0.034, 0.139, 0.218, 0.074,
    0.292 and 0.152, a median of 0.146 against 0.5. **"Not the cause" covers
    the slowness only, not the stalls** (planning session, 2026-12-05).
  - **The split** (medians, sandbox minus host): the sandbox's extra time
    is mostly CPU-bound browser work.
    - The stand-in tests take +2.10 s, against +0.37 s of extra request
      time.
    - Playwright's own duration is +4.02 s, so Playwright's start-up adds
      ~1.9 s more.
    - Wall time is +6.93 s, against TFP-314's untraced 4-CPU +6.59 s, so
      the listener itself costs ~0.34 s.
  - **Variant (b), the proxy at 1 CPU:** the load rule stopped it after 3
    of 6 pairs (three busy after-windows in a row). Its ratios were −0.057,
    −0.023 and 0.247; extra request time −0.04 s. It isn't rerun.
  - **Kept as fixed before measuring** (planning session, 2026-12-05):
    - The dev server's per-timestamp requests (`@ng/component?…&t=`) count
      as one-sided and are left out: about 85 a pair, against about 184
      matched.
    - The rule uses the three stand-in tests' figures. The template's two
      shared-visit tests open a browser context the listener can't see.
  - **Checks:**
    - 16 red-first mutations, each failing its own test.
    - Harness: 57 tests pass.
    - Full unit suite: 1128 tests, 1126 passed, 0 failed, 2 skipped (the
      POSIX-only timeout case; the symbolic-link case).
    - `check:template-unchanged`: 172 of 172 identical.

### TFP-316 — Find the hop that drops the sandbox's requests, and fix it

- **Phase:** 45 · **Priority:** P0 (blocks Gate B) · **Labels:** `security`,
  `sandbox`, `bug`
- **Status:** **Verified** (planning session, 2026-12-08). The stall is
  cleared for Gate B on Docker Desktop; a Linux engine is untested.
  PR #111 (round 1) and PR #113 (round 2), both merged 2026-12-08.
- **Problem it solves:** in TFP-315, 14 of 100 sandbox runs failed and 0 of
  100 on the host. Every failure was requests to the local Toolshop that got
  no response at all, mostly during bursts of dozens of dev-server chunk
  loads; every answered request took under 267 ms. Something on the
  sandbox's path drops requests under load: about one sandboxed run in
  seven would fail for no reason. It is on `main` only (0.5.x runs no
  sandboxed tests; 0.6.0 isn't tagged).
- **The path, and the suspects:** a sandboxed request to a local target
  crosses three hops the host's browser doesn't:
  1. the proxy, which opens a new upstream connection for every request
     (`agent: false`), so a page's burst of 40 to 80 requests is a burst of
     40 to 80 new connections, on a proxy limited to 0.5 CPU;
  2. Docker Desktop's route out of the proxy's container to this machine
     (`host.docker.internal`), which has a history of trouble with bursts of
     short-lived connections;
  3. the relay, in Mr Onion's own process, which connects to `localhost`
     (Node tries IPv6 and IPv4), and from there Windows' forwarding of
     `localhost` into WSL, where the Toolshop runs.
  The traces can't say which hop dropped a request, because nothing logs
  connections today (TFP-315).
- **Step 1, connection logging (product code):** as amended by the owner's
  rulings of 2026-12-08 (below).
  - **The proxy** records:
    - one line per client connection, with an id it assigns, so a full
      browser connection queue shows directly;
    - one line per request or tunnel: an id it assigns, its client
      connection's id, the target `host:port`, the method, and the times the
      request arrived, the upstream connection was asked for, connected,
      sent its first byte back and closed, with the bytes each way and how
      it ended (finished, client gone, upstream error and its code,
      timeout). Never the path, the query or any header: they can carry a
      session or a token.
    - **The method** is one of a fixed set of names; anything else is
      logged as `OTHER`. **The host** is logged by name only if it is in the
      run's allowed set, otherwise as `not allowed`. Both fields are the
      test's own text, so a token could otherwise sit in them.
  - **The relay** records one line per connection: an id, the endpoint, and
    the times it was accepted, each onward connect attempt with its address
    family (not only the one that connected: a hung IPv6 attempt must
    show), connected onward, first byte back and closed, with the bytes each
    way and how it ended.
  - Times are relative to each component's own start, so the proxy's
    container clock and this machine's clock never need to agree; the two
    logs are read side by side by counts per stage, per run (the reading
    rule below).
  - **Its own file and cap.** The connection log is a separate file from
    TFP-229's refusal log, with its own cap and its own "full" line, so a
    burst can never push a later refusal out of the refusal log.
  - **Capped while writing,** not only when stored: the proxy stops at N
    lines and B bytes, writes one "full" line and counts what it drops,
    because it writes into a folder mounted from this machine for the whole
    run. The relay's log, in Mr Onion's long-lived process, is capped too.
    Past either cap, normal endings are only counted and only lines that
    ended any other way are kept, so a stall late in a long suite still
    shows. Those kept abnormal lines have a hard cap of their own (2,000),
    after which they too are only counted (owner ruling, 2026-12-08, second
    review): a test that aborts its own requests can't fill the folder.
    The read cap is at least both write caps together, so a full log is
    still read rather than refused whole.
  - **Writes never block:** a stream with an `error` handler, not
    `appendFileSync`; a failed write is dropped and counted.
  - **Open requests at the end.** Before the proxy's container is removed,
    it is sent a stop signal and given 2 s, and writes every request still
    open as `open-at-stop` with the last stage it reached; only then is it
    removed. A stalled request is exactly the one still open, so without
    this it would leave no line.
  - **Where it's kept:** the parsed log is stored with the run route's
    evidence as `sandbox/connections.json`, read before the proxy's folder
    is deleted. A gap check keeps no evidence (its output folder is
    temporary and it returns only a verdict), so its logs are read and
    dropped (wording fixed 2026-12-08, after Step 1's code review).
    The relay's log is stored as `sandbox/relay-connections.json`: the
    relays are closed before the run's result is built (today they close
    after it, in `finally`), writing `open-at-stop` for any connection still
    open.
  - **Owner decision (Emil, 2026-12-08): permanent**, capped and kept with
    the run's evidence: the same kind of "say what happened" record D70
    asks for, and the next network fault is found in one run instead of a
    week.
- **First build steps, before any logging code:** check that a stop signal
  reaches the proxy through the container's `--init` and its `timeout`
  entrypoint; if it doesn't, stop and report. Also check whether Docker
  Desktop completes the proxy's connection to `host.docker.internal` before
  the relay accepts it: that answer only decides how the "connected" stage
  is read, and stops nothing.
- **The logging's cost, measured before it stays permanent:** six pairs
  with logging on and off (TFP-231's rules). More than 0.2 s per check means
  the design is revisited before it stays permanent.
- **Step 2, reproduce with logging on:** 50 runs of `run-pass.spec.ts` on
  the run route at the product's CPU setting (2), with the host side in the
  same loop, TFP-231's harness and rules, on Docker Desktop. Each failure's
  traces and both logs are kept outside the repo; a written extract is
  committed, after Decision 4's credential scan has run on it.
  **Outcomes, decided before measuring:**
  - In each failing run, the hop holding the most counted drops is that
    run's top hop. A hop is named if it is the top hop in 70% or more of the
    failing runs (drops come in clumps, so one bad run can't decide it).
  - Otherwise the top two hops are named and the fix is the owner's call.
  - 0 failures in 50 runs means 50 more. Still 0 is reported as it is:
    logging changing the timing is itself evidence. The logging stays, and
    the ticket waits on the owner. (TFP-315's 14 out of 100 has a wide
    interval: at its lower end, about 8%, 50 clean runs happen about 1.5% of
    the time.)
- **Reading rule, fixed before measuring:**
  - **Counted per run, per stage,** not request by request: a browser
    request can't be matched to a log line (dozens of GETs go to the same
    `host:port`, and the logs share no clock). The stages: logged, asked,
    connected, relay accepted, relay connected onward, relay first byte,
    proxy first byte, answered. A drop between two neighbouring counts names
    the hop.
  - **Counted drops** are only requests the proxy logged, counted by the
    last stage each reached, however it ended (finished, client gone,
    `open-at-stop`): one with no first byte within 5 s of being logged is a
    drop. Every answered request in TFP-315 took under 267 ms. A stalled
    request is usually logged as "client gone", since the test container is
    removed before the proxy, so ended-by-the-client is not a reason to
    leave one out. Requests the browser never sent to the proxy are left
    out, since they wait in the browser's own queue behind the stalled ones.
  - **One rule per hop:**
    1. Logged, never asked upstream: the proxy.
    2. Asked, never connected: with an error code, the proxy; with no code
       (still connecting when the client left), Docker's route.
    3. Connected, but the relay never accepted: Docker's route out, or the
       relay's accept queue.
    4. Relay accepted, never connected onward: the relay's own connect,
       including a hung IPv6 attempt.
    5. Relay connected onward, no first byte: Windows' forwarding into WSL,
       or the Toolshop.
    6. The relay got bytes, the proxy didn't: Docker's route back.
    7. The proxy got bytes, the browser recorded none: the proxy's handling
       of the answer.
  - **Unclassified:** a drop no rule fits is counted as unclassified. Over
    30% of counted drops unclassified means no hop is named.
- **Step 3, the fix:** chosen once Step 2 names the hop, with its own short
  design check for the owner. Any fix keeps TFP-229's guarantees: it
  connects to the checked address, with no second lookup; the same allowed
  set; the own-port and private-address refusals. TFP-229's mutation list
  is rerun against the fix. Candidates, not chosen yet:
  - the proxy reusing upstream connections (a keep-alive pool per checked
    address, not per name, so no second lookup), so a burst no longer means
    a burst of new connections: it may also cut some of the sandbox's
    overhead. One relay connection would then carry many requests, so the
    reading rule's relay stages move to counts per connection;
  - the relay connecting to the address family the target actually listens
    on (`127.0.0.1` or `::1`) rather than `localhost`;
  - a limit on how many new connections the proxy opens at once, queuing the
    rest: reusing TFP-230's `takeConnection` and `connectionLimits`, not a
    second limiter.
  **Rejected now:** the proxy silently retrying a request that got no
  answer. It would hide the fault rather than fix it, and a retried request
  that isn't a GET could act twice.
- **Clearance (TFP-315's rule):** after the fix, 100 clean sandbox runs at
  the product's CPU setting, the host side in the same loop. **It covers
  Docker Desktop only**, and says so plainly; a Linux engine (which has no
  hop 2) is recorded as untested (TFP-229's ruling 2).
- **Step 2's result (verified by the planning session, 2026-12-08):** 6 of
  50 sandbox runs failed, 0 of 50 on the host. All 23 counted drops were
  "asked onward, never connected, no error code", and the relay never
  accepted them; the 44 passing runs had none. Named: **Docker Desktop's
  route out** (rule 2, 6 of 6 failing runs). Evidence:
  `benchmarks/2026-12-08-tfp-316/repro/`. The logging's cost, on the check
  route: median −212 ms over 4 pairs (the load rule stopped it at 4 of 6).
- **Step 3, owner decision (Emil, 2026-12-08): both.** **A, retry the
  connection, is built now. B, connection reuse** (the keep-alive pool
  above), **goes to the Gate B speed decision**, with the stop sequence's
  ~0.28 s per run.
  - **A's design** (as amended by the plan review's rulings, 2026-12-08,
    below). This is not the request retry rejected above: only the connect
    phase is retried, never a request that reached the target, and every
    attempt is logged, so the fault stays visible.
    - **Attempts:** a connect timeout of 1 s (an answered connect takes
      milliseconds), then up to 2 more attempts, each to the same checked
      address: no second lookup. TFP-229's guarantees are unchanged: the
      allowed set, and the own-port and private-address refusals, are
      decided once, before the first attempt. An attempt that ends in a
      connect error before it completes is followed by the next too: it is
      the same fault, seen sooner.
    - **A timed-out attempt is destroyed** when its 1 s runs out, with
      nothing written to it. The retry helper hands back only a socket
      that completed, so no caller ever holds an abandoned attempt.
      (Docker Desktop may still connect the host side after the proxy gave
      up, which the relay then logs as a connection with 0 bytes.)
    - **All attempts fail:** the client gets a 502 promptly (within about
      3 s), and the request's line ends `no-connect`, with the last
      attempt's error code if it had one.
    - **Nothing is sent before a connection completes.** The HTTP path
      hands `http.request` the completed socket (`createConnection`); the
      request's headers and body are written only to it, and the client's
      body waits, unread, until then. A tunnel's `200` to the client, and
      its first bytes (`head`), go only to the completed attempt. The
      "connected" stage is marked by the retry code when the winning
      attempt completes, on both paths.
    - **The connection-limit slot** (TFP-230's `takeConnection`) is given
      back exactly once when the request ends, whatever its attempts did.
    - **Logged:** each request line gains `attempts`, up to 3 entries of
      `{at, result: "connected" | "timeout" | "failed", code?}`; the
      strict schema reads them, and a line stays under its 1 KiB limit. A
      request with more than one attempt is kept as abnormal, so a retry
      is never only counted past the cap.
    - **The reading rule:** rule 2 reads `attempts`: if any attempt timed
      out, the hop is Docker's route out, whatever the last attempt's code;
      only error codes with no timeout name the proxy. Relay connections
      with 0 bytes from the proxy (an attempt the proxy gave up) are left
      out of rules 3 to 6 and their number is reported. Each run reports
      its drops, its retried requests and its `no-connect` requests. The
      changed reading is run on Step 2's evidence
      (`benchmarks/2026-12-08-tfp-316/repro/`) and must still give 6 of 6
      for Docker's route out.
    - **Where:** its own module (`sandbox/connect-retry.mjs`), since
      `proxy.mjs` is at its 500-line limit; it joins the image's files
      (`SANDBOX_IMAGE_FILES` and the Dockerfile's `COPY`), so the image's
      tag changes with it. The relay is unchanged.
  - **A's design check (pre-build, `QUALITY_GATES.md` section 4).**
    **Invariants:** (1) the proxy connects only to the address it checked,
    looked up once; (2) no byte of a request or tunnel goes to an attempt
    that didn't complete, and none goes twice; (3) a request that reached
    the target is never retried; (4) every attempt is logged, and Step 1's
    invariants hold; (5) the connection-limit slot is given back exactly
    once. **Attacks, each red-first, with the fault each is first seen
    failing against:**
    1. A connect that never completes is retried, and the request is
       answered (against the code before A).
    2. All attempts fail: a 502 within about 3 s, logged as `no-connect`
       with its three attempts (against the code before A).
    3. A POST whose first attempt completes late, after the second has
       started, arrives exactly once with its whole body. Planted fault:
       the request written to every attempt, and timed-out attempts kept.
    4. A CONNECT tunnel whose first attempt completes late carries its
       first bytes exactly once. Planted fault: `head` written to every
       attempt, and timed-out attempts kept.
    5. A timed-out attempt is destroyed with nothing written. Planted
       fault: timed-out attempts kept.
    6. TFP-229's mutation list still fails its tests against the new code
       (the own-port rule, the IPv4-mapped rule, a second lookup, Host
       rewritten, no address check, a bypass naming loopback, and the local
       pair's route), plus one new mutation: the lookup moved into the
       retry loop. Its test has a first attempt that hangs and a lookup
       that answers `127.0.0.1`, then `127.0.0.2`: the lookup runs once and
       every attempt goes to `127.0.0.1`.
    7. The slot: a pair limited to 1 connection, all attempts fail, and the
       next request to it still gets through. Planted fault: the slot given
       back only when an upstream connection closes.
    A connect that hangs can't be produced on loopback (it completes in the
    kernel), so attacks 1 to 7 give the proxy a connector that holds or
    delays an attempt; the retry, the writes and the closing are the
    proxy's own code. The Docker test (`sandbox-network.test.ts`) runs the
    real path end to end.
  - **Plan review (2026-12-08):** one `/ponytail-review` of A's plan found
    1 High, 5 Medium and 2 Low: TFP-229's lookup test couldn't catch a
    lookup moved into the retry loop (High); the connection-limit slot
    leaked when no attempt completed; the HTTP path lost its "connected"
    mark once it is handed a completed socket; keeping timed-out attempts
    open added load on the failing route; retries were invisible in the
    reading and the clearance; attacks 3 to 5 couldn't be seen failing for
    the right reason. The Lows: rule 2 should read `attempts`; the reading
    change wasn't checked against Step 2's evidence. **Owner rulings
    (planning session, 2026-12-08): all eight accepted**, as written
    above, including finding 4's change: each attempt is destroyed when
    its 1 s runs out.
  - **Also in this step (owner, 2026-12-08):** the evidence-accuracy Lows
    from Step 1's second code review: a line lost on a failed write is
    counted; redaction leaves the schema's fixed fields alone (only free
    text, the error code, is redacted); the logging switch is read once,
    when a run starts; a test that a hung or failed IPv6 attempt is logged
    (a timeout can't be produced on loopback, said in the test); a failed
    gap check is no cost sample; `tfp-316.ps1` runs 50 more runs after 0
    failures, and doesn't start the runs if the cost step stopped or says
    revisit.
  - **Known, not fixed (Step 1's second code review, 2026-12-08):** the
    relay formats `host:port` itself instead of using `shownTarget`; each
    kept proxy line is JSON-encoded twice; the cost's "logs off" side still
    does the per-request bookkeeping, so the measured cost is the file
    writes and the stop; a request waiting for the proxy's own connection
    limit (remote pairs under the request cap) would read as a proxy drop
    under rule 1 (no local pair has a limit, and candidate 3 wasn't
    chosen).
  - **Then (owner, 2026-12-08):** no further plan review. Build A red
    first, with the wording fix and the evidence-accuracy Lows;
    `/ponytail-review` and a fresh-context `/code-review` of the whole
    branch (covering the four fixes made after Step 1's reviews); High or
    Medium fixed red first; the full unit suite, the regression run and
    `check:template-unchanged`; then the clearance (100 sandbox runs at the
    product's CPU setting, the host side in the same loop, Docker Desktop
    only, stated) and the logging's cost with the fix in (6 pairs on and
    off), with VS Code open and idle. **The clearance quotes, per run and
    in total, the drops, the retried requests and the `no-connect`
    requests.**
  - **Round 1's code reviews (2026-12-08):** `/ponytail-review` and a
    fresh-context `/code-review` of the whole branch.
    - **Two Highs that don't hold.** "The test container is on Docker's
      default bridge": the reviewed diff was taken while a planted fault
      was applied; the code passes the run's own network. "The slot is
      given back twice": `release` has a once-guard.
    - **Three Mediums, fixed red first:**
      - A tunnel whose every attempt fails had no test; attack 7 now covers
        the tunnel too, red with its slot's `release()` removed.
      - A request stopped mid-retry lost the attempts it had made; each
        attempt is now put on the line as it ends, red before the fix.
      - Rule 2 read only the line's own error code, so a client that left
        after coded failures named Docker's route instead of the proxy;
        it now reads the attempts' codes too, red before the fix.
    - **Two Lows, also fixed:** the README's description of `abandoned`
      (it is 0 bytes from the proxy), and the cost pairs' index, which left
      out skipped pairs.
    - **Known, not fixed (round 1's code reviews, 2026-12-08):**
      - no direct test that a request that reached the target isn't
        retried (it holds because the retry ends at the connect);
      - `loggedCode` is written twice, in the relay and the proxy;
      - the relay's `up` is the bytes written onward, not the bytes from
        the proxy (queued bytes are still counted after a destroy, so a
        hung onward connect stays in rule 4);
      - the reserved-name check for stored attachments doesn't strip
        Windows' trailing dots and spaces.
- **Step 3, round 1's result (verified by the planning session,
  2026-12-08), against
  `benchmarks/2026-12-08-tfp-316-clearance/repro/results.json`:**
  - **Runs:** 100 at the product's CPU setting, with the host side in the
    same loop, on Docker Desktop.
  - **Failures:** 1 sandbox failure in 100 and 0 host failures.
  - **Counts:** 76 retried requests, 6 drops and 1 `no-connect`.
  - **Run 47:** "the sign-in page has its form" failed. All three of one
    request's 1 s attempts timed out, so Docker's route was dark for at
    least 3 s.
  - **The clearance rule (100 clean runs) is not met, and it isn't
    relaxed.**
  - **Step 2's evidence,** re-read with the changed rule: still 6 of 6 for
    Docker's route out.
  - **The logging's cost with A in:** a median of −34 ms over 6 pairs on
    the check route, against the 0.2 s limit, so not revisited.
- **Step 3, round 2, owner decision (Emil, 2026-12-08): A with backoff.**
  - **Timeouts:** the attempts' connect timeouts are 1 s, 2 s, 4 s and 4 s.
    That rides out up to ~11 s of a dark route, still inside a test's 30 s.
    This amends A's design above: a request line holds up to 4 attempts,
    which the schema reads, and the 502 comes once all four have run out,
    at about 11 s rather than 3 s.
  - **The same guarantees:** only the connect is retried, nothing is
    written to an abandoned attempt, and each attempt is logged and
    destroyed when its time runs out.
  - **Red first** with a route that's dark for 5 s (answered on the 4th
    attempt) and for 12 s (a 502, promptly logged).
  - **No further plan review.** `/ponytail-review` of the change, then the
    full unit suite, then the clearance again: 100 sandbox runs as round
    1, quoting the drops, retried requests and `no-connect` requests per
    run and in total, with VS Code open and idle.
  - **Round 2's review (`/ponytail-review`, 2026-12-08): no High or
    Medium; 4 Lows.** Owner rulings (2026-12-08):
    - **Fixed:** the reader's attempt limit is a second copy of the
      proxy's. A test now has a line with as many attempts as the proxy
      makes read by the schema, red with the limit set to 3.
    - **Taken:** attack 2 keeps only its closed-port half, since the
      12 s test covers every attempt timing out. The test file's
      constants move below its imports.
    - **Known, not fixed:** a client that leaves mid-attempt holds its
      attempt and its connection-limit slot until that attempt's time
      runs out, now up to 4 s, because the client's leaving is checked
      only between attempts. It matters only for a pair with a
      connection limit, on a route that is already dark, and no local
      pair has a limit.
  - **Round 2's cost step (2026-12-08):** 6 pairs, each check cost in ms:
    615, 1928, −278, 2997, −2981 and 1927. The median was 1271 ms against
    the 200 ms limit, so the answer was "revisit" and the script didn't
    start the runs. Evidence: `benchmarks/2026-12-08-tfp-316-round2/`.
  - **Ruling (planning session, 2026-12-08): the "revisit" stands, and it
    means finding out.**
    - **Why six pairs can't decide it:** both sides show two speeds,
      ~8.5 s and ~11–12 s. The ~3 s between them is the cost of one or
      two timed-out attempts under the 1 s and 2 s backoff. Six pairs
      can't separate the logging from Docker's route. Round 1 measured
      −34 ms the same way.
    - **The cost step and the stall clearance answer different
      questions,** so:
      1. The clearance runs now without the cost gate: 100 sandbox runs
         at the product's CPU setting, with the host side in the same
         loop, quoting the drops, retried requests and `no-connect`
         requests per run and in total.
      2. The logging's cost is revisited without Docker's route: the
         proxy alone, logging on and off, against a local test server.
         It sends 300 requests in bursts of 50, 10 repetitions per side.
         **The rule, fixed now: the logging stays if it adds no more
         than 0.2 s per 300 requests.**
      3. From the clearance's connection logs, each run's wall time is
         reported beside its retried-request count, with whether the slow
         runs are the ones with retries.
- **Step 3, round 2's result: Verified (planning session, 2026-12-08),**
  against `benchmarks/2026-12-08-tfp-316-round2-clearance/repro/results.json`.
  - **Runs:** 100 at the product's CPU setting, with the host side in the
    same loop, on Docker Desktop. The script ran with `-NoCost`, as ruled.
  - **Failures:** 0 sandbox and 0 host.
  - **Counts:** 103 retried requests and 0 `no-connect`.
  - **Slow but answered:** 12 requests had no first byte within 5 s but
    were answered. 11 read Docker's route out and 1 is unclassified.
  - **The stall is cleared for Gate B on Docker Desktop.** A Linux engine,
    which has no such route, is recorded as untested.
  - **The logging stays permanent.** On the proxy alone it costs 12 ms per
    300 requests against 0.2 s (`benchmarks/2026-12-08-tfp-316-proxy-cost/`).
  - **For the Gate B speed decision:** runs with retries are slower. The
    14 runs with retries had a median of 23.1 s, against 21.8 s for the
    other 86, a difference of +1.3 s. But retries don't account for every
    slow run: 5 of the 10 slowest had none
    (`benchmarks/2026-12-08-tfp-316-round2-clearance/wall-vs-retries.txt`).
- **Design check for Step 1 (pre-build, `QUALITY_GATES.md` section 4):**
  - **Invariants:**
    1. No connection-log line (the proxy's or the relay's) holds a path, a
       query, a header, a body or a secret: only ids, an allowed
       `host:port` or `not allowed`, a method from the fixed set or
       `OTHER`, times, byte counts and end reasons. (The refusal log keeps
       the refused host by design, TFP-229.)
    2. The proxy's log is the container's output, so it is untrusted data,
       read as TFP-228 reads output (`readSandboxOutput`, after the
       container is gone), parsed against a strict schema, capped (lines
       and bytes) and redacted before it's stored, like the progress lines
       (TFP-230).
    3. Logging never changes what the proxy or the relay forwards, refuses
       or answers.
    4. A failure to write a log line never stops a request.
  - **Attacks, each a red-first test.** Attacks 1 and 4 to 8 would pass
    before Step 1, so each is first seen failing against a planted fault:
    logging the path (1), a writer that throws (4), one forwarded byte
    changed (5), logging the raw host (6), logging the raw method (7),
    writing connection lines into the refusal log's file (8).
    1. A request whose path or query holds a token: the token appears in no
       connection-log line.
    2. A body that floods the proxy with requests, and one that floods it
       with requests it aborts itself: the log stops at its caps (the
       abnormal lines' 2,000 included) while being written, with the drops
       counted, and a test measures the file on disk during the run.
    3. A forged or malformed log line (the proxy's container is shared with
       nothing, but its output is still untrusted): dropped, counted, never
       shown.
    4. A log write that fails (a full disk): the request is still answered.
    5. Forwarding unchanged: every existing proxy and relay test passes,
       and a request's bytes are the same with logging on.
    6. A token in the target host: it appears in no connection-log line.
    7. A token in the method: it appears in no connection-log line.
    8. A burst that fills the connection log, followed by a refused
       request: the refusal is still named.
  - **Consequences:** a few bytes per request on the proxy and in Mr Onion's
    process, measured (above); nothing changes for host runs.
  - **Review of the plan:** both reviewers before any code (it touches the
    proxy and the relay), with TFP-231's stopping rule.
  - **Plan reviews (2026-12-08):** `/ponytail-review` and a fresh-context
    `/code-review` (given only this section, TFP-228, TFP-229 and Decision
    3) found 6 High, 7 Medium and 3 Low between them: no rule fitted "the
    proxy connected, the relay never accepted"; a browser request couldn't
    be matched to a log line; "most" would point at the browser's own
    queue; a request still open at the forced removal left no line, and the
    log had no named place; the connection log wasn't kept apart from the
    refusal log's cap; the writer had no cap of its own; the test controls
    the logged host and method; the logging could change the timing it
    measures; Step 2 had no outcome for a weak result; three attacks
    couldn't be seen failing first; the relay's log had no cap; keep-alive
    could bring back a second lookup; the Docker engine wasn't named. The
    Lows: split the old rule 2 by hop; log each relay connect attempt with
    its address family; leave browser-cancelled requests out of the count
    (the last reversed by the second rulings, below).
    **Owner rulings (planning session, 2026-12-08), all thirteen and the
    Lows accepted:** as written above.

    A second `/ponytail-review`, of those rulings only, found 3 High, 4
    Medium and 3 Low: a stalled request is logged as "client gone", so
    leaving out cancelled requests would leave out the stalls; the kept
    abnormal lines had no cap, so aborted requests could fill the folder and
    push the log over its read cap; attacks 6 to 8 couldn't be seen failing
    first, and attack 6 contradicted the refusal log; the relay's log had no
    place and closed after the result was built; rule 2's error code usually
    never arrives before the test's timeout; one clumped run could decide
    the 70%; rule 4 mixed the relay's connect with WSL and the Toolshop.
    The Lows: the Docker Desktop check had no "fail"; candidate 3 already
    exists as `takeConnection`, and keep-alive would break the per-request
    relay counts; the review note named neither the Lows nor what follows
    0 failures in 100 runs.
    **Owner rulings (planning session, 2026-12-08), second review, all
    accepted:** as written above (the drop's 5 s and last stage; the
    abnormal lines' 2,000 cap and the read cap; the connection-log-only
    invariant and the planted faults for 6 to 8; `relay-connections.json`
    and closing the relays first; rule 2 by error code; the top hop per
    failing run; the "relay connected onward" stage and the split rule 4;
    and the Lows). **This was the last plan review for TFP-316:** the
    design is settled; the code's reviews, the red-first tests and the
    owner's verification of Step 2 cover the rest.

### TFP-317 — Gate B's speed decision: measure a real generation, then judge the checks against it

- **Phase:** 45 · **Priority:** P1 · **Labels:** `measurement`, `sandbox`
- **Status:** **Verified** (planning session, 2026-12-08). The CPU fix is
  built, and the per-check baseline is measured and recorded: 4.86 s at 4
  CPUs on this machine (12 CPUs). Gate B's speed rule is met. PR #116
  (Step 1) and PR #118 (Steps 3 and 4), both merged 2026-12-08.
- **Problem it solves:** Decision 6's per-generation rule failed at 60 s
  (TFP-231, TFP-314), but nothing measured how long a generation takes, so
  nothing said how much of the tester's wait the checks are.
- **Owner decision (Emil, 2026-12-08): rule B, relative with a ceiling**
  (Decision 6, amended above). Rejected: keeping 60 s absolute (it needs
  connection reuse and probably more, in the proxy again); a higher absolute
  figure such as 90 s (nothing ties it to the wait).
- **Step 1, measure three real generations on the local Toolshop:**
  - the gap writer on (Claude Code, its CLI checked by TFP-313), at the
    product's defaults (5 gaps, 3 attempts) and settings, with a temporary
    `LOCALAPPDATA` and the real browsers, VS Code open and idle;
  - for each: the whole generation's time, the model calls' time, the
    sandbox checks' time and count, the retries the connection log records,
    and the rest;
  - the generation's total time is the median of the three;
  - cost: about $1–2 of Claude usage per generation (TFP-313's proof run).
- **The limit, worked out from Step 1 before any check is judged:**
  `min(120 s, 0.15 × the median total generation time)`.
- **Step 2, decided before measuring:**
  1. **If today's checks pass** (TFP-314's 2-CPU figure, 6.08 s × 15 =
     91.2 s, within the limit): no product change. Gate B's speed rule is
     met; recorded with the generation's numbers.
  2. **Otherwise, build TFP-314's CPU fix at 4** (its design check: the
     limit from Docker's own count, never 0, never above Docker's count,
     leaving the app two CPUs, today's 2 when unknown; red-first tests),
     then measure the per-check overhead with TFP-231's harness under its
     rules, and judge that against the limit.
  3. **If the CPU fix doesn't pass either:** no further build; it comes back
     to the owner with connection reuse (TFP-316's candidate B) and the
     numbers.
- **What doesn't change:** the per-run limit (60 s; TFP-231 measured
  12.8 s), Decision 7, and every containment rule.
- **Acceptance criteria:** Step 1's three generations recorded and
  redacted in `benchmarks/<date>-tfp-317/`; the limit worked out before
  judging; Step 2's outcome applied as written; if the CPU fix is built, its
  red-first tests, both reviews before the full suites, and the full unit
  suite, the regression run and `check:template-unchanged` on the final
  code.

- **Step 1's result (2026-12-08, verified by the planning session against
  `benchmarks/2026-12-08-tfp-317/limit-and-step2.json`):**

  | | Gen 1 | Gen 2 | Gen 3 |
  | --- | --- | --- | --- |
  | Whole generation | 208.1 s | 236.0 s | 206.7 s |
  | Model calls (count) | 94.8 s (11) | 98.9 s (12) | 91.0 s (11) |
  | Sandbox checks, whole (count) | 103.0 s (10) | 127.7 s (11) | 106.7 s (9) |
  | Rest | 10.3 s | 9.4 s | 9.0 s |
  | Retried / no-connect | 0 / 0 | 0 / 0 | 0 / 0 |
  | Claude cost | $0.48 | $0.50 | $0.42 |

  - The median generation is 208.1 s, so the limit was **31.2 s**.
    Today's checks (91.2 s at 2 CPUs) don't fit: outcome 2.
  - **Outcome 2 judged on TFP-314's existing measurement (planning session,
    2026-12-08):** its diagnostic ran the sandbox at exactly 4 CPUs with
    TFP-231's harness under its rules: 4.59 s per check, 68.8 s. Building the
    fix only to re-measure that would add nothing, so Step 2 moves to
    **outcome 3**: back to the owner.
  - The sandbox's own overhead is about 30 % of a typical generation (about
    6 s per check over ~10 checks, of 208 s).
- **Owner decision (Emil, 2026-12-08): option A.** Build TFP-314's CPU fix,
  and make the per-generation rule a regression gate (Decision 6, amended
  later the same day).
  - **Step 3, build the CPU fix,** per TFP-314's design check: the limit from
    Docker's own count, `min(4, max(2, NCPU − 2), NCPU)`, never 0, never
    above Docker's count, today's 2 when Docker reports none; a refused value
    never reads as "start Docker Desktop". Red-first tests for NCPU of 1, 2,
    4 and 12 and none. Both reviews before the full suites; the full unit
    suite, the regression run and `check:template-unchanged` on the final
    code.
  - **Step 4, the baseline:** with the fix built, the per-check and per-run
    overhead measured with TFP-231's harness under its rules, 5 pairs
    (TFP-231's harness as it stands), recorded as the baseline, with a real
    generation's share beside it. Decision 7 still passes on the Toolshop.
    **Corrected 2026-12-08 (planning session):** this line said "6 pairs,
    the 20 s settle". The harness runs 5 pairs, with 5 more in the 54–66 s
    band, the load rule and the 20 s settle. Step 4 ran it as it stands,
    with no change to the harness.
  - **Gate B's speed rule** is then met by the baseline being measured and
    recorded, and the per-run limit (60 s) holding.
- **Steps 3 and 4's result (2026-12-08, verified by the planning session
  against `benchmarks/2026-12-08-tfp-317-baseline/gated/`):**
  - **Step 3, the CPU fix** (`src/lib/sandbox/cpu-limit.ts`):
    - The limit is `min(4, max(2, NCPU − 2), NCPU)`, from `docker info`'s
      NCPU, read once per process and read again after a refusal. It is 2
      when Docker reports no count.
      **Amended 2026-12-11 (TFP-319 part 4, `e55fee0` and `66b68a1`):** the
      readiness check now also reads whether the engine enforces the
      memory, swap and process limits (finding 24). When `docker info`
      can't report them (a failed read, a CLI or engine without the
      fields, or the zeros Docker's CLI prints when the engine's info
      fails, count 0 included), the sandbox is refused with "sandbox
      refused: this Docker engine can't enforce the sandbox's limits",
      not run at 2 CPUs. The count is kept for the process only while
      all three limits read true. `sandboxCpus` keeps its 2 for no count,
      but the readiness check no longer reaches it with the info unread.
    - Readiness stays on `docker version`.
    - A limit Docker refuses reads as `SANDBOX_CPU_REFUSED`, never "start
      Docker Desktop".
    - Red-first tests cover NCPU 1, 2, 4 and 12 and none, the refusal and
      the cache (`cpu-limit.test.ts`). Seven planted faults each fail on an
      assertion.
    - Both reviews ran before the full suites: the full unit suite, the
      regression run and `check:template-unchanged` (172 of 172
      identical).
  - **Step 4, the baseline:** 5 pairs kept, 0 repeated, no host flakes, at
    4 of Docker's 12 CPUs.

    | | Median | Range |
    | --- | --- | --- |
    | Per check | **4.86 s** | 4.69–5.30 s |
    | Per run | 7.63 s | 7.24–8.22 s |

    - The band rule didn't apply: 7.63 s per run, and 72.9 s for the per
      check × 15, are both outside 54–66 s.
    - **Decision 7 passes on 5 pairs:** no differences, and none flaky.
    - **A real generation's share:** Step 1's median generation took
      208.1 s with 10 checks. 10 × 4.86 s = 48.6 s, 23.4 % of it. At the
      15 checks the rule counts, it is 72.9 s, 35.0 %.
    - A first attempt was stopped by the load rule, with 0 pairs kept (the
      after-windows were 19.3 %, 17.3 % and 15.4 %, from this machine's own
      session). It was run again with the machine left alone. Both are
      kept, redacted.
  - **The baseline is Decision 6's regression gate from now on:**
    `benchmarks/sandbox-measure/baseline.json` holds the per-check median,
    the machine's CPUs, the sandbox's CPU limit and the date.
    - `measure.mts` reads it before any pair runs and judges
      `decision6.perCheck`: a median no more than 10 % above it passes. This
      replaces the old 60 s per-generation field. Red first: 11 % above
      fails, 9 % above passes.
    - A run on another machine, or at another CPU limit, isn't compared. It
      is recorded as not judged, to be kept as that machine's own baseline.

### TFP-318 — The tests that fail only when the machine is busy

- **Status:** **Verified** (planning session, 2026-12-10), except
  cap-arrivals (D51), which moves to TFP-319: its failing `fetch` is the
  product's slot request. PR #126, merged 2026-12-10.
- **Phase:** 45 (placed before Gate B, owner, 2026-12-03) · **Priority:** P1
  · **Labels:** `test`, `flake`
- **Problem it solves:** six unit tests fail now and then in a full run on a
  busy machine, and pass alone and on the nightly's quiet runner. Gate B's
  evidence is full runs, and a known flake makes every red one arguable.
  - **D50 / TFP-303:** `active-guard.test.ts` (TFP-220), "an active test's
    input reaches only the covered host…", hits its 300 s limit in nearly
    every full local run since 2026-11-30.
  - **D51 / TFP-304:** `cap-arrivals.test.ts`, "on a capped host, no second
    has more than 5 arrivals…", fails with `fetch failed`.
  - **D64:** `routes.test.ts:89`, `page.goto: Timeout 8000ms exceeded`.
  - **D23, three:** `performance-bands.test.ts:69` (a fixture built for an
    LCP of about 3 s measured over 4 s); `timing.test.ts`'s "/busy never goes
    quiet" settle cap (the fixture's polling slows past the 500 ms quiet
    window); `route.inspect.test.ts`'s closed-port test (`closedPort()` frees
    a port and something else answers it before the browser tries).
  - **Watched, not yet a flake:** the data-folder test ("$XDG_DATA_HOME/
    testforge becomes mr-onion") failed once (TFP-316, 2026-12-08). If it
    fails under this ticket's load, it joins; its first step is to show the
    warning the test hides.
- **What "fixed" means (fixed before building):**
  1. **Each test still catches what it was written for:** a named fault that
     turns it red, seen red before and after the fix, quoted in the commit.
  2. **No loosening on its own:** a time limit or a band is changed only with
     its cause named and the test's measured spread under load behind it (at
     least 20 timed runs under the load below; the new limit at least 1.5 ×
     the slowest, the band's edges outside the measured range). A margin
     changed without that is not a fix.
  3. **Not allowed:** retries, `test.skip`, a "flaky" marker, moving a test
     out of `test:unit`, or making a test unable to fail.
  4. **Where a cause can be removed, it is:** the register's own leads come
     first: the closed-port test gets a port that stays refused, not one
     freed and hoped for; the `/busy` fixture is kept busy by something
     load can't slow (the server's own timer, not the page's polling); the
     LCP fixture's time is set by the server, well away from the band's
     edges; the 300 s test is split if it is several tests in one, each with
     its own measured limit.
- **The busy machine, defined before measuring:** the full unit suite run
  while a load generator keeps half of this machine's logical CPUs (6 of 12)
  busy, started by the harness, recorded with the run.
- **The proof:**
  - **Before:** 3 full unit runs under that load, recording every failure,
    to show which of the six fail and how often (the baseline rate).
  - **After:** 5 full unit runs in a row under the same load with none of
    the six failing, and no new failure; plus one quiet full run. A failure
    of any other test under load is reported, not fixed in this ticket.
- **Process:** an ordinary test-only ticket. Each fix red first (its fault
  named), `/ponytail-review` and a fresh-context `/code-review` on the
  branch, then the proof. Product code changes only if a cause is in it,
  which then gets the full process.
- **Ruling, planning session (2026-12-09): the plan changes.** The
  "before" runs under that load (3 full unit runs, 2026-12-08, HEAD
  `7fda6af`, the machine's CPU at a median of 100 %) reproduced none of
  the six: 0 failures, 1,178 of 1,180 passing in each, the 2 skips the
  usual ones. Red first under load can't be met, and 5 clean runs would
  prove nothing. So:
  1. **Each cause is removed or proved by a forced fault.** Red first from
     the forced fault (the freed port answered, the `/busy` poll slowed, the
     LCP pushed past 4 s, `page.goto` slowed, cap-arrivals' `fetch`
     failing); green with the cause removed (a port that stays refused;
     `/busy` kept busy by the server's own timer; the LCP set by the server
     well inside its band; the rest by their causes). Rule 2 above still
     holds: no loosening without a named cause and 20 timed runs under load.
  2. **A second try at reproducing:** the WSL clone pinned to 2 cores
     (`taskset -c 0-1`), 3 full unit runs. If any of the six fail there,
     the before and after runs happen there (after: 5 in a row with none of
     the six failing). If none fail there either, this record says no
     environment reproduces them, and the proof is the forced faults plus
     the measured margins.
  3. **The active-guard test** (212.8 s of its 300 s under load, the
     closest of the six to its limit): split if it is several tests in one;
     otherwise its limit is set from 20 timed runs under load, at least
     1.5 × the slowest.
  - Then `/ponytail-review`, a fresh-context `/code-review` on the branch,
    the full unit suite and the regression run.
- **No environment reproduced them (planning session, 2026-12-09).** Both
  tries ran the full unit suite 3 times; none of the six failed in any run,
  and every run passed 1,178 of 1,180 with its platform's usual 2 skips.
  The proof is therefore the forced faults plus the measured margins.
  - **Windows, 6 of 12 logical CPUs busy** (HEAD `7fda6af`, 2026-12-08):

    | Run | Duration | Fail | Machine CPU (median / min / max) |
    |---|---|---|---|
    | 1 | 22m 49s | 0 | 100 % / 57.2 % / 100 % |
    | 2 | 22m 28s | 0 | 100 % / 58.1 % / 100 % |
    | 3 | 22m 30s | 0 | 100 % / 55.2 % / 100 % |

  - **The WSL clone pinned to 2 cores, 1 of 2 busy** (`taskset -c 0-1`,
    HEAD `17599f9`, 2026-12-09):

    | Run | Duration | Fail | CPU on the 2 cores (median / min / max) |
    |---|---|---|---|
    | 1 | 58m 49s | 0 | 67.3 % / 49.9 % / 99.9 % |
    | 2 | 59m 01s | 0 | 66.3 % / 50.0 % / 99.9 % |
    | 3 | 59m 33s | 0 | 66.4 % / 49.9 % / 100 % |

  - **The six, slowest of 3 runs, Windows / WSL:** active-guard 212.8 s /
    48.1 s (limit 300 s); cap-arrivals 168.8 s / 33.1 s; routes 111.3 s /
    37.7 s; performance-bands 207.8 s / 91.6 s, its ~3 s LCP case 3.12 s /
    3.06 s (band edge 4 s); the /busy settle test 27.0 s / 10.5 s; the
    closed-port test 8.8 s / 0.28 s.
  - **These browser tests run 2–4× slower on Windows than on 2 Linux
    cores,** though the whole suite is slower on Linux (59 min against
    22.5). An inference, not a measurement: it points at Windows' browser
    and process start-up, not the CPU count.
  - Evidence: `benchmarks/2026-12-09-tfp-318/before/` and `wsl-before/`.
- **The limits' 20 runs (2026-12-10).** The full unit suite 20 times under
  the load above (01:05–08:49, CPU median 100 % in every run), with
  active-guard split in two (each half at 600 s for the measurement) and
  the route-view `goto` timed (measurement only, never committed). The 20
  runs of active-guard's file alone (2026-12-09) were stopped after 6: they
  measured the wrong condition, and are kept as evidence labelled
  "isolated, not used for limits".
  - **active-guard, ruled (2026-12-10):** half A (TFP-220) 95.6–155.5 s,
    limit 240 s; half B (TFP-297) 79.4–98.8 s, limit 150 s. Each at least
    1.5 × its slowest.
  - **routes (D64): load isn't its cause.** 320 timed `goto`s, median
    79 ms, slowest 751 ms (next 249 ms), against the template's 8 s. The
    limit stays 8 s and the template unchanged; D64 stays open, its cause
    unknown.
  - **performance-bands (D23's first) failed twice:** run 12, the clean
    site's heading painted at 3.56 s with no delay at all; run 15, the
    2.6 s image's LCP Failed (its reason not recorded by the test). No
    fixture timing holds a band under this load. **Ruled (2026-12-10):**
    the band logic is tested with fixed numbers, with no browser; the
    real-browser test checks that LCP is measured, from the right element,
    and labelled a lab measurement, not which band it falls in. Run 15
    explained: an LCP over 4 s fails with no finding by design; the reason
    was in the result's message, which the old test didn't record. Not a
    reporting bug.
  - **Found under load, not fixed here (for TFP-319):**
    `src/lib/sandbox/network.test.ts` (run 2: the file itself failed after
    its plain-HTTP test, with only `'test failed'`; 7 of the suite's tests
    didn't run) and `src/lib/sandbox/sandbox-network.test.ts:326` (TFP-230,
    run 12: Failed instead of Not run as starved; the sandboxed test's
    `#state` stayed "loading" past 5 s).
  - Evidence: `benchmarks/2026-12-09-tfp-318/limits-full/` and `limits/`.
- **The final full unit run, quiet (2026-12-10, HEAD `18697a0`):** 1,184
  tests, 1,181 passed, 2 skipped (the usual two), **1 failed: cap-arrivals
  (D51)**, run 1 of its 3: "Ends: passes while its images wait" and
  "Times out: while its images wait" Failed with `TypeError: fetch failed`
  (761 ms and 887 ms in). The failing `fetch` is the product's request-cap
  fixture asking the run's slot server for a slot
  (`src/lib/run/request-cap-fixture.ts`, `slot()`). The regression run:
  141 of 141 passed; the template check 172 of 172 identical. Evidence:
  `benchmarks/2026-12-09-tfp-318/suites/`.
  - **Correction, `ea1b3dd`:** it removed the test's own worker `fetch`
    (each test now writes its worker index to a file), not D51's cause.
    Its commit message says the worker fetch was the cause; that is wrong,
    and the commit stays as it is (history isn't rewritten).
  - **Ruled (planning session, 2026-12-10):** cap-arrivals moves to
    TFP-319, with `network.test.ts` and `sandbox-network.test.ts:326`.

### TFP-319 — Fix the Gate B review's findings

- **Status:** **Verified** (planning session, 2026-12-20), with Gate B's
  final suites on `a922fe8` (see Gate B's result). One stale test after
  part 4's `dafec50` (`sandbox-pass.test.ts:45`, finding 17) was red in the
  first final unit run and fixed in `a922fe8` (PR #142, its expected titles
  only).
- **Phase:** 45 (before Gate B, owner, 2026-12-09) · **Priority:** P0
  (blocks Gate B) · **Labels:** `security`, `sandbox`, `test`
- **Problem it solves:** Gate B's independent review
  (`phase-45-gate-b-review-scope.md`; evidence
  `benchmarks/2026-12-09-gate-b-review/`, in the docs worktree) found 63
  problems, by the reviews' own ratings 16 High, 25 Medium and 22 Low. The
  planning session checked the 16 High against `398c9bf`
  (2026-12-09). Each is real as a mechanism, but only one stays High.
  Emil ruled the same day: the full list is fixed before Gate B.
- **The planning session's check of the 16 High:**
  - **Still High: 10.** `mergeLocalSuite` pastes the local model's code
    in without the one-function-body check gap bodies get
    (`notOneFunctionBody`), and `splitSuite` trusts each part by its hash
    alone, whatever its position or count. So the model's code can close
    its block and lay out recorded template parts outside the `test.skip`
    that keeps interactive tests off. No model-written code reaches the
    host, but a data-changing template test could run without the tester's
    opt-in. Not yet shown to be buildable: red first.
  - **Real, Medium:** 4 (the refusal log can be flooded past its reader's
    limit: the CONNECT pattern accepts control characters), 5 (link
    removal skipped on runs with no secrets; no route for a link today,
    since the sandbox's files are copied fresh and `..` is refused), 6 (a
    zip bomb in a trace: the scan unpacks whole entries into memory), 7
    (AC4's progress test: the title is on screen from the planned list
    before any progress line), 8 (`sandboxConfig` doesn't set
    `acceptDownloads: false`; the hardening test reads only the host's
    config), 9 (AC1's run tests accept Passed or Not run, so they never
    show the sandbox ran), 11 (a stale re-check drops model-written
    results; plausible, red first), 14 (the proxy connects to
    `addresses[0]` only).
  - **Already accepted, not new: 1, 2, 3.** TFP-230's as-built item 5:
    "the sandbox protects the host, not whether the results are honest".
    A forged report, an exit code that reads as "sandbox unavailable", and
    forged progress lines change only model-written tests' results. The
    scope's known-items list should have named this. Registered as wanted
    hardening (D76).
  - **Low: 12, 13.** 13 joins TFP-316's untested-engine item.
  - **By design: 15** (`localhost` and `127.0.0.1` are different sites;
    the docs say so) and **16** (the flag check runs once per generation,
    as TFP-313 decided). 16 is dropped.
  - **Finding 30 is AC1's text, not the code:** promoted entries run in
    the sandbox since the owner's ruling of 2026-11-21 ("Review before
    building", item 4). AC1 is amended to match.
  - **X1** is not a finding: the review copies left out `benchmarks/`.
  - **Spot-checked from the Medium list: 17 and 18, both real.**
- **Scope (Emil, 2026-12-09, the full list):**
  1. **High 10.**
  2. **The real Mediums among the Highs:** 4, 5, 6, 7, 8, 9, 11, 14.
  3. **The Mediums that touch an acceptance criterion or its evidence:**
     17, 18, 19, 20, 21, 22, 23, 24, 25, 29, 31, 36, 37 (22 added by the
     planning session: the same progress reader as 17, missed from the
     list Emil was shown).
  4. **Docs:** AC1's text (finding 30); 15 said in `SECURITY.md` and the
     test plan's network cases.
  5. **Found by TFP-318 (added by the planning session, 2026-12-10):**
     - **cap-arrivals (D51 / TFP-304), on a quiet machine:** `TypeError:
       fetch failed` at 761 ms and 887 ms, for the two tests whose pages
       queue many images (full unit run on `18697a0`). The failing call is
       the product's own slot request (`request-cap-fixture.ts`, the
       `fetch` in `slot()`), which every capped page load makes, not the
       test's worker report that `ea1b3dd` removed. So a real capped run can
       fail the same way. First step: the slot request's error names its
       cause (`error.cause`, its code), so the next failure says what
       dropped the connection. A lead, not measured: hundreds of slot
       requests opened at once against the slot server's listen backlog,
       which Windows answers with a reset rather than a retry. Red first,
       by forcing the cause once it's named.
     - **`network.test.ts` (TFP-318's run 2 under load):** the file's
       process ended after the plain-HTTP test with only `'test failed'`.
       The next test, the refusal log's cap, never reported. A process that
       ends with no error suggests an unhandled `error` event in the proxy
       or a test server; the proxy would crash the same way in a real run.
       First step: find what ended it.
     - **`sandbox-network.test.ts:326` (run 12 under load):** a test the
       request cap slowed came back Failed (its own 5 s `toHaveText`
       timeout) instead of Not run as starved.
  - **Not in this ticket:** 1–3 (D76); the other Mediums (26–28, 32–35,
    38–41) and every Low, 12 and 13 included (D77); 16 and X1 (dropped).
- **What "fixed" means (fixed before building):**
  1. **Proved before fixed.** Each finding in scope is first shown real:
     a red test that fails for the stated reason on today's code, or,
     where a test can't reach it (a platform this machine isn't), a code
     citation the planning session accepts. A finding that can't be shown
     real is reported as such, not fixed.
  2. **Red first, green after,** each quoted in its commit (QUALITY_GATES
     §1). One commit per finding, or per group of findings with one cause.
  3. **For the tests that prove too little (7, 9, 25, 36, 37):** each test
     must be able to fail for the property it names. Where it needs Docker
     or the Toolshop, it either requires them where they're meant to exist
     (nightly fails on a Docker skip) or says plainly where it runs.
  4. **No loosening:** no retries, skips, flaky markers or weakened
     assertions.
- **Order (Emil, 2026-12-11): four parts, each its own pull request,**
  so the ticket can pause between parts with nothing half done:
  1. High 10.
  2. Zone 4, what leaves: 5, 6, 17, 18, 19, 20, 21, 22, 29.
  3. Zone 3, the network: 4, 14, 36, cap-arrivals, `network.test.ts`'s
     crash, `sandbox-network.test.ts:326`.
  4. 8, 11, 23, 24, 31, and the Not-run report's titles keeping their ids
     (part 2's code review, item 8); then the test-only fixes 7, 9, 25, 37,
     and `sandbox-network.test.ts:326`'s wait moved away from the starved
     edge (part 3).
  - Docs (finding 30's AC1 text is done; 15) go with the part they belong
    to.
- **Who does the work:** Opus itself for parts 1–3 and the first half of
  part 4 (security work). The test-only fixes 7, 9, 25 and 37 are the first
  trial of Claude Code's subagent flow: `implementer` on Sonnet, with the
  Opus critique note in the report. Gate evidence stays raw: suites run as
  their own process with full logs in files, never through `test-runner`.
- **Each part (QUALITY_GATES §4, two reviews):** `/ponytail:ponytail-review`
  and a fresh-context `/code-review` on that part's diff only; their High
  and Medium findings fixed red first; the part merged once its checks pass.
  Stop for the planning session's verification after each part.
- **After part 4, once, on final `main`:** the full unit suite, the full
  regression run and `check:template-unchanged`.
- **Part 1 Verified (planning session, 2026-12-11), PR #130 merged
  2026-12-11 (`main` at `9c702ec`).** Finding 10 is fixed in two layers:
  the local model's code is checked exactly as it is placed, as one
  function body; and only `test` calls with plain arguments and plain
  declarations may run as the file loads (`.only` refused). Found on the
  way and fixed in this part: OpenAI's suite ran its describes' own code
  at load with its gate closed, so a suite that runs whole in the sandbox
  is no longer loaded when its gate is closed, every test Not run with
  the gate's reason; `forbidOnly` in both Playwright configs; a load that
  runs no test is Not run with Playwright's reason, redacted. Proved, not
  assumed: Playwright runs no `beforeAll` in a block whose tests are all
  skipped (1 and 3 workers, with a control). Kept as it is, with reasons:
  the split's per-part trust, since every data-changing template test
  carries its own skip in its body (checked by the planning session).
  Registered: D78 (the title parser's blind spots).
- **Part 2 Verified (planning session, 2026-12-11), PR #131 merged
  2026-12-11 (`main` at `47143b2`).** Findings 5, 6, 17, 18, 19, 20, 21,
  22 and 29, each shown real and fixed red first. From its reviews:
  - the Not-run report's selection now matches titles with their ids;
  - binary evidence (images, video, fonts, PDF) is scanned only for
    secrets of 8 bytes or more, since shorter stored values match by
    chance and deleted honest traces; text and unknown types are scanned
    for every secret (`SECURITY.md`, RUN-119);
  - the output reader resolves its folder before comparing where it
    opened a file, guarded by a test through a linked folder.
  Added to part 4 (planning session): the Not-run report's titles keep
  their ids, as a real run's do (code review item 8). Registered: D79
  (the sandbox's output folder has no size limit while the container
  runs); the link-removal wording and the macOS reader note (D77).
- **Part 3 Verified (planning session, 2026-12-11), PR #133 merged
  2026-12-11 (`main` at `f6a6045`).** Fixed red first: 14 (the proxy
  tries each checked address) and 4 (the way in was plain HTTP, where
  `new URL()` decodes `%22`; the proxy now answers 400 to any host that
  isn't a host name or an IP address, by the reader's own rule, now one
  rule in one place with a drift test). Test-only: 36 (a sandboxed DNS
  lookup must fail) and the slot request's error, which now names its
  cause first. Not reproduced, so not fixed:
  - **D51 (cap-arrivals):** the next failure will name its code.
  - **`network.test.ts`'s crash:** only a `process.exit()` in the file or
    a kill from outside ends a test process with just `'test failed'`,
    and nothing the file loads calls `process.exit()`. So something else
    in the full suite most likely ended it. Lead for part 4: whatever in
    the suite kills processes by id, name or tree.
  - **`sandbox-network.test.ts:326`:** about 124 ms of slack between its
    5,024 ms wait and the 4,900 ms that counts as starved. Part 4 moves
    the fixture away from that edge (the planning session's ruling).
  Left as rated: the code review's four nits (DNS also accepting
  `EAI_AGAIN`; the connection log not naming each attempt's address;
  badly formed hosts leaving no line; addresses tried in DNS order).
- **Part 4 built (2026-12-11), PR #135 merged 2026-12-11 (`main` at
  `66b68a1`).** Fixed red first: 8 (downloads
  off in the sandbox's config), 23 (Docker's client-config proxies given
  empty in the container), 24 (an engine that says it can't enforce the
  memory, swap or process limit is refused, under its own reason, "sandbox
  refused: this Docker engine can't enforce the sandbox's limits"; so are
  limits `docker info` can't report, which amends TFP-317's 2-CPU fallback:
  dated line there), 31 (an unrecorded suite's own tests, Not run for want
  of Docker, say why and what to do), and the Not-run report's titles keep
  their ids. Test-only: `sandbox-network.test.ts:326` now asserts once the
  cap is queued (red with the images asked for 1.5 s late; 5 of 5 beside 6
  busy threads).
  - **11, the owner's ruling on the code review (Emil, 2026-12-11):** a
    gap test's sandbox result survives a stale re-check only while the gap
    test is still in the suite; one the re-check retires (TFP-194) loses
    it, so the report matches the suite saved. Rejected: keeping it with a
    note, keeping it in the suite, leaving the mismatch.
  - **The subagent trial (7, 9, 25, 37):** `implementer` on Sonnet from
    written briefs, each critiqued on Opus. 25: nightly sets
    `MRONION_REQUIRE_DOCKER=1`, so a Docker skip fails the night. 9: AC1's
    route tests need Docker and assert the sandbox ran. 37: the Toolshop
    test says it runs on a developer's machine only. 7: the finding was
    half right: with Docker stopped the old test failed; with every
    progress line dropped it passed, and the new one fails. The critique
    corrected one wording (a root Linux host also gets `pwuser`) and ran
    7's dropped-lines case itself.
  - **AC5 without Docker (the planning session):** a test with Docker at a
    dead port proves a gap test, a candidate and a promoted entry are Not
    run and never run on the host (red with both routing guards bypassed).
  - **`network.test.ts`'s crash, the lead:** the search for process kills
    found one unguarded tree kill, `src/cli/servers.ts`'s `killTree`
    (`taskkill /T /F` after the child has exited, no liveness check), which
    could reach another process only through PID reuse; nothing kills by
    image name. Not fixed: reported for a ruling.
  - **Left as rated:** the code review's pre-existing item (the unavailable
    path's Not-run report written unredacted; jobs.ts redacts the merged
    report by value before it's stored, so nothing leaves unredacted), and
    two nits: the unrecorded-suite note also shows when a model-written
    top-level statement escaped its block; the stand-in engine test skips
    without a running engine, though it needs only the Docker CLI.

### TFP-320 — December's security upgrades, before Gate B's final suites

- **Status:** **Verified** (planning session, 2026-12-20). PR #137, merged
  2026-12-20 (`5440e35`), with Gate B's final suites after it.
- **Phase:** 45 (placed before Gate B's final suites, owner, 2026-12-20, so
  one full run covers both) · **Priority:** P0 · **Labels:** `security`,
  `dependencies`
- **Problem it solves:** the monthly dependency check of 2026-12-07 (its
  report pasted to the planning session on 2026-12-20; the GitHub issue
  failed with 403, the task still on the old repo name, since corrected)
  found two security releases for code that ships in the image, and
  Dependabot's eight dev-only alerts (D80).
  - **Next.js:** the December security release (2026-12-15) fixes five high
    and three medium vulnerabilities (corrected 2026-12-20 from the Next.js
    blog and release page; the planning session had first taken "six high,
    two medium" from a secondary source) and is published only as 16.5.2 and
    15.5.31 ([release](https://nextjs.org/blog/december-2026-security-release)).
    The repo pins `next` and `eslint-config-next` at 16.4.6; no 16.4 patch
    exists.
  - **Node in the image:** `Dockerfile` pins
    `node:24.14.1-bookworm-slim` by digest. Node's security releases since
    include 24.22.3 (2026-11-11) and 24.24.0 (2026-12-09, high)
    ([release](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases)).
    CI follows `.nvmrc` (24) and isn't affected.
- **Scope:**
  1. `next` and `eslint-config-next` to 16.5.2 (exact pins, as today).
  2. The image's `NODE_IMAGE` to the newest 24.x at least 24.24.0, pinned
     by digest, checked with `scripts/image/verify-image.mjs`.
  3. Dev-only (D80): `cross-spawn` to 7.1.1 or later (lockfile); `allure`
     to 3.33.0 and `overrides.dompurify` removed (or raised to 3.5.0 or
     later if Allure still pins lower); `fast-xml-parser` 5.12.1 or later;
     `typescript-eslint` to 8.74 (moves minimatch off 10.x on that path);
     `tldts` and its `tldts-core` override to 7.5.5 together (the newest
     at least two weeks old, TFP-297's rule).
  - **Not in this ticket:** Playwright 1.65 (not a security fix; the sandbox
    image is pinned by digest to 1.62.1, so it needs its own image, pin and
    template check: D82); the glob and minimatch advisories that need glob
    15, which waits on an Allure release (stay on the watch list).
- **Acceptance:**
  - `npm ls next` 16.5.2; `npm ls cross-spawn` 7.1.1 or later; `npm ls
    dompurify` 3.5.0 or later; `npm audit --omit=dev` 0; `npm audit`
    lists only what waits on Allure, each named.
  - The image builds and `verify-image.mjs` passes with the new Node.
  - The Next.js 16.5 release notes read for breaking changes that touch
    Mr Onion (routes, proxy, config), each named in the PR or "none".
  - `dependency-upkeep-2026-11-08.md`'s watch list updated (W2, W3, W5,
    W8 and the new items), and each package.json comment that names a
    version kept true.
  - Both reviews on the diff; then Gate B's final suites (the full unit
    suite, the regression run, `check:template-unchanged`) run once, on
    `main` after this ticket, as TFP-319's and this ticket's evidence.

### TFP-321 — The sandbox image's Node, before Gate B's final suites

- **Status:** **Verified** (planning session, 2026-12-20). PR #139, merged
  2026-12-20 (`def283d`), with Gate B's final suites after it.
- **Phase:** 45 (placed before Gate B's final suites, owner, 2026-12-20)
  · **Priority:** P0 · **Labels:** `security`, `sandbox`, `dependencies`
- **Problem it solves (D83):** the sandbox image takes its Node from its
  Playwright base image: v24.18.1, older than Node's security releases
  24.22.3 (2026-11-11) and 24.24.0 (2026-12-09). The model-written tests
  run on it, and so does the sandbox's proxy, which parses every request a
  hostile test sends. TFP-320 moved only the main image's Node.
- **Scope:** a digest-pinned Node (the same `node:24.24.0-bookworm-slim` or
  newer 24.x that TFP-320 pinned, or the slim image's Ubuntu equivalent if
  the base needs it) copied into `sandbox/Dockerfile` as the main
  `Dockerfile` does (`FROM ${NODE_IMAGE} AS node`, then `COPY --from=node`),
  passed from `image.ts`'s constants like the other build arguments.
  - **Not in this ticket:** Playwright 1.65 (D82). The base image and the
    Playwright pin stay as they are.
- **Acceptance:**
  - `node --version` in the built sandbox image is the pinned version, and
    `npx playwright --version` still 1.62.1; checked in the build, so a
    wrong Node fails it.
  - `image.ts`'s tag hashes the new pin, so a changed Node builds a new
    image (an existing `mr-onion-sandbox:` image is never reused), shown
    by the tag changing.
  - `sandbox.test.ts`'s pin check covers the Node pin as it covers the
    Playwright one: red first with the two disagreeing.
  - The Docker tests (`sandbox.test.ts`, `sandbox-network.test.ts`,
    `connect-retry.test.ts`, `connections.test.ts`) pass on the new image.
  - Both reviews on the diff. Then Gate B's final suites run once, after
    this ticket.

## Recommended Execution Order

1. TFP-228.
2. TFP-229.
3. TFP-230.
4. TFP-312 (found after TFP-230 was verified).
5. TFP-313 (D67, added 2026-12-03).
6. TFP-231.
7. TFP-314 (Gate B's per-generation rule failed, 2026-12-04; Step 1: outcome 4, no build).
8. TFP-315 (why tests are slower in the sandbox, and why some stall; verified 2026-12-05: the stall stays open).
9. TFP-316 (find the hop that drops the sandbox's requests, and fix it; Verified 2026-12-08: round 2's backoff cleared the stall on Docker Desktop).
10. TFP-317 (Gate B's speed decision: a real generation measured, the checks judged against it; Verified 2026-12-08: the CPU fix built and the per-check baseline recorded, 4.86 s at 4 CPUs).
11. TFP-318 (the tests that fail only when the machine is busy; before Gate B).
12. TFP-319 (the Gate B review's findings, the full list, Emil 2026-12-09; after TFP-318).
13. TFP-320 (December's security upgrades: Next.js 16.5.2, the image's Node, D80; before the final suites, Emil 2026-12-20).
14. TFP-321 (D83: the sandbox image's Node; before the final suites, Emil 2026-12-20).

## Suggested Milestone Gates

Each gate's evidence includes a full local regression run
(`npm run test:regression`), with its counts and every failure named
(owner, 2026-11-28). No pull request check runs that suite: its workflow
runs only on manual dispatch.

### Gate A — Contained
- TFP-228 and TFP-229 landed and independently verified.
- Acceptance Criteria 2 and 3 are shown.

**Ruling (owner, 2026-11-29): passed, once PR #80 merged with every check
green** (merged 2026-11-29). The evidence:

| Evidence | Result |
|---|---|
| Full local regression run (`a363612`) | 140 of 140 passed, 11.2 min |
| The four sandbox test files on Docker Desktop, the with-bugs Toolshop up | 39 tests, 38 passed, 0 failed, 1 skipped (the symbolic-link case this machine can't run). The Toolshop listed 9 products on the host and 9 in the sandbox |
| The nightly's unit run on a native Linux engine (`ubuntu-26.04`) | On `a363612`: 1 failed, every local target refused (TFP-229's relay address check); on `16cda32`, the fix (PR #80): 989 tests, 946 passed, 0 failed, 43 skipped |
| `check:template-unchanged` | 172 of 172 identical |
| D28's last two zones (fresh-context review) | Nothing breaks Acceptance Criteria 2 or 4 today. Three conditions become TFP-230's acceptance criteria. Two host-path findings become TFP-309 |

### Gate B — In use and measured
- TFP-230, TFP-312, TFP-313, TFP-231, TFP-314 and TFP-315 landed and independently verified, and the sandbox-only stalls cleared as TFP-315 sets out (fixed with 100 clean sandbox runs after, the Toolshop's, or not seen in 100 sandbox runs at the product's CPU setting with the host side in the same loop and Decision 7's pairs passing).
- The 60 s rule is applied and recorded (per run 60 s; per generation, as amended later on 2026-12-08: the CPU fix built and its per-check overhead measured and recorded as the regression baseline; TFP-317).
- The phase's independent review, as scoped in `phase-45-gate-b-review-scope.md` (planning session, 2026-12-09; approved by Emil the same day).
- TFP-318, TFP-319, TFP-320 and TFP-321 landed and independently verified.

**Result (2026-12-04, TFP-231):**
- **The 60 s rule** was applied and recorded. Per run it **passed** (median
  12.8 s more).
- **Per generation it failed** (85.9 s at 15 checks), so the design is to
  be revisited (Decision 6). The tests' own time inside the container is
  most of the overhead (6.84 s against 3.25 s per check), so keeping a
  container warm wouldn't be enough on its own. **Corrected 2026-12-04
  (planning session):** by its own figures, removing Docker's ~2.6 s per
  check alone would pass (~47 s); the tests' own time is still most of the
  overhead. See TFP-314.
- **Decision 7 passed**, and so did the template check (172 inputs, all
  identical).
- **Evidence:** `benchmarks/2026-12-04-tfp-231/outcome.md`.

**Result (2026-12-08, TFP-317): the speed rule is met**, as Decision 6 was
amended later on 2026-12-08:
- **Per run** it holds: a median of 7.63 s more with the CPU fix, against
  60 s.
- **Per generation:** the CPU fix is built, and its per-check overhead is
  measured and recorded as the regression baseline: 4.86 s at 4 CPUs on this
  machine (12 CPUs), in `benchmarks/sandbox-measure/baseline.json`. From now
  on, `measure.mts` fails a gate whose median is more than 10 % above it.
- **Decision 7 passed** on 5 pairs.
- **Evidence:** `benchmarks/2026-12-08-tfp-317-baseline/README.md`.
- **After Gate B, before the 0.6.0 tag:** D73's findings 1 and 2 (the
  deferred-work register).

**Result (2026-12-20, Gate B's final suites): everything verified except
the living-docs check, which comes next** (planning session, 2026-12-20).
TFP-318 was verified on 2026-12-10; TFP-319, TFP-320 and TFP-321 are
verified with these suites:

| Evidence | Result |
|---|---|
| Full unit suite (`a922fe8`) | 1,226 tests: 1,221 passed, 0 failed, 5 known skips (POSIX only; folder permissions on Windows; no symbolic links on this machine; a Linux-only race; the local Toolshop) |
| Full local regression run (`def283d`; a unit-test-only change since) | 142 of 142 passed |
| `check:template-unchanged v0.5.1 main` (`669d8ab` → `a922fe8`, the phase's start to its end) | 172 of 172 identical |

- The first final unit run (`def283d`) failed one stale test, fixed in
  `a922fe8` (TFP-319's status), and its template check compared `main`
  with itself; neither counts.
- **Evidence:** `benchmarks/2026-12-20-gate-b-final/README.md`.
- **The living-docs check (2026-12-20):** the scheduled run on `9765eb4`
  found 29 problems plus 2 it held for an advisory; the planning session
  ruled that all 31 are fixed in one docs PR, the two held ones included
  (TFP-319 fixed code never in a tagged release, so no advisory is due).
  Fixed and verified (planning session, 2026-12-20; PR #143).
  **Evidence:** `benchmarks/2026-12-20-gate-b-living-docs/report.md`.

**Gate B passed (planning session, 2026-12-20); Phase 45 complete.** It is
in 0.6.0, with TFP-322's fixes.

- **Evidence:** `benchmarks/2026-12-20-gate-b-final/` (the final suites),
  `benchmarks/2026-12-20-gate-b-living-docs/` (the living-docs check) and
  `benchmarks/2026-12-09-gate-b-review/` (the phase's independent review).
- **Open, not blocking:** D51's cause; D81; D85, the output cap bounding
  steady growth only (a burst can pass it by up to one check interval);
  engines other than Docker Desktop, which are untested.
- **Before the 0.6.0 tag, done:** D73's findings 1 and 2, and D79, fixed
  by TFP-322 (PR #144, with its follow-up PR #147: the verdict-save test,
  and a stop before the container exists, Gate B review finding 26) and
  Verified (planning session, 2026-12-20), with its suites on `b48524b`.
  Evidence: `benchmarks/2026-12-20-tfp-322/`.
