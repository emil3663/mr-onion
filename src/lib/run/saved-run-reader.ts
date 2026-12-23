// Phase 49 (TFP-325; split from retention.ts in TFP-326 to stay under 500 lines): reading runs/ for the retention rule.
// Read only, never following a link, and a read error is never taken for "not there" (review items 2, 5, 19 to 21).
// retention.ts judges what this reads and deletes; nothing here deletes or writes.
import { lstat, readdir, readFile, realpath } from "fs/promises";
import { join, resolve } from "path";
import { isValidRunId, RUNS_ROOT, type RunRecord } from "@/lib/run/persistence";

/**
 * Folder names and run ids compared as the folder name is the run's id everywhere: without regard to case (item 4).
 * A runId that isn't text names no run (Gate B finding 2).
 */
export const sameId = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();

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
    /**
     * TFP-326 (review item 25): there is no evidence/, yet the record isn't archived and lists files under it, none
     * still outside it: a delete whose record write failed. The next clean-up marks it.
     */
    evidenceGone?: boolean;
}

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


/** Review item 19: only a missing file or folder (ENOENT) is "not there"; any other error is thrown, never taken as absent. */
const ifThere = <T>(read: Promise<T>): Promise<T | null> =>
    read.catch((error: NodeJS.ErrnoException) => {
        if (error?.code === "ENOENT") return null;
        throw error;
    });
export const lstatIfThere = (path: string) => ifThere(lstat(path));

/** Review item 20: how many runs are read at once, so a big runs/ never runs out of open files (one each at most). */
const READ_AT_ONCE = 8;

/** Real paths compared as Windows compares them: without regard to case. */
const samePath = (a: string, b: string) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Total size of a folder's files, by lstat, never following a link (a link counts as its own small entry). */
export async function folderBytes(dir: string): Promise<number> {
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
 * Review item 25: with no evidence/, whether the record still says it has some: not archived, a file listed under
 * this run's evidence/, and none still on disk outside it (that is a failed move, item 7, never "gone"). Any read
 * error but a missing file means no.
 */
async function evidenceGone(record: RunRecord | null, folder: string): Promise<boolean> {
    if (!record || record.retention === "archived") return false;
    const evidenceDir = join(RUNS_ROOT, folder, "evidence");
    let listed = false;
    for (const file of Object.values(record.artifactFiles ?? {})) {
        if (typeof file?.filePath !== "string") continue;
        if (underEvidence(file.filePath, folder, evidenceDir)) listed = true;
        else if (await lstatIfThere(resolve(file.filePath))) return false;
    }
    return listed;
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
        if (!folders.evidenceDir) {
            const gone = !folders.evidenceLinked && (await evidenceGone(record, folder).catch(() => false));
            return { folder, record, linked: folders.evidenceLinked, evidence: null, ...(gone ? { evidenceGone: true } : {}) };
        }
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
