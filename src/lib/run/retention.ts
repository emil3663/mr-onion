// Phase 49 (TFP-325): which saved runs keep their evidence (videos, traces, screenshots), and the delete that removes
// it. Only a run's own evidence/ folder is ever removed; run.json and suite.spec.ts always stay (Decision 1).
//
// Three parts, so the rule can be checked without touching a disk:
//   readSavedRuns   reads runs/ and deletes nothing;
//   decideRetention the rule itself (Decisions 2 and 3, the review's items 1 to 3), a pure function of those reads
//                   and the time;
//   clearRunEvidence reads each run to clear again, re-checks it, removes its evidence/ and says what it did.
// Nothing here decides *when* to clean up or asks for an approval: that is TFP-326's, for the app, and TFP-328's,
// for the command (review item 10).

import { createHash } from "crypto";
import { lstat, readdir, readFile, realpath, rm } from "fs/promises";
import { join, resolve } from "path";
import { inferArtifactType } from "@/lib/report/artifacts";
import { runJobs } from "@/lib/run/jobs";
import {
    isValidRunId,
    RUNS_ROOT,
    suiteIdentity,
    writeRunRecordFields,
    type RunRecord,
} from "@/lib/run/persistence";

/** Decision 2: evidence is kept for 30 days from the run's finishedAt. Fixed in this phase (D88 would make it a setting). */
export const EVIDENCE_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** What the disk says about one folder in runs/, read without following any link. */
export interface SavedRun {
    /** The folder's name: the run's id everywhere (review item 4), never the runId inside run.json. */
    folder: string;
    /** null when run.json is missing, not JSON or shaped wrong (review item 21), or couldn't be read (see readError). */
    record: RunRecord | null;
    /**
     * Review item 19: the folder or its run.json couldn't be read for a reason other than being missing or corrupt
     * (the error's code). A suite can't be judged with a run missing, so no clean-up removes anything while one is.
     */
    readError?: string;
    /** The run folder or its evidence/ is a symbolic link or junction (review item 5). */
    linked: boolean;
    /** null when there is no evidence/ folder (or it is a link). */
    evidence: {
        bytes: number;
        /** The artifact ids of the record whose file is inside this run's evidence/ on disk (review item 2). */
        onDisk: Set<string>;
        /** A file the record lists is on disk outside evidence/, e.g. left by a failed move (review item 7). */
        outside: boolean;
        /** Review item 19: evidence/ couldn't be read for a reason other than a file being missing. */
        unreadable: boolean;
    } | null;
}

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

export type RetentionDecision =
    | { runId: string; bytes: number; action: "clear" }
    | { runId: string; bytes: number; action: "keep"; reason: KeepReason };

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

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

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isListOf = (value: unknown, item: (entry: unknown) => boolean) => value === undefined || value === null || (Array.isArray(value) && value.every(item));

/**
 * Review item 21: a record the rule can read without failing. Anything else is kept like a corrupt one (attack 6),
 * and the rest are judged. Checks only what the rule reads; a field it doesn't read may be any shape.
 */
function wellShaped(record: unknown): record is RunRecord {
    if (!isObject(record) || !isListOf(record.selectedPractices, (practice) => typeof practice === "string")) return false;
    if (record.artifactFiles !== undefined && record.artifactFiles !== null && !isObject(record.artifactFiles)) return false;
    const report = isObject(record.result) ? record.result.report : undefined;
    const execution = isObject(report) ? report.execution : undefined;
    return isListOf(execution, (entry) => isObject(entry) && isListOf(entry.artifacts, isObject));
}

/**
 * The reason a run is kept whatever the others say, or null. Shared by the rule and by the check made again just
 * before a delete (review item 8), so the two can't disagree.
 */
function keptOnItsOwn(run: SavedRun, now: number): KeepReason | null {
    if (run.readError) return "couldn't be read";
    if (run.linked) return "linked";
    if (!run.record) return "unreadable";
    if (typeof run.record.runId !== "string" || !sameId(run.record.runId, run.folder)) return "not its folder";
    if (finishedTime(run.record, now) === null) return "finished at unreadable or in the future";
    if (run.evidence?.unreadable) return "evidence unreadable";
    if (run.evidence?.outside) return "evidence outside its folder";
    if (run.record.pinned === true) return "pinned";
    if (now - (finishedTime(run.record, now) ?? now) <= EVIDENCE_KEPT_MS) return "under 30 days";
    return null;
}

/**
 * Decisions 2 and 3: after 30 days a run keeps its evidence only if it holds the newest evidence of a failure not shown
 * fixed, or is pinned. Deletes nothing. Returns one decision for each run that has evidence; a run without any isn't
 * listed.
 */
