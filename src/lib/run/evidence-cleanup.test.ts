/**
 * Phase 49 (TFP-326): the approval, the preview, the clean-up after a run is saved, and clearing one site
 * (src/lib/run/evidence-cleanup.ts). Acceptance criteria 2 and 3; attacks 4, 7 and 9; the review's tests 10, 13, 14.
 *
 * MRONION_RUNS_ROOT points RUNS_ROOT at a fresh temporary folder, emptied before each test: nothing here reads or
 * writes the real runs/, and no approval is ever written there.
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/evidence-cleanup.test.ts
 */
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import fsPromises, { readFile, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-evidence-cleanup-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const cleanup = await import("./evidence-cleanup.ts");
const { RUNS_ROOT, loadRunRecord, setRunPinned } = await import("./persistence.ts");
const { createEmptyProgress, finalizeRunJob, runJobs } = await import("./jobs.ts");
const { DAY, NOW, emptyRunsRootBeforeEach, evidenceOf, saveRun } = await import("../../test-support/saved-runs.ts");
// A server restart: the module loaded again, as a new process would. What it knows comes from the disk alone.
const restarted: typeof cleanup = await import(new URL("./evidence-cleanup.ts?restart", import.meta.url).href);

after(() => rmSync(scratchRoot, { recursive: true, force: true }));
emptyRunsRootBeforeEach();

const HOUR = 60 * 60 * 1000;
const APPROVAL = () => join(RUNS_ROOT, "evidence-cleanup.json");

/**
 * Runs the rule clears: over 30 days old, each with one failure, all shown fixed by one newer run of the same suite.
 * One newer run for all of them: a run for each would leave the others' failures absent from the newest, so kept.
 */
async function clearableRuns(count: number, site = "https://shop.example", daysOld = 40) {
    const titles = Array.from({ length: count }, () => `t-${randomUUID()}`);
    const folders = [];
    for (const title of titles) folders.push(await saveRun({ site, daysOld, tests: [{ title, status: "Failed", file: "on disk" }] }));
    await saveRun({ site, daysOld: daysOld - 5, tests: titles.map((title) => ({ title, status: "Passed" as const })) });
    return folders;
}
const clearable = async (site?: string, daysOld?: number) => (await clearableRuns(1, site, daysOld))[0];
const hasEvidence = (folder: string) => existsSync(evidenceOf(folder));

/** An approval as the app writes one, approved and last cleaned at the given times. */
async function writeApproval(approvedAt: number, lastCleanedAt: number | null) {
    const lastCleanup = lastCleanedAt === null ? null : { at: new Date(lastCleanedAt).toISOString(), clearedRuns: 0, clearedBytes: 0, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0, notRead: 0, evidenceUnreadable: 0, marked: 0 };
    await writeFile(APPROVAL(), JSON.stringify({ version: 1, state: "on", approvedAt: new Date(approvedAt).toISOString(), lastCleanup }), "utf8");
}

// ---- Acceptance criteria 2: approval ----

test("with no approval, a finished run removes nothing", async () => {
    const old = await clearable();
    assert.equal((await cleanup.cleanUpAfterRun(NOW)).outcome, "off");
    assert.ok(hasEvidence(old));
    assert.equal((await cleanup.readApproval()).state, "waiting");
});

test("the preview's counts and sizes match what an immediate approval removes", async () => {
    await clearable();
    await clearable("https://other.example");
    await saveRun({ daysOld: 40, tests: [{ title: "open", status: "Failed", file: "on disk" }] });
    const preview = await cleanup.previewCleanup(NOW);
    assert.deepEqual({ clear: preview.clear, keptNewest: preview.keptNewest, state: preview.state }, { clear: { runs: 2, bytes: 2000 }, keptNewest: { runs: 1, bytes: 1000 }, state: "waiting" });
    const approved = await cleanup.approveCleanup(preview.fingerprint, NOW);
    assert.equal(approved.outcome, "cleaned");
    if (approved.outcome !== "cleaned") return;
    assert.deepEqual({ runs: approved.result.clearedRuns, bytes: approved.result.clearedBytes }, preview.clear);
    const approval = await cleanup.readApproval();
    assert.equal(approval.state, "on");
    assert.equal(approval.lastCleanup?.clearedRuns, 2);
});

test("once approved, a second run the same day doesn't clean again; a run a day later does", async () => {
    await cleanup.approveCleanup((await cleanup.previewCleanup(NOW)).fingerprint, NOW);
    const later = await clearable();
    assert.equal((await cleanup.cleanUpAfterRun(NOW + HOUR)).outcome, "not due");
    assert.ok(hasEvidence(later), "the same day: nothing");
    assert.equal((await cleanup.cleanUpAfterRun(NOW + 25 * HOUR)).outcome, "cleaned");
    assert.equal(hasEvidence(later), false, "a day later: cleaned");
});

test("turning it off stops it, and it stays off after a restart", async () => {
    await cleanup.approveCleanup((await cleanup.previewCleanup(NOW)).fingerprint, NOW);
    assert.equal((await cleanup.turnCleanupOff()).state, "off");
    const later = await clearable();
    assert.equal((await cleanup.cleanUpAfterRun(NOW + 25 * HOUR)).outcome, "off");
    assert.equal((await restarted.readApproval()).state, "off", "read from the disk by a fresh server");
    assert.equal((await restarted.cleanUpAfterRun(NOW + 25 * HOUR)).outcome, "off");
    assert.ok(hasEvidence(later));
});

test("attack 7: a corrupt approval file is off, and the card asks again", async (t) => {
    const corrupt: Record<string, string> = {
        "not JSON": "{ not json",
        "a list": "[]",
        "a word": JSON.stringify("on"),
        "an unknown state": JSON.stringify({ version: 1, state: "yes", approvedAt: new Date(NOW).toISOString(), lastCleanup: null }),
        "on with no approval time": JSON.stringify({ version: 1, state: "on", approvedAt: null, lastCleanup: null }),
        "on with an unreadable time": JSON.stringify({ version: 1, state: "on", approvedAt: "yesterday", lastCleanup: null }),
        "a last clean-up shaped wrong": JSON.stringify({ version: 1, state: "on", approvedAt: new Date(NOW).toISOString(), lastCleanup: { at: 5 } }),
        "another version": JSON.stringify({ version: 2, state: "on", approvedAt: new Date(NOW).toISOString(), lastCleanup: null }),
    };
    for (const [name, text] of Object.entries(corrupt)) {
        await t.test(name, async () => {
            const old = await clearable();
            await writeFile(APPROVAL(), text, "utf8");
            assert.equal((await cleanup.readApproval()).state, "waiting");
            assert.equal((await cleanup.previewCleanup(NOW)).state, "waiting", "the card asks again");
            assert.equal((await cleanup.cleanUpAfterRun(NOW + 25 * HOUR)).outcome, "off");
            assert.ok(hasEvidence(old));
        });
    }
});

// ---- The review's tests 13, 10 and 14; item 11 ----

test("review test 13: the set changing between the card and the approval removes nothing, and the card shows the new counts", async () => {
    const old = await clearable();
    const shown = await cleanup.previewCleanup(NOW);
    const since = await clearable("https://other.example");
    const approved = await cleanup.approveCleanup(shown.fingerprint, NOW);
    assert.equal(approved.outcome, "changed");
    if (approved.outcome === "changed") assert.equal(approved.preview.clear.runs, 2, "the new counts");
    assert.ok(hasEvidence(old) && hasEvidence(since), "nothing removed");
    assert.equal((await cleanup.readApproval()).state, "waiting", "and not turned on");
});

test("review test 10: a pin set between the preview and the clear wins, for the approval and for one site", async () => {
    const [pinnedLater, other] = await clearableRuns(2);
    const shown = await cleanup.previewCleanup(NOW);
    assert.equal(shown.clear.runs, 2, "both would go");
    await setRunPinned(pinnedLater, true);
    assert.equal((await cleanup.approveCleanup(shown.fingerprint, NOW)).outcome, "changed", "the set changed: nothing removed");
    assert.ok(hasEvidence(pinnedLater) && hasEvidence(other));

    const site = await cleanup.previewSite("https://shop.example", NOW);
    assert.ok(site!.runIds.includes(other), "the warning counts it");
    await setRunPinned(other, true);
    const cleared = await cleanup.clearSite("https://shop.example", site!.runIds, NOW);
    assert.equal(cleared.outcome, "cleared");
    assert.ok(hasEvidence(other) && hasEvidence(pinnedLater), "both pins win");
});

test("review test 14: two runs finishing together make one clean-up", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    const first = await clearable();
    const second = await clearable("https://other.example");
    const outcomes = (await Promise.all([cleanup.cleanUpAfterRun(NOW), cleanup.cleanUpAfterRun(NOW)])).map((done) => done.outcome);
    assert.equal(outcomes.filter((outcome) => outcome === "cleaned").length, 1, outcomes.join(", "));
    assert.ok(outcomes.some((outcome) => outcome === "busy" || outcome === "not due"), outcomes.join(", "));
    assert.ok(!hasEvidence(first) && !hasEvidence(second));
});

