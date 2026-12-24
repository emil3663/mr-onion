/**
 * TFP-330 (Phase 49): the remembered reports, for counts only (src/lib/run/saved-runs-remembered.ts). The ticket's
 * attacks, the test that no path that deletes reads the remembered copy, and the test that counts reads, not seconds.
 *
 * MRONION_RUNS_ROOT points RUNS_ROOT at a fresh temporary folder, emptied before each test: nothing here reads or
 * writes the real runs/.
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/saved-runs-remembered.test.ts
 */
import assert from "node:assert";
import { mkdtempSync, rmSync, statSync, utimesSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-remembered-runs-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const cleanup = await import("./evidence-cleanup.ts");
const { RUNS_ROOT, setRunPinned } = await import("./persistence.ts");
const { readsMade } = await import("./saved-run-reader.ts");
const { REMEMBER_AFTER_MS, countReads, savedRunsForCounts } = await import("./saved-runs-remembered.ts");
const { clearOldEvidence, decideRetention } = await import("./retention.ts");
const { readSavedRuns } = await import("./saved-run-reader.ts");
const { finalizeRunJob, runJobs } = await import("./jobs.ts");
const { DAY, NOW, emptyRunsRootBeforeEach, evidenceOf, saveRun } = await import("../../test-support/saved-runs.ts");
const { writeSampleRun } = await import("../../test-support/sample-runs.ts");
const { clearable, clearableRuns, finishedJob, hasEvidence, whileClearing, writeApproval } = await import("../../test-support/evidence-cleanup.ts");

after(() => rmSync(scratchRoot, { recursive: true, force: true }));
emptyRunsRootBeforeEach();

const SITE = "https://shop.example";
/** Another site whose address is as long, so a report can move to it without changing size. */
const OTHER_SITE = "https://shoq.example";
const reportOf = (folder: string) => join(RUNS_ROOT, folder, "run.json");
/** A modified time the disk keeps exactly, so a report can be given it back after it changes. */
const ROUND_TIME = new Date("2026-11-01T00:00:00Z");

/** Sets the report's modified time to ROUND_TIME, before it is first counted. */
const roundTime = (folder: string) => utimesSync(reportOf(folder), ROUND_TIME, ROUND_TIME);

/**
 * Changes a report in place and gives it back its size and modified time: only its change time and its contents say
 * it changed. Spaces after the JSON make up any characters the change removed.
 */
async function changeKeepingSizeAndTime(folder: string, from: string, to: string) {
    const path = reportOf(folder);
    const before = await readFile(path, "utf8");
    assert.ok(before.includes(from), `the report has ${from}`);
    const changed = before.replace(from, to);
    assert.ok(changed.length <= before.length, "the change fits in the report's size");
    await writeFile(path, changed + " ".repeat(before.length - changed.length), "utf8");
    utimesSync(path, ROUND_TIME, ROUND_TIME);
    const stats = statSync(path);
    assert.deepEqual([stats.size, stats.mtimeMs], [Buffer.byteLength(before), ROUND_TIME.getTime()], "size and modified time as before");
}

/** Waits until the reports written so far changed long enough ago to be remembered. */
const settled = () => new Promise((resolve) => setTimeout(resolve, REMEMBER_AFTER_MS + 100));

/** What is remembered, as the module keeps it on globalThis. */
const remembered = () => (globalThis as unknown as { __mrOnionRememberedRuns: { byFolder: Map<string, { key: string; record: { pinned?: boolean } | null }> } }).__mrOnionRememberedRuns.byFolder;

// ---- The ticket's attacks, each with a count remembered first ----

test("attack 1: the newest evidence of an open failure removed by hand: the older run's evidence stays", async () => {
    const older = await saveRun({ daysOld: 50, tests: [{ title: "open", status: "Failed", file: "on disk" }] });
    const newest = await saveRun({ daysOld: 40, tests: [{ title: "open", status: "Failed", file: "on disk" }] });
    await settled();
    const counted = await cleanup.previewCleanup(NOW);
    assert.ok(remembered().has(newest.toLowerCase()) && remembered().has(older.toLowerCase()));
    assert.equal(counted.clear.runs, 1, "the older run's evidence would go: the newest run holds the failure's");
    await rm(evidenceOf(newest), { recursive: true, force: true });

    assert.equal((await cleanup.previewCleanup(NOW)).clear.runs, 0, "a count sees it at once");
    const approved = await cleanup.approveCleanup(counted.fingerprint, NOW);
    assert.equal(approved.outcome, "changed", "the set the card showed has changed, so nothing is removed");
    await writeApproval(NOW - 2 * 24 * 60 * 60 * 1000, NOW - 2 * 24 * 60 * 60 * 1000);
    assert.equal((await cleanup.cleanUpAfterRun(NOW)).outcome, "cleaned");
    assert.ok(hasEvidence(older), "the older run now holds the newest evidence of the open failure");
});

test("attack 2: a report changes to pinned, to failing again or to another site: a delete follows the report", async () => {
    // Each change keeps the report's size and modified time, so only its change time and contents tell.
    const pinned = await clearable();
    const failingAgain = await saveRun({ daysOld: 40, tests: [{ title: "again", status: "Failed", file: "on disk" }] });
    const fixedBy = await saveRun({ daysOld: 35, tests: [{ title: "again", status: "Passed" }] });
    const moved = await saveRun({ daysOld: 40, tests: [{ title: "moved", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "moved", status: "Passed" }] });
    for (const folder of [pinned, fixedBy, moved]) roundTime(folder);
    await settled();
    const site = await cleanup.previewSite(SITE, NOW);
    assert.ok(site?.runIds.includes(moved));
    await cleanup.previewCleanup(NOW);

    await changeKeepingSizeAndTime(pinned, `"pinned": false`, `"pinned": true`);
    await changeKeepingSizeAndTime(fixedBy, `"status": "Passed"`, `"status": "Failed"`);
    await changeKeepingSizeAndTime(moved, `"baseUrl": "${SITE}"`, `"baseUrl": "${OTHER_SITE}"`);

    const refused = await cleanup.clearSite(SITE, [moved], NOW);
    assert.equal(refused.outcome, "refused", "the run is another site's now");
    assert.ok(hasEvidence(moved));
    await writeApproval(NOW - 2 * 24 * 60 * 60 * 1000, NOW - 2 * 24 * 60 * 60 * 1000);
    assert.equal((await cleanup.cleanUpAfterRun(NOW)).outcome, "cleaned");
    assert.ok(hasEvidence(pinned), "pinned since the count");
    assert.ok(hasEvidence(failingAgain), "its failure is failing again in the newest run");
});

test("attack 3: a report replaced with the same size and modified time is read again", async () => {
    const run = await clearable();
    roundTime(run);
    await settled();
    assert.equal((await cleanup.previewCleanup(NOW)).keptPinned.runs, 0);
    await changeKeepingSizeAndTime(run, `"pinned": false`, `"pinned": true`);
    const counted = await cleanup.previewCleanup(NOW);
    assert.deepEqual([counted.keptPinned.runs, counted.clear.runs], [1, 0], "the count follows the new report");
});

test("attack 3, within one clock tick: a report changed again just after it was counted is read again", async () => {
    // On Windows a change time moves in ticks of milliseconds: changed within the same tick, given back its size and
    // modified time, a report kept its whole key in 30 of 40 tries. None is remembered until a second has passed.
    // Twenty rounds, each counted and changed at once, so the race is met whatever the tick.
    const stale = [];
    for (let round = 0; round < 20; round++) {
        await rm(RUNS_ROOT, { recursive: true, force: true });
        await mkdir(RUNS_ROOT, { recursive: true });
        const run = await clearable();
        roundTime(run);
        await cleanup.previewCleanup(NOW);
        await changeKeepingSizeAndTime(run, `"pinned": false`, `"pinned": true`);
        if ((await cleanup.previewCleanup(NOW)).keptPinned.runs !== 1) stale.push(round);
    }
    assert.deepEqual(stale, [], "rounds whose count missed the change");
});

test("attack 4: a saved run removed by hand no longer counts, and is forgotten", async () => {
    const run = await clearable();
    await settled();
    assert.equal((await cleanup.previewCleanup(NOW)).clear.runs, 1);
    assert.ok(remembered().has(run.toLowerCase()));
    await rm(join(RUNS_ROOT, run), { recursive: true, force: true });
    assert.equal((await cleanup.previewCleanup(NOW)).clear.runs, 0);
    assert.equal((await cleanup.previewSite(SITE, NOW))?.reports, 1, "only the newer run's report is this site's");
    assert.ok(!remembered().has(run.toLowerCase()), "nothing is kept for a run that is gone");
});

test("attack 5: a report that can't be read, after it was remembered: nothing is cleared", async () => {
    const run = await clearable();
    const other = await clearable("https://other.example");
    await settled();
    assert.equal((await cleanup.previewCleanup(NOW)).clear.runs, 2);
    assert.ok(remembered().has(run.toLowerCase()), "remembered first");
    // A folder where run.json was: reading it fails with EISDIR, never "not there" (review item 19).
    await rm(reportOf(run));
    await mkdir(reportOf(run));

    const counted = await cleanup.previewCleanup(NOW);
    assert.deepEqual([counted.notRead, counted.clear.runs], [1, 0], "the count says it couldn't be read, so nothing would go; the remembered copy isn't used");
    assert.equal(remembered().has(run.toLowerCase()), false, "a read error is never remembered");
    await writeApproval(NOW - 2 * 24 * 60 * 60 * 1000, NOW - 2 * 24 * 60 * 60 * 1000);
    const done = await cleanup.cleanUpAfterRun(NOW);
    assert.equal(done.outcome, "cleaned");
    assert.equal("result" in done && done.result?.clearedRuns, 0, "while a run can't be read, nothing is cleared");
    assert.ok(hasEvidence(other));
});

// ---- Acceptance: no path that deletes reads the remembered copy ----

test("no path that deletes reads the remembered copy: remembered reports that disagree with the disk are never acted on", async () => {
    // What is remembered is made to disagree with the disk where the rule judges across runs, which no check just
    // before a delete repeats: a newer run's result (is the older run's failure fixed?) and a run's site (may a site's
    // clear take it?); and a pin, which the card's fingerprint carries. Every count follows the remembered copy; every
    // path that deletes reads the disk, so nothing the disk keeps goes.
    // Each in a suite of its own (its practices), so one's newest run doesn't judge another's.
    const pinned = await saveRun({ practices: ["functional"], daysOld: 40, tests: [{ title: "pinned", status: "Failed", file: "on disk" }] });
    await saveRun({ practices: ["functional"], daysOld: 35, tests: [{ title: "pinned", status: "Passed" }] });
    await setRunPinned(pinned, true);
    const holder = await saveRun({ practices: ["accessibility"], daysOld: 40, tests: [{ title: "open", status: "Failed", file: "on disk" }] });
    const newer = await saveRun({ practices: ["accessibility"], daysOld: 35, tests: [{ title: "open", status: "Failed" }] });
    const elsewhere = await saveRun({ site: OTHER_SITE, practices: ["seo"], daysOld: 40, tests: [{ title: "elsewhere", status: "Failed", file: "on disk" }] });
    await saveRun({ site: OTHER_SITE, practices: ["seo"], daysOld: 35, tests: [{ title: "elsewhere", status: "Passed" }] });
    // Where the poison moves it, a run of this site shows its failure fixed too.
    await saveRun({ practices: ["seo"], daysOld: 35, tests: [{ title: "elsewhere", status: "Passed" }] });
    await settled();
    assert.equal((await cleanup.previewCleanup(NOW)).clear.runs, 1, "only the other site's run, before the poison");
    type Poisoned = { pinned?: boolean; baseUrl?: string; result: { report: { execution: Array<{ status: string }> } } };
    const poison = (folder: string, change: (record: Poisoned) => void) => {
        const entry = remembered().get(folder.toLowerCase());
        assert.ok(entry?.record, `${folder} is remembered`);
        const record = structuredClone(entry.record) as unknown as Poisoned;
        change(record);
        entry.record = record as typeof entry.record;
    };
    poison(pinned, (record) => { record.pinned = false; });
    poison(newer, (record) => { record.result.report.execution[0].status = "Passed"; });
    poison(elsewhere, (record) => { record.baseUrl = SITE; });

    const poisoned = await cleanup.previewCleanup(NOW);
    assert.equal(poisoned.clear.runs, 3, "the count read the remembered copy, so this test can fail");
    assert.ok((await cleanup.previewSite(SITE, NOW))?.runIds.includes(elsewhere), "and so did the site's warning");

    assert.equal((await cleanup.approveCleanup(poisoned.fingerprint, NOW)).outcome, "changed", "the approval decided from the disk");
    assert.equal((await cleanup.clearSite(SITE, [elsewhere], NOW)).outcome, "refused", "clearing the site decided from the disk");
    assert.equal((await clearOldEvidence(NOW)).clearedRuns, 1, "mr-onion run --clean-evidence's clean-up decided from the disk");
    await writeApproval(NOW - 2 * 24 * 60 * 60 * 1000, NOW - 2 * 24 * 60 * 60 * 1000);
    const daily = await cleanup.cleanUpAfterRun(NOW);
    assert.equal("result" in daily && daily.result?.clearedRuns, 0, "the daily clean-up decided from the disk: nothing left to clear");
    assert.ok(hasEvidence(pinned), "the pinned run's evidence stays");
    assert.ok(hasEvidence(holder), "the newest evidence of the open failure stays");
    assert.ok(!hasEvidence(elsewhere), "the other site's run went, by the other site's rule");
});

// ---- Acceptance: a test that catches the slowness coming back (it counts reads, not seconds) ----

test("with thousands of saved runs, counts asked together make one read, and a repeated count opens no unchanged report", async () => {
    const saved: string[] = [];
    for (let batch = 0; batch < 40; batch++) {
        saved.push(...(await Promise.all(Array.from({ length: 50 }, (_, index) =>
            saveRun({ site: index % 2 ? SITE : "https://other.example", daysOld: 40 + (batch % 5), tests: [{ title: `t${index}`, status: index % 3 ? "Passed" : "Failed" }] })))));
    }
    assert.equal(saved.length, 2000);
    await settled();

    Object.assign(readsMade, { reports: 0, allRuns: 0 });
    // The card asked twice at once (Strict Mode in development) and the site's entry, all at once.
    const [first, second, site] = await Promise.all([cleanup.previewCleanup(NOW), cleanup.previewCleanup(NOW), cleanup.previewSite(SITE, NOW)]);
    assert.deepEqual(readsMade, { reports: 2000, allRuns: 1 }, "one read for the three counts, each report opened once");
    assert.deepEqual(first, second);
    assert.equal(site?.reports, 1000);

    readsMade.reports = 0;
    await cleanup.previewCleanup(NOW);
    await cleanup.previewSite(SITE, NOW);
    assert.equal(readsMade.reports, 0, "no unchanged report is opened again");

    await setRunPinned(saved[7], true);
    await settled();
    readsMade.reports = 0;
    await cleanup.previewCleanup(NOW);
    assert.equal(readsMade.reports, 1, "only the changed report is read again");
});

// ---- Ponytail review 1: what is remembered holds every field the rule reads ----

test("counts and deletes decide alike on runs that use every field the rule reads", async () => {
    // Pairs that differ only in one field the suite is told apart by: with the field, the older run is the newest of
    // its own suite and keeps its failure's evidence; without it, the newer run shows it fixed and it would go.
    const login = { loginUrl: "https://shop.example/login", usernameEnv: "SHOP_USER" };
    const pairs: Array<Record<string, unknown>> = [
        { login }, { runMode: { kind: "comprehensive", area: "security" } }, { auditMode: "deep" }, { interactive: true }, { practices: ["functional", "accessibility"] },
    ];
    for (const [index, differs] of pairs.entries()) {
        await saveRun({ ...differs, daysOld: 40, tests: [{ title: `p${index}`, status: "Failed", file: "on disk" }] });
        await saveRun({ daysOld: 35, tests: [{ title: `p${index}`, status: "Passed" }] });
    }
    await saveRun({ daysOld: 40, pinned: true, tests: [{ title: "pinned", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 40, finishedAt: "not a date", tests: [{ title: "undated", status: "Failed", file: "on disk" }] });
    await writeSampleRun(RUNS_ROOT, { finishedAt: new Date(NOW - 40 * DAY).toISOString(), unreadableEvidence: true, tests: [{ title: "unreadable", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 40, tests: [{ title: "gone", status: "Failed", file: "listed" }] });
    const outside = join(scratchRoot, "left-by-a-failed-move.png");
    await writeFile(outside, "x");
    await saveRun({ daysOld: 40, extraArtifactPaths: [outside], tests: [{ title: "outside", status: "Failed", file: "on disk" }] });
    const archived = await saveRun({ daysOld: 40, tests: [{ title: "archived", status: "Failed", file: "listed" }] });
    const record = JSON.parse(await readFile(reportOf(archived), "utf8"));
    await writeFile(reportOf(archived), JSON.stringify({ ...record, retention: "archived" }, null, 2), "utf8");
    await settled();
    await savedRunsForCounts();
    readsMade.reports = 0;
    const counted = await savedRunsForCounts();
    assert.equal(readsMade.reports, 0, "the counts came from what is remembered");
    const disk = await readSavedRuns();

    const byRun = (decisions: { runId: string }[]) => Object.fromEntries(decisions.map((decision) => [decision.runId, JSON.stringify(decision)]));
    assert.deepEqual(byRun(decideRetention(counted, NOW)), byRun(decideRetention(disk, NOW)), "the daily rule");
    assert.deepEqual(byRun(decideRetention(counted, NOW, { site: SITE })), byRun(decideRetention(disk, NOW, { site: SITE })), "one site");
    const kept = decideRetention(disk, NOW).filter((decision) => decision.action === "keep").length;
    assert.ok(kept >= pairs.length + 4, `the runs are judged on these fields (${kept} kept)`);
});

// ---- A count asked after a change never shares a read begun before it ----

/** The read under way for counts, if any. */
/** The read under way for counts, if any. */
const going = () => (globalThis as unknown as { __mrOnionRememberedRuns: { going: { promise: Promise<unknown> } | null } }).__mrOnionRememberedRuns.going?.promise;

/**
 * Stands in for the count's read: each read is held open until the test ends it, so which read is going is certain.
 * The reads it made, oldest first, each with its end. Put back after.
 */
async function withHeldReads(test: (reads: Array<{ promise: Promise<unknown>; end: () => void }>) => Promise<void>) {
    const real = countReads.read;
    const reads: Array<{ promise: Promise<unknown>; end: () => void }> = [];
    countReads.read = () => {
        let end = () => {};
        const promise = new Promise<Awaited<ReturnType<typeof real>>>((done) => { end = () => done([]); });
        reads.push({ promise, end });
        return promise;
    };
    try {
        await test(reads);
    } finally {
        countReads.read = real;
        for (const read of reads) read.end();
        await Promise.all(reads.map((read) => read.promise));
    }
}

/** A held read that something waits on would otherwise hang the test file: it fails instead. */
const HELD = { timeout: 30_000 };

test("a pin ends the sharing: a count asked after it reads again, those asked before keep theirs, and the old read ending leaves the new one", HELD, async () => {
    const run = await clearable();
    await withHeldReads(async (reads) => {
        const before = savedRunsForCounts();
        assert.equal(savedRunsForCounts(), before, "counts asked together share a read");
        await setRunPinned(run, true);
        const after = savedRunsForCounts();
        assert.notEqual(after, before, "a count asked after the pin doesn't share the read begun before it");
        assert.equal(savedRunsForCounts(), after, "and those asked after it share the new one");
        assert.equal(reads.length, 2);
        reads[0].end();
        await before;
        assert.equal(going(), after, "the old read ending doesn't reset the new one");
        assert.equal(savedRunsForCounts(), after);
        reads[1].end();
        await after;
        assert.equal(going(), undefined, "the new read ending does");
    });
    const runs = await savedRunsForCounts();
    assert.equal(runs.find((saved) => saved.folder === run)?.record?.pinned, true, "a count after it sees the pin");
});

const clears: Array<[string, (runs: string[]) => Promise<unknown>]> = [
    ["a site's clear", (runs: string[]) => cleanup.clearSite(SITE, runs, NOW)],
    ["a clean-up", async () => {
        await writeApproval(NOW - 2 * 24 * 60 * 60 * 1000, NOW - 2 * 24 * 60 * 60 * 1000);
        return cleanup.cleanUpAfterRun(NOW);
    }],
];
for (const [what, clear] of clears) {
    test(`${what} ends the sharing: after it, a count doesn't count the evidence that has just gone`, HELD, async () => {
        const runs = await clearableRuns(2);
        await settled();
        await withHeldReads(async (reads) => {
            // A count asked just after the first run's evidence went: its read can count the second run's, still there.
            let during: Promise<unknown> | null = null;
            await whileClearing(() => {
                during = savedRunsForCounts();
            }, () => clear(runs));
            assert.ok(!runs.some(hasEvidence), "both runs' evidence went");
            assert.ok(during && going() === during, "the read begun during the clear is still going, so this test can fail");
            assert.notEqual(savedRunsForCounts(), during, "a count asked after the clear reads again");
            assert.equal(reads.length, 2);
        });
        const site = await cleanup.previewSite(SITE, NOW);
        assert.deepEqual([site?.runs, site?.bytes], [0, 0], "the site's warning counts nothing that has gone");
    });
}

// The fresh-context code review: a run's save writes its report outside onRunRecord, so it didn't end the sharing.
test("a run saved ends the sharing: a count asked after it counts the new run", HELD, async () => {
    await withHeldReads(async (reads) => {
        const before = savedRunsForCounts();
        const job = finishedJob();
        runJobs.set(job.id, job as never);
        try {
            await finalizeRunJob(job as never);
        } finally {
            runJobs.delete(job.id);
        }
        assert.equal(going(), before, "the read begun before the save is still going, so this test can fail");
        assert.notEqual(savedRunsForCounts(), before, "a count asked after the save reads again");
        assert.equal(reads.length, 2);
    });
});
