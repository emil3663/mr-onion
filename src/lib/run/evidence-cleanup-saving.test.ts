/**
 * Phase 49 (TFP-331, review item 54): a run is going until it is saved. Its status is final before its save has
 * written run.json (jobs.ts), so a clean-up in that moment judged without its result: a failure that had just come
 * back looked fixed, and its only evidence went (item 40's fault, in the app).
 *
 * The run is a real job, finished by finalizeRunJob and saved by its own save; only the rename that writes its
 * run.json is held. MRONION_RUNS_ROOT points RUNS_ROOT at a fresh temporary folder, emptied before each test: nothing
 * here reads or writes the real runs/.
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/evidence-cleanup-saving.test.ts
 */
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-evidence-cleanup-saving-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const cleanup = await import("./evidence-cleanup.ts");
const { RUNS_ROOT } = await import("./persistence.ts");
const { createEmptyProgress, finalizeRunJob, runJobs } = await import("./jobs.ts");
const { DAY, NOW, emptyRunsRootBeforeEach, saveRun } = await import("../../test-support/saved-runs.ts");
const { clearable, hasEvidence, settle, writeApproval } = await import("../../test-support/evidence-cleanup.ts");

const jobFiles = join(scratchRoot, "job-files");
mkdirSync(jobFiles, { recursive: true });
after(() => rmSync(scratchRoot, { recursive: true, force: true }));
emptyRunsRootBeforeEach();

const SITE = "https://shop.example";

/** A run of the sample runs' suite that ends with no report, so finalizeRunJob saves it as failed, without T. */
function finishedJob(baseUrl = SITE) {
    const id = randomUUID();
    return {
        id,
        status: "running" as const,
        cancellationRequested: false,
        createdAt: Date.now() - 5000,
        finishedAt: null,
        pendingOutput: "",
        outputChunks: [],
        progress: createEmptyProgress(),
        activeExecutions: new Map(),
        process: null,
        testFile: join(jobFiles, `missing-suite-${id}.spec.ts`),
        jsonReportFile: join(jobFiles, `missing-report-${id}.json`),
        reporterFile: join(jobFiles, `unused-reporter-${id}.cjs`),
        artifactDir: join(jobFiles, `artifacts-${id}`),
        baseUrl,
        description: "",
        auditMode: "fast",
        selectedPractices: ["functional"],
        redactions: [] as string[],
        artifactFiles: new Map(),
        result: null,
    };
}

/** Holds the rename that writes `runId`'s run.json until `release` is called; `held` settles once it is waiting. */
function holdRunJson(runId: string) {
    const realRename = fsPromises.rename;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reached!: () => void;
    const held = new Promise<void>((resolve) => (reached = resolve));
    fsPromises.rename = (async (from: Parameters<typeof realRename>[0], to: Parameters<typeof realRename>[1]) => {
        if (String(to) === join(RUNS_ROOT, runId, "run.json")) {
            reached();
            await gate;
        }
        return realRename(from, to);
    }) as typeof realRename;
    syncBuiltinESMExports();
    const restore = () => {
        fsPromises.rename = realRename;
        syncBuiltinESMExports();
    };
    return { held, release, restore };
}

test("TFP-331: a clean-up asked while a run is being saved removes nothing until it is saved, then follows its result", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    // T failed in an old run that kept a file of it, and passed in a newer one: shown fixed, so the old run can go.
    const title = `t-${randomUUID()}`;
    const old = await saveRun({ site: SITE, daysOld: 40, tests: [{ title, status: "Failed", file: "on disk" }] });
    await saveRun({ site: SITE, daysOld: 35, tests: [{ title, status: "Passed" }] });
    // The run being saved is the suite's newest, and T isn't in it: once saved, T is no longer shown fixed.
    const job = finishedJob();
    runJobs.set(job.id, job as never);
    const hold = holdRunJson(job.id);
    try {
        const finishing = finalizeRunJob(job as never);
        await hold.held;
        assert.notEqual(job.status, "running", "the run's status is already final while its save is under way");

        const during = await cleanup.cleanUpAfterRun();
        assert.equal(during.outcome, "busy", `a clean-up waits while a run is being saved: ${JSON.stringify(during)}`);
        assert.ok(hasEvidence(old), "nothing is removed while the newest result isn't saved");

        hold.release();
        await finishing;
        const afterSave = await cleanup.cleanUpAfterRun();
        assert.equal(afterSave.outcome, "cleaned", JSON.stringify(afterSave));
        assert.ok(hasEvidence(old), "once saved, the newest run says T isn't fixed: the old run keeps T's only evidence");
    } finally {
        // A failure above mustn't leave the save held: it would stay under way, and fail the tests after this one.
        hold.release();
        hold.restore();
        runJobs.delete(job.id);
    }
});

test("TFP-331: after a run's save fails, clean-ups still work", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    const old = await clearable(SITE);
    const job = finishedJob();
    // Its save can't make the run's folder: a file sits where the folder goes.
    writeFileSync(join(RUNS_ROOT, job.id), "not a folder", "utf8");
    runJobs.set(job.id, job as never);
    try {
        await assert.rejects(finalizeRunJob(job as never));
        const done = await cleanup.cleanUpAfterRun();
        assert.equal(done.outcome, "cleaned", `a failed save doesn't block clean-ups for good: ${JSON.stringify(done)}`);
        assert.equal(hasEvidence(old), false);
    } finally {
        rmSync(join(RUNS_ROOT, job.id), { force: true });
        runJobs.delete(job.id);
    }
});

test("TFP-331: the clean-up a run's own save asks for still runs once it is saved", async () => {
    await writeApproval(NOW - 3 * DAY, NOW - 2 * DAY);
    const old = await clearable(SITE);
    // Another site's run, so its own result has no say in the old run's suite.
    const job = finishedJob("https://other.example");
    runJobs.set(job.id, job as never);
    try {
        cleanup.cleanUpAfterSave(job.id);
        await finalizeRunJob(job as never);
        await settle(() => !hasEvidence(old));
        assert.equal(hasEvidence(old), false, "the save's own clean-up didn't find its own run still going");
    } finally {
        runJobs.delete(job.id);
    }
});
