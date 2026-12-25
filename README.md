# Mr Onion

**Mr Onion is a test automation assistant that works alongside testers, not instead of them.**  
Point it at a site. It crawls it, inspects one page of each kind, writes a real Playwright TypeScript suite from what it found, runs it, and reports what was tested, how, and what wasn't tested and why. The generator is deterministic and needs no AI or API key; a local model or Claude Code can optionally write tests for the gaps. You review the code, run it, and keep it: it's plain Playwright.

*README last reviewed 2026-12-25 (Phase 49 Gate B's second living-docs check); before that 2026-12-23 (its first) and 2026-12-20 (Phase 45 Gate B's); Features, tech stack and scripts corrected 2026-11-21 (claim audit). Also: [what it does today](docs/APPLICATION_OVERVIEW.md) · [all docs](docs/README.md) · [changelog](CHANGELOG.md) · [security](SECURITY.md) · [contributing](CONTRIBUTING.md).*

---

## Security model

Mr Onion is a local-only developer tool and is not designed to be deployed.
`/api/run` runs the Playwright suite it is given — this is intended
behaviour under the local-only model, not a vulnerability to be patched.
There is no login and no multi-user isolation. The template's tests, as the
server generated and recorded them, run on the host with the privileges of
the user running Mr Onion, behind the request guard and the gates.
Model-written code, and any code the server didn't record (a hand-edited
suite, a kept site-suite edit, a suite a client wrote and sent), runs only
in Phase 45's Docker sandbox; without Docker it is Not run, with the
reason. A sandboxed run is stopped, its tests Not run, once its output
folder passes 2 GiB or 100,000 files and folders (TFP-322; checked every second, so a fast
write gets past it before the stop: `SECURITY.md`, Known gaps). The sandbox is tested on Docker Desktop
only: other engines are untested.

So Mr Onion listens on `127.0.0.1` only, and its API refuses any request
whose `Host` isn't local, whose `Origin` isn't Mr Onion's own, or whose
write isn't JSON (TFP-261). **Don't override the address and don't expose
it through a tunnel** (ngrok, Cloudflare Tunnel, port forwarding, a reverse
proxy): anyone who can reach the port can run code on the machine. Full
model and how to report a problem: [`SECURITY.md`](SECURITY.md).

---

## Run persistence and retention