export function decideRetention(runs: SavedRun[], now: number): RetentionDecision[] {
    // Runs that can take part in judging others: readable, in their own folder, with a usable finishedAt.
    const judged = runs.filter((run) => run.record && typeof run.record.runId === "string" && sameId(run.record.runId, run.folder) && finishedTime(run.record, now) !== null);
    const bySuite = new Map<string, SavedRun[]>();
    for (const run of judged) {
        const key = suiteKey(run.record!);
        const group = bySuite.get(key);
        if (group) group.push(run);
        else bySuite.set(key, [run]);
    }

    const protectedFolders = new Set<string>();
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
        const isFixed = (key: string) => passedIn.every((passed) => passed.get(key) === true);

        // For each failure not shown fixed, the newest run whose failing test has a file of its own on disk.
        const holders = new Map<string, { time: number; folders: string[] }>();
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
                if (!held || time > held.time) holders.set(key, { time, folders: [run.folder] });
                else if (time === held.time && !held.folders.includes(run.folder)) held.folders.push(run.folder);
            }
        }
        for (const held of holders.values()) for (const folder of held.folders) protectedFolders.add(folder);
    }

    // Review item 19: with any run that couldn't be read, nothing is cleared this time.
    const blocked = runs.some((run) => run.readError);
    return runs.filter((run) => run.evidence || run.linked || run.readError).map((run): RetentionDecision => {
        const bytes = run.evidence?.bytes ?? 0;
        const own = keptOnItsOwn(run, now);
        if (own) return { runId: run.folder, bytes, action: "keep", reason: own };
        if (blocked) return { runId: run.folder, bytes, action: "keep", reason: "another run couldn't be read" };
        if (protectedFolders.has(run.folder)) return { runId: run.folder, bytes, action: "keep", reason: "newest evidence of an unfixed failure" };
        return { runId: run.folder, bytes, action: "clear" };
    });
}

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
        notRead: decisions.filter((decision) => decision.action === "keep" && decision.reason === "couldn't be read").length,
        fingerprint: createHash("sha256").update(clear.map((decision) => decision.runId.toLowerCase()).sort().join("\n")).digest("hex"),
    };
}

// ---- Reading the disk ----

/** Review item 19: only a missing file or folder (ENOENT) is "not there"; any other error is thrown, never taken as absent. */
const ifThere = <T>(read: Promise<T>): Promise<T | null> =>
    read.catch((error: NodeJS.ErrnoException) => {
        if (error?.code === "ENOENT") return null;
        throw error;
    });
const lstatIfThere = (path: string) => ifThere(lstat(path));

/** Review item 20: how many runs are read at once, so a big runs/ never runs out of open files (one each at most). */
const READ_AT_ONCE = 8;

/** Real paths compared as Windows compares them: without regard to case. */
const samePath = (a: string, b: string) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Total size of a folder's files, by lstat, never following a link (a link counts as its own small entry). */
async function folderBytes(dir: string): Promise<number> {
    const entries = (await ifThere(readdir(dir, { withFileTypes: true }))) ?? [];
    let total = 0;
    for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) total += await folderBytes(path);
        else total += (await lstatIfThere(path))?.size ?? 0;
    }
    return total;
}

/**
 * Where a file the record lists is under this run's evidence/ now: the part of its path after `<folder>/evidence/`,
 * re-rooted here, so a data folder restored somewhere else still finds its files. null when it isn't under one.
 */
function underEvidence(filePath: string, folder: string, evidenceDir: string): string | null {
    const parts = filePath.split(/[\\/]+/);
    for (let at = parts.length - 2; at >= 0; at--) {
        if (sameId(parts[at], folder) && parts[at + 1] === "evidence") {
            const rest = parts.slice(at + 2);
            return rest.length > 0 && !rest.some((part) => part === ".." || part === ".") ? join(evidenceDir, ...rest) : null;
        }
    }
    return null;
}

/**
 * The run folder and its evidence/, if each is a real folder where its name says (no link or junction on the way).
 * null when the run folder isn't; evidenceLinked when only evidence/ isn't, so the run's own run.json can still be read.
 */
async function realFolders(folder: string): Promise<{ runDir: string; evidenceDir: string | null; evidenceLinked: boolean } | null> {
    const runDir = join(RUNS_ROOT, folder);
    const realRoot = await ifThere(realpath(RUNS_ROOT));
    const stats = await lstatIfThere(runDir);
    if (!realRoot || !stats || stats.isSymbolicLink() || !stats.isDirectory()) return null;
    if (!samePath((await ifThere(realpath(runDir))) ?? "", join(realRoot, folder))) return null;
    const evidenceDir = join(runDir, "evidence");
    const evidenceStats = await lstatIfThere(evidenceDir);
    if (!evidenceStats) return { runDir, evidenceDir: null, evidenceLinked: false };
    const linked = { runDir, evidenceDir: null, evidenceLinked: true };
    if (evidenceStats.isSymbolicLink() || !evidenceStats.isDirectory()) return linked;
    if (!samePath((await ifThere(realpath(evidenceDir))) ?? "", join(realRoot, folder, "evidence"))) return linked;
    return { runDir, evidenceDir, evidenceLinked: false };
}

