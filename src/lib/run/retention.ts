// Phase 49 (TFP-325): which saved runs keep their evidence (videos, traces, screenshots), and the delete that removes
// it. Only a run's own evidence/ folder is ever removed; run.json and suite.spec.ts always stay (Decision 1).
//
// Three parts, so the rule can be checked without touching a disk:
//   readSavedRuns   reads runs/ and deletes nothing;
//   decideRetention the rule itself (Decisions 2 and 3, the review's items 1 to 3), a pure function of those reads
//                   and the time;
//   clearEvidence   reads each run to clear again, re-checks it, removes its evidence/ and says what it did.
// Nothing here decides *when* to clean up or asks for an approval: that is TFP-326's, for the app, and TFP-328's,
// for the command (review item 10).

import { createHash } from "crypto";
import { lstat, readdir, readFile, realpath, rm } from "fs/promises";
import { join, resolve } from "path";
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
    /** null when run.json is missing, unreadable or not JSON. */
    record: RunRecord | null;
    /** The run folder or its evidence/ is a symbolic link or junction (review item 5). */
    linked: boolean;
    /** null when there is no evidence/ folder (or it is a link). */
    evidence: {
        bytes: number;
        /** The artifact ids of the record whose file is inside this run's evidence/ on disk (review item 2). */
        onDisk: Set<string>;
        /** A file the record lists is on disk outside evidence/, e.g. left by a failed move (review item 7). */
        outside: boolean;
    } | null;
}

export type KeepReason =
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

/**
 * The reason a run is kept whatever the others say, or null. Shared by the rule and by the check made again just
 * before a delete (review item 8), so the two can't disagree.
 */
function keptOnItsOwn(run: SavedRun, now: number): KeepReason | null {
    if (run.linked) return "linked";
    if (!run.record) return "unreadable";
    if (typeof run.record.runId !== "string" || !sameId(run.record.runId, run.folder)) return "not its folder";
    if (finishedTime(run.record, now) === null) return "finished at unreadable or in the future";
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
        const newest = group.reduce((a, b) => (finishedTime(b.record!, now)! > finishedTime(a.record!, now)! ? b : a));
        // Shown fixed: every record of that browser and title passed in the newest run. A title that both passed and
        // failed there, or was absent, skipped, Not run, Blocked or Flaky, is not fixed.
        const outcomes = new Map<string, boolean>();
        for (const execution of executionsOf(newest.record!)) {
            const key = failureKey(suite, execution.browser, execution.title);
            outcomes.set(key, (outcomes.get(key) ?? true) && execution.status === "Passed");
        }

        // For each failure not shown fixed, the newest run whose failing test has a file of its own on disk.
        const holders = new Map<string, { time: number; folders: string[] }>();
        for (const run of group) {
            if (!run.evidence || run.linked) continue;
            const time = finishedTime(run.record!, now)!;
            for (const execution of executionsOf(run.record!)) {
                if (!isFailing(execution.status)) continue;
                const key = failureKey(suite, execution.browser, execution.title);
                if (outcomes.get(key) === true) continue;
                const hasFile = (execution.artifacts ?? []).some((artifact) => run.evidence!.onDisk.has(artifact.artifactId));
                if (!hasFile) continue;
                const held = holders.get(key);
                if (!held || time > held.time) holders.set(key, { time, folders: [run.folder] });
                else if (time === held.time && !held.folders.includes(run.folder)) held.folders.push(run.folder);
            }
        }
        for (const held of holders.values()) for (const folder of held.folders) protectedFolders.add(folder);
    }

    return runs.filter((run) => run.evidence || run.linked).map((run): RetentionDecision => {
        const bytes = run.evidence?.bytes ?? 0;
        const own = keptOnItsOwn(run, now);
        if (own) return { runId: run.folder, bytes, action: "keep", reason: own };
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
        fingerprint: createHash("sha256").update(clear.map((decision) => decision.runId.toLowerCase()).sort().join("\n")).digest("hex"),
    };
}

// ---- Reading the disk ----

const lstatOrNull = (path: string) => lstat(path).catch(() => null);

