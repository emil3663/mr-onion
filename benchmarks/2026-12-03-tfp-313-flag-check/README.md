# TFP-313: the proof run and the plugin probe (2026-12-03)

TFP-313 makes the gap writer check that its Claude Code CLI still lists every
no-tools flag before each generation's first call. This folder holds the
evidence for the ticket's recorded proof run and the plugin probe that went
with it. The summary, and the owner's rulings on it, are in TFP-313's
As-built in the Phase 45 record
(`docs/decisions/phase-45-docker-sandbox-decision-record.md`).

- **What ran:**
  - Mr Onion at `d82c926`, with Claude Code 2.1.335 and Ponytail 5.3.3
    installed, mode `off`, no mode flags set. Windows, 2026-12-03.
  - The clean local Toolshop (`sprint5`, `http://localhost:4200`).
- **What's left out:** the raw logs. They held session ids, the account's
  connected MCP servers, and local paths. The files here keep only the fields
  that are evidence. Home paths are shown as `<home>`, the Windows username as
  `<user>`, session ids as `<session-id>`.

## The proof run

One real generation through `POST /api/generate` (called in-process, as the
unit tests call it). It had its own data folder and `MRONION_GAP_LIMIT=1`,
with Claude Code as the site's gap writer. `MRONION_CLAUDE_COMMAND` pointed
at a recorder (`scripts/record-claude.mjs`). The recorder ran the real
`claude` with exactly the arguments and stdin it was given, passed its output
through unchanged, and logged it.

- `proof-run/claude-calls.json`: every CLI call the gap writer made, in order.
  - **The check's `--help`** (exit 0). The help text isn't kept: its SHA-256
    is, and `sameAsTheTestFixture` shows it was byte-identical to
    `src/test-support/claude-help-2.1.335.txt`.
  - **Two model calls,** each carrying all five no-tools flags: the gap test,
    then its candidate (resuming the session). Each has the prompt's opening,
    the model's whole answer, the cost, and a count of "ponytail" in the
    call's full output: 0 for both.
- `proof-run/generation.json`: the generation's gap-writing record (1 of 39
  gaps asked, 1 saved, 1 candidate added, $0.078) and the report's sentence.

## The plugin probe

With Ponytail's mode `off`, its hooks print nothing whether or not they run.
So the proof run alone can't show that `--safe-mode` keeps them out. The
probe shows it directly (`scripts/probe.sh`):
- **What it ran:** the gap writer's five flags with `--output-format
  stream-json --verbose --include-hook-events`, from an empty folder, with
  and without `--safe-mode`.
- **What it read:** `scripts/probe-read.mjs` read the output, and only the
  fields below were kept.

- `plugin-probe/safe-mode-on.json`: no hook ran.
- `plugin-probe/safe-mode-off.json`: `SessionStart:startup` and
  `UserPromptSubmit` ran, Ponytail's two hook events (both printed nothing:
  mode `off`).
- In both, the `init` event lists `ponytail` among its plugins, and no other
  `init` field names it. Owner ruling (2026-12-03): accepted. Its hooks don't
  run under `--safe-mode`, and its skills, commands, tools and MCP servers
  are blocked by the other four flags.

## The scripts

- `scripts/record-claude.mjs`: the recorder.
- `scripts/proof-run.mts`: the proof run.
- `scripts/probe.sh`: the probe, as run.
- `scripts/probe-read.mjs`: reads a probe's output.

They are as run, with paths replaced. Run them from the repository root; the
proof run needs the local Toolshop up and Claude Code signed in.
