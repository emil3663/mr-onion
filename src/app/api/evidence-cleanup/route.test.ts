/**
 * Phase 49 (TFP-326): the evidence clean-up's API, request by request and reply by reply.
 * - /api/evidence-cleanup: GET the card's preview; POST { action: "approve", fingerprint } | { action: "turn-off" } |
 *   { action: "not-now" }.
 * - /api/evidence-cleanup/site: GET ?baseUrl= one site's warning; POST { baseUrl, runIds } clears it.
 * The rules behind them are src/lib/run/evidence-cleanup.test.ts's; this checks the HTTP answers, and that the writes
 * are JSON POSTs under /api, which the proxy guards (review item 15).
 *
 * MRONION_RUNS_ROOT points at a temporary folder, emptied before each test: nothing here touches the real runs/.
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/app/api/evidence-cleanup/route.test.ts
 */
import assert from "node:assert";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-evidence-cleanup-route-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const card = await import("./route.ts");
const site = await import("./site/route.ts");
const { NextRequest } = await import("next/server");
const { emptyRunsRootBeforeEach, evidenceOf, saveRun } = await import("../../../test-support/saved-runs.ts");
const { readsMade } = await import("../../../lib/run/saved-run-reader.ts");
const { countReads } = await import("../../../lib/run/saved-runs-remembered.ts");

after(() => rmSync(scratchRoot, { recursive: true, force: true }));
emptyRunsRootBeforeEach();
// "Not now" lasts until the server restarts, so on globalThis; each test starts without it.
const serverState = () => (globalThis as { __mrOnionEvidenceCleanup?: { notNow: boolean } }).__mrOnionEvidenceCleanup;
beforeEach(() => {
    const now = serverState();
    if (now) now.notNow = false;
});

