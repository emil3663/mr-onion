# Handover to Claude Code — after 0.7.0 (2026-12-25)

Only what the repo doesn't already say. Rules are in `CLAUDE.md`, `docs/QUALITY_GATES.md` and
`docs/WORKING_AGREEMENTS.md`. Phase 49's record and the next planning steps are in
`docs/decisions/phase-49-evidence-retention-decision-record.md` and `docs/HANDOVER_PLANNING_2026-12-25.md`.
The current work is `docs/decisions/phase-50-approved-suite-decision-record.md` (Phase 50, the approved suite), locked by
the owner on 2027-01-01 with Part 1's wireframes approved. It replaces TFP-338, which wasn't built. A fresh-context review
of the record comes first: the planning session checks its findings and writes the amendments, and TFP-339 isn't started
before the owner says so. TFP-337 is built after Phase 50's Gate A. No version tag before the phase is complete: TFP-333's
fixes don't reach sites with a saved suite yet. The batch before it, `docs/decisions/small-items-2026-12-25.md`, is merged
(TFP-333 to TFP-336), and nightly #109 passed on `51f0b63`.

*Lines that had gone out of date were corrected on 2027-01-01.*

## Where things stand

- **main has moved on from the release:** docs (PRs #190, #194 and #198), `60b9b44` (PR #191,
  `experimental.agentUpgrade: false`), then TFP-333 to TFP-336 with their evidence, `65bbe2e` to `de64e17`, and the docs
  after them. None of it is in a release yet (`CHANGELOG.md`, `[Unreleased]`).
  **0.7.0 is released**: tag `v0.7.0` (annotated, on `0ca554f`), image `ghcr.io/emil3663/mr-onion:0.7.0` with digest
  `sha256:61494f6a9f1d942a54d25eb608db726593f04861ef2058cc7611a3614fe143ba`,
  and the GitHub release, marked Latest. Nightly #100 passed on `0ca554f`, all six jobs.
- **The owner's pointers up to the small items are done:**
  - Close Phase 49: `9e56782` and `45cc6b0` (PR #187), issue #160 closed, and the merged tfp-306 and tfp-32x/33x
    branches deleted.
  - Release 0.7.0: PR #188, nightly #100, the tag, release-image run 51709690800 (it verified the image before
    publishing), the release, then an anonymous pull and one fixture run of the image with `--clean-evidence`.
  - After 0.7.0: a release note corrected (PR #190), the Next.js reminders off (PR #191), and D90 looked at, read only.
  - TFP-333 to TFP-336: PRs #195, #196, #197 and #199, merged by fast-forward on 2027-01-01 after the full suites on
    `b69edd8`.
- **Open PRs (2027-01-01):** Dependabot's, #90, #91, #94 and #201 (which replaced #193). Leave them alone unless the owner asks. #127 and #192
  are closed as replaced, by TFP-335 and TFP-336.
- **Branches:**
  - The merged ones are deleted, locally and on GitHub, the four tickets' among them.
  - Older local branches whose upstream is gone (tfp-309, tfp-318, tfp-319 parts, knip-sync-lock, release-0.6.0
    and others) predate this session. Leave them alone unless the owner asks.
- **Uncommitted:** nothing.
  - Not `AGENTS.md` any more: `next.config.ts` sets `experimental.agentUpgrade` to `false`, so `next dev` no longer
    adds its upgrade block, and the file stays clean. If `next dev` changes the `nextjs-agent-rules` block after a
    Next.js upgrade, commit that with the upgrade.
  - The planning session's changes in `..\mr-onion-docs` were committed when the owner asked. Later ones there aren't
    yours: don't commit, stash or reset them unless the owner says so.

## Safety rules in force

- **The evidence clean-up is on in the real `runs/`.** The owner approved it and ran the first real clean-up on
  2026-12-24. Never start a run on the real `runs/` from the app: once a run started through `POST /api/run` is
  saved, the daily clean-up runs if it's due, and it deletes evidence for real (`src/lib/run/evidence-cleanup.ts`,
  line 7).
- **Only GET requests touch the real `runs/`**, with a manifest taken before and after. Seven runs are pinned there
  (Phase 49 item 44); don't unpin them.