/** null when run.json is missing, not JSON or shaped wrong; any other read error is thrown (review items 19, 21). */
async function readRecord(folder: string): Promise<RunRecord | null> {
    const text = await ifThere(readFile(join(RUNS_ROOT, folder, "run.json"), "utf8"));
    if (!text) return null;
    try {
        const record: unknown = JSON.parse(text);
        return wellShaped(record) ? record : null;
    } catch {
        return null;
    }
}

/** What evidence/ holds for the record. Throws on any read error but a missing file (review item 19). */
async function readEvidence(record: RunRecord | null, folder: string, evidenceDir: string): Promise<NonNullable<SavedRun["evidence"]>> {
    const onDisk = new Set<string>();
    let outside = false;
    for (const [artifactId, file] of Object.entries(record?.artifactFiles ?? {})) {
        if (typeof file?.filePath !== "string") continue;
        const path = underEvidence(file.filePath, folder, evidenceDir);
        if (path) {
            if ((await lstatIfThere(path))?.isFile()) onDisk.add(artifactId);
        } else if (await lstatIfThere(resolve(file.filePath))) {
            outside = true;
        }
    }
    return { bytes: await folderBytes(evidenceDir), onDisk, outside, unreadable: false };
}

/**
 * One folder of runs/, read only. null when the name isn't a run id or nothing is there. A folder or run.json that
 * can't be read comes back with readError, and evidence that can't be read as unreadable (review item 19).
 */
export async function readSavedRun(folder: string): Promise<SavedRun | null> {
    if (!isValidRunId(folder)) return null;
    try {
        const folders = await realFolders(folder);
        if (!folders) {
            // A link on the way: noted so it's kept and counted as kept, never read through.
            return (await lstatIfThere(join(RUNS_ROOT, folder))) ? { folder, record: null, linked: true, evidence: null } : null;
        }
        const record = await readRecord(folder);
        // A linked evidence/ is never read or cleared, but the run's results still count in judging its suite.
        if (!folders.evidenceDir) return { folder, record, linked: folders.evidenceLinked, evidence: null };
        const evidence = await readEvidence(record, folder, folders.evidenceDir).catch(() => ({ bytes: 0, onDisk: new Set<string>(), outside: false, unreadable: true }));
        return { folder, record, linked: false, evidence };
    } catch (error) {
        return { folder, record: null, linked: false, evidence: null, readError: (error as NodeJS.ErrnoException)?.code ?? "unknown" };
    }
}

/** Every folder of runs/ named as a run id, read only, READ_AT_ONCE at a time (review item 20). */
export async function readSavedRuns(): Promise<SavedRun[]> {
    const names = ((await ifThere(readdir(RUNS_ROOT, { withFileTypes: true }))) ?? [])
        .filter((entry) => isValidRunId(entry.name) && (entry.isDirectory() || entry.isSymbolicLink()))
        .map((entry) => entry.name);
    const runs: SavedRun[] = [];
    for (let at = 0; at < names.length; at += READ_AT_ONCE) {
        for (const run of await Promise.all(names.slice(at, at + READ_AT_ONCE).map(readSavedRun))) if (run) runs.push(run);
    }
    return runs;
}

// ---- The delete ----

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
export async function clearRunEvidence(runId: string, now: number, options: { maxRetries?: number } = {}): Promise<ClearedRun> {
    const run = await readSavedRun(runId);
    if (!run) return { runId, cleared: false, bytesFreed: 0, bytesLeft: 0, skipped: "unreadable" };
    const own = keptOnItsOwn(run, now);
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
}

/**
 * Applies the rule to RUNS_ROOT at `now`: what TFP-326's approval and TFP-328's option call, and what they report.
 * Asks for no approval itself.
 */
export async function clearOldEvidence(now: number, options: { maxRetries?: number } = {}): Promise<CleanupResult> {
    const decisions = decideRetention(await readSavedRuns(), now);
    const notRead = decisions.filter((decision) => decision.action === "keep" && decision.reason === "couldn't be read").length;
    const result: CleanupResult = { clearedRuns: 0, clearedBytes: 0, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0, notRead };
    for (const decision of decisions) {
        if (decision.action !== "clear") continue;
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
