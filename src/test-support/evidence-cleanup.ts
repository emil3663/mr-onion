/**
 * Phase 49 (TFP-326): what the evidence clean-up's tests share (src/lib/run/evidence-cleanup*.test.ts): runs the rule
 * clears, an approval as the app writes one, and a moment during a clear. Under the temporary RUNS_ROOT the test file
 * sets (MRONION_RUNS_ROOT) before importing this; nothing here touches the real runs/.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import fsPromises, { writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join } from "node:path";

if (!process.env.MRONION_RUNS_ROOT) throw new Error("set MRONION_RUNS_ROOT to a temporary folder before importing evidence-cleanup.ts");
const { RUNS_ROOT } = await import("../lib/run/persistence.ts");
const { evidenceOf, saveRun } = await import("./saved-runs.ts");
const { createEmptyProgress } = await import("../lib/run/jobs.ts");

export const HOUR = 60 * 60 * 1000;
export const APPROVAL = () => join(RUNS_ROOT, "evidence-cleanup.json");

/**
 * Runs the rule clears: over 30 days old, each with one failure, all shown fixed by one newer run of the same suite.
 * One newer run for all of them: a run for each would leave the others' failures absent from the newest, so kept.
 */
export async function clearableRuns(count: number, site = "https://shop.example", daysOld = 40) {
    const titles = Array.from({ length: count }, () => `t-${randomUUID()}`);
    const folders = [];
    for (const title of titles) folders.push(await saveRun({ site, daysOld, tests: [{ title, status: "Failed", file: "on disk" }] }));
    await saveRun({ site, daysOld: daysOld - 5, tests: titles.map((title) => ({ title, status: "Passed" as const })) });
    return folders;
}
export const clearable = async (site?: string, daysOld?: number) => (await clearableRuns(1, site, daysOld))[0];
export const hasEvidence = (folder: string) => existsSync(evidenceOf(folder));

/** An approval as the app writes one, approved and last cleaned at the given times. */
export async function writeApproval(approvedAt: number, lastCleanedAt: number | null) {
    const lastCleanup = lastCleanedAt === null ? null : { at: new Date(lastCleanedAt).toISOString(), clearedRuns: 0, clearedBytes: 0, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0, notRead: 0, evidenceUnreadable: 0, marked: 0 };
    await writeFile(APPROVAL(), JSON.stringify({ version: 1, state: "on", approvedAt: new Date(approvedAt).toISOString(), lastCleanup }), "utf8");
}

/** Waits, up to `ms`, for `until` to hold. */
export const settle = async (until: () => boolean, ms = 5000) => {
    for (const started = Date.now(); !until() && Date.now() - started < ms;) await new Promise((resolve) => setTimeout(resolve, 25));
};

/**
 * Runs `during` once, right after the first evidence/ folder the clean-up removes is gone: the moment a clean-up is
 * under way. rm is faked through node:fs/promises, which retention.ts imports, and put back after.
 */
export async function whileClearing<T>(during: () => unknown, work: () => Promise<T>): Promise<T> {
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
export const stillThere = (folders: string[]) => folders.filter(hasEvidence).length;

/**
 * A run of the sample runs' suite that ends with no report, so finalizeRunJob saves it as failed, without T (TFP-331).
 * Its files would be beside the temporary RUNS_ROOT; none is ever written.
 */
export function finishedJob(baseUrl = "https://shop.example") {
    const jobFiles = join(dirname(RUNS_ROOT), "job-files");
    mkdirSync(jobFiles, { recursive: true });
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
