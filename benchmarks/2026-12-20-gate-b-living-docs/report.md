Checked commit: 9765eb4 · 2026-12-20 · docs(decisions): record tfp-319 to tfp-321 verified with gate b's suites

I found 29 problems in the living docs, plus 2 security ones that should wait for the advisory. The two worst: five places still say Phase 43 is "not yet in a tagged release", but it shipped in 0.5.0. And four docs still say Mr Onion has no sandbox, or that Phase 45 hasn't started, but model-written tests now run only in the Docker sandbox (src/lib/run/executor.ts:28 → src/lib/sandbox/). Phase 45's Gate B is waiting on this check, so these need fixing before it can pass.

What I decided:

The "Docs that must stay true" table hasn't changed, so I checked the docs it lists, plus CLAUDE.md.
I compared review dates against the latest gate ruling, Gate B's speed rule on 2026-12-08. The other cutoffs are Gate A (2026-11-29) and the v0.5.1 tag (2026-11-22).
check:doc-status isn't in package.json (TFP-302 hasn't been built yet), so I didn't run it or npm ci.
Doc	Line	Claim	Reality	Type
README.md	6	"README last reviewed 2026-10-28 … corrected 2026-11-21"	Older than the v0.5.1 tag, Gate A and the Gate B speed ruling	date
README.md	15–16	"There is no authentication, sandboxing, or multi-tenant isolation."	Model-written tests and suites the server didn't record now run in a Docker sandbox (src/lib/sandbox/)	stale
README.md	100, 109–114	Each gap test "runs at the read-only gate, inside the request guard" … "This is not a sandbox."	Gap tests are checked and run only in the sandbox (gap-writer/gap-run.ts, RUN-110). Without Docker they are Not run	stale
README.md	187, 223	Docker Desktop is for "the local test targets"	Docker is also required for any model-written or hand-edited test (sandbox.ts:52, SANDBOX_UNAVAILABLE)	understated
README.md	199	Active gate: "(Phase 43; on main, not yet in a tagged release)"	Released in 0.5.0 on 2026-11-21	false
README.md	373	In CI, "Candidates and promoted library tests still run"	They now go to the sandbox. SECURITY.md:65/82 says that without Docker (as in CI) they are Not run	stale
README.md	444	"844 tests on 2026-11-15"	1,226 tests on 2026-12-20 (Gate B, a922fe8)	stale
README.md	435–462	Scripts table	check:visible-name (package.json:23) isn't listed	understated
APPLICATION_OVERVIEW.md	3	"Last reviewed 2026-11-21"	Older than the tag and both gate rulings	date
APPLICATION_OVERVIEW.md	55–56	Phase 43 is "on main, not yet in a tagged release"	Released in 0.5.0, as the same doc says at lines 154–156	false
APPLICATION_OVERVIEW.md	137–139	Model-written code "not a sandbox; the Docker sandbox is Phase 45"	That code now runs only in the sandbox	stale
APPLICATION_OVERVIEW.md	166	"Locked, not started: … Phase 45 Docker sandbox"	In progress: TFP-228–231 and 312–321 are verified, and Gate B's final suites were verified 2026-12-20	stale
APPLICATION_OVERVIEW.md	112–121	Architecture diagram	Leaves out src/lib/sandbox and src/lib/ownership	understated
product-roadmap.md	468	Phase 45 "in progress: TFP-228 and TFP-229 done, Gate A passed …; TFP-230 next"	TFP-230, 231 and 312–321 are all verified, and Gate B now waits only on this check	stale
product-roadmap.md	4	"header and Phase 39 status refreshed 2026-10-27" (last commit 2026-11-29)	Older than the Gate B speed ruling (2026-12-08)	date
phase-39 record vs roadmap	15–23 vs 280	Record's Status: "Locked … Phase 39 is next after TFP-208 and TFP-210"	Roadmap says complete 2026-10-31, and so does the record's own line 1307	stale
phase-45 record vs roadmap	14	Status line ends at "TFP-318 Verified …"	TFP-319–321 Verified and Gate B's final suites are recorded only at lines 2958 and 3326	stale
TEST_PLAN.md	4	"Last updated: 2026-11-21"	Older than the tag and both gate rulings	date
TEST_PLAN.md	57	Ownership confirmation: "✅ Done (on main, not yet in a tagged release)"	Released in 0.5.0	false
TEST_PLAN.md	60	App screens: "✅ Done (on main, not yet in a tagged release)"	Released in 0.5.0	false
TEST_PLAN.md	69	GEN: 112 cases	GEN.md has 113	stale
TEST_PLAN.md	72	RUN: 115 cases	RUN.md has 119	stale
TEST_PLAN.md	43–60	Feature-status table	No row for the Phase 45 sandbox, which has cases RUN-94 to RUN-118	understated
TEST_PLAN.md	81	Known limitation 1: "no sandboxing … running tests inside Docker is a decision for the post-Phase 42 review"	Phase 45 built that sandbox for model-written and unrecorded code	stale
SECURITY.md 🔒	41–42	"There is no login, no multi-user isolation and no sandbox."	Conflicts with line 65: model-written code runs only in the sandbox	stale
SECURITY.md 🔒	64	Covered-host guard "(Phase 43; on main, not yet in a tagged release …)"	Released in 0.5.0	false
WORKING_AGREEMENTS.md	256–257	Last-reviewed date: "the overview and this file do"	This file has only "Rewritten 2026-10-26"	false
WORKING_AGREEMENTS.md	n/a	Last commit 2026-11-28	Older than Gate A (2026-11-29) and the Gate B speed ruling	date
docs/test-plan/{CI,CRW,EXP,HLT,INT,RPT,SAV,TST}.md	n/a	Last commit on or before 2026-11-17 (at the shallow clone's cut-off)	Older than the tag and both gate rulings. Phase 45 changes CI.md's candidate behaviour (see README:373)	date

The other docs checked out:

The decision records' Status lines match the roadmap for Phases 43, 44, 46, 47 and 48.
Worker limits (3 / 3 / 5 requests per second), COMPREHENSIVE_AREAS (security, accessibility), the 13 API routes, the 3 pages, the 12 skills and the 172 template inputs all match the code.
QUALITY_GATES.md, the deferred-work register, CLAUDE.md and CHANGELOG [Unreleased] had no findings outside the section below.
No person's name was newly used as a permission rule in the last 7 days (in src/, README, CLAUDE.md, QUALITY_GATES or skills/).
Wait for the advisory (security)

These are TFP-319 security fixes that aren't released yet. I couldn't check whether an advisory is published or planned: this run has no GitHub API access to emil3663/mr-onion, though the public clone worked. TFP-292's advisory GHSA-g6gp-hr78-pqqc is listed as published in SECURITY.md:30, and no finding is about it. Note that SECURITY.md:65–68 already describes these fixes publicly, so you may decide they don't need to wait.

Doc	Line	Claim	Reality	Type
CHANGELOG.md	12–73	[Unreleased] lists only Phase 45's sandbox items and TFP-320/321	Missing TFP-319's user-visible changes: images, video and PDF in the evidence are scanned and removed if they hold a secret (redact.ts:258–369); a zip that unpacks past 256 MiB is removed; .only fails the run; an OpenAI suite at a closed gate is Not run; the sandbox turns downloads off; an engine that can't enforce the limits is refused; the sandbox copies out at most 1 GiB per pass	understated
TEST_PLAN.md	88	Known limitation 8: "screenshots and videos are binary and cannot be text-scrubbed — they are kept as captured"	Since TFP-319 they are scanned for secrets of 8 bytes or more and removed if they hold one (redact.ts:292, 369; SECURITY.md:68)	stale

Summary: 6 false, 13 stale, 4 understated, 6 review dates older than the latest gate or tag, and 0 new person-name permission rules (29 in all).
2 more wait for an advisory (1 understated, 1 stale), for 31 findings in all. I didn't edit, commit or post anything.

Checked commit: 9765eb4 · 2026-12-20 · docs(decisions): record tfp-319 to tfp-321 verified with gate b's suites (a fresh clone; nothing has landed since the 04:31 commit)

main hasn't moved since the earlier run today, so all its findings still stand: 29 problems, plus 2 that wait for the advisory. Gate B can't pass this check until they're fixed. I looked again at the sandbox claims you asked about, and that turned up nothing new.

Sandbox claims, checked against the code:

docs/test-plan/RUN.md, RUN-92 to RUN-119: all 28 sandbox cases are marked ✅, and every test file they cite exists. What they describe matches the code:
the image is pinned by digest (image.ts:17), and the sandbox's Node is 24.24.0 (image.ts:24);
containers run read-only, with all capabilities dropped, no new privileges and their own user (sandbox.ts:266–277);
downloads are off (sandbox.ts:237);
what comes out is capped at 64 MiB a file and 1 GiB a pass (output.ts:32, run-pass.ts:219);
without Docker, the message is "sandbox unavailable: start Docker Desktop" (sandbox.ts:52).
The other test-plan files: GEN.md and CI.md make no sandbox claims. CI-07 ("no model in CI") is still true.
SECURITY.md:65–68: the size, byte and zip limits match redact.ts:175, :263 and :372.
CHANGELOG [Unreleased]: its sandbox and Node lines are accurate. It still leaves out TFP-319's changes; that finding is below.

Still wrong about the sandbox:

README.md:15–16: "no … sandboxing" is stale.
README.md:100 and 109–114: gap tests are said to run "inside the request guard" and "This is not a sandbox". Both are stale: gap tests now run only in the sandbox.
README.md:187 and 223: Docker is described as being for test targets only. That's understated: it's now required for any model-written or hand-edited test.
README.md:373: "Candidates and promoted library tests still run" in CI is stale. They now go to the sandbox, and SECURITY.md:82 says CI has no Docker, so they're Not run there.
APPLICATION_OVERVIEW.md:137–139 and 166: "not a sandbox; the Docker sandbox is Phase 45" and "Locked, not started: … Phase 45" are both stale.
TEST_PLAN.md:81: known limitation 1 says running tests in Docker "is a decision for the post-Phase 42 review". That's stale.
TEST_PLAN.md:43–60: there's no feature row for the sandbox, which is understated.
SECURITY.md:41–42: "no sandbox" is stale, and line 65 of the same file says the opposite.

Still wrong elsewhere (unchanged):

"Not yet in a tagged release" for Phase 43 is false at README.md:199, APPLICATION_OVERVIEW.md:55, TEST_PLAN.md:57, TEST_PLAN.md:60 (app screens) and SECURITY.md:64. It shipped in 0.5.0.
product-roadmap.md:468 still says "TFP-230 next" for Phase 45.
Two decision-record Status lines are out of date:
The Phase 39 record's line says it is "next", but it was completed 2026-10-31.
The Phase 45 record's line stops at TFP-318.
Some counts are out of date:
README.md:444 says 844 unit tests; there are now 1,226.
TEST_PLAN.md says 112 GEN cases (there are 113) and 115 RUN cases (there are 119).
WORKING_AGREEMENTS.md:256 says this file has a last-reviewed date. It doesn't.
The README's scripts table leaves out check:visible-name.
The overview's architecture diagram leaves out src/lib/sandbox and src/lib/ownership.
These were last reviewed before the latest gate ruling or tag: README.md, APPLICATION_OVERVIEW.md, product-roadmap.md, TEST_PLAN.md, WORKING_AGREEMENTS.md, and eight of the test-plan files (CI, CRW, EXP, HLT, INT, RPT, SAV, TST).
No person's name was newly used as a permission rule in the last 7 days.
Wait for the advisory (security)

These are about TFP-319's security fixes. I couldn't check whether their advisory is published: this run has no GitHub API access to emil3663/mr-onion, though the public clone worked. SECURITY.md:65–68 already describes these fixes publicly, so you may decide they don't need to wait.

CHANGELOG.md [Unreleased] (understated): it leaves out TFP-319's user-visible changes:
binary evidence is scanned for secrets and removed if it holds one;
a zip that unpacks past 256 MiB is removed;
.only fails the run;
an OpenAI suite at a closed gate is Not run;
the sandbox turns downloads off;
a Docker engine that can't enforce the limits is refused;
the sandbox copies out at most 1 GiB per pass.
TEST_PLAN.md:88 (stale): known limitation 8 says screenshots and videos are "kept as captured". They are now scanned for secrets of 8 bytes or more and removed if they hold one (redact.ts:292, :369).

Summary: 6 false, 13 stale, 4 understated, 6 review dates older than the latest gate or tag, and 0 new person-name permission rules (29 in all).
2 more wait for an advisory (1 understated, 1 stale). I didn't edit, commit or post anything.