# Changelog

What changed in Mr Onion, for someone using it. Each entry links the
decision record behind it; [`docs/decisions/README.md`](docs/decisions/README.md)
indexes them all.

**Versioning** (TFP-257, decided 2026-10-27): semantic versioning, below 1.0
while the report format can still change. The minor version goes up when a
phase completes; the patch version for fixes between phases. 1.0 waits for
the whole build order and the login page set (amended 2026-12-24;
`docs/decisions/product-roadmap.md`, "1.0 waits for all of it"). A stable
report and CI command are still needed for it, but no longer enough.

## [Unreleased]

### Fixed

- **A switch is found as a switch.** A control with its own `role`, such as
  a checkbox with `role="switch"`, was looked for by its type's role, so
  its checks failed on a page with nothing wrong. File inputs and
  multi-selects are found by their real roles too (TFP-333).
- **The usability check for generic labels can now fail.** It reads a
  field's label, `aria-label` or placeholder, where it read text an input
  never has. A field named only "Click here", "Submit" or "Link" now fails,
  so a site that passed before can have a new failure. The report says the
  name is the problem, where it would have said the field wasn't visible
  (TFP-333).
- **"Primary actions are reachable without scrolling" no longer fails a
  run.** It took the first five controls on the page for the primary ones.
  It is now about a form's submit button only, and one below the fold is a
  finding (TFP-333).
- **When Docker won't start the sandbox, you see why.** The run's output and
  each Not run test give Docker's own reason, such as "docker: Error response
  from daemon: Minimum memory limit allowed is 6MB". They said "start Docker
  Desktop" with Docker running; that is now said only when Docker isn't
  answering (TFP-334).

## [0.7.1] — 2027-01-02

### Security: upgrade now

