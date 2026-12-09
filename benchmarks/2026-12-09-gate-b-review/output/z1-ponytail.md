What this change does: Zone 1 decides where each test runs. Each time the server generates a suite, it saves fingerprints (hashes) of the parts it wrote itself, per site, in `<data>/provenance/<site>.json`. A run then puts on the host (the user's own machine) only the parts that match those fingerprints. Model-written tests, a client's own code, hand edits and code that broke out of a model's test all go to the Docker sandbox, or are Not run when Docker is down. A last check, `hostUnitRefusal`, re-checks every host file against the record before anything starts.

**What I checked and found sound.** Every path that starts tests on the host (`executor.ts:198`, `stale-recheck.ts:49`) reaches `hostUnitRefusal` before any file is written, whether Docker is up or not. Gap-test checks during generation run only in the sandbox (`gap-run.ts:101`). No request field, setting or environment variable sends model tests to the host. The record is made from `code` before promoted entries, site-suite tests, candidates or gap tests are merged in (`generate.ts:158`), so escaped model text can't be recorded as the server's. The record lives in the data folder. No run output path (`.playwright-runs/…`, the sandbox's temporary output folder) points there. Load assumed: one tester, plus the CLI as a possible second process.

**Must fix**

1. **Criterion 1 says promoted entries run on the host; the code sends them to the sandbox** (`src/lib/run/split.ts:46`, `src/lib/run/sandbox-route.test.ts:98-100`). Zone 1. **Medium.**
   - **What this is:** The brief's Criterion 1 says "the template's tests and promoted entries ran on the host."
   - **Problem:** `MODEL_WRITTEN_TEST` matches `library promoted.` and sends promoted entries to the sandbox ("review item 4"). The test then asserts that the promoted entry did *not* run on the host. The code meets a different rule than the criterion the gate judges.
   - **Fix:** Get an owner ruling. Either amend Criterion 1 to match review item 4, or change the code. The decision record isn't in the repo, so I couldn't see whether it was already amended.
   - **If we skip it:** Gate B approves against a criterion the build deliberately does not meet. Or, if someone "fixes" the code to match the text, promoted model-written bodies run on the host.

2. **No test fails if the sandbox never ran** (`src/lib/run/sandbox-route.test.ts:105`, `:170`, `:188`). Zone 1 tests, with Zone 2. **Medium.**
   - **What this is:** These are the only run-level tests for Criterion 1 ("the run record shows every model-written test ran in the sandbox").
   - **Problem:** Each assertion accepts `Passed` *or* `Not run … sandbox unavailable`. They skip only when Chromium is missing, never for Docker. With Docker or the image missing, they pass without the sandbox ever running. Nightly (`nightly.yml:52-58`) installs Chromium but builds no sandbox image, so CI may only ever see the "unavailable" branch. None of the zone's tests uses the Docker-required skip in `src/test-support/docker.ts`.
   - **Fix:** Add one variant gated on Docker (the skip from `test-support/docker.ts`). It should require `status === "Passed"` for each model-written title and require that `report-<id>-sandbox.json` was written.
   - **If we skip it:** The sandbox route could break completely (always unavailable) and Criterion 1's test would stay green.

**Should fix**

3. **Suites without a current record lose their template tests too, and the reason shown is wrong** (`src/lib/run/provenance.ts:35`, `src/lib/run/split.ts:219`). Zone 1, with Zone 2's Not-run reason. **Medium.**
   - **What this is:** A site's record keeps its last 20 generations.
   - **Problem:** Every `/api/generate` call uses one of those 20, and so does every stale re-check (`stale.ts:132`). For example, a Standard suite still open in the UI after 20 Comprehensive generations no longer matches. So does any suite saved before this release, or a saved run being re-run. Its header no longer matches, so the whole suite goes to the sandbox. With Docker stopped, every template test is Not run with "sandbox unavailable: start Docker Desktop". The real cause is the missing record, so the tester is told the wrong thing. This breaks Criterion 5 ("the rest run and pass as before") for those suites.
   - **Fix:** When `splitSuite` sends the whole suite because the header isn't recorded, write one line to the run output: "this suite isn't one Mr Onion generated for this site recently: generate it again to run its own tests on the host."
   - **If we skip it:** After upgrading, testers see their whole template suite Not run and go looking for a Docker problem that isn't there.

4. **The two places that record differ on what an "edit" excludes** (`src/lib/site-suites/stale.ts:132` vs `src/lib/pipeline/generate.ts:115`). Zone 1. **Low.**
   - **Problem:** `generate.ts` excludes the *template's* text of each edited test's key. `stale.ts` passes the *person's* edited text, whose hash is never in `hostParts(template)` anyway, so its exclusion does nothing. After a stale re-check, the template's version of an edited key is trusted; after a generation, it isn't.
   - **Fix:** In `stale.ts`, use `parseTestUnits(template).filter((u) => editedKeys.has(u.key)).map((u) => u.source)`, as `generate.ts` does.
   - **If we skip it:** Whatever that exclusion protects (for example, a whitespace-only "edit") holds after a generation but not after a re-check.

5. **Two processes writing the same site's record can lose a generation** (`src/lib/run/provenance.ts:66-76`). Zone 1. **Low.**
   - **Problem:** The write queue (`writing`) is per process. If the CLI and the server record the same site at once, both read, then both rename, and one generation is lost. The comment says "neither lost", which is true only within one process.
   - **Fix:** Correct the comment, or retry the write when the file's timestamp changed between the read and the rename.
   - **If we skip it:** Rarely, a just-generated suite goes wholly to the sandbox (finding 3's symptom).

6. **Some tests now need Docker but skip only for Chromium, so they fail for the wrong reason** (`tests/regression/mr-onion.request-guard.spec.ts:70-71`, `src/lib/gap-writer/gap-writer.test.ts:116,167,182`). Zone 1 tests. **Low.**
   - **Problem:** The request-guard check's control suite is a client suite, so it now runs in the sandbox. Gap-test checks also run only in the sandbox. Without Docker, the control marker is never visited, and `saved === asked` fails. These go red rather than passing falsely, but they name the request guard or the gap writer when the real cause is Docker.
   - **Fix:** Add the Docker skip from `test-support/docker.ts` to these tests.
   - **If we skip it:** On a machine without Docker these show as request-guard and gap-writer failures, and someone investigates the wrong code.

7. **Two copies of the "what counts as a test or describe" rule** (`src/lib/run/split.ts:173-185` vs `:138-144`). Zone 1. **Low, redundant.**
   - **Problem:** `walkSuite.isEntry`/`testsIn` re-implement `routing().isDescribe`/`isTest`/`bodyOf`. The comment says they must stay the same. If they drift, a call is a test to one and part of a describe's shell to the other, and the record no longer matches the split.
   - **Fix:** Have `walkSuite` call `routing(file, new Set())` and use its `isDescribe`, `isTest` and `testsUnder`.
   - **If we skip it:** A later edit to one copy (say, accepting another title form) silently changes what is checked against the record.

8. **The artifact download serves the container's content type and file name as given** (`src/app/api/run/route.ts:103-107`, with `src/lib/report/artifacts.ts:95-103`). Zones 1 and 4. **Low.**
   - **Problem:** For a sandbox attachment, `contentType` comes from the container's report, and `fileName` is the last part of the container's path. A name with a character above U+00FF (for example `文.png`) makes the header value invalid, so the request fails with a 500. A `text/html` content type is sent without `X-Content-Type-Options: nosniff`.
   - **Fix:** Send `Content-Type: application/octet-stream` for files from the sandbox (or add `nosniff`), and encode the name as `filename*=UTF-8''${encodeURIComponent(name)}`.
   - **If we skip it:** A model-written test can make its own evidence impossible to download, and the page relies on browsers honouring `attachment`.

**Nice to have**

9. **A leftover fallback reason nothing produces** (`src/lib/pipeline/generate.ts:35,313,323`). Zone 1. **Low.**
   - **Problem:** `typeof MODEL_BODIES_OFF` is still in `FallbackReason` and in `gapFillFallback`'s signature. Nothing in this file produces it any more. Reports still read the constant, so it stays in `model-bodies.ts`.
   - **Fix:** Remove the import and the two union members.

Verdict: fix 1 and 2 first.
Lean: -10 lines possible.
Not checked: whether nightly's runner has a sandbox image, so whether any Docker branch actually runs in CI. Also whether the template generator escapes site text (page names, paths) safely: provenance trusts whatever the generator writes, so an escaping bug there would be recorded as the server's own code.