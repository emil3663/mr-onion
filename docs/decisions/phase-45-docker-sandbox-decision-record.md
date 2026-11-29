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

Status: **Locked (Emil, 2026-10-20). In progress: TFP-228 done (2026-11-23, PR #68); TFP-229 done (2026-11-29, PRs #78 and #80); Gate A passed (owner, 2026-11-29); TFP-230 next.** Decisions, acceptance criteria and tickets approved.
- Reviewed before building (planning session, 2026-11-21): see the next
  section. Its proposals are confirmed (owner, 2026-11-21).
- **Moved up in the build order** (owner, 2026-11-21): next, ahead of D29.
  Why: review item 1.
- This is R5's first decision record (`post-phase-42-review-plan.md`).
- Its build order: after D19, before Phase 44's writer (TFP-226)
  (`deferred-work-register.md`). Amended 2026-11-21: next, before D29
  (review item 1).
- Tickets TFP-228 to TFP-231.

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
   tester's own suites stay on the host.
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

7. Results are the same.
- On the fixture, every model-written test gets the same result inside the
  sandbox as it got on the host, apart from tests that reach a host outside
  the allowed set. Those are now refused, and each is named.

## Acceptance Criteria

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
  check's input set holds at the time, 166 when this was written, not a
  fixed number. Model-written tests
  aren't template output.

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

### TFP-231 — Measure the sandbox (Gate B)

- **Phase:** 45 · **Priority:** P2 · **Labels:** `measurement`
- **Scope:** Decisions 6 and 7. Acceptance Criteria 6.
- **Deliverables:**
  - the overhead on local Toolshop;
  - the same-results comparison on the fixture;
  - an `outcome.md`;
  - the 60 s rule applied.
- **Dependencies:** TFP-230.
- **Stop at Gate B.**

## Recommended Execution Order

1. TFP-228.
2. TFP-229.
3. TFP-230.
4. TFP-231.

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
- TFP-230 and TFP-231 landed and independently verified.
- The 60 s rule is applied and recorded.