- **This is a security fix, and everyone should upgrade now**, whether you
  use the app, the command, the image or the Action. It affects every
  version from 0.2.0 to 0.7.0. The details are in the advisory, on the
  repository's
  [Security advisories page](https://github.com/emil3663/mr-onion/security/advisories).

### After you upgrade

- **Generate again any suite you still have open from 0.7.0.** Until you
  do, all of it runs in the Docker sandbox, and without Docker it is Not
  run.
- **A saved test whose page has changed since 0.7.0 saved it runs in the
  sandbox too**, and is Not run without Docker, as on most CI runners and
  in the image. It is kept as it was saved, so generating again doesn't
  change that. To have it written again, delete that site's folder under
  `site-suites/` in the data folder, then generate. That starts the site's
  saved suite afresh, and any tests you edited by hand there go with it, so
  copy those first.
- **Generate again any suite you exported or copied from 0.7.0 or
  earlier**, and stop running the old file. Upgrading doesn't change files
  you saved elsewhere.
- Tests you edited by hand in a saved suite are kept as they are. They run
  in the sandbox, as before.

## [0.7.0] — 2026-12-25

### Removed: check this first if you upgrade

- **`PATCH /api/runs` with `archive: true`, and `POST /api/runs` with
  `action: "sweep"`.** The first deleted a run's videos, traces and
  screenshots at once, pinned or not, with no approval. Nothing in the app
  or the command called either; a script of your own that did now gets a
  400 (`archive`) or a 405 (the sweep). Old evidence is now cleared by the
  evidence clean-up below, which asks first. Pinning (`{ runId, pinned }`)
  stays (TFP-325).

### Old evidence is cleared, after you approve it (Phase 49)

After 30 days a saved run keeps its videos, traces and screenshots only if
it is pinned or holds the newest evidence of a failure not shown fixed.
Reports and history always stay.

- **The evidence clean-up's API, which asks first.** `GET
  /api/evidence-cleanup` previews what old videos, traces and screenshots
  would go (counts and sizes only). Nothing is removed until it is approved
  (`POST`, `action: "approve"` with the preview's fingerprint). It then
  runs at most once a day, after a run started from the app is saved, and
  can be turned off. One site's evidence can be cleared on purpose, after
  its warning (`/api/evidence-cleanup/site`) (TFP-326). A count remembers
  each saved report while it is unchanged on the disk, so a repeated one
  takes under a second with thousands of runs (TFP-330). What removes
  anything (the approval, a site's clear, the daily clean-up) reads every
  report from the disk again, and never decides while a run is going or
  its report is still being saved (TFP-330, TFP-331).
- **The evidence clean-up's screens.** Site lookup has them; the run page
  says nothing about the clean-up. While the first approval waits, one
  line under the search box says "Old evidence from all sites can be
  cleaned up." with "Review". The card, "Clean up old evidence, all
  sites", comes last, after a search or "Review": what would go and what
  stays, "Clean up now and keep it on" or "Not now", and once on, an "On"
  label, when it last cleaned and "Turn off automatic clean-up". A
  looked-up site's "Saved evidence for this site" is cleared on a second
  click after a warning that names the failures not shown fixed. A report
  whose evidence was cleared says "Evidence cleared" in place of its
  Download link (TFP-327). A step that takes more than 0.3 seconds says
  what it is doing ("Counting old evidence...", "Removing evidence from
  <n> runs...", "Updating the numbers..."), and past 10 seconds that it
  can take a few minutes; a count that fails says "Old evidence couldn't
  be counted." with "Try again". Nothing is counted once the clean-up is
  on or after "Not now" (TFP-329).
- **`mr-onion run --clean-evidence`** (`"cleanEvidence": true` in the
  config file). After a run that ran (exit `0` or `1`), it removes the data
  folder's evidence over 30 days old by the same rule, and prints
  "Evidence clean-up: <runs>, <size> removed.", with "0 runs" too. Off by
  default. It never changes the exit code, cleans nothing on exits `2` and
  `3` or after a run that couldn't be saved, and neither reads nor writes
  the app's approval. The GitHub Action gets it through the config file,
  from `v0.7.0` (TFP-328).

### Added

- **`npm run app`, the way to start Mr Onion.** It builds, then starts that
  build on `127.0.0.1:3000`, so it runs the code you have, without
  development mode's slowdown (about three times slower once a page has
  been shown). About 25 seconds to start, 75 the first time. It builds into
  its own folder, `.next-app`, so the regression suite can build while it
  is open, and it builds nothing if port 3000 is already answering.
  `npm run dev` stays, for changing Mr Onion's code (TFP-332).

### Fixed

- **The run form keeps what you type before the page is ready** (D53,
  TFP-306). Typed into the Base URL while the run page was still loading,
  the text could end up with the default address after it
  ("https://shop.examplehttp://localhost:3000"), and the run and the site
  lookup used that; the description did the same with its example. With
  the CPU slowed 6 times it happened every time. The default address and
  the example description are now placeholders, shown until you type and
  cleared when you click into the field, and text typed before the page
  was ready is kept as typed.
- **Site lookup shows a site's confirmation and settings as soon as they
  arrive,** where they waited for its saved suites, and closing the window
  or searching another site cancels the reads it started (TFP-329). The
  saved suites read each saved report once while it is unchanged on the
  disk (TFP-330).
- **A run started from the app whose report couldn't be finished now ends
  as failed,** where it stayed "running" for good. `mr-onion run` already
  exited `2` when this happened, and still does. The line it logs now names
  only the error's code, since its message could quote the page (Phase 49).
- **A pin, a command's verdict and a report's first view of the same run
  no longer undo one another** within one server: each change to a run's
  record waits for the last (Phase 49).
- **A saved run whose `run.json` names another run can no longer overwrite
  that run's report** when it is pinned, viewed for the first time or given
  a command's verdict: a record is written only to its own folder (TFP-325).
- **A link to a cleared video, trace or screenshot says it was cleared,**
  in place of a Download button that opened an error (TFP-325).
- **A blank `MRONION_GAP_LIMIT=` now means the default, 5 gaps per
  generation,** instead of silently writing no gap tests (a line left empty
  in a `.env` file did this); `0` still turns them off (TFP-323).
- **Tests inside `test.describe.serial` or `.parallel`, and tests declared
  with `test.skip`, `test.fixme` or `test.fail`, are no longer left out**
  of a run's planned list or of a Not-run report, for example when Docker
  isn't running (TFP-323).
- **A server left running no longer keeps every finished run and crawl in
  memory.** It keeps the 20 most recent of each; an older run is read
  from its saved record, as the history already reads it (TFP-323).

## [0.6.0] — 2026-12-20

*Last reviewed 2026-12-20 (Gate B's living-docs check).*

### Model-written tests run again, inside the sandbox (Phase 45)

- **Gap tests, candidates, promoted library entries, and the local model's
  and OpenAI's tests run again, only inside a Docker sandbox** (TFP-228 to
  TFP-230). They were held back from 0.5.0. Without Docker, each is Not
  run with "sandbox unavailable: start Docker Desktop", and the rest of
  the run goes ahead.
- The sandbox reaches only the run's own host:port pairs through a proxy,
  and local targets through a relay on the host. It never reaches Mr
  Onion's own server or the local model's. A refused host is named in the
  results.
- **A suite you edited by hand runs in the sandbox too:** Mr Onion runs
  on the host only the code it generated itself, by the hashes it
  recorded. That covers kept edits in a site suite. Against a LAN address
  such a suite is refused until private-network targets are decided
  (D55); without Docker, its tests are Not run.
- **What counts as Mr Onion's own code is taken before anything a model
  wrote is merged in** (TFP-312), so a model-written test that breaks out
  of its own test can't end up on the host. One cost: a saved test written
  by an older Mr Onion, whose text differs from what Mr Onion writes now,
  runs in the sandbox (or is Not run without Docker) until its page
  changes and the test is written again.
- A saved gap test for a page a run leaves out sits that run out. It
  stays in the site suite and is back on the next run that inspects the
  page.
- A sandboxed test the request cap held up is Not run, "starved by the
  request cap", as on the host. Stopping a run stops its sandbox.
- A sandboxed suite shows its progress live on the run page. Stopped, the
  tests that had finished keep their results (from the sandbox's progress
  lines, and the run says so).

### Security

- **Images, video, fonts and PDFs in a run's evidence are scanned for the
  run's secrets** (TFP-319). They can't be scrubbed without corrupting
  them, so one holding a login or session value of 8 bytes or more is
  removed; before, they were kept unscanned. A trace or other zip that
  unpacks to more than 256 MiB is removed too.
- **A `.only` in a suite fails the run** instead of quietly leaving the
  other tests out (TFP-319).
- **A suite OpenAI wrote isn't loaded when its gate is closed for the
  run:** every test in it is Not run, with the gate's reason (TFP-319).
- **The sandbox turns downloads off**, as the host's runs already did,
  and copies out at most 64 MiB a file and 1 GiB a pass (TFP-319).
- **A sandboxed run that fills its output folder is stopped** once the
  folder passes 2 GiB or 100,000 files and folders, and its tests are Not run with that
  reason (TFP-322). Before, it could write until the disk was full.
- **A Docker engine that can't enforce the sandbox's limits is refused**
  with "sandbox refused: this Docker engine can't enforce the sandbox's
  limits", and its tests are Not run (TFP-319).
- **Next.js 16.5.2** (from 16.4.6), for the December 2026 security
  release: GHSA-4f2j-f7g9-g3gf, GHSA-rq6j-fh97-5944, GHSA-88fg-wmqf-r2vf,
  GHSA-8887-pcm3-cj28 and GHSA-7v27-pfr2-q832 (High), GHSA-v7pf-f7p7-pj9g,
  GHSA-v3w4-h9c5-whmh and GHSA-ccxq-p9j9-rxm5 (Moderate). The app and the
  image both run it
  ([TFP-320](docs/decisions/phase-45-docker-sandbox-decision-record.md)).
- **The image's Node is 24.24.0** (from 24.14.1), for Node's November and
  December security releases. Rebuild or pull the image to get it.
- **The sandbox runs on that same Node 24.24.0** (from its Playwright
  base image's 24.18.1): the model-written tests and the sandbox's proxy
  both. A new sandbox image builds the first time a run needs it; the
  old one stays until you remove it (`docker image ls mr-onion-sandbox`,
  then `docker image rm` the older tag)
  ([TFP-321](docs/decisions/phase-45-docker-sandbox-decision-record.md)).
- Development dependencies only, not in the app, the command or the
  image: cross-spawn 7.1.2, Allure 3.33.0 (its dompurify 3.5.1),
  fast-xml-parser 5.12.1, typescript-eslint 8.74.0, semver 6.3.2 and
  7.8.6 (GHSA-rfgr-cjwv-66j6; the copy of 7.8.6 under `sharp`, which
  Next.js uses for images, is in the app and the image too).

### Changed

- The site-host check's tldts moves to 7.5.5 (from 7.4.19), for its newer
  list of public suffixes (TFP-320).

### Fixed

- **A Stop pressed just as the sandbox starts its tests now stops them.**
  A stop that came before Docker had made the container was taken as done,
  and the container then ran its tests to their own limit; the sandbox now
  keeps removing it until `docker run` ends (TFP-322 follow-up).
- **A second Mr Onion process no longer removes a run that is still going.**
  Its start-up sweep took run folders over an hour old, but a capped run
  is allowed 60 minutes and another run its budget and then a re-check;
  it now waits twice the longest run budget, two hours (TFP-322).
- **Saving a candidate, a site suite, a site's gap-writer setting or a
  run's record twice at once no longer fails or leaves a half-written file:** each save
  writes a temporary file of its own, and one that fails leaves none
  behind (TFP-322).

## [0.5.1] — 2026-11-22

### Changed

- **Breaking: a login's variable names must start with `MRONION_LOGIN_`.**
  A login reads only variables named for logins, so `usernameEnv` and
  `passwordEnv` must both start with `MRONION_LOGIN_` (for example
  `MRONION_LOGIN_USER` and `MRONION_LOGIN_PASS`), in the app, the CLI and
  the Action. Any other name is refused before anything runs, with a
  message naming the field, and the app shows it under that field. The
  rule is checked again where the values are read, so no way into a run
  can skip it. Each login field's help line is now read out with the field
  by screen readers. There is no fallback for the old names
  ([TFP-293](docs/decisions/phase-46-gate-b-fixes-2026-11-17.md)).

  **To migrate**, rename the two variables and the names in your login
  config: `MYAPP_TEST_USER` becomes `MRONION_LOGIN_USER` in your `.env` (or
  your CI step's `env`) and in `"usernameEnv"`, and the same for the
  password. In the Action, list the new names in `env:`; your secrets can
  keep their own names. With `--baseline latest`, a run matches earlier
  runs by their login too, so the first run after renaming finds no
  baseline and is treated as a first run: any failing test fails that
  build. To keep comparing, give that one run the last good run's
  `run.json` (`--baseline <file>`); later runs find it by the new names.

### Security

- **This rule completes the fix for advisory
  [GHSA-g6gp-hr78-pqqc](https://github.com/emil3663/mr-onion/security/advisories/GHSA-g6gp-hr78-pqqc)** (high). Its login-variable part
  affects 0.2.0 to 0.5.0: a crafted login setting could type an
  unrelated secret into a page. Upgrade to 0.5.1.

## [0.5.0] — 2026-11-21

### Model-written tests held back until the sandbox (TFP-292)

Hardening of the model-written test check
([TFP-292](docs/decisions/phase-46-gate-b-fixes-2026-11-17.md)), published
as security advisory [GHSA-g6gp-hr78-pqqc](https://github.com/emil3663/mr-onion/security/advisories/GHSA-g6gp-hr78-pqqc) (high). Its
model-written test part affects 0.2.0 to 0.4.0, and 0.5.1 completes the
fix, so upgrade to 0.5.1.

- **Model-written tests don't run until Phase 45's sandbox.** That covers
  the gap writer's tests, pool candidates, promoted library entries, and
  the local model's and OpenAI's suites. None of them is asked for or
  bound, and a site suite's saved gap tests are kept but not run.
- **Each run says so**, naming Phase 45, in the app's report, the saved
  run and the HTML export.
- **Template-built tests and your own suites run as before.**

### Ownership confirmation and the active gate (Phase 43)

A site you own or may test is confirmed once, and that confirmation
opens what Mr Onion holds back on other people's sites
([Phase 43](docs/decisions/phase-43-ownership-confirmation-decision-record.md);
the guide is [`docs/SITE_OWNERSHIP.md`](docs/SITE_OWNERSHIP.md)).

- **Confirm a site once**, through `/api/site-ownership`: the hosts it
  covers, typed in full, who confirmed it and a contact email, a 90-day
  expiry (at most a year), and ticks for active tests and load testing.
  It stays in the local data folder and can be replaced or withdrawn
  (TFP-218).
- **Active tests** (the script-payload test) run only when a run asks for
  them (`"enableActive": true`) and the host is local, or covered with the
  active tick. Otherwise each is Not run, with a reason that says what to
  do (TFP-219).
- **A covered-host guard** stops every request an active test makes to a
  host the confirmation doesn't cover, and a valid confirmation lifts the
  worker limit and request cap on the hosts it covers, in the app and the
  CLI. In CI, active tests stay Not run (TFP-220).

### App screens (Phase 46)

The parts of Mr Onion that were API-only now have screens
([Phase 46](docs/decisions/phase-46-app-screens-decision-record.md)).

- **A site lookup** (`/sites`): enter a site's exact address to see and
  edit its settings and ownership confirmation. There is no list of sites,
  and the contact email is always masked (TFP-232, TFP-233).
- **A promotion screen** (`/candidates`) to approve or reject candidate
  tests (TFP-234).
- **Run active tests**, a switch in the run form (TFP-235), and notes in
  the report's tabs (TFP-289).

### Changed

- **Playwright 1.62.1 and its Chromium 151**, from 1.59.1 and Chromium 147,
  so Mr Onion runs on GitHub's Ubuntu 26.04 runners, where 1.59.1 stops
  with "Playwright does not support chromium on ubuntu26.04-x64". The next
  image is built on Ubuntu 26.04 too. The generated suites are unchanged
  apart from the read-only guard below
  ([TFP-284](docs/decisions/workflow-and-ci-backlog-2026-10-26.md)).

### Fixed

- **The read-only guard stops a site's beacons again.** From Chromium 151, a
  beacon or keepalive request sent as a page is left reached the site even
  though the guard aborted it. That includes a keepalive POST, a write. The
  guard now also stops `navigator.sendBeacon`, a keepalive `fetch` and
  `fetchLater()` in the page, in every frame. A site's beacons are still
  noted, not a failure, and any other such write still fails the test as a
  guard breach (TFP-284). That holds when a page saved its own reference to
  one of them at load, as an analytics script can: they are wrapped before
  the page's scripts run, and the wrappers change nothing until the guard
  arms ([#35](https://github.com/emil3663/mr-onion/issues/35), TFP-287). A
  request built from another frame's `Request` is stopped too, and a page
  can no longer switch the guard off. A `fetchLater()` a page queues while
  it loads is still sent: known limitation 12.

## [0.4.0] — 2026-11-13

### Mr Onion in your pipeline (Phase 47)

Mr Onion can run as one step of another project's CI. It crawls the
site, generates the suite and runs it, then ends with an exit code the
pipeline acts on
([Phase 47](docs/decisions/phase-47-ci-integration-decision-record.md);
the guide is [`docs/CI_INTEGRATION.md`](docs/CI_INTEGRATION.md)).

- **A GitHub Action**, `emil3663/mr-onion/action@v0.4.0`. Give it the URL
  your job reaches, such as a server the job starts on `localhost`. It
  runs Mr Onion's image as the job's own user, attaches the HTML report and
  JUnit results, writes a job summary, and fails the step on failing tests
  ([TFP-248](docs/decisions/workflow-and-ci-backlog-2026-10-26.md)).
- **A pinned Docker image**, `ghcr.io/emil3663/mr-onion:0.4.0`: Node
  24.14.1, Playwright 1.59.1 and its Chromium 147, on Ubuntu 24.04. The
  same site gives the same suite on any machine. It runs as any user
  (`--user`), so its files in a mounted folder are yours, not root's.
  Every release runs the built image and checks what it writes before
  publishing it (TFP-247, TFP-248).
- **`mr-onion run`** does what the UI does, through the same code, with
  no UI and no server. Exit `0` means no failures, `1` test failures, `2`
  couldn't run (never a pass), and `3` invalid configuration. It writes
  `report.json`, `report.html`, `junit.xml`, the suite that ran, and
  evidence for failing tests. `--server` starts your app first and stops
  it afterwards, whatever the result. The command was in 0.3.0's code but
  not in its notes (TFP-245).
- **Baselines:** with `--baseline latest`, only failures an earlier run
  didn't have fail the build. Known and fixed tests are listed. A run is
  taken as `latest` only if it exited `0`, or was a first run
  (`--baseline latest` with no earlier run), failures included. One that
  failed on a new failure (even with `--report-only`), failed without
  `--baseline`, or couldn't run never is. A run with no recorded verdict
  (saved by the app, or before 0.3.0) is taken too. This was also in
  0.3.0's code (TFP-246).
- **In CI, no model writes tests**, and attack-shaped tests don't run
  until a site's ownership can be confirmed there (Phase 43, then
  TFP-249).

### Security

- fast-xml-parser 5.12.0 (from 5.11.2), for a Low advisory in its
  stop-node scan (GHSA-474x-hrwr-fgx4). A development dependency of the
  Allure reports only: it isn't in the app, the command or the image
  ([TFP-285](docs/decisions/dependency-upkeep-2026-11-08.md)).

## [0.3.0] — 2026-11-12

### Renamed: TestForge is now Mr Onion (0.3.0)

The app, its reports, the command, the settings, the data folder, the
GitHub repo and the Claude Code plugin all take the new name
([Phase 48](docs/decisions/phase-48-rename-to-mr-onion-decision-record.md)).
Ticket and test IDs, saved runs, baselines and site suites are unchanged.

- **The command is `mr-onion`** (`mr-onion run`, `npm run mr-onion`). The
  default output folder is `./mr-onion-out`. `testforge` and
  `npm run testforge` still work until 1.0: they print one line saying the
  name has changed, then run the same command with the same exit code.
- **Settings are named `MRONION_*`** in place of `TESTFORGE_*`, with the
  rest of each name unchanged (`MRONION_DATA_DIR`, `MRONION_OLLAMA_MODEL`,
  ...). The old names still work until 1.0, with one notice per setting
  naming both. If both are set, the new one wins, unless the new one is
  blank. Every setting Mr Onion sets for a run reaches its tests under both
  names, so a suite saved before the rename runs as it did, interactive tests
  included.
- **The data folder moves once.** On the first start, `%LOCALAPPDATA%\TestForge`
  becomes `%LOCALAPPDATA%\MrOnion` (macOS: `~/Library/Application Support/MrOnion`;
  Linux: `~/.local/share/mr-onion`). Your site suites, candidates and
  gap-writer settings move with it, and one notice says where they went.
  The runs the app lists are in the repo's `runs/` folder, which the move
  doesn't touch. A folder you set
  yourself (`--data-dir`, `MRONION_DATA_DIR` or `TESTFORGE_DATA_DIR`) is
  never moved. If the move can't happen (a file in the folder held open),
  the old folder is used and the next start tries again.
- **Generated suites say Mr Onion.** Their header, the setting they check
  (`MRONION_INTERACTIVE`), and the test data and probe routes they send to
  a site use the new name.
- **The local model's tag is `mr-onion-qwen7b`**, built from
  `ollama/Modelfile.mr-onion-qwen7b`. A model you built as
  `testforge-qwen7b` is used when the new tag is missing, and the
  generation record says so; `ollama cp testforge-qwen7b mr-onion-qwen7b`
  gives it the new name with no rebuild.
- **Reinstall the Claude Code plugin.** It is now `mr-onion-skills` in
  `mr-onion-skills-marketplace`. Once your checkout has the renamed
  marketplace, `testforge-skills@testforge-skills-marketplace` no longer
  resolves ("not found in marketplace"). Updating the marketplace isn't
  enough, as it keeps its old registered name; remove it and add it again,
  from your checkout's folder:

  ```sh
  claude plugin uninstall testforge-skills@testforge-skills-marketplace
  claude plugin marketplace remove testforge-skills-marketplace
  claude plugin marketplace add <your checkout>
  claude plugin install mr-onion-skills@mr-onion-skills-marketplace
  ```

  (In Claude Code, the same with `/plugin`.) The skills are the same twelve,
  and the repo's `.claude/settings.json` enables the new name.
- **The repo is `github.com/emil3663/mr-onion`.** Old links and clones
  redirect.
- **Going back to 0.2.x** reads only the old data folder, which has moved.
  Set `TESTFORGE_DATA_DIR` to the moved folder (`%LOCALAPPDATA%\MrOnion` and
  so on) so 0.2.x finds your site suites and candidates.

### Security

- Plane, MinIO and the local Toolshop copies answer on this machine only.
  MinIO's console and the Toolshop's MariaDB were open to the local network,
  with credentials that are defaults in a public repo
  ([TFP-260](docs/decisions/workflow-and-ci-backlog-2026-10-26.md)).
- Claude Code as the gap writer no longer loads this machine's CLAUDE.md,
  auto memory or hooks
  ([TFP-209](docs/decisions/post-phase-42-review-plan.md)).

### Changed

- A run's environment now passes on `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`
  and `NODE_EXTRA_CA_CERTS` when they are set. Mr Onion doesn't yet set
  Playwright's own proxy option, so this hasn't been shown to carry a run
  through a proxy ([TFP-209](docs/decisions/post-phase-42-review-plan.md)).

### Fixed

- Starting a run now clears `artifacts-<id>` folders left by interrupted runs:
  older than an hour, of no active run, and needed by no saved run. A folder
  whose saved run can't be read is kept
  ([TFP-242](docs/decisions/post-phase-42-review-plan.md)).
- A failed check on a shared page no longer lists its `error-context.md`
  twice, one link of which answered HTTP 400. Runs saved before this keep the
  broken link; the working one still serves the file
  ([TFP-243](docs/decisions/post-phase-42-review-plan.md)).

## [0.2.0] — 2026-10-31

The first tagged version.

### Which TestForge found this

- `/api/health`, each run's `run.json` and the report's last line now give
  the TestForge version and commit that ran it. Runs from before say the
  version wasn't recorded ([TFP-257](docs/decisions/workflow-and-ci-backlog-2026-10-26.md)).

### Security

- Next.js 16.4.3 (from 16.2.3), which fixes the 33 advisories on
  `next`, among them Proxy bypasses and remote code execution on
  Windows-hosted servers. The app's own
  dependencies have no known advisory, and the nightly fails if a high or
  critical one appears ([TFP-266](docs/decisions/workflow-and-ci-backlog-2026-10-26.md)).
- A `.rsc` or segment-prefetch spelling of an API path can't reach the API
  from another site or host: each is pinned in the regression suite
  (TFP-266).
- Code scanning moved to a committed setup that ignores frozen evidence:
  no alert is left open that isn't dismissed with a reason
  ([TFP-267](docs/decisions/workflow-and-ci-backlog-2026-10-26.md)).

### Fixed

- A link with no text whose address holds `"` or `\` no longer fails its
  check on TestForge's own error instead of the site's (TFP-267).
- DemoQA's suites go only to DemoQA itself, not to a host that merely
  contains its name, and a journey step's attribute name is escaped for
  CSS whatever it holds (TFP-267).
- Run ids are held inside the runs folder on every path, and a stray folder
  there is passed over (TFP-267).

### Run speed and honest capped runs (Phase 39)

- A page's read-only checks, from every area, share one visit of the page
  instead of loading it once per check; shared checks wait 2 s, not 5 s, for
  an assertion; a failing shared check keeps its trace, screenshot and the
  visit's video.
- A suite runs as several files across workers; data-changing tests run one
  at a time, after the read-only ones.
- Workers and request rate are set by host: a local host gets the machine's
  limit; any other host gets at most 3 workers sharing 5 requests per
  second, and timed checks (load, LCP, CLS, TBT) are Not run there, with
  the reason. The ownership confirmation (Phase 43) will lift the cap.
- The run record says where the run's time went.
- At most 3 workers on any host: 6 overloaded a modest local site and
  changed its results.
- On a capped host, a test the request cap starved is reported **Not run,
  "starved by the request cap"**, with its wait, not Failed; real defects
  stay Failed. Tests no longer fail with `AbortError` when their context
  closes while requests wait. The cap is proven at the server: never more
  than 5 arrivals in a second.
- Record: [`phase-39-run-concurrency-decision-record.md`](docs/decisions/phase-39-run-concurrency-decision-record.md).

## [0.1.0] — untagged starting point

*Not tagged (owner decision, 2026-10-28): Phase 39 completes before the
version stamp lands, so the first tag is `v0.2.0`. This entry stays as the
baseline it describes.*

Everything built from Phase 16 to Phase 42,
except Phase 39 (above). Before this, Phases 1–15 (April 2026) moved
TestForge from a FastAPI backend to Next.js ([history](docs/consolidation/README.md)).

### Security
- **The API answers only the tester's own pages on this machine.**
  TestForge listens on `127.0.0.1`, and every `/api/*` request is refused
  unless its `Host` is local, its `Origin` is TestForge's own, and a write is
  JSON. Before this, any device on the network, and possibly a web page open
  in the same browser, could make TestForge run code (TFP-261). See
  [`SECURITY.md`](SECURITY.md).
- Credentials for authenticated runs come only from environment variables,
  are redacted everywhere, and the signed-in session is deleted when its run
  ends (Phase 20).
- Child test processes get only the environment Playwright needs; no keys or
  tokens (Phase 42).

### Running a site
- **Local-only, Chromium-only, one Next.js app.** The FastAPI backend, the
  proxy layer and cross-browser projects are gone
  ([Phase 16](docs/decisions/phase-16-local-first-decision-record.md)).
- **Page types.** The crawl groups pages by address pattern and form
  signature; Standard tests one page of each type, up to 8, and the report
  names the types covered and skipped. A pasted list of URLs re-runs exactly
  those pages ([Phase 40](docs/decisions/phase-40-page-type-selection-decision-record.md)).
- **Standard and Comprehensive runs.** Standard is the critical working path.
  Comprehensive goes deep on one area; security (passive) and accessibility
  are built, the other areas are planned
  ([Phase 35](docs/decisions/phase-35-comprehensive-testing-decision-record.md)).
- **Three gates.** Read-only by default, behind a request guard; interactive
  when switched on; active (data-changing, attack-shaped) only behind an
  ownership confirmation, which isn't built yet, so active tests are Not run
  ([Phase 38](docs/decisions/phase-38-standard-run-gates-and-conformance-decision-record.md)).
- **Authenticated runs** through a configured automation account
  ([Phase 20](docs/decisions/phase-20-authenticated-testing-decision-record.md);
  [setup](docs/AUTOMATED_ACCOUNT_SETUP.md)).

### What gets tested
- Functional controls on read-only pages (sorts, filters, steppers, option
  lists, link destinations), every link on the selected pages, layout and
  overlap, images that don't render, spelling, keyboard order and grouping,
  read-only security probes and API fields with internal-sounding names
  ([Phase 41](docs/decisions/phase-41-check-gaps-decision-record.md)).
- Passive security headers, the axe WCAG 2.2 A/AA scan, baseline SEO, and
  performance graded in Core Web Vitals bands — a result that misses the
  target but isn't poor is an improvement, not a failure
  ([Phase 38](docs/decisions/phase-38-standard-run-gates-and-conformance-decision-record.md)).
- Every outbound dependency a page uses gets a failure-injection test
  ([Phase 18](docs/decisions/phase-18-integration-mapping-decision-record.md)).
- Paths and journeys through the site, opt-in per run
  ([Phase 19](docs/decisions/phase-19-path-journey-mapping-decision-record.md)).
- Measured on local copies of the Toolshop practice site with 37 known bugs
  in reach: Standard finds 30; with Comprehensive security and
  accessibility, 33.

### Reports and history
- **Honest coverage:** measured against everything the crawl and inspection
  found, with a "not tested, and why" section; runs saved to disk, survive a
  restart, and two runs of a site can be compared test by test
  ([Phase 17](docs/decisions/phase-17-run-persistence-decision-record.md)).
- **A coverage map**, element by element, and a gap list of what no test
  touches ([Phase 42](docs/decisions/phase-42-reusable-suites-and-gap-tests-decision-record.md)).
- A run's evidence is kept until its failures are shown fixed by a later run
  (TFP-198, GitHub issue #2).

### Reuse instead of regeneration
- Each site's Standard suite is saved and reused; only changed page types
  are regenerated, and a reused test that fails on a changed page is
  regenerated and re-run before it counts.
- A library of tests written against component patterns, applied to any
  site that has the pattern.
- Opt-in gap tests for uncovered elements, written by Claude Code (with its
  tools off) or a local model, kept as candidates and promoted to the
  library only with the tester's approval
  ([Phase 42](docs/decisions/phase-42-reusable-suites-and-gap-tests-decision-record.md)).

### Generation
- The deterministic template generator is the default and needs no API key.
- An optional local model (Ollama) fills only areas the template leaves
  empty, labelled and kept apart
  ([Phases 30–34, 36, 37](docs/decisions/README.md)). The OpenAI path exists
  but is parked (Phase 28).

### Also
- In-app help for non-technical users (Phase 26).
- The `testforge-skills` Claude Code plugin: 12 testing and engineering
  skills, usable without the app ([`skills/README.md`](skills/README.md)).

[Unreleased]: https://github.com/emil3663/mr-onion/compare/v0.7.1...HEAD
[0.7.1]: https://github.com/emil3663/mr-onion/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/emil3663/mr-onion/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/emil3663/mr-onion/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/emil3663/mr-onion/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/emil3663/mr-onion/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/emil3663/mr-onion/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/emil3663/mr-onion/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/emil3663/mr-onion/releases/tag/v0.2.0
