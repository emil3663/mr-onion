**Zone 4 review: what leaves the sandbox (Phase 45, Gate B)**

What this change does: everything the container sends back now passes through three gates. Files are read by `readSandboxOutput`, which refuses links and hard links and caps each file at 64 MiB. Progress lines on stdout are checked against a strict schema and redacted, then Mr Onion writes them out again in its own words. The run's artifacts are scanned for credentials, and that scan now removes links instead of following them.

Load assumed: one tester and one Mr Onion server on their own machine, with a few runs in a day. The model-written test is the attacker.

### Must fix

1. **A zip bomb in a trace can crash the server** (`src/lib/run/redact.ts:168-205`, `:287-289`). Zone 4, **High**.
   - **What this is:** For a run that logged in, the scan opens every `.zip` and unpacks each entry fully into memory (`Buffer.concat`), keeping all of them in one list.
   - **Problem:** The 64 MiB cap only limits the zip's packed size. Unpacked, the entries have no limit at all. A model test writes `/sandbox/out/a.zip` of about 60 MB, packed about 1000 to 1. It lists the file as an attachment, `bringAttachments` copies it in (`run-pass.ts:226`), and `scrubZipBuffer` tries to hold about 60 GB. The server is killed for lack of memory. The `catch` that would delete a file it can't scan never runs. This answers the zone's first question: no, not for traces.
   - **Fix:** In `readZip`, add up each entry's `uncompressedSize` before `openReadStream`. If the total passes a limit (for example 512 MiB), reject. The existing `catch` then removes the file with a note.
   - **If we skip it:** Any logged-in run with a model-written test can take down the Mr Onion server.

2. **Files with an image or video name are never scanned** (`src/lib/run/redact.ts:301-303`, and `:235-237` inside zips). Zone 4, **Medium**.
   - **What this is:** `.png`, `.webm`, `.pdf` and the other binary types return before any check, and so do zip entries with those names.
   - **Problem:** The sandbox is given the session (`storageState`, `executor.ts:399`). A model test writes the cookie value as plain bytes into `/sandbox/out/x.png` and attaches it. The file is copied, skipped by the scan, stored and offered for download. Unknown file types get a byte search; these don't. Acceptance criterion 4 says "every captured file goes through the credential scan", and these don't.
   - **Fix:** For binary types, use the same rule as unknown types: if `variantBuffers.some(b => original.includes(b))`, remove the file. Do the same for binary-named zip entries (drop the entry or the whole zip). About four lines. This catches a plainly written secret. A deliberately encoded one beats any value scan.
   - **If we skip it:** The criterion's scan test passes while a whole class of files is never scanned.

3. **The link guard is off for every run without a login** (`src/lib/run/redact.ts:333-335`). Zone 4, **Medium**.
   - **What this is:** The new rule in `scrubArtifactDirectory` that removes symlinks, junctions and hard links.
   - **Problem:** It sits after `if (redactor.isEmpty) return []`, so a run with no secrets never removes a link. The download route reads with `readFile` (`src/app/api/run/route.ts:98`), which follows links. Suppose the first layer (`readSandboxOutput` plus the copy) ever let a link into the artifacts folder. On a run without login, which covers most fixture and Toolshop runs, a link to `~/.mr-onion/settings.json` would be served as an attachment. The new test (`redact.test.ts:171`) only covers a run with a secret.
   - **Fix:** Move the `isEmpty` return below the link loop, so only the content scan is skipped. Add one test with `buildRedactor([])`.
   - **If we skip it:** This second layer protects nothing on most runs.

4. **The comment's promise "these checks hold even if the container weren't gone" is not true** (`src/lib/sandbox/output.ts:9-12`, `:45-60`). Zones 4 and 2, **Medium**.
   - **What this is:** The reader checks each folder with `lstat` and opens the file with `O_NOFOLLOW`. It then compares the opened file's device and inode with the last `lstat`.
   - **Problem:** `O_NOFOLLOW` only covers the last part of the path, and the comparison uses an `lstat` taken through the same path. If the container is still running, it can swap `artifacts/` for a symlink to a host folder right after that folder's `lstat`. The final `lstat` and `open` then both land on the same host file. The inode check matches and the host file is read and copied. Today only zone 2's "confirmed gone" check (`sandbox.ts:406-407`) prevents this. Judged on its own, this layer doesn't hold for folders.
   - **Fix:** Smallest honest fix: change the comment to say the folder parts are only safe once the container is gone. Then make that a parameter (`readSandboxOutput(dir, path, { containerGone: true })`) so no caller can skip it. A real fix needs `openat`, which Node doesn't have.
   - **If we skip it:** If the gone check ever weakens, the comment says the reader still protects the host, and it doesn't.

