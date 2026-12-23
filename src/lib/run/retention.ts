// Phase 49 (TFP-325): which saved runs keep their evidence (videos, traces, screenshots), and the delete that removes
// it. Only a run's own evidence/ folder is ever removed; run.json and suite.spec.ts always stay (Decision 1).
//
// Three parts, so the rule can be checked without touching a disk:
//   readSavedRuns    reads runs/ and deletes nothing (saved-run-reader.ts);
//   decideRetention  the rule itself (Decisions 2, 3 and 5, the review's items 1 to 3 and 25), a pure function of
//                    those reads and the time: the one function that decides what goes;
//   applyDecisions   reads each run to clear again, re-checks it, removes its evidence/ and says what it did.
// Nothing here decides *when* to clean up or asks for an approval: evidence-cleanup.ts does, for the app (TFP-326),
// and TFP-328's option will, for the command (review item 10).

import { createHash } from "crypto";
import { rm } from "fs/promises";
import { join } from "path";
import { originOf } from "@/lib/ownership/confirmation";
import { inferArtifactType } from "@/lib/report/artifacts";
import { runJobs } from "@/lib/run/jobs";
import { folderBytes, lstatIfThere, readSavedRun, readSavedRuns, sameId, type SavedRun } from "@/lib/run/saved-run-reader";
import {
    RUNS_ROOT,
    suiteIdentity,
    onRunRecord,
    writeRunRecordFields,
    type RunRecord,
} from "@/lib/run/persistence";

/** Decision 2: evidence is kept for 30 days from the run's finishedAt. Fixed in this phase (D88 would make it a setting). */
export const EVIDENCE_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

export type KeepReason =
    | "couldn't be read"
    | "another run couldn't be read"
    | "evidence unreadable"
    | "unreadable"
    | "not its folder"
    | "linked"
    | "finished at unreadable or in the future"
    | "evidence outside its folder"
    | "pinned"
    | "under 30 days"
    | "newest evidence of an unfixed failure";

/** A failure not shown fixed: key tells one from another (its suite, browser and title); name is how it reads. */
export interface UnfixedFailure {
    key: string;
    name: string;
}

export type RetentionDecision =
    /** unfixed: the failures not shown fixed whose newest evidence this clear removes (only clearing a site does). */
    | { runId: string; bytes: number; action: "clear"; unfixed: UnfixedFailure[] }
    | { runId: string; bytes: number; action: "keep"; reason: KeepReason }
    /** Review item 25: its evidence is gone already; only its record is made to say so. */
    | { runId: string; bytes: 0; action: "mark" };


/** A finishedAt that can be read and isn't in the future (review item 3), as a time; otherwise null. */
function finishedTime(record: RunRecord, now: number): number | null {
    const time = Date.parse(record.finishedAt);
    return Number.isFinite(time) && time <= now ? time : null;
}

/**
 * Review item 1: the same suite is suiteIdentity's site, areas and run type, and also the audit mode, the interactive
 * switch and the login, as sameTestsAs (src/cli/baseline.ts) compares them, since those change which tests a run has.
 */
export function suiteKey(record: RunRecord): string {
    const login = record.login ? `${record.login.loginUrl} ${record.login.usernameEnv}` : "";
    return JSON.stringify([suiteIdentity(record), record.auditMode ?? "", Boolean(record.enableInteractive), login]);
}

/** One failure: the same suite, browser and full title, as written (review item 1). */
const failureKey = (suite: string, browser: string, title: string) => JSON.stringify([suite, browser, title]);

/** Failed or Blocked, as diff.ts has it. */
const isFailing = (status: string) => status === "Failed" || status === "Blocked";

const executionsOf = (record: RunRecord) => record.result?.report?.execution ?? [];

/** Review item 22: only a video, trace or screenshot is evidence when finding the newest; error-context.md isn't. */
const isEvidence = (artifact: { artifactType?: unknown; fileName?: unknown }) =>
    ["video", "trace", "screenshot"].includes(typeof artifact.artifactType === "string" ? artifact.artifactType : inferArtifactType(String(artifact.fileName ?? "")));

