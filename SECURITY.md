# Security policy

*Last reviewed 2026-12-25 (Phase 49 Gate B's second living-docs check); before that 2026-12-23 (its first), 2026-12-20.*

## Reporting a vulnerability

**Please don't report security problems in public issues, discussions or
pull requests.**

Report them privately through GitHub: on this repository's **Security**
tab, choose **Report a vulnerability**. That opens a private advisory that
only the maintainer can see.

Please include what you found, how to reproduce it (the request, the
config, the Mr Onion commit), and what an attacker could do with it.

**What to expect.** Mr Onion is maintained by one person, so responses are
best effort: an acknowledgement within a week, then updates in the advisory
until it is fixed or declined with a reason. Once a fix lands, the advisory
is published with credit to the reporter, unless you'd rather not be named.

## Supported versions

Versions are numbered from `0.2.0` (see `docs/decisions/workflow-and-ci-backlog-2026-10-26.md`,
TFP-257), but only the current `main` branch is supported. Fixes are not
backported.

## Published advisories

| Advisory | Severity | Affected | Fixed in |
|---|---|---|---|
| [GHSA-8hh8-rgjx-f259](https://github.com/emil3663/mr-onion/security/advisories/GHSA-8hh8-rgjx-f259): a tested page's description could run code on the tester's machine | High | 0.2.0 to 0.7.0 | 0.7.1 |
| [GHSA-g6gp-hr78-pqqc](https://github.com/emil3663/mr-onion/security/advisories/GHSA-g6gp-hr78-pqqc): model-written test code could read local files and send them to another site | High | 0.2.0 to 0.5.0 (the model-written test part to 0.4.0) | 0.5.1 (the model-written test part in 0.5.0) |

## Security model

Mr Onion is a **local, single-user developer tool**. It is not designed to
be deployed, shared on a network or exposed to the internet.

- **It executes code by design.** `POST /api/run` runs the Playwright suite
  it is given. The template's tests, as the server generated and recorded
  them, run on the host as the user who started Mr Onion, with that user's
  file and network access, behind the request guard and the gates.
  Model-written code, and any code the server didn't record, runs only in
  Phase 45's Docker sandbox; without Docker it is Not run (below). This is
  the product working as intended under the local model (Phase 16,
  `docs/decisions/phase-16-local-first-decision-record.md`), not a bug to be
  patched. There is no login and no multi-user isolation.
- **So the server must only be reachable from the tester's own machine.**
  Mr Onion listens on `127.0.0.1` only, and its API refuses requests whose
  `Host` or `Origin` isn't Mr Onion's own local address and writes
  (`POST`, `PUT`, `PATCH`, `DELETE`) whose body isn't `application/json`,
  so a web page open in the same browser
  can't drive it. Don't override the address, and don't put it behind a
  tunnel, a reverse proxy or port forwarding: anyone who can reach the port
  can run code on the machine.
- **Its test targets are local too.** The optional Docker stacks (Plane,
  MinIO, the local Toolshop copies) are for testing only, and publish their
  ports on `127.0.0.1` only (MinIO 9000 and 9090, Plane's 80, the Toolshop's
  4200, 8091, 8000 and 3306). Don't change the bound address. Their committed
  credentials (`.env.development`, `docker-compose.yml`, and Testsmith's
  MariaDB root password `root`) are well-known development placeholders, not
  secrets; change them, in `.env` for Plane, before running either stack
  anywhere else.

### What Mr Onion does to limit harm

| Area | What it does | Where |
|---|---|---|
| Generated tests | Read-only by default: a request guard blocks non-GET traffic to the target unless a run turns on the interactive gate; attack-shaped tests run only when a run asks for them and the host is local, or covered by the site's typed ownership confirmation with its active tick; otherwise they're reported Not run. While they run, a covered-host guard stops every request to a host the confirmation doesn't cover (Phase 43, released in 0.5.0; what the guard can't see is in `TEST_PLAN.md`, known limitations 13 and 14) | `src/lib/run/`, `src/lib/ownership/`, `docs/decisions/phase-38-*`, `phase-43-*` |
| Model-written tests | Run only in Phase 45's Docker sandbox (TFP-230; in 0.6.0; in 0.5.0 and 0.5.1 they weren't run at all, TFP-292). Gap tests, candidates, promoted library entries and the local model's and OpenAI's tests leave the host for it, and the host refuses a unit that still holds a marked one; without Docker each is Not run with the reason. So does any code the server didn't generate, by the hashes it recorded when it did: a hand-edited suite or a kept site-suite edit, and an OpenAI suite sent without its generation record (an unrecorded top-level statement sends the whole suite, an unrecorded test itself). The code check stays as a first filter for gap-test and candidate bodies: imports, Node APIs, non-GET requests, routes and code built at run time are refused. A body must also be exactly one function body that parses with no errors, and the server records only its own code, from before any model text is merged in; the host refuses a unit holding any part not in that record, marked or not (TFP-312). The local model's and OpenAI's code is only type-checked, and the local model's must also stay inside the block whose `test.skip` keeps its tests off unless interactive tests are on (one function body as placed), holding nothing that runs as the file loads, outside its tests: only `test` calls with literal or function arguments (never `.only`), and literal or function declarations (TFP-319). A suite OpenAI wrote isn't loaded at all when its gate is closed for the run: every test is Not run with the gate's reason. Both Playwright configs refuse `.only`, so it fails a run loudly rather than leaving tests out (TFP-319). What the sandbox leaves is read only as regular files in its output folder, never through a link, at most 64 MiB a file and 1 GiB a pass, and while it runs the host stops it once its output folder passes 2 GiB or 100,000 files and folders, its tests then Not run with that reason (TFP-322); on Linux the reader also confirms where it opened each file, so a folder swapped for a link mid-read can't make it read a host file, while on macOS it relies on the container being gone (TFP-319). The sandbox is the boundary for this code. The sandbox: Microsoft's Playwright image pinned by digest, one container per run, the run's specs read-only and one output folder writable, nothing of Mr Onion's environment, non-root with no capabilities and a read-only root, and its own time limit. Its only way out is a proxy that lets through the run's own host:port pairs and refuses the rest, naming each: never Mr Onion's own server or the local model's, never a third party, and never a name that resolves to a private or loopback address. Local targets are reached through a relay on the host to the run's own local ports only. Without Docker, no model-written test runs; the rest of a run goes ahead | `src/lib/sandbox/`, `src/lib/gap-writer/`, `docs/decisions/phase-45-*` |
| The gap writer | Calls the Claude Code CLI with every tool and MCP server off, without this machine's CLAUDE.md, auto memory or hooks (`--safe-mode`), from an empty temporary folder, with the page's text marked as untrusted data | `src/lib/gap-writer/writers.ts` |
| Child processes | Every Playwright run gets only the environment Playwright needs, plus the proxy settings when set: no API keys, tokens or Mr Onion settings. A test can read a proxy setting, so a password in a proxy URL is within its reach; it's redacted from the report and the saved run, as a login password is, if it's at least 4 characters (TFP-309). Model-written tests in the Docker sandbox get no proxy setting at all, Docker's own client config's included: each is given empty (TFP-319) | `src/lib/run/child-env.ts` |
| Credentials | Login credentials come only from environment variables; they're redacted from every report, log and saved file, and a captured file that can't be redacted without corrupting it (an image, video, font, PDF or unknown type) is removed if it holds one, as is a zip that unpacks to more than 256 MiB (TFP-319). Images, video, fonts and PDF are scanned only for secrets of 8 bytes or more: shorter values match by chance in binary data and would delete honest evidence. Text and unknown types are scanned for every secret; a run's signed-in session file lives in a per-run folder outside the evidence and is deleted when the run's process ends | `src/lib/run/auth.ts`, `redact.ts`, `docs/decisions/phase-20-*` |
| Load on target sites | Hosts other than local ones are capped: at most 3 workers sharing 5 requests per second | `src/lib/run/host-limits.ts`, `request-cap.ts` |
| Deleting evidence | Only a saved run's own `evidence/` folder is ever deleted, by the folder's name: never a path a `run.json` names, never through a link or junction, and never a run whose record names another run. Evidence goes three ways: the clean-up, once the tester approves it in the app; `mr-onion run`, only when given `--clean-evidence`; and one looked-up site's evidence, cleared on purpose with a second click after its warning. That third way needs no approval and takes runs of any age, so it can remove the only evidence of a failure not shown fixed (the warning names each one); pinned runs stay. Reports and history always stay (Phase 49) | `src/lib/run/retention.ts`, `evidence-cleanup.ts` |
| Local data | Run history, site suites and candidates (target URLs and page structure; from Phase 43, ownership confirmations and their contact email) stay in the local data folder, never in the repo | `src/lib/storage/data-dir.ts` |
| Browser hardening of the UI | Content-Security-Policy without `unsafe-eval` in production, `frame-ancestors 'none'` | `next.config.ts` |

### Testing other people's sites

Mr Onion sends real traffic to the sites it tests. Only test sites you own
or have permission to test, or the public practice sites listed in
`docs/decisions/practice-site-targets-2026-10-19.md`. Standard runs are
designed not to be intrusive, but they are still automated traffic.

### Known gaps

- Model-written tests run in Phase 45's sandbox. So does any suite the server didn't generate and record (owner decision, 2026-11-29): a hand-edited suite, a kept site-suite edit, and a suite a client wrote and sent. Only the template's tests, as the server generated and recorded them, run on the host. A hand-edited suite against a LAN address is refused until D55 is decided, because the sandbox refuses private addresses. In CI, which has no Docker, such a suite is Not run.
- The sandbox protects the host, not whether a suite's results are honest. A sandboxed suite writes its own report and progress lines, so it can report its own tests as it likes.
- The sandbox's output folder is a folder on the host, capped by a watchdog rather than by the engine (TFP-322): it's walked every second while the container runs, so the cap bounds steady growth. A single fast write, or a file preallocated at a large size, can get far past 2 GiB or 100,000 files and folders between two walks, before the stop. Only an engine-side limit would stop that, and the sandbox has to work on every engine. In a measured run, a test writing 8 MiB every 100 ms got 16 MiB past a 64 MiB test cap.
- The sandbox is tested on Docker Desktop only. Other engines, a Linux engine included, are untested.
- Dependencies are watched, not fixed for you: Dependabot alerts are on, and
  the nightly fails on a high or critical advisory in the app's own
  dependencies (`npm audit --omit=dev`). Dev tooling isn't checked: Allure's
  and ESLint's chains carry advisories `npm audit fix` can't clear.

### For the maintainer

- The repository was renamed from `emil3663/testforge` to
  `emil3663/mr-onion` (Phase 48). GitHub redirects the old address only
  while no repository takes that name, so nothing is ever created again as
  `emil3663/testforge`, by this account or anyone else.
