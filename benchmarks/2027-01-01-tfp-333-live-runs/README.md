# TFP-333's live runs, before and after, by test name (2027-01-01)

TFP-333 changed how a control's role is recorded, and two usability checks (`docs/decisions/small-items-2026-12-25.md`).
Its acceptance criteria ask that Mr Onion's own page loses its two false failures and that neither Toolshop copy gains
a failure that isn't real. Equal totals don't show that, so the tests are compared by name.

**Result: no test fails after that didn't fail before, on any of the three sites.**

| Site | Tests before | Tests after | Failed before | Failed after | Failing in both | No longer failing | Newly failing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Mr Onion's own page | 96 | 95 | 25 | 23 | 23 | 2 | 0 |
| Toolshop, clean | 354 | 355 | 17 | 17 | 17 | 0 | 0 |
| Toolshop, with-bugs | 365 | 365 | 62 | 62 | 62 | 0 | 0 |

- **No longer failing, both on the own page:** "form element check: on [input]" and "usability: on [input] uses
  non-generic guidance text". These are D90's false failures. No other test of the same name changed its result, on
  any site.
- **Removed, on all three:** "usability: primary actions are reachable without scrolling at desktop viewport" (Passed
  before).
- **Added, on both Toolshop copies:** "usability: a form's submit button is reachable without scrolling at desktop
  viewport (recorded as a finding when not)" (Passed, no finding).
- **Added, on clean only:** the guidance check on the sort box, which only an `aria-label` names (Passed).

`names.md` lists every failing test before and after, and every test added or removed. `records/` holds each run's
tests with their results, each failure's message (its first 400 characters) and the findings.

## What was measured

- **Before:** `65d0d1b`, `main` at the time.
- **After:** `a7981cb`, TFP-333's commit before its message was finished. Its tree, `e499969`, is the same as `4dd90ea`'s.
  After the rebase of 2027-01-01 that commit is `65bbe2e`, which differs from it only under `docs/`.
- Each run's own record names its commit (`producedBy`), copied into `records/`.
- **The sites:** the own page was one build, served on 127.0.0.1:3107 for both runs; the app's pages are the same in
  both commits. The Toolshop copies are `scripts/toolshop-local/` at its pinned commit, `5a6ccc26`.

`scripts/run.sh` is the command, once per site and side, each from a worktree or clone of its commit, with its own
temporary data and runs folder (`--data-dir`), never the real `runs/`:

```
node bin/mr-onion.mjs run --url http://127.0.0.1:3107 --practices usability,functional --report-only --data-dir <temp> --out <temp>
node bin/mr-onion.mjs run --url http://localhost:4200 --practices usability,functional,accessibility --report-only --data-dir <temp> --out <temp>
```

`status.txt` has the times (+02:00) and exit codes, `logs/` the output. Home paths are redacted to `<home>`.

- **One run a side, no retries.** The own page's run went beside a Toolshop run each time, on the same machine.
- **Clean's ids:** the clean copy was started again between its two runs, which seeds new database ids. Names are
  compared with each id as `<id>` (`scripts/compare-runs.mjs`).

## The generated suites on saved page data

`check:template-unchanged` is 172 of 172 identical for TFP-333, but its page data has no field or form on `/`, so it
never reaches these checks. `suites-compared.txt` compares both commits' generators on page data that does, every area
selected, test by test and with the code outside the tests.

| Page data | Tests | Identical | Changed | Removed | Added |
| --- | --- | --- | --- | --- | --- |
| Before TFP-333: own page | 204 to 203 | 200 | 3 | 1 | 0 |
| Before TFP-333: Toolshop clean (TFP-167's) | 331 to 331 | 317 | 13 | 1 | 1 |
| Before TFP-333: Toolshop with-bugs (TFP-167's) | 353 to 352 | 331 | 21 | 1 | 0 |
| With TFP-333: own page | 204 to 203 | 200 | 3 | 1 | 0 |
| With TFP-333: Toolshop clean | 470 to 471 | 456 | 13 | 1 | 2 |
| With TFP-333: Toolshop with-bugs | 481 to 481 | 459 | 21 | 1 | 1 |

Every changed test is a guidance check; the removed and added ones are those named above. The code outside the tests is
identical in all six. The submit-button check needs a fact inspection records from TFP-333 on, so older page data gets
none.

To make it again, in a worktree of each commit, then compare the two outputs:

```
node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types <this folder>/scripts/generate-suites.mjs <worktree> <this folder> <out.json>
node <this folder>/scripts/compare-suites.mjs <before.json> <after.json>
```