const post = (path: string, body: unknown) => new NextRequest(`http://localhost:3000${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (path: string) => new NextRequest(`http://localhost:3000${path}`);
const answer = async (response: Response) => ({ status: response.status, body: await response.json() });

/** An old run the rule clears (its failure fixed since), on a site of its own. */
async function clearable(site: string) {
    const old = await saveRun({ site, daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    await saveRun({ site, daysOld: 35, tests: [{ title: "a", status: "Passed" }] });
    return old;
}

test("GET /api/evidence-cleanup: the card's preview, counts and sizes only, and the fingerprint to send back", async () => {
    await clearable("https://shop.example");
    const { status, body } = await answer(await card.GET());
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body).sort(), ["clear", "counted", "evidenceUnreadable", "fingerprint", "keptNewest", "keptPinned", "lastCleanup", "notNow", "notRead", "runGoing", "state"]);
    assert.deepEqual(body.clear, { runs: 1, bytes: 1000 });
    assert.equal(body.state, "waiting");
    assert.match(body.fingerprint, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(JSON.stringify(body), /shop\.example/);
});

test("POST approve: with the card's fingerprint it cleans and turns on; with another, 409 and the new counts; without one, 400", async () => {
    const old = await clearable("https://shop.example");
    assert.deepEqual((await answer(await card.POST(post("/api/evidence-cleanup", { action: "approve" })))).status, 400);
    const stale = await answer(await card.POST(post("/api/evidence-cleanup", { action: "approve", fingerprint: "0".repeat(64) })));
    assert.equal(stale.status, 409);
    assert.equal(stale.body.outcome, "changed");
    assert.deepEqual(stale.body.preview.clear, { runs: 1, bytes: 1000 });
    assert.ok(existsSync(evidenceOf(old)), "nothing removed");

    const { fingerprint } = (await answer(await card.GET())).body;
    const done = await answer(await card.POST(post("/api/evidence-cleanup", { action: "approve", fingerprint })));
    assert.equal(done.status, 200);
    assert.equal(done.body.outcome, "cleaned");
    assert.deepEqual({ runs: done.body.result.clearedRuns, bytes: done.body.result.clearedBytes }, { runs: 1, bytes: 1000 });
    assert.equal(done.body.preview.state, "on", "the card's new state comes back with it");
    assert.equal(existsSync(evidenceOf(old)), false);
});

test("POST turn-off and not-now answer the card's new state; another action, or none, is 400", async () => {
    const { fingerprint } = (await answer(await card.GET())).body;
    await card.POST(post("/api/evidence-cleanup", { action: "approve", fingerprint }));
    const off = await answer(await card.POST(post("/api/evidence-cleanup", { action: "turn-off" })));
    assert.deepEqual({ status: off.status, state: off.body.state }, { status: 200, state: "off" });
    const hidden = await answer(await card.POST(post("/api/evidence-cleanup", { action: "not-now" })));
    assert.deepEqual({ status: hidden.status, notNow: hidden.body.notNow }, { status: 200, notNow: true });
    for (const body of [{}, { action: "sweep" }, { action: "archive" }, "approve"]) {
        assert.equal((await card.POST(post("/api/evidence-cleanup", body))).status, 400, JSON.stringify(body));
    }
});

test("GET /api/evidence-cleanup/site: one site's warning by its address; no address, or one that isn't, is 400", async () => {
    const run = await saveRun({ site: "https://mine.example", daysOld: 2, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    const { status, body } = await answer(await site.GET(get(`/api/evidence-cleanup/site?baseUrl=${encodeURIComponent("https://mine.example/cart")}`)));
    assert.equal(status, 200);
    assert.deepEqual(body, { runs: 1, bytes: 1000, runIds: [run], keptPinned: 0, reports: 1, unfixed: { count: 1, names: ["pay (chromium)"] }, notRead: 0 });
    assert.equal((await site.GET(get("/api/evidence-cleanup/site"))).status, 400);
    assert.equal((await site.GET(get("/api/evidence-cleanup/site?baseUrl=not%20a%20site"))).status, 400);
});

test("POST /api/evidence-cleanup/site: clears what the warning counted; attack 4's requests are 400 and delete nothing", async () => {
    const mine = await saveRun({ site: "https://mine.example", daysOld: 2, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    const theirs = await saveRun({ site: "https://theirs.example", daysOld: 2, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    for (const body of [{ baseUrl: "https://mine.example", runIds: [mine, theirs] }, { baseUrl: "https://mine.example", runIds: ["../x"] }, { baseUrl: "https://mine.example" }, {}]) {
        const refused = await answer(await site.POST(post("/api/evidence-cleanup/site", body)));
        assert.equal(refused.status, 400, JSON.stringify(body));
        assert.equal(refused.body.outcome, "refused");
    }
    assert.ok(existsSync(evidenceOf(mine)) && existsSync(evidenceOf(theirs)), "nothing deleted");
    const done = await answer(await site.POST(post("/api/evidence-cleanup/site", { baseUrl: "https://mine.example", runIds: [mine] })));
    assert.equal(done.status, 200);
    assert.deepEqual({ outcome: done.body.outcome, runs: done.body.result.clearedRuns, keptPinned: done.body.keptPinned }, { outcome: "cleared", runs: 1, keptPinned: 0 });
    assert.equal(existsSync(evidenceOf(mine)), false);
    assert.ok(existsSync(evidenceOf(theirs)));
});

test("review item 15: the new actions are POSTs only; no GET, PUT or DELETE changes anything", () => {
    assert.deepEqual(Object.keys(card).filter((key) => /^[A-Z]+$/.test(key)).sort(), ["GET", "POST"]);
    assert.deepEqual(Object.keys(site).filter((key) => /^[A-Z]+$/.test(key)).sort(), ["GET", "POST"]);
});

test("D: an approval file that can't be read: the card and \"Turn off\" answer 500 and say so, and nothing is removed", async () => {
    const { fingerprint } = (await answer(await card.GET())).body;
    await card.POST(post("/api/evidence-cleanup", { action: "approve", fingerprint }));
    const old = await clearable("https://shop.example"); // saved once it is on: the next clean-up would clear it
    const approvalFile = join(scratchRoot, "runs", "evidence-cleanup.json");
    const realReadFile = fsPromises.readFile;
    fsPromises.readFile = (async (path: Parameters<typeof realReadFile>[0], ...rest: unknown[]) => {
        if (String(path) === approvalFile) throw Object.assign(new Error(`EACCES: permission denied, open '${approvalFile}'`), { code: "EACCES" });
        return (realReadFile as (...args: unknown[]) => unknown)(path, ...rest);
    }) as typeof realReadFile;
    syncBuiltinESMExports();
    try {
        const off = await answer(await card.POST(post("/api/evidence-cleanup", { action: "turn-off" })));
        assert.equal(off.status, 500);
        assert.match(off.body.error, /Turning the clean-up off failed \(EACCES\)/);
        assert.doesNotMatch(off.body.error, /evidence-cleanup\.json|runs/, "no path on the machine");
        const shown = await answer(await card.GET());
        assert.equal(shown.status, 500);
        assert.match(shown.body.error, /couldn't be read \(EACCES\)/);
    } finally {
        fsPromises.readFile = realReadFile;
        syncBuiltinESMExports();
    }
    assert.equal(existsSync(evidenceOf(old)), true, "nothing removed");
});

test("code review 2: an approval that cleared but couldn't record it answers 200 with what went, never \"nothing was removed\"", async () => {
    const old = await clearable("https://shop.example");
    const { fingerprint } = (await answer(await card.GET())).body;
    const approvalFile = join(scratchRoot, "runs", "evidence-cleanup.json");
    const realRename = fsPromises.rename;
    let approvalWrites = 0;
    fsPromises.rename = (async (from: Parameters<typeof realRename>[0], to: Parameters<typeof realRename>[1]) => {
        if (String(to) === approvalFile && ++approvalWrites === 2) throw Object.assign(new Error("EROFS: read-only file system, rename"), { code: "EROFS" });
        return realRename(from, to);
    }) as typeof realRename;
    syncBuiltinESMExports();
    let approved;
    try {
        approved = await answer(await card.POST(post("/api/evidence-cleanup", { action: "approve", fingerprint })));
    } finally {
        fsPromises.rename = realRename;
        syncBuiltinESMExports();
    }
    assert.equal(existsSync(evidenceOf(old)), false, "it was cleared");
    assert.deepEqual({ status: approved.status, outcome: approved.body.outcome, cleared: approved.body.result?.clearedRuns }, { status: 200, outcome: "cleaned", cleared: 1 });
    assert.match(approved.body.error, /couldn't be recorded \(EROFS\)/);
    assert.doesNotMatch(approved.body.error, /nothing was removed/);
});

// ---- TFP-329: a count only where a screen shows it (items 48 and 52), and a clear that answers the new numbers ----

/** The GET's answer and how many times it read every saved run. */
async function counting(query = "") {
    const before = readsMade.allRuns;
    const { status, body } = await answer(await card.GET(get(`/api/evidence-cleanup${query}`)));
    return { status, body, reads: readsMade.allRuns - before };
}
const STATE_ONLY = ["counted", "lastCleanup", "notNow", "runGoing", "state"];

test("TFP-329: GET counts only while a screen shows the numbers: ?counts=waiting while the first approval waits, the card's unless it is on; never after Not now", async () => {
    await clearable("https://shop.example");
    for (const query of ["?counts=waiting", ""]) {
        const waiting = await counting(query);
        assert.deepEqual([waiting.status, waiting.body.counted, waiting.body.clear.runs], [200, true, 1], `waiting, ${query || "the card"}`);
    }

    const { fingerprint } = (await counting()).body;
    await card.POST(post("/api/evidence-cleanup", { action: "approve", fingerprint }));
    for (const query of ["?counts=waiting", ""]) {
        const on = await counting(query);
        assert.deepEqual(Object.keys(on.body).sort(), STATE_ONLY, `on, ${query || "the card"}: no counts`);
        assert.deepEqual([on.body.state, on.body.counted, on.reads], ["on", false, 0], "it reads no saved run");
        assert.equal(on.body.lastCleanup.clearedRuns, 1, "what the card shows when on comes with it");
    }

    await card.POST(post("/api/evidence-cleanup", { action: "turn-off" }));
    const line = await counting("?counts=waiting");
    assert.deepEqual([line.body.state, line.body.counted, line.reads], ["off", false, 0], "off: the line shows nothing, so nothing is counted for it");
    const shown = await counting();
    assert.deepEqual([shown.body.counted, shown.reads], [true, 1], "off: the card asks again, with its numbers");

    await card.POST(post("/api/evidence-cleanup", { action: "not-now" }));
    for (const query of ["?counts=waiting", ""]) {
        const hidden = await counting(query);
        assert.deepEqual([hidden.body.notNow, hidden.body.counted, hidden.reads], [true, false, 0], `Not now, ${query || "the card"}: nothing shows the numbers`);
    }
});

/** Stands in for the counts' read: each read waits for `release`, and is counted. */
function holdCountReads() {
    const real = countReads.read;
    let release = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    const held = { calls: 0, released: false, release: () => { held.released = true; release(); }, restore: () => { countReads.read = real; } };
    countReads.read = async () => {
        held.calls += 1;
        await released;
        return real();
    };
    return held;
}

test("TFP-329: a site's clear answers its status once the delete ends, then the site's and the card's new numbers, from one read", async () => {
    const mine = await saveRun({ site: "https://mine.example", daysOld: 2, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    const theirs = await clearable("https://theirs.example");
    const { runIds } = (await answer(await site.GET(get(`/api/evidence-cleanup/site?baseUrl=${encodeURIComponent("https://mine.example")}`)))).body;
    const held = holdCountReads();
    try {
        const response = await site.POST(post("/api/evidence-cleanup/site", { baseUrl: "https://mine.example", runIds }));
        assert.equal(response.status, 200, "the status comes while the numbers are still being read");
        assert.equal(held.released, false);
        assert.equal(existsSync(evidenceOf(mine)), false, "the delete has ended");
        held.release();
        const body = await response.json();
        assert.equal(held.calls, 1, "one read for both numbers");
        assert.deepEqual({ outcome: body.outcome, cleared: body.result.clearedRuns }, { outcome: "cleared", cleared: 1 });
        assert.deepEqual({ runs: body.site.runs, reports: body.site.reports }, { runs: 0, reports: 1 }, "the site's new numbers");
        assert.deepEqual({ counted: body.cleanup.counted, clear: body.cleanup.clear.runs }, { counted: true, clear: 1 }, "the card's: the other site's old run");
        assert.ok(existsSync(evidenceOf(theirs)));
    } finally {
        held.restore();
    }
});

test("TFP-329: an approval answers what it cleared and the card's new state; on, that reads no saved run", async () => {
    await clearable("https://shop.example");
    const { fingerprint } = (await answer(await card.GET())).body;
    const before = readsMade.allRuns;
    const done = await answer(await card.POST(post("/api/evidence-cleanup", { action: "approve", fingerprint })));
    assert.deepEqual([done.status, done.body.outcome, done.body.preview.state, done.body.preview.counted], [200, "cleaned", "on", false]);
    assert.equal(readsMade.allRuns - before, 1, "only the approval's own read, from the disk");
});