/**
 * The reason a run is kept whatever the others say, or null. Shared by the rule and by the check made again just
 * before a delete (review item 8), so the two can't disagree.
 */
function keptOnItsOwn(run: SavedRun, now: number, { anyAge = false } = {}): KeepReason | null {
    if (run.readError) return "couldn't be read";
    if (run.linked) return "linked";
    if (!run.record) return "unreadable";
    if (!sameId(run.record.runId, run.folder)) return "not its folder";
    if (!anyAge && finishedTime(run.record, now) === null) return "finished at unreadable or in the future";
    if (run.evidence?.unreadable) return "evidence unreadable";
    if (run.evidence?.outside) return "evidence outside its folder";
    if (run.record.pinned === true) return "pinned";
    if (!anyAge && now - (finishedTime(run.record, now) ?? now) <= EVIDENCE_KEPT_MS) return "under 30 days";
    return null;
}

/** A failure as a tester reads it: its title, and its browser. */
const failureName = (title: unknown, browser: unknown) => (typeof browser === "string" && browser ? `${String(title)} (${browser})` : String(title));

/**
 * Decisions 2 and 3: after 30 days a run keeps its evidence only if it holds the newest evidence of a failure not shown
 * fixed, or is pinned. Deletes nothing. Returns one decision for each run that has evidence; a run without any isn't
 * listed, except one whose evidence is gone and whose record says otherwise ("mark", review item 25).
 *
 * With `site` (an origin, Decision 5): only that site's runs, by their record's baseUrl, and the 30 days and the
 * unfixed-failure rule are set aside; every other reason to keep a run holds (review item 25). Each clear names the
 * unfixed failures it removes the newest evidence of, for the warning. A run whose finishedAt is unreadable or in the
 * future is cleared too (its date is only an age, which Decision 5 sets aside) and, as it can't be judged, each failure
 * it has a file of is named as not shown fixed (review item 26). A run that couldn't be read doesn't stop it: that
 * only matters when suites are judged, and a site clear judges none.
 */
