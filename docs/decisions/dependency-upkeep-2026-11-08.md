# Dependency upkeep: the watch list and two tickets (2026-11-08)

**Status:** Owner decision (Emil, 2026-11-08). TFP-274 done (`e9ab8b5`); TFP-273 done (`99b477c`). TFP-285 done (`f48579f`, `f354687`). TFP-290 done (`a82b0e3`). TFP-320 (Phase 45 record, 2026-12-20) moved W1, W2, W3, W5, W8 and W9 and added W10.

Emil asked for a way to see dependency issues and clear them with patches,
not only dismiss them. Two parts, both chosen on 2026-11-08:

1. **Dependabot version updates** (TFP-273): GitHub opens grouped update
   pull requests once a month, each tested by CI before it is merged.
2. **A monthly check** (a scheduled task, run by Cowork in a fresh cloud
   session on the first Monday of each month at about 10:13 South African
   time): it re-reads this watch list, checks each item, and opens a GitHub
   issue, "Monthly dependency check — <month>", listing what is now ready to
   patch, with a suggested ticket for each. It changes no code.

## The watch list

Each item says what is waiting, what would end the wait, and how to check.
The monthly check reads this section; add an item whenever a fix is held
back, and remove it (with the date and commit) when it is cleared.

| Item | Waiting on | Check | Then |
|---|---|---|---|
| **W1. minimatch below 11.0.8** (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4; Dependabot #144 and #145 dismissed as tolerable risk, 2026-11-04 and 2026-11-08) | Since TFP-320 (2026-12-20) only Allure's path: `allure` 3.33.0 → `glob` 13.0.7 → minimatch 10.2.6. typescript-eslint 8.74.0 moved its own path to minimatch 11.0.19; ESLint and its plugins use minimatch 3.1.5, outside both advisories' ranges | `npm view @allurereport/ci dependencies.glob` and `npm view allure dependencies.glob` (glob 14.0.8 or later ends it, W10); `npm audit` | Upgrade Allure; reopen nothing |
| **W2. Allure's prebuilt DOMPurify** (the override, TFP-270, removed by TFP-320 on 2026-12-20: Allure 3.33.0's `@allurereport/web-commons` asks for `^3.4.17`, and the installed copy is 3.5.1) | The report pages Allure writes still run a DOMPurify 3.4.17 compiled into the prebuilt bundles (`dist/static/report.tar`) of `plugin-awesome`, `plugin-classic`, `plugin-dashboard` and `summary`, read 2026-12-20. Dependabot's D80 advisories need `SAFE_FOR_TEMPLATES`; each bundle's literal options are `USE_PROFILES: {html: true}`, and none sets `SAFE_FOR_TEMPLATES`, `IN_PLACE` or an xhtml parser (options passed through variables not traced) | Extract a plugin's `report.tar` and search it for `version="3.` beside DOMPurify's `removed=[]` | An Allure release whose bundles carry 3.5.0 or later: upgrade it; nothing else to remove |
| **W3. Next.js** (16.5.2, pinned; TFP-320, for the December 2026 security release) | Patch and minor releases, security advisories; `AGENTS.md` says read the bundled docs before changing code. Next.js 17 drops webpack (announced 2026-12-16; Mr Onion builds with Turbopack) | `npm view next version`; the Next.js security advisories | A ticket per upgrade; majors get a decision record |
| **W4. Playwright** (`@playwright/test` ^1.59.1, Chromium only) | New minors (browser updates, fixes) | `npm view @playwright/test version` | A ticket; the template check and regression suites must stay green |
| **W5. Node** (24, `.nvmrc`; the image pins `node:24.24.0-bookworm-slim` by digest in `Dockerfile`, TFP-320) | Node 24 patch releases and security releases; the next LTS. CI follows `.nvmrc` and takes them itself; the image doesn't. **The sandbox image takes the same pin** (TFP-321, D83, 2026-12-20): `SANDBOX_NODE_IMAGE` in `src/lib/sandbox/image.ts` is copied over the Playwright base image's own Node (v24.18.1), and `sandbox.test.ts` fails if it isn't the main `Dockerfile`'s `NODE_IMAGE` | nodejs.org release schedule and security blog; `docker buildx imagetools inspect node:<version>-bookworm-slim` for the digest | A security release: move `NODE_IMAGE` and `SANDBOX_NODE_IMAGE` together in a ticket, rebuild, run `scripts/image/verify-image.mjs` and the sandbox's Docker tests. A new LTS: `.nvmrc` and CI in a ticket |
| **W6. Open alerts** | Anything open in Dependabot, code scanning or secret scanning | The repo's Security tab | One line each, with severity and a suggested ticket. **2027-01-01:** code scanning #6145 (medium, "Shell command built from environment values", `src/lib/run/retention-disk.test.ts` line 237) is a false positive: the shell text is fixed and the paths are passed as quoted arguments, in a test only. Emil dismisses it on GitHub; no ticket |
| **W7. The nightly's audit** | `npm audit` with dev dependencies included (the nightly only checks production) | `npm audit` and `npm audit --omit=dev` on `main` | New high or critical findings become tickets |
| **W8. tldts** (7.5.5, pinned, with `overrides.tldts-core` 7.5.5; TFP-297, owner-accepted 2026-11-17; moved by TFP-320, 2026-12-20, to the version the record named: the newest at least two weeks old at the monthly check of 2026-12-07. By 2026-12-20, 7.6.5 (2026-12-06) also met the rule; the next check takes it) | Its built-in Public Suffix List ages until it is bumped: a suffix added since 2026-11-19 isn't known, so two sites under it read as one site (a guard note may name a host that isn't the site's own) | `npm view tldts version` and `time`; take a release at least two weeks old | Bump `tldts` and the override together at the monthly check; run `src/lib/ownership/site-hosts.test.ts` |
| **W9. npm audit's existing findings** (21 on 2026-11-17; after TFP-320, 2026-12-20: 6 moderate, none high or critical, `npm audit --omit=dev` 0) | All 6 are one chain on Allure's path: `glob` 13.0.7 (GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g) and its `minimatch` 10.2.6 (W1), so `@allurereport/ci`, `@allurereport/core`, `@allurereport/plugin-testops` and `allure` are listed as depending on them. TFP-320 also cleared semver (GHSA-rfgr-cjwv-66j6) with a lockfile update to 6.3.2 and 7.8.6 | `npm audit` and `npm audit --omit=dev` | Each finding kept with a reason or ticketed; any in shipped code first |
| **W10. glob 15 through Allure** (the glob and minimatch advisories, TFP-320, 2026-12-20) | An Allure release on glob 14.0.8 or later, or 15: glob 14.0.6 fixes glob's own advisories, but 14.0.6 and 14.0.7 still accept minimatch 11.0.5 to 11.0.7 (GHSA-c859-jr93-m5j4); 14.0.8 asks for `^11.0.8`. Allure 3.33.0 and `@allurereport/ci` 3.33.0 ask for `^13.0.6`; an override past a major wasn't taken | `npm view allure dependencies.glob`; `npm view @allurereport/ci dependencies.glob` | Upgrade Allure; W1 and W9 should then be empty |

