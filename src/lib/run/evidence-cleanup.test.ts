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
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-evidence-cleanup-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const cleanup = await import("./evidence-cleanup.ts");
const { RUNS_ROOT, loadRunRecord, setRunPinned } = await import("./persistence.ts");
const { createEmptyProgress, finalizeRunJob, runJobs } = await import("./jobs.ts");
const { DAY, NOW, emptyRunsRootBeforeEach, saveRun } = await import("../../test-support/saved-runs.ts");
// A server restart: the module loaded again, as a new process would. What it knows comes from the disk alone.
const restarted: typeof cleanup = await import(new URL("./evidence-cleanup.ts?restart", import.meta.url).href);

after(() => rmSync(scratchRoot, { recursive: true, force: true }));
emptyRunsRootBeforeEach();

const { APPROVAL, HOUR, clearable, clearableRuns, hasEvidence, settle, writeApproval } = await import("../../test-support/evidence-cleanup.ts");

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

test("review item 26: a site's run with an unreadable or future finishedAt is cleared, and its failures are named as not shown fixed", async () => {
    const undated = await saveRun({ finishedAt: "not a date", tests: [{ title: "undated", status: "Failed", file: "on disk" }] });
    const later = await saveRun({ finishedAt: new Date(NOW + 10 * DAY).toISOString(), tests: [{ title: "dated later", status: "Failed", file: "on disk" }] });
    // A newer run with a date shows both passing: a run whose date isn't known can't be shown fixed by it.
    await saveRun({ daysOld: 1, tests: [{ title: "undated", status: "Passed" }, { title: "dated later", status: "Passed" }] });
    const warning = await cleanup.previewSite("https://shop.example", NOW);
    assert.deepEqual([...warning!.runIds].sort(), [undated, later].sort(), "both are cleared with their site");
    assert.deepEqual(warning!.unfixed, { count: 2, names: ["dated later (chromium)", "undated (chromium)"] });
});

test("review item 26 (code review): an undated run that failed with no file keeps the failure open for the site's warning", async () => {
    const dated = await saveRun({ daysOld: 40, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 1, tests: [{ title: "pay", status: "Passed" }] });
    await saveRun({ finishedAt: "not a date", tests: [{ title: "pay", status: "Failed" }] }); // perhaps the real newest
    const warning = await cleanup.previewSite("https://shop.example", NOW);
    assert.ok(warning!.runIds.includes(dated));
    assert.deepEqual(warning!.unfixed, { count: 1, names: ["pay (chromium)"] }, "the dated run's evidence of it is named");
});

test("review item 26: the site's warning says how many saved runs couldn't be read, and the clear is still allowed", async () => {
    const old = await clearable();
    mkdirSync(join(RUNS_ROOT, randomUUID()), { recursive: true }); // no run.json
    const malformed = join(RUNS_ROOT, randomUUID());
    mkdirSync(malformed, { recursive: true });
    await writeFile(join(malformed, "run.json"), "{ not json", "utf8");
    const warning = await cleanup.previewSite("https://shop.example", NOW);
    assert.equal(warning!.notRead, 2);
    assert.equal((await cleanup.clearSite("https://shop.example", warning!.runIds, NOW)).outcome, "cleared");
    assert.equal(hasEvidence(old), false);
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
