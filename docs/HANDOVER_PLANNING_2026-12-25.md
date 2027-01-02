# Handover: Mr Onion planning chat, 2026-12-25 (after 0.7.0)

For the next planning chat. Read this first, then what it points to. It
replaces `HANDOVER_PLANNING_2026-12-22.md` for where things stand and what
is next; that file's section 4, "How we work", still holds.

## 1. Where things stand

- **0.7.1 is released** (2027-01-02): tag `v0.7.1` on `e5fab6c`, image
  `ghcr.io/emil3663/mr-onion:0.7.1`, advisory GHSA-8hh8-rgjx-f259. It is a
  security fix only, built on 0.7.0: text from a tested page could run as code
  in versions 0.2.0 to 0.7.0. The same fix is on `main` (PR #205, `a2f2281`).
- **What Emil decided for it:** it went out ahead of Phase 50; its nightly and
  Action gate ran after the tag, this once; and `main` may change a saved
  suite's healthy tests until Phase 50 is complete. On `main` the fix writes an
  unedited saved test again when its statements differ from the generator's,
  which includes what TFP-333 changed. So no version is tagged from `main`
  before Phase 50 is complete.
- **Learned:** the advisory was public for about 11 hours before `main` had
  the fix, because CodeQL's three alerts (false alarms, dismissed with their
  reasons) were first seen on PR #205. Next time, plan for that check before
  the advisory is published.
- **Phase 49 (evidence retention) is complete.** Record:
  `docs/decisions/phase-49-evidence-retention-decision-record.md`.
- **Last full suites,** on GitHub, on `a2f2281` (2027-01-02): nightly #111,
  unit 1,440 passed, 0 failed, 8 known skips, template check 172 of 172
  identical; regression run #5, 194 passed. The nightly's unit job took 28 min
  40 s, against 22 to 25 before: compare it with the next one.
- **Small items (2027-01-01):** `docs/decisions/small-items-2026-12-25.md`.
  TFP-333 to TFP-336 are merged and verified; nightly #109 passed on
  `51f0b63`, and no Dependabot or code scanning alert is open.
- **Next to build: Phase 50, the approved suite. Locked 2027-01-01,** with
  Part 1's wireframes: `docs/decisions/phase-50-approved-suite-decision-record.md`.
  The proposal beside it holds the reasons, the options not taken and the
  sources. It replaces TFP-338. Its fresh-context review is done (2027-01-01);
  its findings are with the planning session. Emil rules on five of them, one
  at a time, then the amendments go into the record, then TFP-339. **No
  version tag from `main` before the phase is complete.**

## 2. What's next (Emil's order)

1. Phase 50: the five rulings and the record's amendments, Part 1 (TFP-339 to TFP-344), Gate A, TFP-337, Part 2 (TFP-345 to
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
  sandbox included, and has told them about the security problem 0.7.1
  fixes. The next note goes when Phase 50 is ready for release,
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