export function decideRetention(runs: SavedRun[], now: number, options: { site?: string } = {}): RetentionDecision[] {
    // Runs that can take part in judging others: readable, in their own folder, with a usable finishedAt.
    const judged = runs.filter((run) => run.record && sameId(run.record.runId, run.folder) && finishedTime(run.record, now) !== null);
    const bySuite = new Map<string, SavedRun[]>();
    for (const run of judged) {
        const key = suiteKey(run.record!);
        const group = bySuite.get(key);
        if (group) group.push(run);
        else bySuite.set(key, [run]);
    }

    // Review item 26: for one site's warning, a failure in a run with no date to judge by (perhaps the real newest) is
    // never shown fixed by the dated runs. The daily rule keeps such runs, and stays as it was.
    const undatedFailing = new Set<string>();
    if (options.site !== undefined) {
        for (const run of runs) {
            if (!run.record || !sameId(run.record.runId, run.folder) || finishedTime(run.record, now) !== null) continue;
            for (const execution of executionsOf(run.record)) {
                if (isFailing(execution.status)) undatedFailing.add(failureKey(suiteKey(run.record), execution.browser, execution.title));
            }
        }
    }

    /** Each run holding newest evidence, and the failures it holds it of. */
    const protectedFolders = new Map<string, UnfixedFailure[]>();
    for (const [suite, group] of bySuite) {
        // Shown fixed: every record of that browser and title passed in the newest run. A title that both passed and
        // failed there, or was absent, skipped, Not run, Blocked or Flaky, is not fixed. Review item 23: runs sharing
        // the newest finishedAt are read together, so a test is fixed only if it passed in each of them.
        const newestTime = group.reduce((latest, run) => Math.max(latest, finishedTime(run.record!, now)!), -Infinity);
        const newestRuns = group.filter((run) => finishedTime(run.record!, now) === newestTime);
        const passedIn = newestRuns.map((run) => {
            const passed = new Map<string, boolean>();
            for (const execution of executionsOf(run.record!)) {
                const key = failureKey(suite, execution.browser, execution.title);
                passed.set(key, (passed.get(key) ?? true) && execution.status === "Passed");
            }
            return passed;
        });
        const isFixed = (key: string) => !undatedFailing.has(key) && passedIn.every((passed) => passed.get(key) === true);

        // For each failure not shown fixed, the newest run whose failing test has a file of its own on disk.
        const holders = new Map<string, { time: number; name: string; folders: string[] }>();
        for (const run of group) {
            if (!run.evidence || run.linked) continue;
            const time = finishedTime(run.record!, now)!;
            for (const execution of executionsOf(run.record!)) {
                if (!isFailing(execution.status)) continue;
                const key = failureKey(suite, execution.browser, execution.title);
                if (isFixed(key)) continue;
                const hasFile = (execution.artifacts ?? []).some((artifact) => run.evidence!.onDisk.has(artifact.artifactId) && isEvidence(artifact));
                if (!hasFile) continue;
                const held = holders.get(key);
                if (!held || time > held.time) holders.set(key, { time, name: failureName(execution.title, execution.browser), folders: [run.folder] });
                else if (time === held.time && !held.folders.includes(run.folder)) held.folders.push(run.folder);
            }
        }
        for (const [key, held] of holders) {
            for (const folder of held.folders) protectedFolders.set(folder, [...(protectedFolders.get(folder) ?? []), { key, name: held.name }]);
        }
    }
    const unfixedOf = (folder: string) => protectedFolders.get(folder) ?? [];
    /** Review item 26: a run with no date to judge by: every failure it has evidence of, once each. */
    const failuresOf = (run: SavedRun): UnfixedFailure[] => {
        const failures = new Map<string, string>();
        for (const execution of executionsOf(run.record!)) {
            const hasFile = (execution.artifacts ?? []).some((artifact) => run.evidence?.onDisk.has(artifact.artifactId) && isEvidence(artifact));
            if (isFailing(execution.status) && hasFile) failures.set(failureKey(suiteKey(run.record!), execution.browser, execution.title), failureName(execution.title, execution.browser));
        }
        return [...failures].map(([key, name]) => ({ key, name }));
    };

    if (options.site !== undefined) {
        const site = options.site;
        return runs.filter((run) => (run.evidence || run.linked) && run.record && originOf(run.record.baseUrl) === site).map((run): RetentionDecision => {
            const bytes = run.evidence?.bytes ?? 0;
            const own = keptOnItsOwn(run, now, { anyAge: true });
            if (own) return { runId: run.folder, bytes, action: "keep", reason: own };
            return { runId: run.folder, bytes, action: "clear", unfixed: finishedTime(run.record!, now) === null ? failuresOf(run) : unfixedOf(run.folder) };
        });
    }

    // Review item 19: with any run that couldn't be read, nothing is cleared this time.
    const blocked = runs.some((run) => run.readError);
    const toMark = (run: SavedRun) => !blocked && run.evidenceGone === true && run.record && sameId(run.record.runId, run.folder);
    return runs.filter((run) => run.evidence || run.linked || run.readError || toMark(run)).map((run): RetentionDecision => {
        if (!run.evidence && !run.linked && !run.readError) return { runId: run.folder, bytes: 0, action: "mark" };
        const bytes = run.evidence?.bytes ?? 0;
        const own = keptOnItsOwn(run, now);
        if (own) return { runId: run.folder, bytes, action: "keep", reason: own };
        if (blocked) return { runId: run.folder, bytes, action: "keep", reason: "another run couldn't be read" };
        if (protectedFolders.has(run.folder)) return { runId: run.folder, bytes, action: "keep", reason: "newest evidence of an unfixed failure" };
        return { runId: run.folder, bytes, action: "clear", unfixed: [] };
    });
}

const countKept = (decisions: RetentionDecision[], reason: KeepReason) => decisions.filter((decision) => decision.action === "keep" && decision.reason === reason).length;

