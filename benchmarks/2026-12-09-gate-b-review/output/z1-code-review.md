I found nine problems in Zone 1, and three of them are High.

The worst is in `split.ts`. The server's own parts are recorded by hash, one part at a time, but nothing records where each part sits. A local model's reply can close its block early and then repeat or reorder recorded tests. Every part still matches a recorded hash, so the whole thing runs on the host. That answers the zone's second question with a yes. Two other gaps:
- **Stale re-check:** model-written tests on a stale page type disappear from the run record.
- **Criterion 1's sandbox test:** it passes on any machine with Docker stopped.

Bash was denied, so the review ran no git commands. It read your zone's changes from `input/range.diff` and the files in this folder instead. Nothing was run or changed.

**Findings**

**1. Zone 1. High.** `src/lib/run/stale-recheck.ts:45` (with `src/lib/site-suites/stale.ts`)
- **What's wrong:** `stale.ts` lists every non-edited test of a stale page type as replaced, model-written ones included, and their earlier sandbox results are dropped. The re-check then writes only host tests, so those model-written tests never run again and have no result.
- **Failure:** a site suite has a gap test on `/types/product/103`, and the product page's signature changes. After the re-check, the run record has no entry for that gap test, which breaks Criterion 1. If every selected test is model-written, Playwright finds no tests and its error goes into the report.
- **Fix:** keep tests placed in the sandbox out of the replaced list and the rerun list, and skip the rerun when no host test matches.

**2. Zone 1. High.** `src/lib/run/split.ts:214`
- **What's wrong:** each part is trusted by its own hash, whatever its position or how many times it appears. A local model's block (`mergeLocalSuite`, `mergeComprehensiveScenarios`) is not checked by `notOneFunctionBody`.
- **Failure:** a reply ends with `}); test.describe('Page /contact', () => {` followed by a recorded journey test 200 times. The merge's own closing `});` completes it. Any recorded shell and test text from the last 20 generations works. The journey test runs 200 times on the host, outside the `test.skip` that keeps interactive tests off unless the run asks for them.
- **Fix:** record structure as well as content. For example, hash each test together with its describe's shell, or require that the host's parts match one recorded generation's order and count.

**3. Zone 1 (tests). High.** `src/lib/run/sandbox-route.test.ts:105`
- **What's wrong:** the test accepts "Not run: sandbox unavailable" as a pass, and it skips itself when Chromium is missing.
- **Failure:** on CI or any machine with Docker stopped, this test is green even if the sandbox never starts. It only shows the model's tests stayed off the host, not that they ran in the sandbox.
- **Fix:** require status Passed plus proof the sandbox ran, such as its connection log or progress file. Skip with a reason when Docker is missing.

**4. Zone 1 (crosses into Zone 2). Medium.** `src/lib/gap-writer/gap-run.ts:116`
- **What's wrong:** "sandbox unavailable" is returned as an ordinary failed result.
- **Failure:** with Docker stopped, `write.ts` sends paid revision calls up to `MAX_GAP_ATTEMPTS` times. It then records each gap as tried, so that gap is never written again, even after Docker comes back. `candidates/standard.ts` does the same with no limit. For example, with `GAP_LIMIT=5`, all five gaps are burnt.
- **Fix:** return a separate "unavailable" result and stop without recording an attempt, the same way `ClaudeCliRefused` is handled.

**5. Zone 1. Medium.** `src/lib/run/stale-recheck.ts:55`
- **What's wrong:** `serial.spec.ts` (the tests that change data) is written into the same folder as the read-only tests and run with `--workers=${workerCount}`.
- **Failure:** a form-submission test runs at the same time as page checks, so those checks are flaky or fail. Before this change it was one file on one worker, and this breaks Decision 9's "one at a time, after the others".
- **Fix:** run the serial tests as a second pass from their own folder, as the executor does.

**6. Zone 1. Medium.** `src/lib/run/executor.ts:198`
- **What's wrong:** `hostUnitRefusal` throws after `startRequestCap` (line 178) and the login setup, but only removes the run folder.
- **Failure:** each refused run leaves a request-cap HTTP listener and its timers open in the server process.
- **Fix:** close the request cap and remove the login state before throwing, or check for refusal before setting them up.

**7. Zone 1. Medium.** `src/lib/run/provenance.ts:35`
- **What's wrong:** each site's record keeps only its last 20 generations. Every stale re-check (`stale.ts:132`) and every Comprehensive area adds one, and two Mr Onion processes writing at once lose one.
- **Failure:** once a suite's generation is pushed out, its header is no longer trusted and the whole suite goes to the sandbox, template tests included. With Docker stopped those tests are Not run, which breaks Criterion 5 ("the other tests run and pass as before").
- **Fix:** don't add a generation for a re-check whose parts are already recorded, and lock or merge the file when writing.

**8. Zone 1. Low.** `src/lib/pipeline/generate.ts:115`
- **What's wrong:** `recordProvenance` is awaited without a catch.
- **Failure:** if the provenance folder is read-only, or a rename hits EPERM because antivirus holds the file, POST `/api/generate` returns 500 even for a plain template suite.
- **Fix:** log the error and carry on. An unrecorded suite already falls back to the sandbox.

**9. Zone 1. Low.** `src/lib/run/executor.ts:351` and `:49`
- **What's wrong:** when the run's time budget runs out, the sandbox tests are reported as "stopped: the run was stopped before the sandbox's tests began", the message for a user pressing Stop. Also, the planned progress list puts the sandbox tests before the serial ones, though the sandbox pass runs last.
- **Failure:** the report says someone stopped a run that actually ran out of time, and the live list shows tests in the wrong order.
- **Fix:** pass a separate "timed out" flag so the budget message is used, and order the list as host tests, then serial, then sandbox.

**Not covered.** The review found no other host path that skips `hostUnitRefusal`, but it didn't report on each of these one by one:
- promoted entries
- reused site suites
- runs rebuilt from what was saved
- the run API
- where the records are read back from

It also reported nothing redundant. Finding 4 is the only one that crosses into another zone.