/** Real paths compared as Windows compares them: without regard to case. */
const samePath = (a: string, b: string) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Total size of a folder's files, by lstat, never following a link (a link counts as its own small entry). */
async function folderBytes(dir: string): Promise<number> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    let total = 0;
    for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) total += await folderBytes(path);
        else total += (await lstatOrNull(path))?.size ?? 0;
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
    const realRoot = await realpath(RUNS_ROOT).catch(() => null);
    const stats = await lstatOrNull(runDir);
    if (!realRoot || !stats || stats.isSymbolicLink() || !stats.isDirectory()) return null;
    if (!samePath(await realpath(runDir).catch(() => ""), join(realRoot, folder))) return null;
    const evidenceDir = join(runDir, "evidence");
    const evidenceStats = await lstatOrNull(evidenceDir);
    if (!evidenceStats) return { runDir, evidenceDir: null, evidenceLinked: false };
    const linked = { runDir, evidenceDir: null, evidenceLinked: true };
    if (evidenceStats.isSymbolicLink() || !evidenceStats.isDirectory()) return linked;
    if (!samePath(await realpath(evidenceDir).catch(() => ""), join(realRoot, folder, "evidence"))) return linked;
    return { runDir, evidenceDir, evidenceLinked: false };
}

async function readRecord(folder: string): Promise<RunRecord | null> {
    const text = await readFile(join(RUNS_ROOT, folder, "run.json"), "utf8").catch(() => null);
    if (!text) return null;
    try {
        const record = JSON.parse(text) as RunRecord;
        return record && typeof record === "object" ? record : null;
    } catch {
        return null;
    }
}

/** One folder of runs/, read only. null when the name isn't a run id. */
export async function readSavedRun(folder: string): Promise<SavedRun | null> {
    if (!isValidRunId(folder)) return null;
    const folders = await realFolders(folder);
    if (!folders) {
        // A link on the way: noted so it's kept and counted as kept, never read through.
        return (await lstatOrNull(join(RUNS_ROOT, folder))) ? { folder, record: null, linked: true, evidence: null } : null;
    }
    const record = await readRecord(folder);
    // A linked evidence/ is never read or cleared, but the run's results still count in judging its suite.
    if (!folders.evidenceDir) return { folder, record, linked: folders.evidenceLinked, evidence: null };
    const onDisk = new Set<string>();
    let outside = false;
    for (const [artifactId, file] of Object.entries(record?.artifactFiles ?? {})) {
        if (typeof file?.filePath !== "string") continue;
        const path = underEvidence(file.filePath, folder, folders.evidenceDir);
        if (path) {
            if ((await lstatOrNull(path))?.isFile()) onDisk.add(artifactId);
        } else if (await lstatOrNull(resolve(file.filePath))) {
            outside = true;
        }
    }
    return { folder, record, linked: false, evidence: { bytes: await folderBytes(folders.evidenceDir), onDisk, outside } };
}

/** Every folder of runs/ named as a run id, read only. */
export async function readSavedRuns(): Promise<SavedRun[]> {
    const entries = await readdir(RUNS_ROOT, { withFileTypes: true }).catch(() => []);
    const runs = await Promise.all(
        entries.filter((entry) => isValidRunId(entry.name) && (entry.isDirectory() || entry.isSymbolicLink())).map((entry) => readSavedRun(entry.name))
    );
    return runs.filter((run): run is SavedRun => run !== null);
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
    const folders = await realFolders(runId);
    if (!run.evidence || !folders?.evidenceDir) return { runId, cleared: false, bytesFreed: 0, bytesLeft: 0, skipped: "no evidence" };

    const before = run.evidence.bytes;
    await rm(folders.evidenceDir, { recursive: true, force: true, maxRetries: options.maxRetries ?? 10, retryDelay: 200 }).catch(() => undefined);
    if (await lstatOrNull(folders.evidenceDir)) {
        const left = await folderBytes(folders.evidenceDir);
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
}

/**
 * Applies the rule to RUNS_ROOT at `now`: what TFP-326's approval and TFP-328's option call, and what they report.
 * Asks for no approval itself.
 */
export async function clearOldEvidence(now: number, options: { maxRetries?: number } = {}): Promise<CleanupResult> {
    const decisions = decideRetention(await readSavedRuns(), now);
    const result: CleanupResult = { clearedRuns: 0, clearedBytes: 0, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0 };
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
