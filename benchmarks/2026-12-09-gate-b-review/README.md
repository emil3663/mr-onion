# Phase 45 Gate B: independent review evidence (2026-12-09)

Scope: `docs/decisions/phase-45-gate-b-review-scope.md` (approved by Emil,
2026-12-09; merged to `main` as `d185e55`, PR #123).

- **Range:** `v0.5.1` = `f4020cf` to `398c9bf`
  (`398c9bf7b19cf8ff058f72ef1d0ffbb02ad648d8`).
- **Code in scope:** `src/`, `sandbox/`, `scripts/`, `tests/`, `package.json`, `knip.jsonc`:
  88 files, +8,578 / −562 (`git diff --shortstat f4020cf 398c9bf -- …`). The scope said
  "92 files, about 8,600 lines added" at the time of writing.
- **Status:** raw, not verified. Stopped for the planning session's verification.
  No tests were run and no code was changed.

## What's here

| Path | What |
|---|---|
| `findings.md` | The 10 reviews merged into one table, duplicates folded, sources listed. Rulings are blank. |
| `output/zN-ponytail.md`, `output/zN-code-review.md` | Each review's final text, as returned. |
| `raw/*.jsonl` | Each session's full stream-json transcript (every tool call and result). `raw/*.err`: stderr (all empty). |
| `raw/z4-ponytail-smoke.jsonl` | The smoke session that tested the sandboxing before the real runs (Haiku). |
| `inputs/zone-N-brief.md` | The exact text each review got as its appended system prompt. |
| `inputs/common-brief.md` | The part shared by all five briefs. |
| `inputs/zone-N-files.txt` | The files in each zone's diff. |
| `inputs/range.diff` | The whole range's code diff, given to every review. |
| `scripts/` | `zones.mjs` and `map-tests.mjs` (test-to-zone mapping), `build.sh` (review copies), `run-review.sh` (one session). |
| `commands.txt` | The exact command line of every session, with its working folder. |
| `started.txt`, `done.txt`, `pids.txt` | Start time, each session's exit code and end time, and the PIDs. |

## How the reviews were run

- **Reviewers:** per zone, `/ponytail:ponytail-review` and `/code-review high`, each in
  its own fresh `claude -p` session (Claude Code 2.1.336, model `claude-opus-5-5`, from
  each transcript's init line). That makes 10 sessions, all run at once.
- **Ponytail's mode off:** `PONYTAIL_DEFAULT_MODE=off` for all 10 sessions. Ponytail 5.3.3's
  activation hook then skips activation. The smoke session reported no Ponytail mode
  in context.
- **Pointing at the range:** neither skill takes a commit range. `build.sh` therefore makes
  one history-free copy per zone from `git archive 398c9bf`. The copy's working tree is
  `398c9bf`, and its only commit has that zone's files as at `f4020cf`, so the uncommitted
  diff is exactly the zone's diff over the range. Each copy was checked: its
  `git diff` and `git diff HEAD` have the same `git patch-id` as
  `git diff f4020cf 398c9bf -- <zone files>`. New files are intent-to-add.
- **Read from a separate worktree:** a detached worktree at `398c9bf`
  (`..\mr-onion-gate-b-review`) was the source. The TFP-318 branch and its prepared
  runs weren't touched.
- **Kept away from the reviews** (scope: never the record's reasoning, tickets or other
  reviews):
  - Left out of the copies: `docs/`, `benchmarks/`, `CHANGELOG.md`, `TEST_PLAN.md`,
    `CLAUDE.md`, `AGENTS.md` and `.claude/`.
  - No git history: the copies have one neutral commit, so commit messages aren't
    readable.
  - Reading anything under `C:/Users/MSI workstation/source/` was denied, which covers
    the docs worktree and the main repo.
  - `--setting-sources project`, so neither user settings nor hooks loaded. Ponytail was
    loaded with `--plugin-dir`. `--strict-mcp-config`, so no MCP servers.
- **Read only:** `--permission-mode dontAsk`, so any tool not listed is refused:
  - Allowed: Read, Grep, Glob, subagents, skills, and only `git diff`, `status`, `show`,
    `grep`, `ls-files`, `blame` and `log`.
  - Denied: Edit, Write, web access and PowerShell.
- **The smoke session** (`raw/z4-ponytail-smoke.jsonl`) confirmed:
  - reading the scope document in the docs worktree was denied;
  - `npm --version` was denied;
  - `git diff --stat HEAD` showed zone 4's 10 files;
  - the ponytail-review skill was present;
  - `docs/` was absent.
- **What each review got:** its zone's diff, the acceptance criteria and its zone's
  questions (the focus), plus the zone map, all six criteria and the whole range's diff
  (the whole picture). The scope's text was copied verbatim. The six criteria are the
  record's Acceptance Criteria section, lines 297–346, including its 2026-12-03 and
  2026-12-04 amendment paragraph.
- **Known items** (scope, "Known, not to be raised again") weren't given to the reviews.
  They were matched while merging, and none matched.

## Placement choices to check

- **Changed files that aren't in a zone's list** went to the zone whose code they import
  (`scripts/map-tests.mjs`). Two deleted tests went to zone 1, by their old imports. The
  rest went by subject:
  - zone 1: the `route.*` and `cap-*` tests, `scripts/template-unchanged/compare.*`,
    `recorded-run.ts` and `request-guard.spec.ts`;
  - zone 2: `docker.ts`;
  - zone 3: `comparison-fixture.ts` and `request-guard.spec.ts`;
  - zone 4: `run-progress-ui.spec.ts`.
- **A test used by several zones** is in each of their diffs. `package.json` and
  `knip.jsonc` are in every zone's diff.

## Numbers

| Review | Turns | Minutes | Cost (USD) |
|---|---|---|---|
| z1 ponytail | 55 | 6.2 | 3.63 |
| z1 code-review | 2 | 6.5 | 2.92 |
| z2 ponytail | 34 | 4.6 | 1.95 |
| z2 code-review | 2 | 5.4 | 2.09 |
| z3 ponytail | 26 | 5.2 | 2.06 |
| z3 code-review | 8 | 8.1 | 2.74 |
| z4 ponytail | 26 | 4.0 | 1.63 |
| z4 code-review | 2 | 5.3 | 2.13 |
| z5 ponytail | 34 | 4.0 | 1.89 |
| z5 code-review | 4 | 4.6 | 2.03 |

All 10 ended with `success`, exit code 0 and empty stderr. Wall time was 11:17:20 to
11:25:02. Costs and times are from each transcript's final `result` line; `/code-review`'s
turn count leaves out its subagents' turns.

## Notes on the runs

- **`git diff` refused in four `/code-review` sessions.** They said Bash was denied: their
  `git diff` calls were wrapped as `cd … && git diff …` or used `origin/HEAD`, and only bare
  read-only git commands were allowed. Each read its zone's part of `inputs/range.diff`
  and the files instead, which is the same diff.
- **z5-cr** says it spot-checked its findings 1, 2 and 8 itself and didn't re-read the rest.
- **z1-cr** says it didn't report path by path on its zone's first question.
- **X1 in `findings.md`** comes from the copies leaving out `benchmarks/`; the file exists
  at `398c9bf`.
