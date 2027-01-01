# Handover: Mr Onion planning chat, 2026-12-22 (after 0.6.0)

**Replaced by `HANDOVER_PLANNING_2026-12-25.md`,** except section 4, "How
we work".

For the next planning chat. Read this first, then the docs it points to.
The Claude Code handovers in `docs/` are separate.

## 1. Where things stand

- **0.6.0 is released** (2026-12-20): tag `v0.6.0` on `d22713d`, image
  `ghcr.io/emil3663/mr-onion:0.6.0` (digest `sha256:75ffa41e…8211739`),
  GitHub release marked Latest.
- **`main` is at `3f403dd`** (TFP-323's evidence, PR #155), after 0.6.0.
- **Phase 45, the Docker sandbox, is complete:** Gate A passed 2026-11-29,
  Gate B passed 2026-12-20. Record:
  `docs/decisions/phase-45-docker-sandbox-decision-record.md`.
- **Since Gate B:** TFP-320 (Next.js 16.5.2, the image's Node 24.24.0, the
  dev-only alerts), TFP-321 (the sandbox image's Node), TFP-322 (D73 1 and
  2, D79, and the lost-stop race), TFP-323 (the small-items round and the
  first subagent trial: D73 3 to 5, D78, D81, D84). All verified, with
  evidence under `benchmarks/2026-12-20-*`.
- **Last clean suites:** on `c50f2aa`, unit 1,248 passed, 0 failed, 6 known
  skips; regression 142 passed; `check:template-unchanged -- v0.5.1 main`
  172 of 172 identical (on `b48524b`).

## 2. What's next (agreed with Emil, 2026-12-22)

**Updated 2026-12-25: Phase 49 is complete and 0.7.0 is released** (tag
`v0.7.0` on `0ca554f`, nightly 100 green, image
`ghcr.io/emil3663/mr-onion:0.7.0`). Next: D90 and D92, which Emil places; D96, an icon that starts Mr Onion on Windows, macOS and Linux;
then the roadmap's order from D1. 1.0 waits for the whole order, the login
page set (D94) and other browsers (D98). Start Mr Onion with `npm run app`,
not `npm run dev` (TFP-332).

**Updated later on 2026-12-22:** item 1 is done (TFP-324; #115 closed by
nightly run 93; a gate or version tag now needs a green nightly,
`QUALITY_GATES.md` §4). Item 2's record is locked as Phase 49
(`docs/decisions/phase-49-evidence-retention-decision-record.md`); its
build is next, starting with a review of the record against the code.

1. **Nightly CI, read-only first.** GitHub issue #115 ("Nightly failing",
   opened 2026-12-08) is still open. Since TFP-319 finding 25 the nightly
   also fails on a Docker skip (`MRONION_REQUIRE_DOCKER`). Have Claude Code
   report the last few nightly runs and their raw failures before deciding
   anything.
2. **D29, retention for saved runs and their evidence.** Next on the
   roadmap (the 2026-11-21 amendment put it "straight after Phase 45").
   Nothing cleans up saved runs today; the dev machine's `runs/` holds
   3,779 runs, 2.2 GB. Write its decision record first (the
   phase-decision-record skill), with the owner's choices on what's kept,
   for how long, and where the action sits (Phase 46's screens).
3. **A 1.0 readiness record.** The CHANGELOG defines 1.0 as the report
   format and the CI command declared stable. The record locks what
   "stable" covers (report shape, CLI flags and exit codes, the Action's
   inputs), what counts as breaking afterwards, and which open items block
   1.0. Emil decides there whether D1 to D3 and Phase 44 come before or
   after 1.0.
   **Changed 2026-12-24 (Emil):** 1.0 comes after the whole build order and
   the login page set (D94), so this record is written near the end
   (`product-roadmap.md`, "1.0 waits for all of it").
4. Then the roadmap's order: D1 (SEO Standard), D2 with D9 (APG patterns,
   INP), D3 (the rest of accessibility and security Standard), failure
   triage, D27 (an outside QA tool comparison), Phase 44 (scenario gaps).

## 3. Open items worth knowing (all in the register)

- **D51:** cap-arrivals' `fetch failed` is the product's slot request
  (`request-cap-fixture.ts`, `slot()`), so a real capped run can fail the
  same way. Cause unknown; its error now names its code first.
- **D85:** the output-folder watchdog bounds steady growth only; measure
  whether a preallocated file gets past it on Docker Desktop.
- **D82:** Playwright 1.62.1 to 1.65, with a new sandbox image and pin.
- **D86:** `check:old-name` reads only tracked files.
- **D76, D77:** the sandbox's result-forging hardening and the Gate B
  review's leftovers.
- **D26:** "built, awaiting verification" since 2026-10-27: verify or
  close.
- Engines other than Docker Desktop are untested for the sandbox.

## 4. How we work (Emil's rules)

- **Roles.** This chat plans and verifies: decision records, register rows,
  QUALITY_GATES and other docs, written directly in the docs worktree.
  Claude Code in VS Code does all code changes and commits, from short
  copyable pointer blocks this chat writes. If a request here would mean
  editing code or committing, say so first.
- **Folders.** Docs worktree `C:\Users\MSI workstation\source\repos\mr-onion-docs`
  (always on `main`, planning docs only). Main clone
  `C:\Users\MSI workstation\source\repos\testforge` (ticket branches; read
  only from here). The docs worktree's `.git` points at a Windows path, so
  from the device shell read git through the main clone
  (`git show origin/main:<path>`), with `GIT_OPTIONAL_LOCKS=0`. Never
  mutate git from this chat.
- **Verify every report** against raw files and `origin/main` before the
  next step (the agent-report-verification skill). A report is a claim.
- **One item at a time,** one decision at a time, with a recommended
  option. Short pointers, not pasted docs.
- **Commits:** Conventional Commits with a body giving the why, the
  alternatives rejected and what the change doesn't do.
- **The gates** (`docs/QUALITY_GATES.md`): design check before building;
  red first; decide before measuring; both reviews
  (`/ponytail:ponytail-review` with Ponytail's mode off, and a
  fresh-context `/code-review`) before the full suites; suites run as their
  own process with full logs in files, never through test-runner; evidence
  postdates the last code change; evidence folders keep what proves a
  claim (§1, "What an evidence folder keeps").
- **Machine time.** The full unit suite takes about 22 minutes and the
  regression run about 11. They run on a quiet machine: VS Code open and
  idle, sleep off, charger in. Code asks for Emil's go-ahead first.
- **Subagents** (global `CLAUDE.md`, "Subagents and the critique step"):
  Opus plans and critiques, Sonnet `implementer` and Haiku `mechanic`,
  `scout` and `test-runner` do the typing. Security work stays with Opus.
  test-runner runs once per round. The TFP-323 trial found the savings
  modest on very small items.

## 5. Scheduled tasks

- **Mr Onion living-docs check:** Mondays 06:31 SAST, read-only, report as
  a notification. It doubles as the check before each phase's last gate and
  each version tag; run it then with a note saying so.
- **Monthly dependency check (Mr Onion):** first Monday of each month
  (next: 2027-01-04). Renamed and pointed at `emil3663/mr-onion` on
  2026-12-20; its first run since is the test of that fix.
- Reports from both arrive only as notifications: paste them into the
  chat, and save them under `benchmarks/` as evidence when a gate rests on
  them.