## TFP-290 - Next.js 16.4.3 to 16.4.6, for the November 3 security release

- **Status:** Done 2026-11-17: `a82b0e3`, on `main` by fast-forward
  (PR #49). Every check passed on that head: PR Validation, CodeQL and its
  alert check, and Release Image. Verified by a planning session
  (2026-11-17). Dependabot #28 (`npm-minor-and-patch`, which also bumped
  `react` and `react-dom`) closed as superseded by this ticket (owner
  decision, 2026-11-17); its other updates aren't taken here. Measured
  on Windows after `npm ci`, with a temporary `LOCALAPPDATA`:
  - **The build on 16.4.3 failed** (exit 1): `SecurityFatalError: Your
    version of Next.js is affected by a known security vulnerability`.
  - **On 16.4.6, five builds in a row passed** (exit 0; 47, 16, 17, 17
    and 18 s), none of them printing the warning. So did the builds that
    `test:self` and `test:regression` run first.
  - **Turbopack's 13 file-pattern warnings** (`persistence.ts`,
    `promotion.ts`, `version.ts`, `artifacts.ts`) are the same on both
    versions. They're older than this ticket and left alone.
  - **Lint:** 0 errors, 14 warnings, the same 14 as before.
  - **Suites:**
    - `npm run test:unit`: 868 of 868, 0 failed, 0 skipped (800 s);
    - `npm run test:self`: 5 passed (1.8 min);
    - `npm run test:regression`: 80 passed (5.8 min).
- **How the warning works** (`next/dist/lib/upgrade/nudge.js`, read
  2026-11-17), so the clean builds aren't a suppressed reminder:
  - The policy `experimental.agentUpgrade` defaults to `security`, and
    `next.config.ts` doesn't set it.
  - When a coding agent runs the build, Next checks the npm advisories for
    the installed version. On an affected version it stops the build once
    and leaves a receipt in `.next/cache/next-agentic-upgrade-retries/`.
    A retry within 5 minutes passes, but still logs the warning.
  - A person's build, or CI's, gets a prompt or nothing, not a failure.
    That is why PR Validation stayed green on 16.4.3.
  - Each receipt is keyed by version; the 16.4.3 one was moved out before
    the 16.4.6 builds. Each 16.4.6 log was searched for the warning, the
    retry line and `Could not check Next.js security advisories`, the line
    an offline check prints: none of them appeared, and no receipt was
    written.
  - The message also tells the agent to run `next upgrade --agent=security`
    in a separate worktree. That wasn't followed: this ticket is the
    upgrade, by hand, in its own pull request (`docs/QUALITY_GATES.md` §3).
