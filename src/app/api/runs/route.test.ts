/**
 * Tests for the runId path-traversal guard on PATCH /api/runs
 * (TFP-066, Phase 24 reliability audit).
 *
 * The sharpest version of this finding was `archive: true`, which deleted a run's evidence/: an unvalidated runId
 * there was a real deletion risk. TFP-325 (Phase 49) removed that action; the canary test stays, so a request that
 * still sends it can't delete anything outside RUNS_ROOT either.
 *
 * Requires the bundler-style "@/" alias and "next/server" resolution that
 * route.ts uses at runtime - run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/app/api/runs/route.test.ts
 */
import assert from "node:assert";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setting } from "@/lib/settings";
import { randomUUID } from "node:crypto";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-runs-route-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const routeModule = await import("./route.ts");
const { PATCH } = routeModule;
const { NextRequest } = await import("next/server");

after(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
});

before(async () => {
    await mkdir(setting("RUNS_ROOT")!, { recursive: true });
});

function patchRequest(body: unknown) {
    return new NextRequest(new URL("http://localhost/api/runs"), {
        method: "PATCH",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
    });
}

test("PATCH /api/runs archive: traversal-shaped runId is rejected with 400, target directory is never deleted", async () => {
    // runId "../canary-outside" against RUNS_ROOT = <scratchRoot>/runs
    // resolves (via runEvidenceDir -> path.join) to a directory OUTSIDE
    // runs/ entirely: <scratchRoot>/canary-outside/evidence.
    const canaryEvidenceDir = join(scratchRoot, "canary-outside", "evidence");
    await mkdir(canaryEvidenceDir, { recursive: true });
    const canaryFile = join(canaryEvidenceDir, "do-not-delete.txt");
    await writeFile(canaryFile, "still here", "utf8");

    const res = await PATCH(patchRequest({ runId: "../canary-outside", archive: true }));
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.error, "runId must be a valid UUID");
    assert.ok(existsSync(canaryFile), "a path-traversal runId must not be able to delete a directory outside RUNS_ROOT");
});

test("PATCH /api/runs pinned: traversal-shaped runId is rejected with 400", async () => {
    const res = await PATCH(patchRequest({ runId: "../../outside", pinned: true }));
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.error, "runId must be a valid UUID");
});

test("PATCH /api/runs: null-byte-embedded runId is rejected with 400", async () => {
    const res = await PATCH(patchRequest({ runId: `${randomUUID()}\u0000.txt`, pinned: true }));
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.error, "runId must be a valid UUID");
});

test("PATCH /api/runs pinned: a real but unknown UUID is unaffected by the validator (404, not 400)", async () => {
    const res = await PATCH(patchRequest({ runId: randomUUID(), pinned: true }));
    const body = await res.json();

    assert.equal(res.status, 404);
    assert.equal(body.error, "Run not found");
});

test("TFP-325 (Phase 49, review item 13): archive: true is gone; a run's evidence stays, and POST has no sweep", async () => {
    const runId = randomUUID();
    const evidence = join(setting("RUNS_ROOT")!, runId, "evidence");
    await mkdir(evidence, { recursive: true });
    await writeFile(join(evidence, "trace.zip"), "trace", "utf8");
    await writeFile(join(setting("RUNS_ROOT")!, runId, "run.json"), JSON.stringify({ runId, pinned: false, retention: "full", artifactFiles: {} }), "utf8");

    const res = await PATCH(patchRequest({ runId, archive: true }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, "pinned (boolean) is required");
    assert.ok(existsSync(join(evidence, "trace.zip")), "nothing is deleted");
    assert.equal("POST" in routeModule, false, "POST /api/runs (the sweep) is no longer a route");
});
