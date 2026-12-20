Now check docs for route/page lists and other numbers.

**Checked commit:** `97b3f80`, 2026-12-20, "chore: release 0.6.0"

I used the repo-claim-audit method. `npm run check:doc-status` isn't in package.json (QUALITY_GATES.md:281 says it's planned for TFP-302 and not built yet), so there's no script output. The "Docs that must stay true" table hasn't changed. Decisions I made for this run:
- I counted the Phase 45 record's Status line as a status line to check, even though decision records are otherwise left alone as dated history.
- I ignored CHANGELOG history below `[0.6.0]`.

**Worst finding:** the docs point people at `@v0.6.0` and `ghcr.io/emil3663/mr-onion:0.6.0`, but there is no `v0.6.0` tag on GitHub yet. `git ls-remote` shows `v0.5.1` as the newest tag, and `release-image.yml` only builds the image when a `v*` tag is pushed. Pushing the tag fixes this.

## Findings

| Doc | Line | Claim | Reality | Type |
|---|---|---|---|---|
| README.md | 423 | `uses: emil3663/mr-onion/action@v0.6.0` | No `v0.6.0` tag on GitHub, so no tagged Action or image yet (release-image.yml:8 runs on tag push). docs/CI_INTEGRATION.md:23, 33–34, 114, 182, 244 and 255 have the same problem. | False until the tag is pushed |
| docs/APPLICATION_OVERVIEW.md | 168 | "released as `v0.6.0` (2026-12-20)" | Same: there's a release commit but no tag. | False until the tag is pushed |
| docs/APPLICATION_OVERVIEW.md | 187 | "four of them being adopted (TFP-236)" | The register's D72 says TFP-236 was "never built", status Open. | False |
| CHANGELOG.md | 502 | `[0.6.0]: …compare/v0.5.1...v0.6.0` | This link is broken until `v0.6.0` exists. | False until the tag is pushed |
| docs/decisions/product-roadmap.md | 49 | "In scope (locked for Phase 16, in progress)" | The Phase 16 record's Status says "Complete." | Stale |
| docs/decisions/product-roadmap.md | 250 | Phase 36 heading: "(locked 2026-09-29)" | The record says "Complete, verified as a whole and pushed 2026-09-30". | Stale |
| docs/decisions/product-roadmap.md | 260 | Phase 37 heading: "(locked 2026-09-30)" | The record says "Complete 2026-09-30". | Stale |
| docs/decisions/product-roadmap.md | 81–146 | Phase 17 to 21 headings carry no status | Every one of those records says "Complete". | Stale |
| docs/decisions/product-roadmap.md | 189–191 | The permission confirmation is "decided (a typed domain, saved with the run) and will be built with the active level" | Built in Phase 43 and saved once per site through `/api/site-ownership`. | Stale |
| docs/decisions/product-roadmap.md | 170 | Phase 35 heading: "first slice locked 2026-09-30" | The record and the roadmap's own line 182 say the first slice was built and verified 2026-10-01 (Gate B). | Understated |
| phase-45-docker-sandbox-decision-record.md (compared with the roadmap) | 14 | "on `main`, not yet in a tagged release… Before the 0.6.0 tag: D73's findings 1 and 2, and D79"; its open list leaves out D85 | Roadmap line 468 says "in 0.6.0, with TFP-322's fixes" and lists D85 as open. | Stale |
| docs/decisions/deferred-work-register.md | 64 | Phase 43 "Complete 2026-11-16 (…; no version tag yet)" | Released as 0.5.0 on 2026-11-21 (roadmap line 435, overview). | Stale |
| docs/test-plan/RUN.md | 54 | RUN-48: the sweep removes "a folder older than the hour" | The cutoff is now 2 × `LONGEST_RUN_BUDGET_MS`, which is 2 hours (`src/lib/run/run-folders.ts:22`, `run-budget.ts`; TFP-322). | Stale |
| docs/test-plan/GEN.md | top | Has no last-reviewed date | Last committed 2026-12-11 (`66cefe6`), before Phase 45 completed and 0.6.0 (2026-12-20). | Review date |
| docs/QUALITY_GATES.md | top | Has no last-reviewed date | Last changed in `2a24960`, before the Gate B ruling (`55bfca9`) and the 0.6.0 release commit. | Review date |
| CLAUDE.md | top | Has no last-reviewed date | Last committed 2026-11-28, before Phase 45 completed. Its content still matched the code wherever I checked. | Review date |

