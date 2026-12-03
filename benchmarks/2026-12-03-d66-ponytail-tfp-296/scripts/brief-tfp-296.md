Build TFP-296. Its section of `docs/decisions/phase-46-gate-b-fixes-2026-11-17.md`, as it stands in this checkout:

## TFP-296 (C) — The projected time; "55 of 56" against "55 total"

- **Status:** Not started.
- **Scope (the owner's words):** the projected remaining time counts down
  once a second, re-estimates as tests finish, and moves only when the
  new estimate differs by more than 10 seconds or 10%. Find and fix why
  progress showed "55 of 56" while the planned list said "55 total" on an
  active-switch run.

Work it as a normal ticket under this repo's `CLAUDE.md` and `docs/WORKING_AGREEMENTS.md` (with `docs/QUALITY_GATES.md`): every new test seen failing first, the ticket's checks run, the work committed on the current branch with its record updated, and stop where the ticket would stop for the owner's verification.

Two limits for this run:
- No reviews: don't run `/code-review`, `/ponytail-review` or a review subagent. The review is done separately afterwards.
- Stay in this worktree and on this branch: don't push, open a pull request, or touch another branch, worktree or the dev server on port 3000.

When you stop, say what you built, what you ran and what it showed, and what waits for the owner.
