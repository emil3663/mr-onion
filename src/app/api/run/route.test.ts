/**
 * Tests for the runId path-traversal guard on GET/DELETE /api/run
 * (TFP-066, Phase 24 reliability audit).
 *
 * The property that matters: runId flows into path.join(RUNS_ROOT, runId,
 * ...) in persistence.ts, which resolves ".." segments. A traversal-shaped
 * runId must be rejected with 400 before it ever reaches a filesystem call
 * - proven here by planting a real file/dir OUTSIDE RUNS_ROOT that a
 * successful traversal would read, and asserting the route never returns
 * its contents.
 *
 * Requires the bundler-style "@/" alias and "next/server" resolution that
 * route.ts uses at runtime - run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/app/api/run/route.test.ts
 */
import assert from "node:assert";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setting } from "@/lib/settings";
import { randomUUID } from "node:crypto";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-run-route-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const { GET, DELETE, POST } = await import("./route.ts");
const { runJobs } = await import("@/lib/run/jobs");
const { NextRequest } = await import("next/server");

after(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
});

before(async () => {
    await mkdir(setting("RUNS_ROOT")!, { recursive: true });
});

async function plantSecretRunOutsideRunsRoot() {
    // runId "../secret-outside" against RUNS_ROOT = <scratchRoot>/runs
    // resolves (via path.join) to <scratchRoot>/secret-outside - one level
    // OUTSIDE the runs directory. If validation is bypassed, GET would
    // read this file and leak it in the response.
    const secretDir = join(scratchRoot, "secret-outside");
    await mkdir(secretDir, { recursive: true });
    await writeFile(
        join(secretDir, "run.json"),
        JSON.stringify({ runId: "SECRET-LEAKED", baseUrl: "SECRET-LEAKED", result: { runStatus: "passed" } }),
        "utf8"
    );
    return secretDir;
}

test("GET /api/run: traversal-shaped runId is rejected with 400, never reads the target file", async () => {
    await plantSecretRunOutsideRunsRoot();

    const req = new NextRequest(new URL("http://localhost/api/run?runId=../secret-outside"));
    const res = await GET(req);
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.error, "runId must be a valid UUID");
    assert.notEqual(body.baseUrl, "SECRET-LEAKED", "the traversal target's content must never reach the response");
});

test("GET /api/run: absolute-path-shaped runId is rejected with 400", async () => {
    const req = new NextRequest(new URL(`http://localhost/api/run?runId=${encodeURIComponent("/etc/passwd")}`));
    const res = await GET(req);
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.error, "runId must be a valid UUID");
});

test("GET /api/run: a real but unknown UUID is unaffected by the validator (404, not 400)", async () => {
    const req = new NextRequest(new URL(`http://localhost/api/run?runId=${randomUUID()}`));
    const res = await GET(req);
    const body = await res.json();

    assert.equal(res.status, 404);
    assert.equal(body.error, "Run not found");
});

test("DELETE /api/run: traversal-shaped runId is rejected with 400", async () => {
    const req = new NextRequest(new URL("http://localhost/api/run"), {
        method: "DELETE",
        body: JSON.stringify({ runId: "../../outside" }),
        headers: { "content-type": "application/json" },
    });
    const res = await DELETE(req);
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.error, "runId must be a valid UUID");
});

test("DELETE /api/run: a real but unknown UUID is unaffected by the validator (404, not 400)", async () => {
    const req = new NextRequest(new URL("http://localhost/api/run"), {
        method: "DELETE",
        body: JSON.stringify({ runId: randomUUID() }),
        headers: { "content-type": "application/json" },
    });
    const res = await DELETE(req);
    const body = await res.json();

    assert.equal(res.status, 404);
    assert.equal(body.error, "Run not found");
});

// TFP-067: req.json() error handling. The existing "code is required" check
// already returns 400 for any falsy `code`, so guarding req.json() with
// .catch(() => ({})) is enough here - no separate malformed-body branch
// needed, unlike crawl/introspect where baseUrl is optional.
test("POST /api/run: truncated JSON body returns 400 with a JSON error body, not a 500", async () => {
    const req = new NextRequest(new URL("http://localhost/api/run"), {
        method: "POST",
        body: "{not valid json",
        headers: { "content-type": "application/json" },
    });
    const res = await POST(req);
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(typeof body.error, "string");
});