- **Phase:** None — after TFP-234, before TFP-232
- **Priority:** P1 (moderate advisories in the framework the app runs on)
- **Suggested labels:** `security`, `dependencies`
- **Problem it solves:** Next.js 16.4.5 (2026-11-03) fixed seven Moderate
  advisories: GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8,
  GHSA-vvgp-ww4w-46vf, GHSA-rhh4-g77r-r9qj, GHSA-pc58-hwjq-p385,
  GHSA-7qx7-33qx-rqx2, GHSA-f3mh-rxg3-f5g2. 16.4.6 (2026-11-09) adds bug
  fixes only. `main` pinned 16.4.3, and Dependabot's `nextjs` group pull
  request #18 (to 16.4.5) was superseded by #28 and closed without one for
  the group.
- **Scope:**
  - `next` and `eslint-config-next` 16.4.3 to 16.4.6, exact pins as before.
  - `react` and `react-dom` 19.2.4 to 19.3.1: Dependabot's `nextjs` group
    chose it for #18, and create-next-app 16.4.6 syncs React 19.3.0.
  - The lockfile moves only these and their own packages: 12 entries to
    16.4.6 (`next`, `eslint-config-next` and 10 `@next/*`), and
    `scheduler` 0.27.0 to 0.28.0 (react-dom's dependency).
- **Acceptance criteria** (`docs/QUALITY_GATES.md` §3):
  - Several builds in a row pass with no security warning.
  - After `npm ci`, `npm run test:unit`, `npm run test:self` and
    `npm run test:regression` pass, with their counts in the commit body.
  - PR Validation and CodeQL green on the pull request's head.
- **Dependencies:** none.

## TFP-273 - Monthly Dependabot version updates

- **Status:** Done 2026-11-08: `99b477c`, verified (Cowork, 2026-11-08).
  First run (13:48Z, both update jobs succeeded): npm opened 5 pull
  requests, #18 the `nextjs` group (4), #19 `npm-minor-and-patch` (10),
  #20 openai 7, #21 typescript 7, #22 eslint 10; the limit held back none;
  github-actions, none (every action on its latest major). CI: #18, #19,
  #20 and #22 green; #21 fails lint (`typescript-eslint does not support
  TS 7.0`). `.github/dependabot.yml` (npm and github-actions, monthly,
  limit 5; npm minors and patches in one group, majors one per package;
  `next`, `eslint-config-next`, `@playwright/test` and `playwright-core`
  majors ignored) and a merge rule in `docs/QUALITY_GATES.md` §3. **Read
  by Cowork:** the config does what the scope says; the merge rule's
  reason for not using the template check (both refs share one
  `node_modules`) is sound, so the unit and regression suites stand in for
  it. Claude Code's schema check (valid; a broken copy invalid, naming both
  fields) wasn't re-run here (SchemaStore isn't reachable from Cowork's
  workspace). **Rulings (Emil, 2026-11-08):** (1) `next`, `react`,
  `react-dom` and `eslint-config-next` in a group of their own, so a
  Next.js update arrives as its own pull request (W3); (2) `@types/node`
  majors ignored while `.nvmrc` is 24 (W5); (3) the first run's pull
  requests reported, with how many the limit held back; (4) Dependabot
  security updates turned on in the repository's settings (by Cowork), so
  an alert with a patch gets a fix pull request (a minimatch 11 one will
  fail CI and be closed, W1); the config's header says so. All four are
  in the commit.
- **Phase:** None — after TFP-274, before TFP-246
- **Priority:** P2
- **Suggested labels:** `ci`, `dependencies`
- **Problem it solves:** today a dependency only moves when an alert or a
  ticket forces it, so fixes and security patches arrive late and in large
  jumps.
- **Scope:**
  - `.github/dependabot.yml` with two ecosystems, `npm` (root) and
    `github-actions`, each on a monthly schedule.
  - npm updates grouped: one pull request for minor and patch updates;
    majors one per package, so each can be judged on its own.
  - `next` majors ignored (a major needs a decision record);
    `@playwright/test` kept to minors in the group.
  - A pull request limit low enough to review (for example 5).
- **Acceptance criteria:**
  - Dependabot's "Version updates" page shows both ecosystems as configured
    and last checked, with no configuration errors.
  - The first run's pull requests run CI; their results are reported.
  - `docs/QUALITY_GATES.md` or `CONTRIBUTING.md` says how a Dependabot pull
    request is merged (CI green, template check identical or explained).
- **Dependencies:** none.

## TFP-274 - CodeQL "Incomplete URL scheme check" in the crawl (High)

- **Status:** Done 2026-11-08: `e9ab8b5`, verified (Cowork, 2026-11-08);
  #6133 closed as fixed by CodeQL's scan of `e9ab8b5` (13:24:46Z;
  JavaScript results 16 to 15). `shouldQueueUrl` queues only `http:` and `https:`
  (`CRAWLED_PROTOCOLS`), exported for its test. **Verified** on a Linux
  clone, the uncommitted files on `59eb2fd`: `crawl.test.ts` and the crawl
  route test 5 of 5 passed, 0 skipped; with the old blocklist (exported),
  the scheme-only test fails on `vbscript:msgbox(1)`, so this ticket's
  "can't fail on today's code" holds only for the origin-level test.
  Claude Code's template check (172 identical) and unit run (769 of 769)
  weren't re-run here. #6133 closing is checked after the push.
- **Phase:** None — next, before TFP-273
- **Priority:** P1 (a High alert open on `main`)
- **Suggested labels:** `security`, `crawl`
- **Problem it solves:** code scanning alert #6133 (High, opened by
  `b493265`'s move) flags `shouldQueueUrl` in `src/lib/pipeline/crawl.ts`
  (line 162 at `6b617b2`): it refuses `mailto:`, `tel:`, `javascript:` and
  `data:` by a blocklist, which misses `vbscript:` and anything else. The
  origin check just before it already refuses every non-`http(s)` URL, so
  it isn't reachable today, but a blocklist is the wrong shape.
- **Scope:** replace the blocklist with an allowlist: queue only `http:`
  and `https:` URLs on the crawl's origin.
- **Acceptance criteria:**
  - A unit test that only `http:` and `https:` URLs on the crawl's origin
    are queued (`vbscript:` and an unknown scheme are not). It can't fail
    on today's code, because the origin check already refuses those
    schemes; the commit says so (`docs/QUALITY_GATES.md` §1).
  - `check:template-unchanged` identical; the crawl tests pass unchanged.
  - Code scanning shows #6133 closed as fixed after the push.
- **Dependencies:** none.

## TFP-285 - fast-xml-parser's quadratic stop-node scan (Dependabot #146, Low)

- **Status:** Done 2026-11-12: `f48579f` (the lockfile), `f354687` (one
  `check:old-name` allowlist entry for the old command's bin line, which
  npm copied into the lockfile; the owner chose this, 2026-11-12), on
  `main` by fast-forward (PR #29). `package-lock.json` has one
  `fast-xml-parser`, 5.12.0. After `npm ci`: `test:unit` 821 of 821,
  0 skipped; `test:self:allure` 5 passed, its Allure report 5 of 5;
  `test:regression:allure` 73 passed, its report 73 of 73. PR
  Validation and CodeQL green on `f354687`. The dependency graph
  shows 5.12.0, and Dependabot closed its own bump PR #27 at 16:19Z.
  Alert #146 was still open at 16:28Z: it closes on Dependabot's next
  scan of `main`. Added 2026-11-12 (owner decision: patch it).
- **Phase:** None — before TFP-247
- **Priority:** P3 (a Low alert open on `main`)
- **Suggested labels:** `security`, `dependencies`
- **Problem it solves:** Dependabot alert #146 (GHSA-474x-hrwr-fgx4,
  CVE-2026-126066, Low), opened 2026-11-11 when Phase 48 reached `main`:
  `fast-xml-parser` up to 5.11.2 rescans the rest of the input from every
  `<` inside a stop node that is never closed, so a crafted input costs
  O(n²) CPU before the parser throws. It needs the non-default `stopNodes`
  option. The advisory calls it a static-analysis finding, not
  benchmarked. Here it is reached only through Allure, a dev dependency:
  `allure` → `@allurereport/core` → `@allurereport/reader` →
  `fast-xml-parser` 5.11.2. The reader parses our own test results when
  `test:self:allure` and `test:regression:allure` build their reports,
  and none of its four parsers sets `stopNodes`. Nothing in `src/`,
  `scripts/` or `bin/` uses the package.
- **Scope:** `npm update fast-xml-parser`. The reader asks for `^5.11.1`,
  so 5.12.0 is within range: only `package-lock.json` changes, with no
  override and no Allure upgrade.
- **Acceptance criteria** (`docs/QUALITY_GATES.md` §3, a dependency
  change):
  - Only `package-lock.json` changes; `npm ls fast-xml-parser` shows
    5.12.0 or later.
  - After `npm ci`: `npm run test:self:allure` and
    `npm run test:regression:allure` pass and write their Allure reports;
    `npm run test:unit` passes. The counts are in the commit body.
  - PR Validation and CodeQL green.
  - Dependabot closes #146 when it rescans `main`, checked after the push.
- **Dependencies:** none.