- Tests and live checks use a temporary runs folder and data folder. The image check used
  `--data-dir` in a temp folder.
- Don't tag, move or delete a tag, or follow upgrade reminders printed by `next dev` or `next build`, unless the
  owner says so.

## Running things on this machine

- **Docker:** check `docker info` first. After a restart Docker Desktop may be off, and then the sandbox items fail
  with "sandbox unavailable". Don't count on it still running.
- **Ports and build folders:**
  - `:3000` is the owner's: `next dev`, or `npm run app`, which builds into `.next-app`. Never use it.
  - `:3001` is the regression suite's own server. It is built into `.next` by `build:self-test`, with
    `reuseExistingServer: false`, so the port must be free.
  - `:3100` is where `next start --port 3100` serves your own build, for live GET checks.
  - `:4410` is the comparison fixture inside the image.
  - A build into `.next` while something is serving from `.next` breaks that server.
- **The suites' runner:** `benchmarks/2027-01-01-small-items-full-suites/full-suites.sh`, written again from Gate B's
  method; set the repo's path in it first. Its `--check` mode shows that a failure is recorded as one. The parts that matter:
  - Run one suite at a time, each as its own process, with full output to its own log outside the repo. Tests read
    `git status`, so logs inside the repo break them.
  - Make no retries, and carry on after a failure.
  - Set `PLAYWRIGHT_BROWSERS_PATH` to `%LOCALAPPDATA%\ms-playwright` and unset `MRONION_RUNS_ROOT`.
  - Timings on `b69edd8`: unit 21.5 min, regression 13.1 min, template 4 s. On `4b5b2d4`: 18.5 min, 15.6 min, 5 s.
- **Manifests of the real `runs/`:** from the repo root, `find runs -printf '%y %P %s %T@\n' | LC_ALL=C sort`, then
  its SHA-256.
  - The last value, before and after the full suites on 2027-01-01 and Gate B's alike, was
    `fd825471…ebe62`: 3,779 run folders, 11,709 files.
  - A cold `find` takes 4 to 4.6 min, which is slow but not blocked; a warm one takes 1 s.
- **Checking the published image** without signing in: point `DOCKER_CONFIG` at an empty temp folder holding `{}`
  as its `config.json`. In Git Bash, `docker run` with a bind mount needs `MSYS_NO_PATHCONV=1`. The fixture command
  is in `docs/CI_INTEGRATION.md` and `scripts/image/verify-image.mjs`.

## Mistakes and surprises worth not repeating

- **Docker was off** for the first four-spec run after a restart, and item 14 failed. Check it first.
- **Redacting home paths with a text read and write turned CRLF into LF** in the evidence files. Redact at the byte
  level, then compare the files with their sources.
- **Elapsed times in progress tables were wrong twice**, because they came from memory. Take them from the
  runner's `status.txt` stamps.
- **`node --test`'s spec reporter prints `✔` and `✖`**, not "ok". A monitor that greps for "ok" counts nothing.
- **A `cd` in a Bash call moved the session's working directory** into `benchmarks/`. Use absolute paths.
- **A PR touching `action/**` runs the "gate" check** (`action-gate.yml`, about 18 min). Plan for it on a release
  PR.
- **release-image prints the digest as `mr-onion@sha256:…`.** Confirm it from an anonymous pull's RepoDigest.
- **The image's OCI labels are the Ubuntu base's**: `org.opencontainers.image.version` is "26.04" and `created` is
  2026-11-06. Mr Onion's version and commit are in the env vars `MRONION_BUILD_VERSION` and `MRONION_BUILD_COMMIT`,
  and in the report's `producedBy`. This isn't fixed: D99.
- **The RTK hook rewrites some commands** (`ls` to `rtk ls`, among others), and auto mode then asks for the call
  again. Use `rtk proxy` for evidence.
- **A test that gives inspection's output straight to the generator misses what normalising drops** (TFP-333, and
  TFP-337's reason). Send it through `normalizeContentProfile`, as a real run does.
- **Search `benchmarks/` too for readers of a changed message or export**, not only `src/` and `scripts/` (TFP-334).

## Scratchpad evidence not in the repo

None is needed: what mattered is in `benchmarks/`.