These checked out as true: routes and pages, `COMPREHENSIVE_AREAS` (security and accessibility), the worker limits (3 workers, 5 requests per second, half the machine's cores), the TEST_PLAN case counts in all 10 area files, the seven report tabs, the npm scripts named in the docs, the 2 GiB / 100,000-entry output cap, Node 24, the 12 skills, Phase 44 "not started" and the Phase 39, 43, 46, 47 and 48 statuses.

Nobody's name was added as a permission rule in the last 7 days in src/, README.md, CLAUDE.md, QUALITY_GATES.md or skills/.

## Wait for the advisory (security)

None of the findings above is about TFP-292 or an unpublished security fix. SECURITY.md:32 lists GHSA-g6gp-hr78-pqqc as published, but I couldn't confirm that from here: GitHub API access isn't enabled for this scheduled task's repo, and the advisory page returned 403 through the proxy.

13 findings: 4 false (3 of them fixed by pushing the `v0.6.0` tag), 8 stale, 1 understated, 3 review dates.
0 wait for an advisory.

**Checked commit:** `97b3f80`, 2026-12-20, "chore: release 0.6.0". `main` hasn't moved since the earlier run today, and there's still no `v0.6.0` tag on GitHub.

The repo-claim-audit method applies. `npm run check:doc-status` isn't in package.json yet (planned as TFP-302), so there's no script output. As your note asked, I didn't count docs that say "in 0.6.0" before the tag exists as findings. That takes out 4 of this morning's 13. I've added the checks you asked for:

- **0.5.1 left as current:** none. Every 0.5.x reference in the living docs is history or the advisory's affected-versions range.
- **CHANGELOG `[0.6.0]` against the code:** every entry I checked is true. That covers:
  - the sandbox's exact messages;
  - the limits: the 8-byte scan of images, video, fonts and PDFs, the 256 MiB zip limit, `forbidOnly`, downloads off, 64 MiB a file and 1 GiB a pass;
  - the 2 GiB / 100,000-entry output cap and the 2-hour sweep;
  - the shared temporary-file save fix in all four stores;
  - Node 24.24.0 in the image and the sandbox;
  - Next 16.5.2, tldts 7.5.5, and every dev-dependency version, all matching the lockfile.
- **The Phase 45 record against the roadmap:** stale, as you expected (rows 8 and 9 below).

## Findings

| Doc | Line | Claim | Reality | Type |
|---|---|---|---|---|
| docs/APPLICATION_OVERVIEW.md | 187 | "four of them being adopted (TFP-236)" | The register's D72 says the four skills were "never built", status Open. | False |
| docs/decisions/README.md (the decisions index; not in the table) | 51 | Phase 45: "in progress (TFP-228 and TFP-229 done; Gate A passed 2026-11-29; TFP-230 next)" | Complete 2026-12-20, Gate B passed. | False |
| docs/decisions/product-roadmap.md | 49 | "In scope (locked for Phase 16, in progress)" | The Phase 16 record says Complete. | Stale |
| docs/decisions/product-roadmap.md | 81–146 | Phase 17 to 21 headings carry no status | All five records say Complete. | Stale |
| docs/decisions/product-roadmap.md | 250 | Phase 36 heading: "(locked 2026-09-29)" | The record says Complete, 2026-09-30. | Stale |
| docs/decisions/product-roadmap.md | 260 | Phase 37 heading: "(locked 2026-09-30)" | The record says Complete, 2026-09-30. | Stale |
| docs/decisions/product-roadmap.md | 189–191 | The permission confirmation "will be built with the active level", "saved with the run" | Built in Phase 43 and saved once per site through `/api/site-ownership`. | Stale |
| phase-45-docker-sandbox-decision-record.md | 14 | Status line: "on `main`, not yet in a tagged release… Before the 0.6.0 tag: D73's findings 1 and 2, and D79"; its open list leaves out D85 | Roadmap line 468 says "in 0.6.0, with TFP-322's fixes" and lists D85 as open. TFP-322 is done. | Stale |
| phase-45-docker-sandbox-decision-record.md | 3347, 3352, 3354 | Gate B section: "on `main`, not yet in a tagged release"; open list without D85; "Before the 0.6.0 tag: D73's findings 1 and 2, and D79" | Same as above. TFP-322 isn't mentioned anywhere in the record. | Stale |
| docs/decisions/deferred-work-register.md | 64 | Phase 43 "Complete 2026-11-16 (…; no version tag yet)" | Released as 0.5.0 on 2026-11-21. | Stale |
| docs/test-plan/RUN.md | 54 | RUN-48: the sweep removes "a folder older than the hour" | The cutoff is now 2 × `LONGEST_RUN_BUDGET_MS`, which is 2 hours (`run-folders.ts:22`, `run-budget.ts`; TFP-322). | Stale |
| docs/decisions/product-roadmap.md | 170 | Phase 35 heading: "first slice locked 2026-09-30" | Built and verified 2026-10-01 (the record, and the roadmap's own line 182). | Understated |
| docs/test-plan/GEN.md | top | Has no last-reviewed date | Last committed 2026-12-11 (`66cefe6`), before Phase 45 completed and the 0.6.0 release. | Review date |
| docs/QUALITY_GATES.md | top | Has no last-reviewed date | Last changed in `2a24960`, before the Gate B ruling (`55bfca9`) and the release commit. | Review date |
| CLAUDE.md | top | Has no last-reviewed date | Last committed 2026-11-28, before Phase 45 completed. Its content still matched the code wherever I checked. | Review date |

No new name-based permission rules were added in the last 7 days.

## Wait for the advisory (security)

None. TFP-319 to TFP-322 fixed code that was never in a tagged release, and none of the findings is about TFP-292.

15 findings: 2 false, 9 stale, 1 understated, 3 review dates.
0 wait for an advisory.