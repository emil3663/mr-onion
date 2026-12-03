# D61 — The Skills Alignment Run

Date: 2026-12-03
Scope: every skill available to Mr Onion's work (the repo's plugin under
`skills/`, Emil's account skills, and the four R6 adopted from Martin's
proposals), checked against what has been built and the lessons learnt since
R6 (`r6-skills-relook-2026-10-20.md`). Each skill is marked still true, to
update, or to retire. Also D61's pre-build design check, and a recommendation
on D67.

Status: **Done by the planning session (2026-12-03). Account-skill updates
proposed to the owner; repo items registered (D72).**

## Lessons checked against

From the register's D61 note, and from TFP-230, TFP-312 and D66 (2026-11-30 to
2026-12-03):

1. Verify against committed files and raw logs, not the report.
2. A phase's last gate gets an independent review; since D60, two different
   reviewers (`/ponytail-review` and a fresh-context `/code-review`) for a
   phase's last gate and every security ticket, both before the full suites.
3. Each gate's evidence includes a full local regression run, after the last
   code change.
4. A PR is green only when every check passes, CodeQL's alert check included.
5. Planning chats write only in the docs worktree and run no git that changes
   anything.
6. A code check is a first filter, never complete (TFP-292); model-written code
   runs only in the sandbox (Phase 45).
7. Public docs about a security fix wait for its advisory.
8. **New:** attack a trust boundary, don't only confirm it. TFP-230's
   verification tested a model's titles escaping their quotes, not its bodies
   escaping their tests (TFP-312).
9. **New:** check each layer of a defence on its own; a layer that checks
   against data the attack can write isn't independent (TFP-312's round 2).
10. **New:** a design check before building, scaled to risk; a new owner
    decision mid-build stops for a consequences check (owner, 2026-12-03).
11. **New:** a test that needs a service (Docker) skips with its reason
    locally, but a CI job that needs it must fail on that skip (D65).
12. **New:** timing tests fail when the local machine is busy and pass on a
    quiet CI runner (D23, D50, D51, D64): a loaded laptop can be slower than CI.
13. **New:** a comment that describes a security property is a claim, and can
    be false (`provenance.ts`, TFP-312).
14. **New:** a tool's "not available" is not proof of what's installed; check,
    and ask (TFP-312's `/ponytail-review`).

## Verdicts

### Emil's account skills, Mr Onion's process

| Skill | Verdict | Why |
| --- | --- | --- |
| `phase-decision-record` | **Update** (proposed) | Adds the pre-build design check (lesson 10) to "From draft to locked", and an "Invariants and attacks" section to the full shape |
| `agent-report-verification` | **Update** (proposed) | Adds lessons 8, 9, 14 and the evidence-order check; the generic method missed TFP-230's body escape |
| `implementation-backlog` | **Update** (proposed) | Adds a risk class per ticket, which decides whether the pre-build check applies, and attack tests in a security ticket's acceptance criteria |
| `test-suite-isolation` | **Update** (next batch) | Lessons 11 and 12: its timing note says CI is slower than a laptop; here the busy laptop was slower |
| `verified-release-pipeline` | **Update** (next batch) | Lesson 11: a CI job's required service missing must fail the job, not skip into green |
| `repo-claim-audit` | **Update** (next batch) | Lesson 13: code comments that state a guarantee are claims to audit |
| `wsl-docker-windows-setup` | **Update** (next batch) | `docker info` before any full run; Windows Update restarts leave Docker Desktop stopped (TFP-312's first unit run) |
| `conventional-commits` | **Keep** | Matched by every commit this week; both D66 builds ran past the ~50-character subject, which the skill already says |
| `deferred-work-triage` | **Keep** | The register's use since R6 (D24 to D72) follows it |
| `behavior-preservation-verification` | **Keep** | Unchanged judgement; `check:template-unchanged` used as it says |
| `test-plan-doc` | **Keep** | RUN-106 to RUN-116 follow it |
| `playwright-stability-hardening` | **Keep** | Unchanged judgement |

The other account skills (Ebora, the PWA, Firebase, Capacitor and Android
ones, and the built-in document and browser skills) aren't about Mr Onion's
process and weren't checked against these lessons.

### The repo's plugin (`skills/`)

R6's verdicts still stand as judgements, but **none of R6's four tickets was
built** (TFP-236 to TFP-239: no commit names TFP-237 or TFP-238; TFP-239
appears only in R6's own record; TFP-236 only there and in `6d82c2e`'s body
(TFP-250), which mentions the gap TFP-236 exists for without building it). So:

| Skill | Verdict | Why |
| --- | --- | --- |
| `write-playwright-test` | **Update** (TFP-238, unbuilt) | Unchanged since 2026-09-16; still the Phase 17 categories |
| `crawl-and-classify-pages` | **Update** (TFP-237, unbuilt) | R6's method-plus-pointer rewrite not done |
| `honest-coverage`, `dont-stub-what-you-prove`, `failure-mode-tests`, `find-the-hidden-platform`, `regression-safety-net`, `plan-to-specs` | **Keep** | As R6 |
| `code-structure`, `refactor-audit`, `observability-check`, `reliability-audit` | **Keep** | As R6 |
| Martin's `sre-testing`, `sre-agents`, `sre-overload`, `sre-release` | **Adopt** (TFP-236, unbuilt) | Still in `skills/proposed/`, outside the plugin |

All four are in register item D72, placed after Phase 45.

### The plugin's install

Claude Code's plugin errors show `testforge-skills@testforge-skills-marketplace`
not found. The repo renamed its marketplace and plugin on 2026-11-28 to
`mr-onion-skills-marketplace` and `mr-onion-skills`
(`.claude-plugin/marketplace.json`, `skills/.claude-plugin/plugin.json`), and
`.claude/settings.json` enables the new names. The error is the old names left
in Emil's own Claude Code settings. Fix (owner, in Claude Code): `/plugin`,
Errors, remove `testforge-skills`; `/plugin marketplace remove
testforge-skills-marketplace`; then confirm `mr-onion-skills` loads in a session
started in the repo. Unconfirmed until then: whether the repo's plugin loads at
all since the rename.

## D67: the gap writer's self-updating CLI — recommendation

The `claude` on the PATH updates itself (2.1.311 on 2026-12-01, 2.1.334 on
2026-12-02), so a one-off check of TFP-202's flags doesn't last. Pinning a
version means turning off updates for Emil's own Claude Code too. **Recommended
instead:** the gap writer checks `claude --help` once per process for each flag
in `CLAUDE_NO_TOOLS` and refuses to write gap tests if any is missing (fail
closed, with the missing flag named), with a unit test of that check. Plus one
real gap-writer call with Ponytail installed, showing no Ponytail output in the
answer, to prove `--safe-mode` keeps a plugin's hooks out. Both before TFP-231
runs the gap writer on real sites. **[for Emil]**

## The pre-build design check

Written into `QUALITY_GATES.md` section 4 ("A design check before building,
scaled to risk") and, with lessons 8, 9 and the evidence order, into section 5
(items 12 to 14). Proposed into the `phase-decision-record` and
`implementation-backlog` skills. First used on TFP-231.
