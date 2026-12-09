**What this change does:** It runs model-written Playwright tests inside a Docker container. The container gets a read-only copy of the specs, one writable output folder, every capability dropped, a non-root user, a read-only root filesystem and fixed limits. If Docker is missing, every model-written test is marked Not run with Decision 5's reason. `run-pass.ts` turns what the container sends back into the run's report.

Load assumed: one person running Mr Onion on their own machine, plus nightly CI on Linux. One sandbox run at a time per run.

Everything here comes from reading the code only. I ran nothing.

---

### Must fix

1. **A model-written test can write its own "all passed" report** (`src/lib/sandbox/run-pass.ts:347`, `src/lib/sandbox/sandbox.ts:407`). Zones 2 and 4. **Medium.**
   - **What this is:** After the run, `report.json` in the output folder is taken as Playwright's result. Its suites are merged into the run's report as they are (`executor.ts:458`).
   - **Problem:** The test runs as the same user that owns `/sandbox/out`, and that folder is writable. Here is a concrete attack. A test does `fs.writeFileSync('/sandbox/out/report.json', fake)`, then `fs.chmodSync(…, 0o444)`. Every capability is dropped, so Playwright's own reporter cannot overwrite the file (EACCES), and the fake stays. Nothing checks the report against the unit's own tests. So failed tests can show as passed, and made-up specs with any title can be added.
   - **Fix:** Before merging, keep only the report's specs whose title path matches one of `parseTestUnits(options.code)`, one result each. Any unit test missing from the report becomes Not run (`notRunReport` already builds those). As a second guard, have the reporter write to a path the tests can't reach, such as a second mount that only the reporter knows. The first step is about 15 lines.
   - **If we skip it:** A test can fake its own result, and the gate trusts it.

2. **Docker's own client config can put proxy variables into the container** (`src/lib/sandbox/sandbox.ts:247-251`). Zone 2, and zone 4 because redaction relies on `proxySecrets` (`child-env.ts:61`). **Medium.**
   - **What this is:** The container is meant to get only the `NAME=value` entries built here.
   - **Problem:** Docker documents that when `~/.docker/config.json` has a `proxies` block, the Docker CLI adds `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and `FTP_PROXY` (and their lowercase forms) to every `docker run`. On a corporate machine with `http://user:pass@proxy:8080` set there, a test reads the password with `process.env.HTTPS_PROXY`. `proxySecrets` only looks at Mr Onion's own `process.env`, so this password is not redacted when the test prints it into the report. The containment test can't catch it: its CI runner has no such config, and its check doesn't look for `PROXY` names. This breaks Acceptance Criterion 2's environment rule.
   - **Fix:** Always pass these names as empty values in `sandboxRunArgs`, for example `--env HTTP_PROXY= --env HTTPS_PROXY= --env NO_PROXY= --env FTP_PROXY= --env ALL_PROXY=` plus the lowercase forms. A value you set yourself takes priority over the client config. Also add `PROXY` to the containment test's environment-name regex.
   - **If we skip it:** A proxy password reaches a test, and from there it can reach the stored report.

3. **Docker can drop the memory and process limits without stopping the run** (`src/lib/sandbox/sandbox.ts:263-265`, readiness check at `:290-303`). Zone 2. **Medium.**
   - **What this is:** The container is capped with `--memory 2g`, `--memory-swap 2g` and `--pids-limit 1024`.
   - **Problem:** If the engine has no cgroup controller for a limit, Docker does not refuse it. Examples are rootless Docker on cgroup v1, or a kernel booted without swap accounting. Docker prints `WARNING: … Limitation discarded` and starts the container anyway, with exit 0 and no limit. Only the CPU limit gets a real refusal (`NanoCPUs`), which `cpuRefusal` already handles. So a test can fork-bomb the machine or use all its memory, and the run reads as normal. This does not fail closed.
   - **Fix:** In `sandboxReadiness`, ask once with `docker info --format '{{.MemoryLimit}} {{.SwapLimit}} {{.PidsLimit}} {{.CPUCfsQuota}}'`. It can share the call that already reads `NCPU`. If any answer isn't `true`, return a problem, which makes the run "unavailable". About 5 lines.
   - **If we skip it:** On some engines, a hostile test runs with no memory or process limit.

### Should fix

4. **The containment tests can skip in nightly CI without failing it** (`src/test-support/docker.ts:8`, `.github/workflows/nightly.yml:58`). Zone 2. **Medium.**
   - **What this is:** All of Acceptance Criterion 2's evidence skips when Docker doesn't answer. That covers the files, environment, privileges, read-only root, orphan removal and link tests. So does Criterion 5's "installed but not answering" test. The only place these tests run is nightly on `ubuntu-26.04`.
   - **Problem:** The nightly job turns Chromium skips into failures ("here none may skip"), but not Docker skips. If the runner's Docker daemon is down or missing, nightly stays green with "skipped N", and AC2 has no evidence. Also, on Linux, `--user` is the runner's own uid. The `pwuser` path that Windows and macOS use is never run in CI.
   - **Fix:** When `CI` is set, make `dockerSkipReason()` throw instead of returning a reason. One line.
   - **If we skip it:** The AC2 tests can stop running and nobody notices.

