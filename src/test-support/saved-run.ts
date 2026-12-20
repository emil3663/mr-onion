import assert from "node:assert";
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname } from "node:path";

/**
 * TFP-208: waits until a run started through /api/run has finished and been saved, and returns its job.
 *
 * A job's result is set before its run.json is written (a temporary file, then renamed over it). A test that
 * returned at the result left that write running into its file's cleanup, which removes the runs folder:
 * "ENOENT: no such file or directory, rename '...run.json.tmp' -> '...run.json'", an unhandled rejection that
 * failed hardening.test.ts once in TFP-208's first full unit run. Every test that waits on a run waits here.
 *
 * The run modules are imported when called, not with this file, because the tests point MRONION_RUNS_ROOT at
 * their scratch folder before they import them.
 */
export async function waitForSavedRun(runId: string, limitMs: number) {
    const { runJobs } = await import("../lib/run/jobs.ts");
    const { runJsonPath } = await import("../lib/run/persistence.ts");
    // TFP-322: each write's temporary file is its own (run.json.<pid>.<id>.tmp), so none of them may be left.
    const writing = (file: string) => readdirSync(dirname(file)).some((name) => name.startsWith(`${basename(file)}.`) && name.endsWith(".tmp"));
    const saved = () => existsSync(runJsonPath(runId)) && !writing(runJsonPath(runId));
    const started = Date.now();
    while (!runJobs.get(runId)?.result || !saved()) {
        assert.ok(Date.now() - started < limitMs, `the run finished and was saved within ${limitMs / 60_000} minutes`);
        await new Promise((done) => setTimeout(done, 250));
    }
    return runJobs.get(runId)!;
}
