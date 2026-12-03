# D66 stage 1: TFP-296 built with Ponytail `off` and at `full`

The evidence behind D66's stage 1. The summary, the result table and the
verdict are in the register's "D66, stage 1" note
(`docs/decisions/deferred-work-register.md`); this folder is what they rest on.

- **What was run:** TFP-296 built twice from `4001090`, one build after the
  other, each by a fresh headless Claude Code session (`claude -p`,
  `claude-opus-5-5`, auto permissions) in its own worktree. Both sessions got
  the same brief. The Ponytail build was switched to `full` before the brief and
  back to `off` after it, in the same session. A coin flip labelled the builds X
  and Y, and the owner scored both before the mapping was revealed: **X was
  Ponytail `full`, Y was `off`.** The worktrees and branches were deleted
  afterwards. The two commits are kept here as text.
- **Not included:** the raw session logs (about 1 MB each). Home paths are
  shown as `<home>` and the Windows username as `<user>`.

## The files

- `mapping-tfp-296.txt`: the blind mapping as written by the second coin flip.
  The first flip was discarded after it showed in a tool result.
- `results/`
  - `time-cost.txt`: `measure.mjs`'s output, giving the time, cost, turns and
    tokens of each build's brief turns. These are the register's time and cost
    figures. Its "API" column isn't comparable between the two builds (it
    totals differently when a session resumes several times), so the register
    leaves it out.
  - `session-results-x.json`, `session-results-y.json`: every result event each
    build session gave, with the start and finish times written by the driver.
    In X, messages 1 and 3 are the mode switches ($0.148 and $0.057).
  - `commits.txt`: each build's commit (`448dab0`, `e1ba47b`) with its message
    and `git show --stat`. These carry the diff sizes and the red-first evidence
    each build quoted.
  - `checks-x.log`, `checks-y.log`: exit codes of the related unit tests, `tsc`,
    eslint on the changed files, and `check:old-name`, rerun after the builds.
  - `regression-x.log`, `regression-y.log`: the related unit tests' counts, the
    `build:self-test` step, and the affected regression specs (`sections`, plus
    X's new `run-progress-ui`), with every test's line.
- `reviews/review-x.md`, `reviews/review-y.md`: each blind `/code-review high`
  session's final output, unchanged. Each was given only the brief and its
  label. Y's finding 8 comes from the setup: the brief barred reviews inside
  the builds.
- `scripts/`
  - `brief-tfp-296.md`: the brief both builds received.
  - `drive-build.mjs`: runs one build session. It reads the mapping itself, so
    its log never names the label. A message counts as finished only after a
    result, no background tasks, and 60 s of quiet.
  - `watch-run.sh`: the progress watch, which reads only the run's log.
  - `measure.mjs`: produces `results/time-cost.txt`.
  - `checks.sh`, `regress.sh`, `review.sh`: the reruns and the blind reviews.