/**
 * TFP-208: an artifact asked for while its run is being saved is served once the save is done, not refused.
 * ISTQB technique: state transition - a finished run goes from saving (its evidence being moved into its folder)
 * to saved. The regression suite's evidence download failed once (2026-10-16) with 404 "Artifact file is
 * unavailable": the run read as finished, and its file had just been moved. Here the save moves the file at
 * once and names its new place only later; a request in between must wait and get the file.
 */
test("GET /api/run?artifactId: during the run's save, waits for it and serves the moved file (TFP-208)", async () => {
    const { runJobs } = await import("../../../lib/run/jobs.ts");
    const { runEvidenceDir } = await import("../../../lib/run/persistence.ts");
    const runId = randomUUID();
    const artifactDir = join(scratchRoot, `artifacts-${runId}`);
    await mkdir(artifactDir, { recursive: true });
    const oldPath = join(artifactDir, "video.webm");
    await writeFile(oldPath, "the video", "utf8");
    const newPath = join(runEvidenceDir(runId), "video.webm");
    const job = {
        id: runId,
        artifactDir,
        artifactFiles: new Map([["video", { filePath: oldPath, fileName: "video.webm", contentType: "video/webm" }]]),
        result: { runId, runStatus: "failed" },
        saving: undefined as Promise<void> | undefined,
    };
    let finish: () => void = () => undefined;
    job.saving = (async () => {
        await mkdir(runEvidenceDir(runId), { recursive: true });
        await rename(oldPath, newPath);
        await new Promise<void>((done) => { finish = done; });
        job.artifactFiles = new Map([["video", { filePath: newPath, fileName: "video.webm", contentType: "video/webm" }]]);
    })();
    runJobs.set(runId, job as never);
    try {
        while (existsSync(oldPath)) await new Promise((done) => setTimeout(done, 10));
        const pending = GET(new NextRequest(new URL(`http://localhost/api/run?runId=${runId}&artifactId=video`)));
        setTimeout(() => finish(), 50);
        const res = await pending;
        assert.equal(res.status, 200);
        assert.equal(await res.text(), "the video");
    } finally {
        runJobs.delete(runId);
    }
});

test("TFP-309: an artifact in a folder that only starts with the run's folder name isn't served (separator-safe, as TFP-198)", async () => {
    const { runJobs } = await import("../../../lib/run/jobs.ts");
    const runId = randomUUID();
    const artifactDir = join(scratchRoot, `artifacts-${runId}`);
    // A sibling whose name begins with the run's artifact folder's: a prefix check without a separator takes it as inside.
    const sibling = `${artifactDir}-other`;
    await mkdir(artifactDir, { recursive: true });
    await mkdir(sibling, { recursive: true });
    const outside = join(sibling, "secret.txt");
    await writeFile(outside, "SECRET-OUTSIDE-THE-RUN", "utf8");
    runJobs.set(runId, {
        id: runId,
        artifactDir,
        artifactFiles: new Map([["x", { filePath: outside, fileName: "secret.txt", contentType: "text/plain" }]]),
        result: { runId, runStatus: "failed" },
    } as never);
    try {
        const res = await GET(new NextRequest(new URL(`http://localhost/api/run?runId=${runId}&artifactId=x`)));
        const body = await res.text();
        assert.equal(res.status, 400, body);
        assert.doesNotMatch(body, /SECRET-OUTSIDE-THE-RUN/);
    } finally {
        runJobs.delete(runId);
    }
});

