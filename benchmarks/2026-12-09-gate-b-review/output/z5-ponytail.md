**What this change does:** Before each generation's first call, the gap writer now runs the configured `claude --help` and confirms that all five no-tools flags (`--tools`, `--disallowedTools`, `--strict-mcp-config`, `--disable-slash-commands`, `--safe-mode`) are listed as real flag lines in the Options section. If any flag is missing, or `--help` fails, prints nothing, takes more than 30 s, or the CLI can't be started, the writer refuses every call for that generation. The reason goes into the report, and no gap is marked as tried. The program, the flags and the spawn logic now live in one module (`claude-cli.ts`), so the check and the real calls use the same program, from the same folder.

**Your zone's two questions:**
- **Is every flag checked once per generation, and does the check fail closed?** Yes. The check and the calls both take their flags from `CLAUDE_NO_TOOLS`. Every call waits for the check, so skipping the preflight in `write.ts` still can't reach a CLI that failed it. A changed help layout (other indent, no Options section, colour codes, a description line that mentions a flag) makes flags count as missing, never as present. I found no way past the parser.
- **Can the writer start with fewer flags than the check verified?** Not by dropping flags. But it can start with extra flags placed in front that undo them, which the check never looks at (finding 1).

## Should fix

1. **Zone 5 · Medium · Flags in the command setting can undo the no-tools flags, and the check never looks at them** (`src/lib/gap-writer/claude-cli.ts:29-37`, `:44-46`; `src/lib/gap-writer/flag-check.ts:107-114`)
   - **What this is:** `MRONION_CLAUDE_COMMAND` holds the program and its "first arguments". These go in front of `-p … --tools "" … --safe-mode` on every call, and in front of `--help` during the check.
   - **Problem:** The check only asks whether the help lists the five flags. It never looks at the first arguments. Example: with `["claude","--mcp-config","servers.json"]` the check passes, and the help's own text says `--strict-mcp-config` then means "only use MCP servers from --mcp-config". So MCP server commands start on the host. `--tools <tools...>` takes several values, so `["claude","--tools","Bash"]` may add to the later `--tools ""` instead of being replaced by it. `--settings`, `--plugin-dir` and `--dangerously-skip-permissions` can be added the same way. This needs someone to set the variable, but that is exactly the silent drift this check exists to catch (the code itself mentions an `npx claude` wrapper).
   - **Fix:** In `checkClaudeFlags`, after reading the help, refuse when any first argument is a flag that this help lists: `const [, ...first] = claudeCommand(); const extra = first.filter((a) => flagsInHelp(help.stdout).has(a.split("=")[0]));`. If `extra` is not empty, return it as the problem. That is about 4 lines plus one test. Wrappers like `npx claude` and the test stand-in (`node fake-claude.mjs`) still work.
   - **If we skip it:** A wrong setting gives the writer MCP servers, hooks or tools while the report says the flag check passed.

2. **Zones 5 and 2 (container) · Low · Gap-writer and candidate tests now need Docker but skip only when Chromium is missing** (`src/lib/gap-writer/gap-writer.test.ts:116`; `src/lib/candidates/candidates.test.ts:97` and the five tests after it)
   - **What this is:** Since TFP-230, `runGapSpec` (zone 1/2) runs every gap check through `runInSandbox`. These tests dropped their `heldBack` skip, and none of them added `dockerSkipReason()`.
   - **Problem:** On a machine with Chromium but no Docker, each gap check returns "failed" with the sandbox-unavailable reason. Then `saved === asked` in "opt-in on" fails, and so do the candidate tests. They go red instead of skipping with a reason, unlike the zone 2 tests. Nightly (Linux, Docker present) is not affected.
   - **Fix:** Use `skip: needsChromium || needsDocker` with `const needsDocker = dockerSkipReason();` in both files. Leave the attack-6 test without it, since it passes without Docker.
   - **If we skip it:** Local `npm run test:unit` without Docker shows failures that look like gap-writer bugs.

## Nice to have

3. **Zone 5 · Low · One check per generation leaves a gap if the CLI updates itself mid-generation** (`src/lib/gap-writer/writers.ts:169`)
   - **What this is:** `checked ??=` keeps the first result for the whole writer, which means one generation.
   - **Problem:** A generation with `GAP_LIMIT=50` makes many calls, each followed by a sandbox check of up to 3 minutes, so it can run for hours. If Claude Code updates itself during that time to a version where a flag is still accepted but no longer listed, later calls go ahead without being checked. A version that drops the flag completely probably fails with "unknown option", which already fails closed, but I could not confirm that.
   - **Fix:** If the owner wants it, check before every call: in `call`, run `checkClaudeFlags({ cwd })` without the memo. It costs one `--help` (about a second) per call that already waits for minutes. Otherwise leave it: once per generation is what the ticket asks for.
   - **If we skip it:** A long generation can outlive the check that allowed it.

**Tests that could fail to go red (your zone's part):** `flag-check.test.ts` has no skips apart from the POSIX wrapper case. On Windows that case is skipped and the `.cmd` hang case covers it, and it runs nightly on Linux. `hardening.test.ts` "the call" has no skip and pins the exact flag list and its order. The attack-6 test (the CLI changing between generations, checked again each time) skips only without Chromium, and nightly installs Chromium. I found no assertion that can't fail. The captured `claude-help-2.1.335.txt` is fixed on purpose: no test ever runs a real `claude --help`, so the live check in production is the only guard against a real CLI change.

**Redundant code:** none worth removing.

Verdict: fix 1 first. 2 is cheap; 3 is the owner's call.

Not checked: how the real Claude Code CLI handles a repeated `--tools`, unknown flags, or `--settings`/`--plugin-dir` together with `--safe-mode`. Per the read-only rules, nothing was run.