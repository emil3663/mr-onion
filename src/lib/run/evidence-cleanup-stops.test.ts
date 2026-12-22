/**
 * Phase 49 (TFP-326): the evidence clean-up stopping when it should, and saying what it did
 * (src/lib/run/evidence-cleanup.ts): the planning session's A to D, Ponytail's review findings 2 and 3, and the
 * fresh-context code review's 1 to 4 (2026-12-22). The rules themselves are evidence-cleanup.test.ts's.
 *
 * MRONION_RUNS_ROOT points RUNS_ROOT at a fresh temporary folder, emptied before each test: nothing here reads or
 * writes the real runs/, and no approval is ever written there.
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/evidence-cleanup-stops.test.ts
 */
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import fsPromises, { readFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-evidence-cleanup-stops-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const cleanup = await import("./evidence-cleanup.ts");
const { RUNS_ROOT } = await import("./persistence.ts");
const { runJobs } = await import("./jobs.ts");
const { DAY, NOW, emptyRunsRootBeforeEach } = await import("../../test-support/saved-runs.ts");
const { APPROVAL, HOUR, clearable, clearableRuns, hasEvidence, settle, stillThere, whileClearing, writeApproval } = await import("../../test-support/evidence-cleanup.ts");

after(() => rmSync(scratchRoot, { recursive: true, force: true }));
emptyRunsRootBeforeEach();

// ---- The planning session's A to D and the review's findings 2 to 4 (2026-12-22) ----


test("A: turning it off while a clean-up is under way: it stops, and stays off", async (t) => {
    await t.test("the daily clean-up", async () => {
        await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
        const old = await clearableRuns(3);
        const done = await whileClearing(() => cleanup.turnCleanupOff(), () => cleanup.cleanUpAfterRun(NOW));
        assert.equal((await cleanup.readApproval()).state, "off", "still off once it has finished");
        assert.equal(stillThere(old), 2, "stopped before its next run");
        assert.ok(done.outcome === "cleaned" && done.result?.stoppedEarly, JSON.stringify(done));
    });
    await t.test("an approval", async () => {
        const old = await clearableRuns(3);
        const shown = await cleanup.previewCleanup(NOW);
        const done = await whileClearing(() => cleanup.turnCleanupOff(), () => cleanup.approveCleanup(shown.fingerprint, NOW));
        assert.equal((await cleanup.readApproval()).state, "off", "still off once it has finished");
        assert.equal(stillThere(old), 2, "stopped before its next run");
        assert.ok(done.outcome === "cleaned" && done.result.stoppedEarly, JSON.stringify(done));
    });
});

test("B: a run that starts during a clean-up stops it before its next run; it carries on after that run", async (t) => {
    const going = randomUUID();
    const startRun = () => runJobs.set(going, { id: going, status: "running" } as never);
    t.afterEach(() => runJobs.delete(going));
    await t.test("the daily clean-up", async () => {
        await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
        const old = await clearableRuns(3);
        const done = await whileClearing(startRun, () => cleanup.cleanUpAfterRun(NOW));
        assert.ok(done.outcome === "cleaned" && done.result?.stoppedEarly, JSON.stringify(done));
        assert.equal(done.outcome === "cleaned" && done.result?.clearedRuns, 1, "what was cleared");
        assert.equal(stillThere(old), 2);
        runJobs.delete(going);
        assert.equal((await cleanup.cleanUpAfterRun(NOW + HOUR)).outcome, "cleaned", "still due: it carries on after that run");
        assert.equal(stillThere(old), 0);
    });
    await t.test("an approval", async () => {
        const old = await clearableRuns(3);
        const shown = await cleanup.previewCleanup(NOW);
        const done = await whileClearing(startRun, () => cleanup.approveCleanup(shown.fingerprint, NOW));
        assert.ok(done.outcome === "cleaned" && done.result.stoppedEarly && done.result.clearedRuns === 1, JSON.stringify(done));
        assert.equal(stillThere(old), 2);
        runJobs.delete(going);
        assert.equal((await cleanup.cleanUpAfterRun(NOW + HOUR)).outcome, "cleaned", "on, and still due");
        assert.equal(stillThere(old), 0);
    });
    await t.test("one site", async () => {
        const old = await clearableRuns(3);
        const site = await cleanup.previewSite("https://shop.example", NOW);
        const done = await whileClearing(startRun, () => cleanup.clearSite("https://shop.example", site!.runIds, NOW));
        assert.ok(done.outcome === "cleared" && done.result.stoppedEarly && done.result.clearedRuns === 1, JSON.stringify(done));
        assert.ok(stillThere(old) >= 2, "stopped before its next run");
    });
});

test("C: an approval is written before anything is cleared; if it can't be, nothing is", async () => {
    const old = await clearableRuns(2);
    const shown = await cleanup.previewCleanup(NOW);
    const realRename = fsPromises.rename;
    fsPromises.rename = (async (from: Parameters<typeof realRename>[0], to: Parameters<typeof realRename>[1]) => {
        if (String(to) === APPROVAL()) throw Object.assign(new Error("EROFS: read-only file system, rename"), { code: "EROFS" });
        return realRename(from, to);
    }) as typeof realRename;
    syncBuiltinESMExports();
    try {
        await assert.rejects(cleanup.approveCleanup(shown.fingerprint, NOW), /EROFS/);
    } finally {
        fsPromises.rename = realRename;
        syncBuiltinESMExports();
    }
    assert.equal(stillThere(old), 2, "nothing deleted");
    assert.equal((await cleanup.readApproval()).state, "waiting");
});

test("C (review finding 3): approving before runs/ exists turns it on", async () => {
    rmSync(RUNS_ROOT, { recursive: true, force: true });
    const approved = await cleanup.approveCleanup((await cleanup.previewCleanup(NOW)).fingerprint, NOW);
    assert.equal(approved.outcome, "cleaned");
    assert.equal((await cleanup.readApproval()).state, "on");
});

test("D: an approval file that can't be read (not missing, not malformed) removes nothing, and turning off fails", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    const old = await clearable();
    const realReadFile = fsPromises.readFile;
    fsPromises.readFile = (async (path: Parameters<typeof realReadFile>[0], ...rest: unknown[]) => {
        if (String(path) === APPROVAL()) throw Object.assign(new Error("EACCES: permission denied, open"), { code: "EACCES" });
        return (realReadFile as (...args: unknown[]) => unknown)(path, ...rest);
    }) as typeof realReadFile;
    syncBuiltinESMExports();
    try {
        await assert.rejects(cleanup.readApproval(), /EACCES/);
        assert.equal((await cleanup.cleanUpAfterRun(NOW)).outcome, "failed");
        await assert.rejects(cleanup.turnCleanupOff(), /EACCES/, "Turn off says it failed");
        await assert.rejects(cleanup.approveCleanup((await cleanup.previewCleanup(NOW).catch(() => ({ fingerprint: "x" }))).fingerprint, NOW), /EACCES/);
    } finally {
        fsPromises.readFile = realReadFile;
        syncBuiltinESMExports();
    }
    assert.ok(hasEvidence(old), "nothing removed");
    assert.equal(JSON.parse(await readFile(APPROVAL(), "utf8")).state, "on", "and the file untouched");
});

