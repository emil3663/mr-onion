// TFP-330 (Phase 49, review items 50 to 53 and 56): the saved runs for counts, with each report remembered while it
// is unchanged on the disk. Only counts read this: the card's preview, one site's entry and warning, and the site
// lookup's saved suites. Nothing that deletes may: they read the disk (readSavedRuns, readSavedRun), and a test
// shows it (saved-runs-remembered.test.ts).
//
// What is remembered: only the fields of run.json the rule and the lookups read, as the report has them, never a value
// worked out from them. The key is the file's size, modified time, change time and file id (bigint, so nothing is
// rounded), taken before and after the read: a report that changed while it was read isn't remembered. A read error
// is never remembered, and still blocks a clean-up (item 19). Nor is a report changed under REMEMBER_AFTER_MS ago: on
// Windows a change time moves in clock ticks (7.6 ms measured), so a second change within the same tick, given back
// its size and modified time, kept the whole key in 30 of 40 tries. Once a second has passed, any later change gets a
// later change time (as git treats a "racily clean" index entry). The folder checks and the evidence are read from the
// disk on every count; only the report's read is saved, the most of a count's time (2.7 s of 3.3 s, measured).
import { statSync } from "fs";
import { join } from "path";
import { RUNS_ROOT, runRecordChanges, type RunRecord } from "@/lib/run/persistence";
import { ifThere, readRecordFromDisk, readSavedRunsWith, savedRunFolders, type SavedRun } from "@/lib/run/saved-run-reader";

interface Remembered {
    key: string;
    record: RunRecord | null;
}

/** On globalThis, as a dev server can load this file more than once. */
/** going: the read under way for counts, and how many record changes had ended when it began. */
type Going = { promise: Promise<SavedRun[]>; changesEnded: number };
const memory = ((globalThis as { __mrOnionRememberedRuns?: { byFolder: Map<string, Remembered>; going: Going | null } })
    .__mrOnionRememberedRuns ??= { byFolder: new Map(), going: null });

/** How long ago a report must have changed before it is remembered. */
export const REMEMBER_AFTER_MS = 1000;

/** The report's key, and whether it changed long enough ago to be remembered; null when there is no report. */
const keyOf = (folder: string): { key: string; settled: boolean } | null => {
    const stats = ifThere(() => statSync(join(RUNS_ROOT, folder, "run.json"), { bigint: true }));
    if (!stats) return null;
    const settled = BigInt(Date.now() - REMEMBER_AFTER_MS) * BigInt(1_000_000) > stats.ctimeNs;
    return { key: `${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}:${stats.ino}`, settled };
};

const pick = <T extends object>(value: T | null | undefined, keys: (keyof T)[]) =>
    value && typeof value === "object" ? Object.fromEntries(keys.filter((key) => key in value).map((key) => [key, value[key]])) : value;

/** The fields the rule (retention.ts) and the lookups (savedSuitesOf, previewSite) read, as the report has them. */
export function rememberedFields(record: RunRecord): RunRecord {
    const report = record.result?.report;
    const artifactFiles = record.artifactFiles && typeof record.artifactFiles === "object"
        ? Object.fromEntries(Object.entries(record.artifactFiles).map(([id, file]) => [id, pick(file, ["filePath"])]))
        : record.artifactFiles;
    const kept = {
        ...pick(record, ["runId", "finishedAt", "baseUrl", "selectedPractices", "runMode", "auditMode", "enableInteractive", "pinned", "retention"]),
        ...("login" in record ? { login: pick(record.login, ["loginUrl", "usernameEnv"]) } : {}),
        ...("artifactFiles" in record ? { artifactFiles } : {}),
        ...("generation" in record ? { generation: record.generation && typeof record.generation === "object" ? { siteSuite: record.generation.siteSuite && { store: record.generation.siteSuite.store } } : record.generation } : {}),
        ...("result" in record ? {
            result: record.result && typeof record.result === "object" ? {
                report: report && typeof report === "object" ? {
                    execution: Array.isArray(report.execution)
                        ? report.execution.map((entry) => ({
                            ...pick(entry, ["status", "browser", "title"]),
                            ...("artifacts" in entry ? { artifacts: Array.isArray(entry.artifacts) ? entry.artifacts.map((artifact) => pick(artifact, ["artifactId", "artifactType", "fileName"])) : entry.artifacts } : {}),
                        }))
                        : report.execution,
                } : report,
            } : record.result,
        } : {}),
    };
    return kept as unknown as RunRecord;
}

/** One run's record for a count: remembered while its run.json is unchanged, otherwise read again. */
function rememberedRecord(folder: string): RunRecord | null {
    const id = folder.toLowerCase();
    const before = keyOf(folder);
    const known = memory.byFolder.get(id);
    if (before && known?.key === before.key) return known.record;
    memory.byFolder.delete(id);
    // A read error is thrown from here, so it is never remembered (item 19).
    const full = readRecordFromDisk(folder);
    const record = full && rememberedFields(full);
    if (before?.settled && keyOf(folder)?.key === before.key) memory.byFolder.set(id, { key: before.key, record });
    return record;
}

async function readForCounts(): Promise<SavedRun[]> {
    const folders = savedRunFolders();
    // A run removed from the disk is forgotten, so what is remembered never outgrows what is saved.
    const listed = new Set(folders.map((folder) => folder.toLowerCase()));
    for (const id of memory.byFolder.keys()) if (!listed.has(id)) memory.byFolder.delete(id);
    return readSavedRunsWith(rememberedRecord, folders);
}

/** How a count reads the saved runs. Its tests stand in for it, to hold a read open while a run's record changes. */
export const countReads = { read: readForCounts };

/**
 * The saved runs for a count, never for a delete. Counts asked while one is being read share that read (TFP-330 step
 * 2): the card's preview asked twice at once in development (Strict Mode) reads once. A change to a run's record that
 * has ended since that read began (a clear, a clean-up, a pin) ends the sharing: a count asked after it reads again,
 * so it never counts evidence that has just gone. Those who asked earlier keep the read they were given, and that read
 * ending leaves a newer one in place.
 */
export function savedRunsForCounts(): Promise<SavedRun[]> {
    const changesEnded = runRecordChanges.ended;
    if (memory.going?.changesEnded === changesEnded) return memory.going.promise;
    const promise: Promise<SavedRun[]> = countReads.read().finally(() => {
        if (memory.going?.promise === promise) memory.going = null;
    });
    memory.going = { promise, changesEnded };
    return promise;
}
