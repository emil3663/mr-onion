/**
 * Saved runs for the Phase 49 retention tests (src/lib/run/retention*.test.ts): writes runs/<folder>/ as persistRunJob
 * leaves it, under the temporary RUNS_ROOT the test file sets (MRONION_RUNS_ROOT) before importing this.
 */
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach } from "node:test";
import { writeSampleRun, type SampleRun } from "./sample-runs.ts";

if (!process.env.MRONION_RUNS_ROOT) throw new Error("set MRONION_RUNS_ROOT to a temporary folder before importing saved-runs.ts");
const { RUNS_ROOT } = await import("../lib/run/persistence.ts");
const { decideRetention } = await import("../lib/run/retention.ts");
const { readSavedRun } = await import("../lib/run/saved-run-reader.ts");

export const DAY = 24 * 60 * 60 * 1000;
export const NOW = Date.parse("2026-12-22T14:00:00Z");
/** Real junctions on Windows (the review asked for them); a directory link elsewhere. */
export const LINK_TYPE = process.platform === "win32" ? "junction" : "dir";

/**
 * Gate A's first attempt (2026-12-22): a clean-up a test started and didn't wait for (one a saved run asks for, as
 * the app's doesn't wait either) was still writing into RUNS_ROOT when the next test emptied it: ENOTEMPTY. Waits
 * until no clean-up is working, nor asked to start once one ends (it starts on the next turn, after a setImmediate).
 * Reads only what evidence-cleanup.ts keeps on globalThis, so a test file that never loads it waits for nothing.
 */
async function noCleanupWorking(ms = 10_000) {
    for (const started = Date.now(); ; ) {
        await new Promise((resolve) => setImmediate(resolve));
        const state = (globalThis as { __mrOnionEvidenceCleanup?: { working: boolean; askedAgain?: boolean } }).__mrOnionEvidenceCleanup;
        if (!state?.working && !state?.askedAgain) return;
        if (Date.now() - started > ms) throw new Error(`an evidence clean-up a test started was still working after ${ms / 1000} s`);
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}

/** Each test starts from an empty RUNS_ROOT, once no clean-up an earlier test started is still working in it. */
export function emptyRunsRootBeforeEach() {
    beforeEach(async () => {
        await noCleanupWorking();
        await rm(RUNS_ROOT, { recursive: true, force: true });
        await mkdir(RUNS_ROOT, { recursive: true });
    });
}

export type { SampleTest as TestSpec } from "./sample-runs.ts";
export interface RunSpec extends Omit<SampleRun, "finishedAt" | "fileBytes" | "unreadableEvidence"> {
    daysOld?: number;
    finishedAt?: string;
}

/** Writes runs/<folder>/ as persistRunJob leaves it (sample-runs.ts), dated daysOld (40 unless said) before NOW. */
export async function saveRun(spec: RunSpec): Promise<string> {
    return writeSampleRun(RUNS_ROOT, { ...spec, finishedAt: spec.finishedAt ?? new Date(NOW - (spec.daysOld ?? 40) * DAY).toISOString() });
}

/** The rule over the given folders: folder -> "clear" or the reason it's kept. */
export async function decide(folders: string[], now = NOW) {
    const runs = (await Promise.all(folders.map((folder) => readSavedRun(folder)))).filter((run) => run !== null);
    return new Map(decideRetention(runs, now).map((decision) => [decision.runId, decision.action === "keep" ? decision.reason : decision.action]));
}

export const evidenceOf = (folder: string) => join(RUNS_ROOT, folder, "evidence");
export const fileBytes = (path: string) => readFile(path).then((bytes) => bytes.toString("base64"), () => null);
