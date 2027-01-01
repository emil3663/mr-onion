# Handover: Mr Onion planning chat, 2026-12-25 (after 0.7.0)

For the next planning chat. Read this first, then what it points to. It
replaces `HANDOVER_PLANNING_2026-12-22.md` for where things stand and what
is next; that file's section 4, "How we work", still holds.

## 1. Where things stand

- **0.7.0 is released** (2026-12-25): tag `v0.7.0` on `0ca554f`, nightly 100
  green, image `ghcr.io/emil3663/mr-onion:0.7.0`.
- **Phase 49 (evidence retention) is complete.** Record:
  `docs/decisions/phase-49-evidence-retention-decision-record.md`.
- **Last full suites,** on `b69edd8` (2027-01-01): unit 1,417 passed, 0
  failed, 7 known skips; regression 194 passed; template check 172 of 172
  identical.
- **Small items (2027-01-01):** `docs/decisions/small-items-2026-12-25.md`.
  TFP-333 to TFP-336 are merged and verified; nightly #109 passed on
  `51f0b63`, and no Dependabot or code scanning alert is open.
- **Next to build: Phase 50, the approved suite. Locked 2027-01-01,** with
  Part 1's wireframes: `docs/decisions/phase-50-approved-suite-decision-record.md`.
  The proposal beside it holds the reasons, the options not taken and the
  sources. A fresh-context review of the record comes first, its findings
  ruled on there, then TFP-339. It replaces TFP-338. **No version tag before
  the phase is complete:** TFP-333's fixes don't reach sites with a saved
  suite yet.

## 2. What's next (Emil's order)

1. Phase 50: Part 1 (TFP-339 to TFP-344), Gate A, TFP-337, Part 2 (TFP-345 to
   TFP-350), Gate B, the message to its users, the release. Part 2's screens
   are drawn before Part 2 is built.
2. **D96: an icon that starts Mr Onion** on Windows, macOS and Linux, web
   based, no terminal. It needs its own short decision record, with Emil's
   choices one at a time. Starting points are in the register's row.
3. The build order in `docs/decisions/product-roadmap.md`, from **D1, the
   SEO Standard set**. Emil has worked with SEO: use what he knows.
4. **1.0 waits for the whole build order,** the login page set (D94) and
   the other browsers (D98), decided 2026-12-24.

## 3. Worth knowing

- **The clean-up is on in the real `runs/`** (3,779 runs, 822 MB). A run
  started there from the app can delete evidence for real. Seven runs are
  pinned (Phase 49, item 44).
- **Start Mr Onion with `npm run app`,** never `npm run dev`, to test sites
  or judge its speed (Phase 49, item 55).
- **An outside integrator uses Mr Onion in their own product.** Emil has
  sent them a note on the changes up to 0.7.0, the API changes and the
  sandbox included. The next one goes when Phase 50 is ready for release,
  covers everything since, and asks for feedback. The name stays out of this
  public repo.
- **Not checked by anyone:** how a real screen reader speaks Site lookup's
  messages.
- **About 40 smaller open items** in the register have no place yet; they
  are sorted when the 1.0 readiness record is written.

## 4. How we work: what changed since the last handover

- **One pointer at a time, everything pending merged into it,** so Emil
  pastes once.
- **Commands for Emil** are exact PowerShell, with the folder change when
  one is needed.
- **Check a pointer's own claims too.** This session's faults that reached
  Emil came from instructions, not only from the build: measuring speed in
  a script instead of the way he runs it, sending him to `npm run dev`, and
  a release note about a fault no released version had.
- **A new screen's wait is part of its design:** what it says while it
  works, tried on a folder the size of the real one.
- **The device shell** can time out on `runs/`; read it in small pieces.
  Its git needs
  `--git-dir=../testforge/.git/worktrees/mr-onion-docs --work-tree=.` in
  the docs worktree, and `GIT_OPTIONAL_LOCKS=0`.