A finished run is written to `runs/<runId>/` on disk (gitignored, no
database dependency): `run.json` (the config that produced it plus the
full result/report), `suite.spec.ts` (the exact code that was executed),
and `evidence/` (trace/video/screenshot files, moved out of Playwright's
shared, reusable output directory so a later run can't overwrite them).
This survives a server restart: a finished run's report and evidence are
read back from `runs/<runId>/` regardless of process lifetime. The server
also keeps the 20 most recently saved runs in memory (TFP-323), and serves
those from there.

Runs have a tiered retention state:

- **Full** (default): everything is kept — `run.json`, `suite.spec.ts`,
  and `evidence/`.
- **Archived**: `evidence/` was cleared; `run.json` and `suite.spec.ts` are
  kept in full, so history, comparisons and baselines keep working. Nothing
  about a run's pass/fail record or config is ever deleted, only the heavy
  replay evidence. A cleared file's link in the report says "Evidence
  cleared".
- **Pinned**: set through `PATCH /api/runs` (`{ runId, pinned }`). A pinned
  run keeps its evidence whatever any other rule says.

**Which runs keep their evidence** (Phase 49, D29; `src/lib/run/retention.ts`).
A run keeps its evidence for 30 days from its `finishedAt`. After that it
keeps it only if it is pinned, or it holds the **newest evidence of a
failure not shown fixed**:

- one failure is the same suite, browser and full title. The same suite is
  the same site, areas (in any order) and run type, and also the same audit
  mode, interactive switch and login, so two sites never share a failure;
- a failure is shown fixed only when every result of that test in the newest
  run of its suite passed. Absent, skipped, Not run, Blocked, Flaky or
  failing there is not fixed (TFP-198, GitHub issue #2). Two newest runs
  with the same `finishedAt` are read together: it must pass in both;
- the newest evidence is the newest run in which the test failed and whose
  `evidence/` has a video, trace or screenshot of that test on disk
  (`error-context.md` alone doesn't count). A run whose record lists files
  that aren't there never counts.

A run is also kept, and never cleared, when its `run.json` is missing,
corrupt or shaped wrong, or names another run, its folder or `evidence/` is a link or junction, its
`finishedAt` is unreadable or in the future, or a file it lists is still
outside `evidence/`, or its `evidence/` can't be read. A run whose
`evidence/` is a link still counts as its suite's newest run. If any run's
folder or `run.json` can't be read for another reason (only a missing file
counts as missing), nothing is cleared that time, and the result says how
many. Runs are read one at a time, and every 10 ms the server is free to
answer other requests (TFP-330). Only the run's own `evidence/` folder is ever deleted,
by the folder's name, and the run is marked archived only once the folder
is gone from the disk; a file held open leaves it "full" for the next
clean-up, and the files that did go say they were cleared.

**The clean-up removes nothing until the tester approves it** (TFP-326), on Site
lookup's "Clean up old evidence, all sites" card, at the bottom after a
search; while the first approval waits, a line under the search box says
so with "Review" (TFP-327). The approval is a file in the runs folder,
`evidence-cleanup.json`, so it applies to that folder only. Missing or
shaped wrong, it counts as not given. A file that is there but can't be
read is an error: nothing is removed, and the card and "Turn off" answer
500.

- `GET /api/evidence-cleanup`: the card's preview, counts and sizes only,
  with a fingerprint of what would go. Counts remember each saved report
  while it is unchanged on the disk, so a repeated one takes under a second
  with thousands of runs; the approval, a site's clear and the daily
  clean-up always read every report again (TFP-330). With
  `?counts=waiting` it is the line under the search box's, which counts
  only while the first approval waits; without it, the card's, which counts
  unless the clean-up is on. Neither counts after "Not now". A reply that
  didn't count has `counted: false` and the state alone (TFP-329).
- `POST /api/evidence-cleanup` with `{ action: "approve", fingerprint }`
  turns the clean-up on, then clears what that preview showed. If the set
  has changed since, nothing is removed and the reply (409) has the new
  counts; if the approval can't be written, or "Turn off" came first
  (409 "turned off"), nothing is removed either. Once it has cleared, it
  answers 200 with what went, and says so if that couldn't be recorded;
  the 200 is sent once the clean-up has ended, and the card's new counts
  follow in the same body (TFP-329). `{ action: "turn-off" }` turns it off, kept in the file;
  `{ action: "not-now" }` hides the card until the server restarts.
- Once on, it runs after a run started from the app is saved, at most once
  a day. One at a time, and never while a run is going or being saved: a run that starts
  during one, or "Turn off", stops it before its next run, and the result
  says it stopped early. Stopped for a run, it stays due and carries on
  after the next saved run. A failure of its own never fails the run. `mr-onion run` never cleans up on the app's
  approval, even on the same folder; it cleans only with its own
  `--clean-evidence` (below).
- `GET /api/evidence-cleanup/site?baseUrl=` is one site's warning: what
  clearing it would remove, of any age, and the failures not shown fixed
  it would lose, by name. A run whose finish time is unreadable or in the
  future is cleared with its site, and its failures are named. The warning
  also counts saved runs that couldn't be read, since a missing newest run
  can make an open failure look fixed. `POST /api/evidence-cleanup/site` with
  `{ baseUrl, runIds }` clears the runs that warning showed, on the
  screen's second click. It needs no approval, and it can remove the only
  evidence of a failure not shown fixed. A pin, a
  link, a record naming another run, unreadable evidence or evidence
  outside its folder still keeps a run. An id that isn't one of that
  site's saved runs refuses the whole request. A run that starts during
  the clear stops it there. Its 200 is sent once the delete has ended, and
  the site's and the card's new numbers follow in the same body (TFP-329).

`PATCH /api/runs` with `archive: true` and `POST /api/runs` with
`action: "sweep"` were removed in TFP-325: the first deleted a run's
evidence at once, with no approval, and nothing called either.

Run storage assumes **one Mr Onion process at a time** on a `runs/`
directory. Within one server, changes to a run's record take turns (a pin
asked for while that run is being cleared waits for the clear); nothing
locks a record across processes, so two could lose one another's pin or
verdict. A record is only ever written to the folder it
was read from, and only when its `runId` is that folder's name. Each `run.json` is written to a temporary file
and renamed into place, so an interrupted write leaves the previous record,
never a truncated one.

`lastAccessedAt` is `null` on a freshly persisted run and is set the first
time that run's report is read back through the API — an informational
"has this even been looked at" signal, not itself a reason to delete
anything.

### Site suites (Phase 42)

Each site's template-written suite is saved with the structural
fingerprint of every page type it covers, and later runs reuse it: an
unchanged page type keeps its saved tests, a changed one gets new ones, a
removed page's tests are retired, and a test you edit by hand is kept and
flagged when its page changes. The report says what was reused,
regenerated and retired. Site suites hold one site's selectors and pages,
so they live in Mr Onion's local data folder, never in the repo:
`%LOCALAPPDATA%\MrOnion` on Windows, `~/Library/Application Support/MrOnion`
on macOS, `$XDG_DATA_HOME/mr-onion` (or `~/.local/share/mr-onion`)
elsewhere. Set `MRONION_DATA_DIR` to put it somewhere else. Edit a saved
test in `site-suites/<site>/<suite>/tests/`.

When a reused test fails, its page is read again after the run. If the
page's structure has changed since the test was saved, that page type's
tests are written again from a fresh inspection and re-run, and only the
re-run's results are reported, with the change named. If it hasn't, the
failure stands.

**Every link on the selected pages** gets its own read-only check: on its
page, named, with a valid `href`, its target loaded once a run (an external
target is checked by its `href` only). So the coverage map leaves no link
uncovered on a page it inspected.

**Gap tests (opt-in per site, off by default).** A site can have its
uncovered elements written for, once per gap: `POST /api/site-settings`
with `{ "baseUrl": "...", "gapWriter": "claude-code" }` (or
`"local-model"`, which needs `MRONION_OLLAMA_MODEL`; `"off"` turns it
back off). Turning it on sends that site's page structure to the writer.
Each written test is checked by running it in the Docker sandbox, never on
the host, at the read-only gate; one that passes joins the site suite, and
one that breaches the gate is rejected. Without Docker a gap test can't be
checked, so it isn't saved, and one already saved is Not run. At most 5 gaps per generation (`MRONION_GAP_LIMIT`). The
report says what was written and what Claude Code reported it cost.

Claude Code is called with every tool off (`--tools ""`,
`--disallowedTools "*"`, `--strict-mcp-config`, `--disable-slash-commands`),
without this machine's CLAUDE.md, auto memory or hooks (`--safe-mode`), from
an empty temporary folder, and the page text is marked in the prompt as
untrusted data. A written test may use only the page and `expect`: imports,
Node, the network (`fetch`, `page.request` other than GET, routes) and code
built at run time are refused before it runs. That check is a first filter,
not the boundary: the sandbox is. Every Playwright run on the host gets only
the environment Playwright needs, plus the proxy settings when set: no keys,
tokens or Mr Onion settings. In the sandbox a run gets none of Mr Onion's
environment and no proxy setting.

**Ownership confirmation (Phases 43 and 46).** A site you own or may test is
confirmed once, in the app's site lookup (`/sites`) or through
`/api/site-ownership`: the hosts it covers, typed in full, plus who confirmed
it, a 90-day expiry (at most 1 year) and ticks for active tests and load
testing. It is kept in the local data folder and can be withdrawn; the app
only ever shows its contact email masked. It lifts the request limits on the
hosts it covers. Attack-shaped tests (the script-payload test) run only when
a run asks for them (**Run active tests** in the run form, or
`"enableActive": true` in `POST /api/run`) and the host is local, or covered
with the active tick. Otherwise each is Not run, with a reason that says what
to do. See [docs/SITE_OWNERSHIP.md](docs/SITE_OWNERSHIP.md).

Each saved gap test is also generalised to its component's pattern and
kept in the candidate pool (`candidates/` in the data folder). On a
Comprehensive run of any site, a candidate whose pattern matches an
uncovered element runs in its own "Candidate tests" section, outside the
verdict, and each run adds to its evidence. On a Standard run, a candidate
matching a gap becomes that gap's test: bound to the site, run through the
same gates, and saved in the site suite under "Gap tests" if it passes. One
that fails the gates there is not bound, and not tried again while the
page type holds. Candidates are model-written, so they run only in the
Docker sandbox, as do promoted library entries (below); without Docker each
is Not run, with the reason.

A candidate that has passed the gates on every run, and has either caught
a real defect or run clean on 3 sites, is offered for promotion
(`GET /api/candidates`); a run's failure is labelled with
`POST /api/candidates { "action": "label", ... }`. Approve or reject it with
`{ "action": "approve", "id", "by" }` or `{ "action": "reject", "id",
"reason" }`. `npm run library:promote` then writes each approved one, with
its evidence, under `src/lib/library/promoted/`, to be reviewed and
committed. Once committed, a promoted entry runs on every Standard run with
the functional area, on each page that has its pattern, inside the verdict
like the rest of the library.

---

## Authenticated runs

A run can log in once and start every test already signed in, so pages behind
a login get tested too. It uses a dedicated **automation account** you
provision for the purpose — never a real user's — which needs four exemptions
(account lockout, rate limiting, MFA, new-sign-in alerts) to work reliably.
Credentials are read from environment variables by *name* and are never put
in a request, generated code, or a committed file; the session is used for
that run only and, like the credentials, is scrubbed from the report and the
saved traces.

Setup, the exact `login` fields for `POST /api/run`, and what each failure
means are in [`docs/AUTOMATED_ACCOUNT_SETUP.md`](docs/AUTOMATED_ACCOUNT_SETUP.md).
Read it before configuring a login. Enter the login in the app's **Authenticated Run** section, or as the `login` field of the API request.

---

## The problem Mr Onion solves

There's a gap in software testing that nobody talks about honestly.

**Testers** — people who understand quality, who can spot a bug from a mile away, who understand user flows, edge cases, and risk. They've spent years developing this instinct.

**Automation** — code that runs tests automatically, catches regressions, and lets teams ship with confidence. It's become essential.

The gap between these two worlds is brutal. Testers are told: "Learn to code." They struggle — not because they're not smart enough, but because automation frameworks were built by developers for developers.

**Mr Onion exists to close this gap.**

---

## Tool stack

| Tool | Purpose |
|---|---|
| **Node.js 24** (`.nvmrc`) | Mr Onion runs on Next.js; the unit tests and scripts need 22.6 or later for `--experimental-strip-types`, and CI uses `.nvmrc` |
| **Docker Desktop** | Runs the sandbox that every model-written or hand-edited test runs in (without it, those tests are Not run), and the local test targets: the Toolshop copies (`scripts/toolshop-local/`) and, optionally, Plane |
| **VS Code** | Code editor — open this repo as a workspace (optional) |
| **Claude Code** | Optional: the gap writer can call its CLI (`claude` on the PATH) to write tests for coverage gaps; it's also how this repo is developed |
| **Git** | Version control |

---

## Features

- **Deterministic generation, no API key needed.** A template generator writes a standard Playwright TypeScript suite from what Mr Onion actually finds on the site. A local model (Ollama) can fill only the areas the template left empty. An OpenAI path exists but is parked: no live completion has succeeded (`TEST_PLAN.md`, known limitation 5).
- **Crawl, page types and inspection.** Mr Onion crawls the site, groups its pages into page types by address pattern and form signature, and tests one page of each type (up to 8), then inspects those pages so every check targets real elements.
- **Standard and Comprehensive runs.** Standard tests the critical working path. Comprehensive goes deep on one area at a time. The goal is a Comprehensive set for every area, plus an all-areas run that tries to break fields and flows; **built today: security (passive) and accessibility.** The rest are in the build order (`docs/decisions/deferred-work-register.md`).
- **Three gates.** Read-only by default, behind a request guard; interactive (forms, journeys and other tests that change data) when switched on; active (attack-shaped tests) only when a run asks for them and the host is local, or covered by the site's ownership confirmation with its active tick (Phase 43, released in 0.5.0). Otherwise each active test is reported Not run, with the reason.
- **Polite to other people's sites.** A local host gets up to 3 workers; any other host gets at most 3 workers sharing 5 requests per second, and timed checks there are Not run with the reason. A host covered by the site's ownership confirmation gets the machine's limit and no request cap.
- **Checks across the areas.** Functional controls (sorts, filters, steppers, links), layout consistency and overlap, spelling, tab order and grouping, WCAG 2.2 A/AA with axe, passive security headers and probes, SEO, and performance graded by Core Web Vitals bands.
- **Measured against known bugs.** On local copies of the Toolshop practice site with 37 known bugs in reach, Standard alone finds 30 (TFP-207, 2026-10-16), and Standard plus Comprehensive security and accessibility finds 33 (Phase 41 Gate B). See `docs/decisions/phase-41-check-gaps-decision-record.md`.
- **Reusable site suites and a test library.** Each site's Standard suite is kept and reused, regenerated only for page types that changed. Comprehensive tests live in a library written against component patterns.
- **A coverage map.** Element by element, in two tiers: reachability (the URL answered) and in context (the element was found and checked on its page). The gap list shows what no test touches.
- **Run persistence and diffing.** Runs survive a restart; two runs of the same site can be compared test by test.
- **A structured report** with execution, defects, coverage, performance, usability and SEO detail, and an HTML export.
- **No lock-in.** The suite is plain Playwright TypeScript you can copy, version-control and run without Mr Onion.

---

## Skills library

Beyond the web app, `skills/` packages Mr Onion's own testing and engineering judgment as real Claude Code skills — 12 in total (8 under `skills/testing/`, 4 under `skills/engineering/`), installable as the `mr-onion-skills` plugin and invocable directly with no Mr Onion app involved at all, e.g. `/mr-onion-skills:write-playwright-test`. See [`skills/README.md`](skills/README.md) for what each one generalizes from and [`skills/ROADMAP.md`](skills/ROADMAP.md) for what's proposed next.

## Getting started

### Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 24 (`.nvmrc`); 22.6 at least | [nodejs.org](https://nodejs.org) |
| Git | any | [git-scm.com](https://git-scm.com) |
| Docker Desktop | latest | [docker.com](https://docker.com) — needed for the sandbox (model-written and hand-edited tests) and the local test targets |
| VS Code | latest | [code.visualstudio.com](https://code.visualstudio.com) (optional) |
| Claude Code | latest | Optional, for the gap writer ([code.claude.com](https://code.claude.com/docs)) |

---

### 1. Clone the repo

```bash
git clone https://github.com/emil3663/mr-onion.git
cd mr-onion
```

### 2. Install dependencies

```bash
npm install
```

### 3. Install the Playwright browser

```bash
npx playwright install chromium
```

### 4. Configure your environment

```bash
cp .env.example .env
```

Nothing in it is required: the template generator needs no key. Optional
settings are described in the file, including a local model
(`MRONION_OLLAMA_MODEL`; setup in [`docs/LOCAL_MODEL_SETUP.md`](docs/LOCAL_MODEL_SETUP.md))
and the parked OpenAI path (`OPENAI_API_KEY`).

### 5. Start a test target with Docker

Mr Onion can test any site you're allowed to test. For a local target,
everything measured since Phase 38 uses local copies of the Toolshop
practice site (`practicesoftwaretesting.com`), one version at a time, with
Docker Desktop running. Their code lives in WSL's Linux filesystem, so they
need Ubuntu under WSL (`wsl --install -d Ubuntu`) with Docker Desktop's WSL
integration turned on for it (`scripts/toolshop-local/README.md`):

```powershell
.\scripts\toolshop-local\start-toolshop.ps1 -Sprint sprint5-with-bugs   # or -Sprint sprint5 for the clean copy
```

The site is then at **<http://localhost:4200>**.

The repo's `docker-compose.yml` also starts Plane at **<http://localhost>**
(`docker compose up -d`, then about 60 seconds to initialise; Plane asks
you to create an admin account on first run). Plane and the Toolshop answer
on this machine only. Plane's keys in `.env.example` and `.env.development`
are local placeholders: before running it anywhere else, set your own
(`PLANE_SECRET_KEY`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`) in `.env`,
which is the file `docker compose` reads.

### 6. Start Mr Onion

```bash
npm run app
```

It builds Mr Onion, then starts that build, so it always runs the code you have. Open
**<http://127.0.0.1:3000>** once it says `Ready` (Mr Onion listens on this machine only). Measured on
2026-12-24 on a Windows laptop: about 25 seconds, and about 75 the first time, when TypeScript checks
everything. If something already answers on port 3000 (Mr Onion itself, or `npm run dev`), it says so and
builds nothing. Stop it with Ctrl+C in its window: that stops the server too, where ending only the `npm`
process can leave the server holding the port.

`npm run dev` is for changing Mr Onion's own code. Don't use it to test sites: development mode makes the
server about three times slower (Phase 49, item 55). `npm run app` builds into `.next-app`, so
`npm run test:regression` and `npm run test:self`, which build into `.next`, can run while it is open.

---

## How it works

1. **Enter the base URL**, e.g. `http://localhost:4200`, and choose Standard or a Comprehensive area.
2. **Crawl.** Mr Onion finds the pages, groups them into page types and picks one page of each.
3. **Generate.** It inspects the selected pages and writes the suite with the template generator (and a local model or OpenAI for empty areas, if configured). Review or edit the code.
4. **Run.** The suite runs in Chromium at the gate you chose, and the report shows each result, the findings, the page types covered and skipped, and the coverage map.

---

## Example generated test

Two tests from a real generated suite, unedited: the Standard run on the
local clean Toolshop copy in TFP-207
(`benchmarks/2026-10-15-tfp207-regression/runs/clean-standard-suite.spec.ts`).
`tfGoto`, `tfReadOnlyGuarded` and `tfCheckSteppers` are helpers the suite
defines at its top.

```typescript
  test('TFFU-217: quantity steppers change the value by one on /product/01M50R4WFGYYZ0RG0YQDW0DTQ3', { annotation: [{ type: 'page', description: '/product/01M50R4WFGYYZ0RG0YQDW0DTQ3' }, { type: 'gate', description: 'read-only' }] }, async ({ page }) => {
    // ISTQB: state transition (n, n + 1, n, within the field's bounds).
    await tfGoto(page, '/product/01M50R4WFGYYZ0RG0YQDW0DTQ3');
    let result = { problems: [] as string[], checked: 0 };
    await tfReadOnlyGuarded(page, async () => { result = await tfCheckSteppers(page, '/product/01M50R4WFGYYZ0RG0YQDW0DTQ3'); });
    test.skip(result.checked === 0, 'no number field with + and - buttons on /product/01M50R4WFGYYZ0RG0YQDW0DTQ3');
    expect(result.problems, result.problems.join('; ')).toEqual([]);
  });

  test('TFFU-220: option lists show no error text on /category/hand-tools', { annotation: [{ type: 'page', description: '/category/hand-tools' }, { type: 'gate', description: 'read-only' }] }, async ({ page }) => {
    // ISTQB: error guessing.
    await tfGoto(page, '/category/hand-tools');
    const lists = await page.locator('select').evaluateAll((selects) => selects.map((select) => ({
      name: (select.getAttribute('aria-label') || (select as HTMLSelectElement).labels?.[0]?.textContent || select.getAttribute('name') || select.id || 'a list').replace(/\s+/g, ' ').trim(),
      options: Array.from((select as HTMLSelectElement).options).map((option) => (option.textContent || '').replace(/\s+/g, ' ').trim()),
    })));
    const problems = lists.flatMap((list) => list.options.filter((option) => TF_OPTION_ERROR.test(option)).map((option) => 'the "' + list.name + '" list on /category/hand-tools offers "' + option + '"'));
    expect(problems, problems.join('; ')).toEqual([]);
  });
```

On the with-bugs copy, the stepper test fails with `"+" beside "quantity"
left it at 1 (it was 1; expected 2)` (known bug 40).

---

## Running tests directly (without the UI)

Generated suites are standard Playwright `.spec.ts` files. Use "Save to suite" in the UI to write one into `.playwright-runs/generated-suites`, where VS Code's Test Explorer will pick it up automatically, or run it directly:

```bash
npx playwright test .playwright-runs/generated-suites/my-suite.spec.ts --project=chromium
```

Or run every saved suite:

```bash
npx playwright test --project=chromium
```

That runs a frozen suite: no coverage, gap list, suite reuse or run diffing. For Mr Onion itself in a pipeline, use `mr-onion run`, below.

---

## Running Mr Onion in a pipeline (`mr-onion run`)

Phase 47 (`docs/decisions/phase-47-ci-integration-decision-record.md`). One command crawls, generates and runs against a target, with no UI and no server, and ends with an exit code a pipeline acts on:

```bash
npm run mr-onion -- run --url http://localhost:4200 --out reports
```

It does what the UI does, through the same code: crawls the site, picks the pages by page type, inspects them, generates the suite (the same suite the UI would, for the same page data) and runs it. From the command line, give the arguments after `npm run mr-onion --`, or run `node bin/mr-onion.mjs run ...`; `npm run mr-onion -- --help` lists every option.

| Exit code | Meaning |
|---|---|
| `0` | No test failed; with `--baseline`, no test failed that the baseline didn't |
| `1` | A test failed or was blocked; with `--baseline`, one the baseline didn't have (with `--report-only`: reported, exit `0`) |
| `2` | Couldn't run: the target was unreachable, the crawl found no page, the browser or a `--server` didn't start, or no test executed. Never a pass |
| `3` | Invalid configuration; the message names the field |

**What it writes in `--out`** (default `./mr-onion-out`): `report.json` (the run's result and report, with the Mr Onion version and commit), `report.html` (the report the UI exports), `junit.xml` (for the pipeline's test view; its counts are the report's), `suite.spec.ts` (the suite that ran), `page-data.json` (the inspection it was generated from), `run.json` (the saved run, for a later job's `--baseline`), `baseline.json` (with `--baseline`: the comparison) and `evidence/` (traces and screenshots, failing tests only). Login values are redacted from every file.

**In CI, no model writes tests** (Decision 9): the gap writer, a local model and OpenAI stay off, whatever the site's settings or the environment say. Candidates and promoted library tests go to the Docker sandbox, so on a CI runner without Docker they are Not run, with the reason; the template's own tests still run.

**Options worth knowing:**

- `--practices functional,security` — Standard's areas (default: all ten); `--mode comprehensive --area security` for one Comprehensive area.
- `--pages /,/contact` — test these pages instead of crawling.
- `--interactive` — also run the journey tests that submit forms (off by default, as in the UI).
- `--data-dir <dir>` — Mr Onion's data folder, saved runs included. Restore it before the job and save it after (a CI cache or artifact), so site suites carry over between runs.
- `--clean-evidence` — after a run that ran (exit `0` or `1`), remove the data folder's videos, traces and screenshots over 30 days old, by the app's rule: the newest evidence of a failure not shown fixed, and pinned runs, stay; reports and history always do. It prints `Evidence clean-up: <runs>, <size> removed.` (with `0 runs` too), and a line for what couldn't be removed or read. It never changes the exit code, cleans nothing on exits `2` and `3` or after a run that couldn't be saved (`Evidence clean-up skipped: this run couldn't be saved.`), and neither reads nor writes the app's approval. Off by default; `"cleanEvidence": true` in the config file (Phase 49, TFP-328).
- `--config mr-onion.json` — any of the options as JSON fields, plus `login` (the UI's login settings: environment variable names only, never a value). A flag wins over the file.

**Starting the app in the same job:** `--server "<command>" --port <n>` starts the command, waits until the port answers (`--server-timeout`, default 120 s), runs, then stops it, whatever the result: it closes the server's stdin, sends SIGTERM on Linux and macOS, and after 30 s kills its whole process tree. Repeat the pair for a backend and a frontend. A port already in use, or a server that exits or doesn't answer in time, ends the run with exit `2`. So does Ctrl+C, a cancelled job (SIGTERM) or a crash, each after stopping the servers it started. The local Toolshop, for example:

```bash
npm run mr-onion -- run --url http://localhost:4200 --server-timeout 900 \
  --server "node scripts/toolshop-local/serve-toolshop.mjs sprint5 --ready-port 4299" --port 4299
```

`serve-toolshop.mjs` starts the containers, opens port 4299 once the database is seeded (port 4200 answers before that), and stops the containers when `mr-onion run` closes its stdin.

### Baselines: fail only on new failures (TFP-246)

A first run fails the build on any failing test. Every later run can compare with an earlier one, so failures the team already knows about are reported but don't fail it (Decision 5):

```bash
npm run mr-onion -- run --url http://localhost:4200 --data-dir .mr-onion-data --baseline latest
```

- `--baseline latest` takes the newest finished run with a report of the same tests from the data folder: the same site, areas (or Comprehensive area), audit mode, interactive setting and login. It never takes a run whose verdict failed (each run's `run.json` records it): one that failed on a new failure against its own baseline (even with `--report-only`), one that couldn't run, or one run without `--baseline` that failed. So a regression can't become known by being saved. The exception is a first run, `--baseline latest` with no earlier run, whose failures become the known ones. With none there yet, the run is a first run and says so. Pages given with `--pages` aren't recorded on a run, so they aren't matched.
- `--baseline <run.json>` takes a given run: an earlier job's `--out/run.json` (downloaded as an artifact, say), or one in `<data-dir>/runs/<id>/`. One of another site, or with no report, is exit `3` before anything starts.
- The comparison is the UI's run diff, per test and browser, with each page's path in a title read as its page type (`/product/:id`), so a target whose ids change each time it starts keeps its tests, and with both runs' titles redacted. A type of which either run tested two pages keeps their exact paths. **New**: failing now, and passing, not run or absent in the baseline. **Known**: failing in both. **Fixed**: failing in the baseline, passing now. A test failing in the baseline that no longer runs is none of the three. Only new failures fail the build; the log names every new, fixed and known test (redacted like the files), and `baseline.json` has all three lists. `junit.xml` still marks every failing test as failed: it reports the run, not the verdict.

**Keeping state between jobs** (Decision 6). Point `--data-dir` at a workspace folder, restore it before the run and save it after. It holds `runs/` (the baselines) and `site-suites/` (the suite Mr Onion reuses while each page type is unchanged, and regenerates for a page type whose structure changed: RUN-29, RUN-30). Restore it with the CI's cache or artifact step, and save it after every run: a run that failed on a new failure is saved too, and never taken as a baseline. A cache step that saves only when the job passes never saves a first run that fails (any failing test, with no baseline), so every run would stay a first run. Saved runs accumulate in `runs/`, and so does their evidence unless `--clean-evidence` clears what is over 30 days old (above); a run cleared of its evidence is still a baseline.

### The image and the GitHub Action (TFP-247, TFP-248)

The command ships as a pinned Docker image (Node, Playwright and Chromium fixed: `Dockerfile`), and as a composite GitHub Action that runs it (`action/`):

```yaml
- uses: emil3663/mr-onion/action@v0.7.0
  with:
    url: http://localhost:3000
```

The action runs the image as the job's own user, attaches the reports, writes a job summary and fails the step with the run's exit code. Its inputs, baselines across jobs, logins, preview URLs, other CI systems and what doesn't run in CI are in [`docs/CI_INTEGRATION.md`](docs/CI_INTEGRATION.md). Mr Onion's own CI runs it on every pull request that changes the action, the image or the local Toolshop's scripts, weekly, and by hand on each release commit before its tag (`.github/workflows/action-gate.yml`, Phase 47's Gate A; a change to the CLI alone is checked by the release-image workflow's fixture run, not this): against the local Toolshop, clean twice (the second against the first, and it passes), with-bugs (it fails) and a URL nothing answers on (exit `2`). The image is published to `ghcr.io/emil3663/mr-onion` with each version, from 0.4.0. To run one you built yourself, give the action its name (`image:`).

**Or commit the site suite into the target's repo**, for a team that wants to review it: keep `--data-dir` in the repo (`.mr-onion/`), commit `.mr-onion/site-suites/`, and ignore `.mr-onion/runs/` (with `--baseline`, give an earlier job's `run.json` artifact instead of `latest`). A suite's folder is `site-suites/<site>/<run type and areas>/`, for example `site-suites/http_localhost_4200/standard-fast-<hash>/`. The commit shows each regenerated page type's changes; a test edited by hand there is kept and never regenerated (Phase 42).

---

## Tech stack

| Layer | Technology |
|---|---|
| Framework | [Next.js](https://nextjs.org/) (App Router, TypeScript) |
| Browser automation | [Playwright](https://playwright.dev/) |
| Test runner | [Playwright Test](https://playwright.dev/docs/test-intro), Chromium only |
| Generation | Template generator (default); optional local model via [Ollama](https://ollama.com/) for areas the template leaves empty; an [OpenAI](https://platform.openai.com/) path exists but is parked |
| Reporting | [Allure](https://allurereport.org/) (smoke and regression suites) |
| Test targets | Local Toolshop copies via Docker (`scripts/toolshop-local/`); [Plane](https://plane.so) via `docker-compose.yml` |

---

## Scripts

| Command | Description |
|---|---|
| `npm run app` | Start Mr Onion: build, then start that build on `127.0.0.1:3000` (in `.next-app`) |
| `npm run dev` | Start Mr Onion in development mode, for changing its code |
| `npm run build` | Build Mr Onion into `.next` (the regression suite and the self-test build there too) |
| `npm run start` | Start the build in `.next` |
| `npm run dev:development` | Start Mr Onion in development mode with `.env.development` |
| `npm run lint` | Run ESLint |
| `npm run test:unit` | Run the unit suite (1,411 tests on 2026-12-25, Phase 49 Gate B's final run; about 19 min) |
| `npm run check:template-unchanged -- <commit>` | Compare the template generator's output on 172 fixed inputs with a commit's |
| `npm run check:visible-name -- --app <url> --out <run folder>` | List every use of the old name a person can see: the built app (it must be running), a run's report and `junit.xml`, and the CLI's output (Phase 48) |
| `npm run check:old-name` | List every use of the product's old name that `scripts/old-name/allowlist.json` doesn't allow, with why each allowed one stays |
| `npm run test:self` | Build the self-test target, then run the smoke suite |
| `npm run test:self:allure` | Build the self-test target, run the smoke suite and generate an Allure report in `artifacts/allure-report/smoke` |
| `npm run test:regression` | Run the regression suite |
| `npm run test:regression:allure` | Run the regression suite and generate an Allure report in `artifacts/allure-report/regression` |
| `npm run report:open:smoke` | Open the latest local smoke Allure report |
| `npm run report:open:regression` | Open the latest local regression Allure report |
| `npm run build:self-test` / `start:self-test` / `serve:self-test` | Build and serve the self-test target on :3001 (the smoke and regression suites start it) |
| `npm run first-look:evidence [-- waiting \| unread \| stopped \| nothing \| slow \| count-fails]` | Build the app and start it on :3002 over sample runs in a new temporary folder, to look at the evidence clean-up's screens in a state; the folder goes on Ctrl+C (Phase 49). `slow` holds every count and delete for about 12 s, and `count-fails` fails every other count, so each message shows (TFP-329) |
| `npm run library:promote` | Promote a candidate test into the library (with the tester's approval) |
| `npm run mr-onion -- run --url <url>` | Crawl, generate and run against a site with no UI, for a pipeline (exit codes and outputs above) |
| `npm run compare:generators` | Compare the template alone with the template plus the local model's gap-fill (setup in `docs/GENERATOR_COMPARISON.md`) |
| `npm run benchmark:local` | Benchmark local (Ollama) models |
| `npm run comparison:fixture` | Serve the comparison fixture: a small site with one switchable injected defect per area |
| `npm run check:openai-models` | Check which OpenAI candidate model `/api/generate` would pick, with one tiny live completion (needs `OPENAI_API_KEY`) |
| `docker compose up -d` | Start Plane (test target) |
| `docker compose down` | Stop Plane |
| `docker compose down -v` | Stop Plane and remove all data |

---

## CI reports

- The PR validation workflow runs lint, the dead-code check (`npx knip`, TFP-324), the old-name check (`check:old-name`), build, and the smoke suite with Allure on every pull request, and uploads a smoke Allure artifact.
- The self-test workflow runs the same checks on every push to `main` and keeps its smoke-report artifacts for 30 days.
- The regression workflow can be triggered manually from GitHub Actions and keeps its regression-report artifacts for 30 days. It builds once, before Playwright starts the server.
- Running Mr Onion itself as a step in another project's pipeline is Phase 47 (`docs/decisions/phase-47-ci-integration-decision-record.md`): the `mr-onion run` command, its baselines, the Docker image and the GitHub Action are built (above; `docs/CI_INTEGRATION.md`). The release-image workflow verifies the image on every pull request that touches it and publishes it on a version tag; the action-gate workflow runs the action against the local Toolshop on every pull request that changes it.
- The nightly workflow runs the unit suite, `check:template-unchanged` (against the recorded template baseline) and `knip` (dead code) every night at 02:00 UTC and on manual dispatch, not on every push. The unit log is kept as an artifact for 30 days. Each run puts its summary on its own page and emails it to the address in the `CI_REPORT_TO` variable, passed or failed.

---

## Troubleshooting

### WSL update/install issues on Windows

If you see errors like `Windows Subsystem for Linux must be updated` or `Catastrophic failure`:

1. Verify optional features are enabled:

```powershell
Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Windows-Subsystem-Linux | Select-Object FeatureName,State
Get-WindowsOptionalFeature -Online -FeatureName VirtualMachinePlatform | Select-Object FeatureName,State
```

1. Install/update WSL package from winget:

```powershell
winget install --id Microsoft.WSL -e --accept-package-agreements --accept-source-agreements
```

1. Reboot Windows, then verify:

```powershell
wsl --status
wsl -l -v
```

Expected: WSL default version is 2 and status command succeeds.

### Docker Compose proxy restart loop (Plane)

If `plane-proxy` keeps restarting and `http://localhost` is unreachable:

1. Check proxy logs:

```powershell
docker compose logs plane-proxy --tail 100
```

1. If Caddy config errors are shown (for example `server block without any key...`), use the local Nginx proxy setup in this repo:

- `docker-compose.yml` uses `nginx:1.27-alpine` for `plane-proxy`.
- `docker/nginx/plane.conf` defines routes for `/`, `/api/`, and `/spaces/`.

1. Restart services:

```powershell
docker compose up -d
docker compose ps
```

1. Verify endpoints:

```powershell
Invoke-WebRequest http://localhost -UseBasicParsing | Select-Object -ExpandProperty StatusCode
Invoke-WebRequest http://localhost:3000 -UseBasicParsing | Select-Object -ExpandProperty StatusCode
```

Expected: both commands return `200` when Plane and Mr Onion are running.

## Licence

MIT (`LICENSE`). The spelling check uses `nspell` and two SCOWL-derived
Hunspell dictionaries, whose notices are in `THIRD_PARTY_NOTICES.md`.