test("review finding 2: a last clean-up dated in the future (a clock put right since) doesn't stop the daily one", async () => {
    await writeApproval(NOW - 3 * DAY, NOW + 300 * DAY);
    const old = await clearable();
    assert.equal((await cleanup.cleanUpAfterRun(NOW)).outcome, "cleaned");
    assert.equal(hasEvidence(old), false);
});

// ---- The fresh-context code review of f50fc4b (2026-12-22) ----

test("code review 1: \"Turn off\" while an approval is still reading wins, from off and from waiting", async (t) => {
    for (const from of ["off", "waiting"] as const) {
        await t.test(`from ${from}`, async () => {
            if (from === "off") {
                await cleanup.approveCleanup((await cleanup.previewCleanup(NOW)).fingerprint, NOW);
                await cleanup.turnCleanupOff();
            }
            const old = await clearableRuns(2);
            const shown = await cleanup.previewCleanup(NOW);
            const approving = cleanup.approveCleanup(shown.fingerprint, NOW);
            await cleanup.turnCleanupOff(); // lands while the approval reads runs/
            const done = await approving;
            assert.equal(done.outcome, "turned off", JSON.stringify(done));
            assert.equal(stillThere(old), 2, "nothing removed");
            assert.equal((await cleanup.readApproval()).state, from, "and not turned on");
        });
    }
});