5. **A stop that lands just before the container starts is lost** (`src/lib/sandbox/sandbox.ts:401-406`). Zone 2. **Low.**
   - **What this is:** When the tester stops the run, `stop()` calls `docker rm --force <name>`.
   - **Problem:** The abort can fire after the listener is added but before Docker has created the container, while the CLI is still starting. Then `rm` gets "no such container" and treats that as done (`stopping` resolves to `true`). `docker run` then starts the container anyway, and it runs until its time limit, up to 10 minutes or the rest of the budget.
   - **Fix:** In `stop`, also call `options.signal`'s abort on the run's own process (`child.kill()`), and after `run` returns, remove the container again if `signal.aborted`. Or keep calling `removeContainer` until `docker run` has exited.
   - **If we skip it:** The stop button sometimes does nothing for minutes.

6. **Spec code can choose the "unavailable" reason** (`src/lib/sandbox/sandbox.ts:442`, `src/lib/sandbox/cpu-limit.ts:37-39`). Zone 2. **Low.**
   - **What this is:** Exit 125 or higher with no report is read as "Docker wouldn't run it". Exit 125 together with Docker's prefix on stderr is read as a CPU refusal.
   - **Problem:** `timeout` passes on Playwright's exit code, and an attached `docker run` carries the container's stderr. Suppose a spec's top-level code runs in the runner process (Playwright loads files there to list them). It can print `docker: Error response from daemon: range of CPUs…` and call `process.exit(125)`. That gives `SANDBOX_CPU_REFUSED` and clears the cached CPU count. The test in `cpu-limit.test.ts:67` only tries exit 139, so it misses this case. The tests still end Not run, but for a made-up reason.
   - **Fix:** Use `docker create` and then `docker start -a`. Any 125 from `create` is Docker's own; after that, treat every exit code as the test's.
   - **If we skip it:** A hostile test can make the run blame Docker instead of itself.

7. **No `--pull never`, and any image carrying the tag is trusted** (`src/lib/sandbox/sandbox.ts:253`, `proxy-container.ts:37`, `sandbox.ts:299`). Zones 2 and 3. **Low.**
   - **Problem:** If the local tag is gone between the readiness check and `docker run` (for example after a `docker image prune -a`), `docker run` tries to pull `mr-onion-sandbox:…` from the configured registry or mirror. Separately, readiness accepts any local image with that tag, without checking that it was built from the pinned base.
   - **Fix:** Add `"--pull", "never"` to both `run` argument lists. Optionally, check a label the build sets.
   - **If we skip it:** In a rare case, an image that wasn't built from the pinned base could run the tests.

8. **The Dockerfile's frontend image is not pinned** (`sandbox/Dockerfile:1`). Zone 2. **Low.**
   - **Problem:** `# syntax=docker/dockerfile:1` makes BuildKit pull and run a moving tag that controls the whole build. It sits beside a base image pinned by digest. Nothing in this Dockerfile needs a newer syntax.
   - **Fix:** Delete the line (−1 line), or pin it by digest.
   - **If we skip it:** The image is only as trusted as an unpinned upstream tag.

9. **Running Mr Onion as root on Linux makes every sandboxed test Not run with the wrong reason** (`src/lib/sandbox/proxy-container.ts:15`, `sandbox.ts:329`, `run-pass.ts:292`). Zone 2. **Low.**
   - **Problem:** At uid 0, the container user falls back to `pwuser`. The specs and output folders come from `mkdtemp` with mode 0700, owned by root. `pwuser` can't read the specs or write the report, so the result is "no report came back", not Decision 5's reason.
   - **Fix:** Use `"0:0"` there? No, that would run as root. Instead, `chown` or `chmod` the two temp folders for `pwuser` when uid is 0, or refuse with a clear reason.
   - **If we skip it:** A user running with `sudo` gets confusing results. It still fails closed.

10. **A test that runs out of memory is reported as hitting the time limit** (`src/lib/sandbox/sandbox.ts:438`). Zone 2. **Low.**
    - **Problem:** When the kernel kills Playwright for using too much memory, `timeout` exits 137, which this code reads as `timedOut`. The note then says "the run reached its time limit".
    - **Fix:** Count only 124, plus 137 when the elapsed time is at least the limit.
    - **If we skip it:** People chase the wrong cause.

### Nice to have

11. **`sandboxReady` is only used by tests** (`src/lib/sandbox/sandbox.ts:306-309`). Zone 2. **Low (lean).**
    - **Fix:** Have the test call `"problem" in await sandboxReadiness()` and delete the wrapper (−5 lines).

Duplication note: `sandboxEnv` (`run-pass.ts:84`) repeats `runInSandbox`'s allow-list check. It is a guard, so I left it as is on purpose.

Verdict: fix 1, 2 and 3 first.
Lean: −6 lines possible.
Not checked: whether Playwright 1.62 loads spec files inside the runner process (finding 6 depends on it), and whether Docker Desktop on Windows also adds its GUI proxy settings to containers (it would make finding 2 more likely). Both need a run, which the brief doesn't allow.