test("TFP-325 (Phase 49, review item 14): evidence the clean-up removed says so, on disk and in memory, and its links show no download", async () => {
    const runId = randomUUID();
    const download = `/api/run?runId=${runId}&artifactId=a1`;
    const artifact = { artifactId: "a1", label: "Trace", artifactType: "trace", browser: "chromium", testId: "t", testTitle: "x", fileName: "trace.zip", downloadPath: download };
    await mkdir(join(setting("RUNS_ROOT")!, runId), { recursive: true });
    await writeFile(join(setting("RUNS_ROOT")!, runId, "run.json"), JSON.stringify({
        runId, retention: "archived", artifactFiles: {},
        result: { runStatus: "failed", duration: 1, progress: {}, report: { defects: { issues: [{ artifacts: [artifact] }] }, usability: { findings: [{ artifacts: [artifact] }], sessionEvidence: [artifact] } } },
    }), "utf8");

    const file = await GET(new NextRequest(new URL(`http://localhost${download}`)));
    assert.equal(file.status, 404);
    assert.match((await file.json()).error, /cleared by the evidence clean-up/);

    const snapshot = await (await GET(new NextRequest(new URL(`http://localhost/api/run?runId=${runId}`)))).json();
    const links = [snapshot.result.report.defects.issues[0].artifacts[0], snapshot.result.report.usability.findings[0].artifacts[0], snapshot.result.report.usability.sessionEvidence[0]];
    for (const link of links) {
        assert.equal(link.cleared, true);
        assert.equal(link.downloadPath, undefined, "no Download button for a cleared file");
    }

    // A run still in memory, its evidence cleared while it was there: the same answer, not "Artifact file is unavailable".
    const liveId = randomUUID();
    runJobs.set(liveId, { id: liveId, artifactFiles: new Map(), evidenceCleared: true, artifactDir: join(scratchRoot, "none") } as never);
    try {
        const live = await GET(new NextRequest(new URL(`http://localhost/api/run?runId=${liveId}&artifactId=a1`)));
        assert.equal(live.status, 404);
        assert.match((await live.json()).error, /cleared by the evidence clean-up/);
    } finally {
        runJobs.delete(liveId);
    }
});

// Gate B code review, finding 4 (acceptance criterion 6): a clear that removed some files and not others (one held
// open) left the record "full", so a removed file's link said "Artifact file is unavailable", not that it was cleared.
test("after a clear that removed only some files, a removed file's link says it was cleared; the one left still downloads (Gate B finding 4)", async () => {
    const { saveRun, NOW } = await import("../../../test-support/saved-runs.ts");
    const { clearRunEvidence } = await import("@/lib/run/retention");
    const fsPromises = (await import("node:fs/promises")).default;
    const { syncBuiltinESMExports } = await import("node:module");
    const runId = await saveRun({ daysOld: 40, tests: [{ title: "a", status: "Passed", file: "on disk" }, { title: "b", status: "Passed", file: "on disk" }] });
    const realRm = fsPromises.rm;
    // As Windows does with a file held open: the rest goes, the held one stays, and rm fails.
    fsPromises.rm = (async (path: Parameters<typeof realRm>[0], ...rest: unknown[]) => {
        if (!String(path).endsWith("evidence")) return (realRm as (...args: unknown[]) => Promise<void>)(path, ...rest);
        await realRm(join(String(path), "test-0"), { recursive: true, force: true });
        throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
    }) as typeof realRm;
    syncBuiltinESMExports();
    let cleared;
    try {
        cleared = await clearRunEvidence(runId, NOW);
    } finally {
        fsPromises.rm = realRm;
        syncBuiltinESMExports();
    }
    assert.equal(cleared.cleared, false);
    assert.ok(cleared.bytesFreed > 0, "one file went");

    const removed = await GET(new NextRequest(new URL(`http://localhost/api/run?runId=${runId}&artifactId=artifact-0`)));
    assert.equal(removed.status, 404);
    assert.match((await removed.json()).error, /cleared by the evidence clean-up/);
    const left = await GET(new NextRequest(new URL(`http://localhost/api/run?runId=${runId}&artifactId=artifact-1`)));
    assert.equal(left.status, 200, "the file still there still downloads");
});

test("TFP-326 (review finding 1): the app's run asks for the daily evidence clean-up once it has started", async () => {
    // A real run would start Playwright; the route's own source is read instead. The helper it calls is tested in
    // src/lib/run/evidence-cleanup.test.ts (review item 12); this fails if the route stops calling it.
    const { readFile } = await import("node:fs/promises");
    const source = await readFile(new URL("./route.ts", import.meta.url), "utf8");
    const started = source.indexOf("await startRunJob(");
    const asked = source.indexOf("cleanUpAfterSave(job.runId)");
    const replied = source.indexOf("NextResponse.json(job, { status: 202 })");
    assert.ok(started > 0 && asked > started && replied > asked, "cleanUpAfterSave(job.runId) between startRunJob and the 202");
});