/** What a clean-up would do, in counts and sizes only, with a fingerprint that names no run or site (review item 9). */
export function summarizeRetention(decisions: RetentionDecision[]) {
    const clear = decisions.filter((decision) => decision.action === "clear");
    const newest = decisions.filter((decision) => decision.action === "keep" && decision.reason === "newest evidence of an unfixed failure");
    const sum = (list: RetentionDecision[]) => list.reduce((total, decision) => total + decision.bytes, 0);
    return {
        clear: { runs: clear.length, bytes: sum(clear) },
        keptNewest: { runs: newest.length, bytes: sum(newest) },
        keptPinned: { runs: decisions.filter((decision) => decision.action === "keep" && decision.reason === "pinned").length },
        /** Review item 19: runs that couldn't be read; while there are any, nothing is cleared. */
        notRead: countKept(decisions, "couldn't be read"),
        /** Review item 25: runs kept because their evidence couldn't be read. */
        evidenceUnreadable: countKept(decisions, "evidence unreadable"),
        fingerprint: createHash("sha256").update(clear.map((decision) => decision.runId.toLowerCase()).sort().join("\n")).digest("hex"),
    };
}

// ---- The delete ----

/**
 * maxRetries: for rm. anyAge: a site cleared on purpose, read again by its own rule (Decision 5, review item 25).
 * stopBefore: asked before each run is cleared or marked; a reason stops applyDecisions there (a run started, or the
 * clean-up was turned off: the planning session's A and B).
 */
export interface ClearOptions {
    maxRetries?: number;
    anyAge?: boolean;
    stopBefore?: () => Promise<string | null>;
}

export interface ClearedRun {
    runId: string;
    /** True only when evidence/ is gone from the disk (Decision 8; review item 6). */
    cleared: boolean;
    bytesFreed: number;
    /** What is still on disk after the attempt; 0 when cleared. */
    bytesLeft: number;
    /** Why nothing was tried, when the run no longer qualified. */
    skipped?: KeepReason | "no evidence";
    /** The evidence is gone but run.json couldn't be marked archived (e.g. it is read-only or held open). */
    recordNotMarked?: true;
}

/**
 * Removes one run's evidence/, if the run still qualifies on its own when read again now (review item 8: a pin set
 * meanwhile wins). The path is built from the folder's name only, and checked to be a real folder inside RUNS_ROOT;
 * nothing a run.json says is ever a path to delete. After the delete the disk is checked: a run whose files remain
 * isn't marked cleared, so the next clean-up tries again.
 */
export function clearRunEvidence(runId: string, now: number, options: ClearOptions = {}): Promise<ClearedRun> {
    // Gate B finding 3: the read, the delete and the mark as one change to the run's record, so a pin waits for them.
    return onRunRecord(runId, () => clearOwnEvidence(runId, now, options));
}

async function clearOwnEvidence(runId: string, now: number, options: ClearOptions): Promise<ClearedRun> {
    const run = await readSavedRun(runId);
    if (!run) return { runId, cleared: false, bytesFreed: 0, bytesLeft: 0, skipped: "unreadable" };
    const own = keptOnItsOwn(run, now, { anyAge: options.anyAge });
    if (own) return { runId, cleared: false, bytesFreed: 0, bytesLeft: run.evidence?.bytes ?? 0, skipped: own };
    if (!run.evidence) return { runId, cleared: false, bytesFreed: 0, bytesLeft: 0, skipped: "no evidence" };
    // readSavedRun has just checked, by real path, that this is the run's own evidence/ folder and no link: it reports
    // evidence only then. Not looked up again, so nothing between that read and the delete can throw.
    const evidenceDir = join(RUNS_ROOT, run.folder, "evidence");

    const before = run.evidence.bytes;
    await rm(evidenceDir, { recursive: true, force: true, maxRetries: options.maxRetries ?? 10, retryDelay: 200 }).catch(() => undefined);
    // Gone only when the disk says ENOENT; a folder that can't even be looked at is still there (review items 6, 19).
    if (await lstatIfThere(evidenceDir).catch(() => true)) {
        const left = await folderBytes(evidenceDir).catch(() => before);
        // Gate B finding 4 (criterion 6): what went says it was cleared. Not marked archived: some is still there.
        if (left < before) await writeRunRecordFields(runId, { evidencePartlyCleared: true }).catch(() => false);
        return { runId, cleared: false, bytesFreed: Math.max(0, before - left), bytesLeft: left };
    }

    // Only the fields the clean-up owns change, on the record as it is now (a pin or a verdict written since stays).
    // A record that can't be written is reported, not thrown: the evidence is already gone, and the clean-up goes on.
    const marked = await writeRunRecordFields(runId, { retention: "archived", artifactFiles: {} }).catch(() => false);
    const job = runJobs.get(runId);
    if (job) {
        job.artifactFiles = new Map();
        job.evidenceCleared = true;
    }
    return { runId, cleared: true, bytesFreed: before, bytesLeft: 0, ...(marked ? {} : { recordNotMarked: true as const }) };
}