test("review item 11: nothing is cleared while a run is going: not after a run, not on approval, not for a site", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    const old = await clearable();
    const going = randomUUID();
    runJobs.set(going, { id: going, status: "running" } as never);
    try {
        assert.equal((await cleanup.cleanUpAfterRun(NOW)).outcome, "busy");
        assert.equal((await cleanup.approveCleanup((await cleanup.previewCleanup(NOW)).fingerprint, NOW)).outcome, "busy");
        const site = await cleanup.previewSite("https://shop.example", NOW);
        assert.equal((await cleanup.clearSite("https://shop.example", site!.runIds, NOW)).outcome, "busy");
        assert.ok(hasEvidence(old));
    } finally {
        runJobs.delete(going);
    }
});

test("review item 17: \"Not now\" is kept by the server: a reload of the card still has it", async () => {
    assert.equal((await cleanup.previewCleanup(NOW)).notNow, false);
    cleanup.hideUntilRestart();
    assert.equal((await cleanup.previewCleanup(NOW)).notNow, true);
    assert.equal((await cleanup.previewCleanup(NOW)).notNow, true, "asked again, as a reload does");
});

// ---- Acceptance criteria 3: one site ----

test("one site: only its evidence goes, of any age and unfixed failures included; pinned runs stay and are counted", async () => {
    const SITE = "https://clear-me.example";
    const young = await saveRun({ site: SITE, daysOld: 2, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    const unfixed = await saveRun({ site: SITE, daysOld: 40, tests: [{ title: "b", status: "Failed", file: "on disk" }] });
    const pinned = await saveRun({ site: SITE, daysOld: 40, pinned: true, tests: [{ title: "c", status: "Failed", file: "on disk" }] });
    const otherSite = await saveRun({ site: "https://keep-me.example", daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });

    const preview = await cleanup.previewSite(`${SITE}/some/page?q=1`, NOW);
    assert.deepEqual({ runs: preview!.runs, bytes: preview!.bytes, keptPinned: preview!.keptPinned, reports: preview!.reports }, { runs: 2, bytes: 2000, keptPinned: 1, reports: 3 });
    assert.deepEqual([...preview!.runIds].sort(), [young, unfixed].sort());
    const cleared = await cleanup.clearSite(SITE, preview!.runIds, NOW);
    assert.equal(cleared.outcome, "cleared");
    if (cleared.outcome === "cleared") assert.deepEqual({ runs: cleared.result.clearedRuns, keptPinned: cleared.keptPinned }, { runs: 2, keptPinned: 1 });
    assert.ok(!hasEvidence(young) && !hasEvidence(unfixed), "any age, unfixed included");
    assert.ok(hasEvidence(pinned), "pinned stays");
    assert.ok(hasEvidence(otherSite), "another site is untouched");
    assert.equal((await loadRunRecord(unfixed))?.result.report?.execution[0].title, "b", "the report stays");
});

test("one site: the warning's failure count and names match the runs it would clear", async () => {
    const SITE = "https://warn.example";
    await saveRun({ site: SITE, daysOld: 60, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    await saveRun({ site: SITE, daysOld: 40, tests: [{ title: "pay", status: "Failed", file: "on disk" }, { title: "cart", status: "Failed", file: "on disk" }, { title: "login", status: "Passed" }] });
    await saveRun({ site: SITE, daysOld: 40, pinned: true, tests: [{ title: "search", status: "Failed", file: "on disk" }] });
    await saveRun({ site: SITE, daysOld: 39, tests: [{ title: "fixed", status: "Failed", file: "on disk" }] });
    await saveRun({ site: SITE, daysOld: 38, tests: [{ title: "fixed", status: "Passed" }] });
    await saveRun({ site: SITE, daysOld: 20, auditMode: "deep", tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    const preview = await cleanup.previewSite(SITE, NOW);
    // pay and cart (fast), pay (deep): another audit mode is another suite (review item 1). search is pinned and stays;
    // "fixed" passed in its suite's newest run (38 days); pay, cart and search are absent there, so not fixed.
    assert.equal(preview!.unfixed.count, 3);
    assert.deepEqual([...preview!.unfixed.names].sort(), ["cart (chromium)", "pay (chromium)", "pay (chromium)"]);
});

test("one site: the first click removes nothing", async () => {
    const SITE = "https://look.example";
    const run = await saveRun({ site: SITE, daysOld: 2, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    const before = await readFile(join(RUNS_ROOT, run, "run.json"), "utf8");
    await cleanup.previewSite(SITE, NOW);
    assert.ok(hasEvidence(run));
    assert.equal(await readFile(join(RUNS_ROOT, run, "run.json"), "utf8"), before);
});

test("attack 4: a site clear naming another site's run, or a run id that isn't one, is refused and deletes nothing", async (t) => {
    const SITE = "https://mine.example";
    type Ids = (mine: string, theirs: string) => [unknown, unknown];
    const requests: Record<string, Ids> = {
        "another site's run": (mine, theirs) => [SITE, [mine, theirs]],
        "only another site's run": (_, theirs) => [SITE, [theirs]],
        "a run id that isn't one": (mine) => [SITE, [mine, "not-a-run-id"]],
        "a path for an id": (mine) => [SITE, [mine, "../../evidence"]],
        "a run that isn't saved": (mine) => [SITE, [mine, randomUUID()]],
        "ids that aren't a list": (mine) => [SITE, mine],
        "no ids": () => [SITE, []],
        "an address that isn't one": (mine) => ["not a site", [mine]],
    };
    for (const [name, request] of Object.entries(requests)) {
        // Each subtest saves its own runs: the file's beforeEach empties RUNS_ROOT before each.
        await t.test(name, async () => {
            const mine = await saveRun({ site: SITE, daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
            const theirs = await saveRun({ site: "https://theirs.example", daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
            const [site, ids] = request(mine, theirs);
            const answer = await cleanup.clearSite(site, ids, NOW);
            assert.equal(answer.outcome, "refused");
            assert.ok(hasEvidence(mine) && hasEvidence(theirs), "nothing deleted");
        });
    }
});

test("one site: a run saved since the warning is left alone", async () => {
    const SITE = "https://since.example";
    const shown = await saveRun({ site: SITE, daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    const preview = await cleanup.previewSite(SITE, NOW);
    const since = await saveRun({ site: SITE, daysOld: 1, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    assert.equal((await cleanup.clearSite(SITE, preview!.runIds, NOW)).outcome, "cleared");
    assert.ok(!hasEvidence(shown));
    assert.ok(hasEvidence(since));
});

// ---- Attack 9 and review items 10 and 12: who asks for it ----

const jobFiles = join(scratchRoot, "job-files");
mkdirSync(jobFiles, { recursive: true });
/** A run job as startRunJob makes one, finished with no report: what both `mr-onion run` and the app finalize. */
function finishedJob() {
    const id = randomUUID();
    const job = {
        id, status: "running", cancellationRequested: false, createdAt: Date.now() - 5000, finishedAt: null, pendingOutput: "", outputChunks: [],
        progress: createEmptyProgress(), activeExecutions: new Map(), process: null,
        testFile: join(jobFiles, `suite-${id}.ts`), jsonReportFile: join(jobFiles, `report-${id}.json`), reporterFile: join(jobFiles, `reporter-${id}.cjs`),
        artifactDir: join(jobFiles, `artifacts-${id}`), baseUrl: "https://jobs.example", description: "", auditMode: "fast", selectedPractices: ["functional"],
        contentProfile: null, enableInteractive: false, login: null, generation: null, redactions: [] as string[], artifactFiles: new Map(), result: null,
    };
    runJobs.set(id, job as never);
    return job;
}
const settle = async (until: () => boolean, ms = 5000) => {
    for (const started = Date.now(); !until() && Date.now() - started < ms;) await new Promise((resolve) => setTimeout(resolve, 25));
};

test("attack 9: an app approval in a data folder that a run without the app's request then uses removes nothing", async () => {
    await writeApproval(Date.now() - 3 * DAY, Date.now() - 2 * DAY);
    const old = await clearable("https://shop.example", 60);
    const job = finishedJob();
    await finalizeRunJob(job as never); // as `mr-onion run` does: the shared code, nobody asking for a clean-up
    await settle(() => !hasEvidence(old), 1000);
    assert.ok(hasEvidence(old), "the shared run code never decides to clean up (review item 10)");
    assert.ok(await loadRunRecord(job.id), "the run was saved");
});

test("review item 12: the app's route asks for it after a run is saved; it then cleans", async () => {
    await writeApproval(Date.now() - 3 * DAY, Date.now() - 2 * DAY);
    const old = await clearable("https://shop.example", 60);
    const job = finishedJob();
    cleanup.cleanUpAfterSave(job.id); // what POST /api/run does once the run has started
    await finalizeRunJob(job as never);
    await settle(() => !hasEvidence(old));
    assert.equal(hasEvidence(old), false);
    assert.ok((await cleanup.readApproval()).lastCleanup, "and it's recorded");
});

test("a clean-up that fails never fails the run", async () => {
    const job = finishedJob();
    (job as { afterSaved?: () => void }).afterSaved = () => {
        throw new Error("the clean-up broke");
    };
    await finalizeRunJob(job as never);
    assert.notEqual(job.status, "running");
    assert.ok(await loadRunRecord(job.id), "saved all the same");
});

// ---- The planning session's A to D and the review's findings 2 to 4 (2026-12-22) ----

/**
 * Runs `during` once, right after the first evidence/ folder the clean-up removes is gone: the moment a clean-up is
 * under way. rm is faked through node:fs/promises, which retention.ts imports, and put back after.
 */
async function whileClearing<T>(during: () => unknown, work: () => Promise<T>): Promise<T> {
    const realRm = fsPromises.rm;
    let done = false;
    fsPromises.rm = (async (path: Parameters<typeof realRm>[0], ...rest: unknown[]) => {
        await (realRm as (...args: unknown[]) => Promise<void>)(path, ...rest);
        if (!done && String(path).endsWith("evidence")) {
            done = true;
            await during();
        }
    }) as typeof realRm;
    syncBuiltinESMExports();
    try {
        return await work();
    } finally {
        fsPromises.rm = realRm;
        syncBuiltinESMExports();
    }
}
const stillThere = (folders: string[]) => folders.filter(hasEvidence).length;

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