test("code review 2: an approval whose result can't be recorded says what it cleared", async () => {
    const old = await clearableRuns(2);
    const shown = await cleanup.previewCleanup(NOW);
    const realRename = fsPromises.rename;
    let approvalWrites = 0;
    fsPromises.rename = (async (from: Parameters<typeof realRename>[0], to: Parameters<typeof realRename>[1]) => {
        if (String(to) === APPROVAL() && ++approvalWrites === 2) throw Object.assign(new Error("EROFS: read-only file system, rename"), { code: "EROFS" });
        return realRename(from, to);
    }) as typeof realRename;
    syncBuiltinESMExports();
    try {
        const done = await cleanup.approveCleanup(shown.fingerprint, NOW);
        assert.ok(done.outcome === "cleaned" && done.result.clearedRuns === 2 && done.notRecorded === "EROFS", JSON.stringify(done));
    } finally {
        fsPromises.rename = realRename;
        syncBuiltinESMExports();
    }
    assert.equal(stillThere(old), 0);
});

test("code review 3: a run saved while a stopped clean-up finishes isn't dropped: the clean-up carries on after it", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    const old = await clearableRuns(3);
    const going = randomUUID();
    let second: Promise<{ outcome: string }> | undefined;
    // The stopped clean-up writes its result: the run that stopped it ends then, and is saved (its afterSaved asks).
    const realRename = fsPromises.rename;
    fsPromises.rename = (async (from: Parameters<typeof realRename>[0], to: Parameters<typeof realRename>[1]) => {
        if (String(to) === APPROVAL() && !second) {
            runJobs.delete(going);
            second = cleanup.cleanUpAfterRun(NOW);
        }
        return realRename(from, to);
    }) as typeof realRename;
    syncBuiltinESMExports();
    try {
        const first = await whileClearing(() => runJobs.set(going, { id: going, status: "running" } as never), () => cleanup.cleanUpAfterRun(NOW));
        assert.ok(first.outcome === "cleaned" && first.result?.stoppedEarly, JSON.stringify(first));
        assert.equal((await second)?.outcome, "busy", "the saved run's ask came while the stopped one worked");
        await settle(() => stillThere(old) === 0);
    } finally {
        fsPromises.rename = realRename;
        syncBuiltinESMExports();
        runJobs.delete(going);
    }
    assert.equal(stillThere(old), 0, "carried on once the working one ended");
});

test("code review 4: the approval file being replaced at that moment (Windows: EPERM, briefly) is read again, not an error", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    const realReadFile = fsPromises.readFile;
    let refused = 0;
    fsPromises.readFile = (async (path: Parameters<typeof realReadFile>[0], ...rest: unknown[]) => {
        if (String(path) === APPROVAL() && refused++ < 2) throw Object.assign(new Error("EPERM: operation not permitted, open"), { code: "EPERM" });
        return (realReadFile as (...args: unknown[]) => unknown)(path, ...rest);
    }) as typeof realReadFile;
    syncBuiltinESMExports();
    try {
        assert.equal((await cleanup.readApproval()).state, "on");
    } finally {
        fsPromises.readFile = realReadFile;
        syncBuiltinESMExports();
    }
});

// ---- Gate A's first attempt (2026-12-22): a clean-up a test didn't wait for outlived it ----

/** What evidence-cleanup.ts keeps on globalThis: whether a clean-up is working, or asked to start once one ends. */
const cleanupState = () => (globalThis as { __mrOnionEvidenceCleanup?: { working: boolean; askedAgain?: boolean } }).__mrOnionEvidenceCleanup;

test("Gate A, part 1: a test leaves a clean-up working, its approval's write slowed", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    await clearableRuns(1);
    const realRename = fsPromises.rename;
    let writing = false;
    fsPromises.rename = (async (from: Parameters<typeof realRename>[0], to: Parameters<typeof realRename>[1]) => {
        if (String(to) === APPROVAL()) {
            writing = true;
            await new Promise((resolve) => setTimeout(resolve, 400));
        }
        return realRename(from, to);
    }) as typeof realRename;
    syncBuiltinESMExports();
    try {
        void cleanup.cleanUpAfterRun(NOW); // not waited for, as a saved run's ask isn't
        await settle(() => writing);
    } finally {
        fsPromises.rename = realRename;
        syncBuiltinESMExports();
    }
    assert.equal(cleanupState()?.working, true, "still working as this test ends");
});

test("Gate A, part 2: the next test starts with no clean-up working, and nothing is written into its runs folder", async () => {
    assert.equal(cleanupState()?.working, false, "the shared beforeEach waited for it");
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.deepEqual(readdirSync(RUNS_ROOT), [], "nothing from an earlier test");
});