export interface CleanupResult {
    clearedRuns: number;
    clearedBytes: number;
    /** Runs the rule said to clear whose evidence is still (partly) there, and how much. */
    notCleared: { runs: number; bytes: number };
    /** Cleared runs whose run.json couldn't be marked archived. */
    recordsNotMarked: number;
    /** Review item 19: runs that couldn't be read. While there are any, nothing is cleared. */
    notRead: number;
    /** Review item 25: runs kept because their evidence couldn't be read. */
    evidenceUnreadable: number;
    /** Review item 25: runs whose evidence was gone already, now marked archived. */
    marked: number;
    /** Why it stopped before the end, if it did: what it did until then is above, and the rest is left as it was. */
    stoppedEarly?: string;
}

/** Review item 25: marks a run whose evidence is gone, once read again and still so. True when its record now says it. */
function markEvidenceGone(runId: string): Promise<boolean> {
    return onRunRecord(runId, async () => {
        const run = await readSavedRun(runId);
        if (!run?.evidenceGone || !run.record || !sameId(run.record.runId, run.folder)) return false;
        const marked = await writeRunRecordFields(run.folder, { retention: "archived", artifactFiles: {} }).catch(() => false);
        const job = runJobs.get(run.folder);
        if (marked && job) {
            job.artifactFiles = new Map();
            job.evidenceCleared = true;
        }
        return marked;
    });
}

/**
 * Carries out decisions decideRetention made: each "clear" through clearRunEvidence (read again, a pin set meanwhile
 * wins), each "mark" through markEvidenceGone. Exactly these runs; what the tester approved (review item 9), or what
 * TFP-328's option decides. Asks for no approval itself.
 */
export async function applyDecisions(decisions: RetentionDecision[], now: number, options: ClearOptions = {}): Promise<CleanupResult> {
    const summary = summarizeRetention(decisions);
    const result: CleanupResult = { clearedRuns: 0, clearedBytes: 0, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0, notRead: summary.notRead, evidenceUnreadable: summary.evidenceUnreadable, marked: 0 };
    for (const decision of decisions) {
        if (decision.action === "keep") continue;
        const stop = await options.stopBefore?.();
        if (stop) {
            result.stoppedEarly = stop;
            break;
        }
        if (decision.action === "mark") {
            if (await markEvidenceGone(decision.runId)) result.marked += 1;
            continue;
        }
        const cleared = await clearRunEvidence(decision.runId, now, options);
        if (cleared.cleared) {
            result.clearedRuns += 1;
            result.clearedBytes += cleared.bytesFreed;
            if (cleared.recordNotMarked) result.recordsNotMarked += 1;
        } else if (!cleared.skipped) {
            result.notCleared.runs += 1;
            result.notCleared.bytes += cleared.bytesLeft;
        }
    }
    return result;
}

/** Applies the rule to RUNS_ROOT at `now`, as it reads now. Asks for no approval itself. */
export async function clearOldEvidence(now: number, options: { maxRetries?: number } = {}): Promise<CleanupResult> {
    return applyDecisions(decideRetention(await readSavedRuns(), now), now, options);
}