5. **The container's exit code and stderr can make its tests "Not run: start Docker Desktop"** (`src/lib/sandbox/sandbox.ts:442-443`, `src/lib/sandbox/cpu-limit.ts:37-42`, `src/lib/sandbox/run-pass.ts:319-321`). Zones 2 and 4, **Medium**, plausible (I could not run it).
   - **What this is:** Exit 125 or higher with no report is taken to mean Docker couldn't start the container. That gives `unavailable` with Decision 5's reason, and the container's last stderr lines become the detail.
   - **Problem:** Playwright loads the spec in its main process, so a test file can print and then call `process.exit(126)` at load time. All of the unit's tests become "Not run" with "sandbox unavailable: start Docker Desktop". With 125 plus a printed line `docker: Error response from daemon: ... range of CPUs`, the reason becomes the CPU refusal, and `forgetDockerCpuCount()` changes the host's state. The guard at `cpu-limit.ts:33-35` assumes a test can't print those words, but it can. The detail, which is the container's own text, is shown in the run's notes. Zone 4 rebuilds every progress line in its own words, but container text still reaches the notes this way. A model test that should fail is reported as Not run instead of Failed, so a gate that counts failures passes.
   - **Fix:** Only call it "wouldn't run" when the container never started: check `docker inspect --format '{{.State.StartedAt}}'` before removing it, or note that the progress reader saw a `begin` event. Otherwise it is "no report came back". Never put container stderr into notes.
   - **If we skip it:** A model test can choose its own result, and the run blames Docker.

6. **No limit on the total copied out** (`src/lib/sandbox/run-pass.ts:217-241`, `src/lib/sandbox/sandbox.ts:271`). Zones 4 and 2, **Medium**.
   - **What this is:** `bringAttachments` copies every attachment the report lists, each up to 64 MiB. The output folder is a bind mount with no size limit.
   - **Problem:** A test writes 2,000 files of 60 MB and lists them all. About 120 GB is copied into the artifacts folder in the data folder, on top of the temporary copy, and the host disk fills. The criterion's cap ("cut to the report, with the drop named") only holds per file.
   - **Fix:** Keep a running total in `bringAttachments`. Past a limit (for example 1 GiB), drop the rest with the existing note.
   - **If we skip it:** One run can fill the tester's disk, and Mr Onion's own data with it.

### Should fix

7. **The regression spec passes without the sandbox progress path ever running** (`tests/regression/mr-onion.run-progress-ui.spec.ts:240-265`). Zone 4 (test), **Medium**.
   - **What this is:** Criterion 4's "Untrusted data" test. It checks that a markup title shows as text and that no `img` is created.
   - **Problem:** The run page puts every title on screen from the start, taken from the suite's code (`plannedPlaceholders`, `jobs.ts:155`). So `getByText(title)` passes with Docker stopped or with progress lines dropped. The criterion says "a **report**", but the spec deletes the run before any report is shown. No test checks a sandbox report's text (errors, attachment names) in the report view.
   - **Fix:** Wait for the row's status to become running, which only a sandbox `test-begin` causes, before checking. Let one short test finish and check the title in the report view too. Skip with the reason when Docker is missing, so a skip shows up instead of a false pass.
   - **If we skip it:** The criterion's only end-to-end test can't go red for the thing it names.

8. **The progress prefix is written in three places** (`src/lib/sandbox/progress.ts:17`, `src/lib/run/output.ts:5`, `src/lib/run/progress-reporter.ts:8`). Zone 4 and host code, **Low** (redundant).
   - **What this is:** `"MRONION_PROGRESS "` is a constant in two files and a string literal in the reporter source.
   - **Problem:** If one copy changes, the sandbox's lines are all dropped, or the host stops reading its own, with no error.
   - **Fix:** Export it once from `progress-reporter.ts`, import it in both readers, and put it into the reporter source with `${}`.
   - **If we skip it:** A rename silently breaks live progress.

**Tests and where they run:** `output.test.ts`, `progress.test.ts` and `redact.test.ts` are in `test:unit` and need no Docker. `output.test.ts` skips its symlink cases on Windows without Developer Mode, but the junction and hard-link cases still run. The UI spec has no skip, but it can't fail on the sandbox path (finding 7).

Verdict: fix 1 to 6 first.

Lean: -3 lines possible.

Not checked: I ran nothing. Finding 5 depends on Playwright loading the spec in its main process and on the container's `timeout` wrapper passing the child's exit code through. Both are plausible but unconfirmed.