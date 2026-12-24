import type { GenerationRecord } from "@/lib/report/types";
import type { ProducedBy } from "@/lib/report/produced-by-types";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "path";
import type { ContentProfile } from "@/lib/generate/mock/types";
import type { LoginConfig } from "@/lib/run/auth";
import type { RunJob, RunResultPayload } from "@/lib/run/jobs";
import { isComprehensive, type RunMode } from "@/lib/comprehensive/run-mode";
import { removeStaleRunFolders, STALE_RUN_FOLDER_MS } from "@/lib/run/run-folders";
import { setting } from "@/lib/settings";
import { writeFileAtomic } from "@/lib/storage/atomic-write";

export type RunRetention = "full" | "archived";

export interface PersistedArtifactFile {
    filePath: string;
    fileName: string;
    contentType: string;
}

export interface RunRecord {
    runId: string;
    baseUrl: string;
    description: string;
    selectedPractices: string[];
    auditMode: string;
    createdAt: string;
    finishedAt: string;
    pinned: boolean;
    retention: RunRetention;
    /**
     * Gate B code review, finding 4: a clear removed some of this run's evidence and not all (a file held open), so a
     * file that is gone was cleared, not lost. Set by the clean-up only; the next one clears the rest.
     */
    evidencePartlyCleared?: true;
    lastAccessedAt: string | null;
    result: RunResultPayload;
    artifactFiles: Record<string, PersistedArtifactFile>;
    /** TFP-257: the Mr Onion that ran this; absent on runs from before it. */
    producedBy?: ProducedBy;
    // Phase 17 Group 4 (TFP-073): the crawl/introspect snapshot this run
    // used, persisted so two runs can be diffed for newly discovered/missing
    // elements without needing the in-memory job. Null for runs that had
    // none (e.g. persisted before this field existed, or started without
    // generation).
    contentProfile: ContentProfile | null;
    // TFP-091: absent on runs persisted before this field existed, which
    // never ran an interactive test.
    enableInteractive?: boolean;
    // Phase 43 (TFP-219): the run's active gate, with its copy of the site's ownership confirmation as it was when the
    // run started (Decision 1), so a later withdrawal doesn't rewrite this run's history. Never the contact email.
    // Absent on runs from before it.
    activeGate?: import("@/lib/run/active-gate").ActiveGate;
    // TFP-092: the login config this run used, references only. Absent/null
    // for a run that did not log in. Never carries a credential value or the
    // login's storageState (Decision 5).
    login?: LoginConfig | null;
    // Phase 34 (TFP-119): how the suite was generated - gap-fill outcome and
    // gate verdicts with their evidence (Decision 8). Absent on older runs.
    generation?: GenerationRecord | null;
    // Phase 35 (TFP-132): present only on Comprehensive runs, so a Standard
    // run's record is exactly what it was.
    runMode?: RunMode;
    // Phase 47 (TFP-246, ruling 2): `mr-onion run`'s verdict on this run. Absent on the UI's runs.
    verdict?: RunVerdict;
}

export interface RunVerdict {
    exitCode: number;
    /** The run it was compared with, or null for a first run. */
    baselineRunId: string | null;
    /** Failures the baseline didn't have; null with no baseline. */
    newFailures: number | null;
    /** A baseline was asked for (`--baseline latest`) and there was none yet: this run's failures are the first known ones. */
    firstRun: boolean;
}

// TFP-198 (run-evidence-sweep backlog, Decision 3): run storage assumes one
// Mr Onion process at a time. Nothing here locks: two processes sharing a
// runs/ directory could interleave a record's read-modify-write (pin, first
// access, archive) and lose one update. Each
// record write is atomic (a temporary file, then a rename), so a write that
// is interrupted leaves the previous record, never truncated JSON.

// Overridable so tests never read or write the real runs/ directory a live
// dev server is using. Default is today's exact behavior - unset, this
// resolves identically to before the override existed.
const CONFIGURED_RUNS_ROOT = setting("RUNS_ROOT");
export const RUNS_ROOT = CONFIGURED_RUNS_ROOT
    ? resolve(CONFIGURED_RUNS_ROOT)
    : join(process.cwd(), "runs");

const RUN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Real run IDs are crypto.randomUUID() output. Every path built from a
 * runId (runDir, runJsonPath, runEvidenceDir, ...) uses path.join, which
 * resolves ".." segments - so an unvalidated runId is a path-traversal
 * surface. Call this before a runId reaches any of those.
 */
export function isValidRunId(runId: unknown): runId is string {
    return typeof runId === "string" && RUN_ID_PATTERN.test(runId);
}

export function runDir(runId: string) {
    return join(RUNS_ROOT, runId);
}

export function runJsonPath(runId: string) {
    // TFP-267: every API caller checks first; here too, so a future caller can't skip it.
    if (!isValidRunId(runId)) throw new Error(`Not a run id: ${JSON.stringify(runId)}`);
    // CodeQL's alert #1 doesn't take the UUID check as a barrier; it does this, inline, on the resolved path.
    const path = resolve(runDir(runId), "run.json");
    if (!path.startsWith(RUNS_ROOT + sep)) throw new Error(`Not a run id: ${JSON.stringify(runId)}`);
    return path;
}

export function runSuitePath(runId: string) {
    return join(runDir(runId), "suite.spec.ts");
}

export function runEvidenceDir(runId: string) {
    return join(runDir(runId), "evidence");
}

/**
 * TFP-198: written whole to a temporary file, then renamed over run.json, so a failed write never leaves a truncated
 * record. TFP-322: each write's temporary file is its own, so two at once (a pin, a first access) never share one.
 * TFP-325 (Phase 49, review item 4): written to the folder it was read from, and only when the record's own runId is
 * that folder's name, ignoring case. A run.json naming another run is never written, so it can't overwrite that run's.
 */
async function writeRunRecord(runId: string, record: RunRecord): Promise<boolean> {
    if (typeof record.runId !== "string" || record.runId.toLowerCase() !== runId.toLowerCase()) return false;
    await writeFileAtomic(runJsonPath(runId), JSON.stringify(record, null, 2));
    return true;
}

const recordQueues = globalThis as typeof globalThis & { __mrOnionRunRecordQueues?: Map<string, Promise<unknown>> };
const queues = recordQueues.__mrOnionRunRecordQueues ?? (recordQueues.__mrOnionRunRecordQueues = new Map());

/**
 * Gate B code review, finding 3: one change to a run's record at a time, in this server, each started once the last
 * has finished, so each reads what the last wrote. A pin, a verdict, a first view, and the clean-up's read, delete and
 * mark of one run go through it. Kept on globalThis, as runJobs is. Within one process only: the app and a
 * `mr-onion run` on the same data folder are not kept apart by it.
 */
/**
 * TFP-330: how many changes to saved runs have ended (a run saved, a pin, a verdict, a clear's delete and mark). A count
 * asked after one never shares a read of the saved runs begun before it (saved-runs-remembered.ts). On globalThis, as
 * a dev server can load this file more than once.
 */
export const runRecordChanges = ((globalThis as { __mrOnionRunRecordChanges?: { ended: number } }).__mrOnionRunRecordChanges ??= { ended: 0 });

export function onRunRecord<T>(runId: string, work: () => Promise<T>): Promise<T> {
    const key = runId.toLowerCase();
    const result = (queues.get(key) ?? Promise.resolve()).then(work, work).finally(() => {
        runRecordChanges.ended += 1;
    });
    const settled = result.then(() => undefined, () => undefined);
    queues.set(key, settled);
    void settled.then(() => {
        if (queues.get(key) === settled) queues.delete(key);
    });
    return result;
}

/**
 * TFP-325 (review item 8): changes only the given fields, on the record as it is on disk now. False when not written.
 * Called only inside onRunRecord (the clean-up's), which it doesn't take itself.
 */
export async function writeRunRecordFields(runId: string, fields: Partial<Pick<RunRecord, "retention" | "artifactFiles" | "evidencePartlyCleared">>): Promise<boolean> {
    const record = await loadRunRecord(runId);
    return record ? writeRunRecord(runId, { ...record, ...fields }) : false;
}

/** TFP-246 (ruling 2): the CLI's verdict, added to a saved run's record. False when the run wasn't saved. */
export function recordRunVerdict(runId: string, verdict: RunVerdict): Promise<boolean> {
    return onRunRecord(runId, async () => {
        const record = await loadRunRecord(runId);
        if (!record) return false;
        return writeRunRecord(runId, { ...record, verdict });
    });
}

/**
 * Persists a finished job to runs/<runId>/: the suite that was executed,
 * the full result/report as run.json, and evidence moved (not copied) out
 * of Playwright's shared, reusable outputDir so a later run can't overwrite
 * it. Returns the rewritten artifact map so the caller's in-memory job can
 * stay consistent with the moved files for the rest of this process's life.
 */
export function persistRunJob(job: RunJob): Promise<Record<string, PersistedArtifactFile>> {
    // Added before anything is awaited, so there is no moment between the run's final status and its save; removed
    // once the save ends either way, before the caller's afterSaved asks for a clean-up (TFP-331).
    savesNow.add(job.id);
    return persistRunJobNow(job).finally(() => {
        savesNow.delete(job.id);
        // TFP-330 (the fresh-context review): a saved run is a change too; it is written outside onRunRecord.
        runRecordChanges.ended += 1;
    });
}

const saveState = globalThis as typeof globalThis & { __mrOnionSavesUnderWay?: Set<string> };
const savesNow = (saveState.__mrOnionSavesUnderWay ??= new Set<string>());

/**
 * TFP-331 (Phase 49, review item 54): whether a run's save is under way in this process. Its status is final before
 * its run.json is written, so the evidence clean-up waits while one is, or it judges without that result. Kept on
 * globalThis, as the record queues are.
 */
export const saveUnderWay = () => savesNow.size > 0;

async function persistRunJobNow(
    job: RunJob
): Promise<Record<string, PersistedArtifactFile>> {
    if (!job.result) {
        return {};
    }

    const dir = runDir(job.id);
    await mkdir(dir, { recursive: true });

    const suiteSource = await readFile(job.testFile, "utf8").catch(() => null);
    if (suiteSource !== null) {
        await writeFile(runSuitePath(job.id), suiteSource, "utf8");
    }

    const oldArtifactRoot = resolve(job.artifactDir);
    const evidenceDir = runEvidenceDir(job.id);
    const persistedArtifacts: Record<string, PersistedArtifactFile> = {};

    if (job.artifactFiles.size > 0) {
        await mkdir(evidenceDir, { recursive: true });
    }

    // TFP-243: a file listed twice is tried once, so its links can't disagree about where it is.
    const settledPaths = new Map<string, string>();

    for (const [artifactId, artifact] of job.artifactFiles) {
        const oldPath = resolve(artifact.filePath);
        // TFP-198: the root plus a separator, so .../artifacts-run1 never claims .../artifacts-run10/file.png.
        const isUnderArtifactRoot = oldPath.startsWith(oldArtifactRoot + sep);
        const relativePath = isUnderArtifactRoot
            ? oldPath.slice(oldArtifactRoot.length).replace(/^[\\/]+/, "")
            : artifact.fileName;
        const newPath = join(evidenceDir, relativePath);

        await mkdir(dirname(newPath), { recursive: true });
        const filePath = settledPaths.get(oldPath) ?? await rename(oldPath, newPath).then(() => newPath).catch(() => oldPath);
        settledPaths.set(oldPath, filePath);

        persistedArtifacts[artifactId] = {
            filePath,
            fileName: artifact.fileName,
            contentType: artifact.contentType,
        };
    }

    const record: RunRecord = {
        runId: job.id,
        baseUrl: job.baseUrl ?? "",
        description: job.description,
        selectedPractices: job.selectedPractices,
        auditMode: job.auditMode,
        createdAt: new Date(job.createdAt).toISOString(),
        finishedAt: new Date(job.finishedAt ?? Date.now()).toISOString(),
        pinned: false,
        retention: "full",
        lastAccessedAt: null,
        result: job.result,
        artifactFiles: persistedArtifacts,
        contentProfile: job.contentProfile,
        enableInteractive: job.enableInteractive,
        ...(job.activeGate ? { activeGate: job.activeGate } : {}),
        login: job.login,
        generation: job.generation,
        ...(job.producedBy ? { producedBy: job.producedBy } : {}),
        ...(isComprehensive(job.runMode) ? { runMode: job.runMode } : {}),
    };

    await writeRunRecord(job.id, record);

    // Best-effort: the shared per-run artifact directory should now be empty
    // (everything moved into evidence/); clearing it avoids an orphaned,
    // untracked directory sitting outside runs/.
    await rm(oldArtifactRoot, { recursive: true, force: true }).catch(() => { });

    return persistedArtifacts;
}

export async function loadRunRecord(runId: string): Promise<RunRecord | null> {
    const text = await readFile(runJsonPath(runId), "utf8").catch(() => null);

    if (!text) {
        return null;
    }

    try {
        return JSON.parse(text) as RunRecord;
    } catch {
        return null;
    }
}

const pathExists = (path: string) => stat(path).then(() => true, () => false);

// relative, not a string prefix: on Windows the same path can differ in its drive letter's case. Also the artifact
// route's check (TFP-309), so .../artifacts-<id>-other is never inside .../artifacts-<id>.
export function isInside(dir: string, filePath: string) {
    const path = relative(dir, filePath);
    return path.split(sep)[0] !== ".." && !isAbsolute(path);
}

async function savedRunNeedsFolder(runId: string, dir: string) {
    // Tests point RUNS_ROOT at a scratch folder but share the real .playwright-runs, whose saved runs they can't read.
    const realRunsRoot = join(process.cwd(), "runs");
    if (RUNS_ROOT !== realRunsRoot && (await pathExists(join(realRunsRoot, runId)))) return true;
    const record = await loadRunRecord(runId);
    // A saved run whose record can't be read might point here: keep the folder.
    if (!record) return pathExists(runDir(runId));
    return Object.values(record.artifactFiles ?? {}).some((file) => typeof file?.filePath !== "string" || isInside(dir, file.filePath));
}

/**
 * TFP-242: artifacts-<id> folders a crash left behind, older than STALE_RUN_FOLDER_MS, of no active run and needed by no saved
 * run. If persistRunJob's move and its clean-up both fail, a saved run's record can still point in. A folder is only
 * ever its own run's, so each is checked against that one record, not all of runs/. Saved runs are D29's.
 */
export async function removeOrphanedArtifactFolders(root: string, activeRunIds: string[]) {
    await removeStaleRunFolders(root, async (name, ageMs) => {
        const runId = name.slice("artifacts-".length);
        if (!name.startsWith("artifacts-") || !isValidRunId(runId) || activeRunIds.includes(runId) || ageMs <= STALE_RUN_FOLDER_MS) return false;
        return !(await savedRunNeedsFolder(runId, join(root, name)));
    });
}

/** Every saved run's record, eight files open at a time (TFP-330: it opened every one at once). */
export async function listRunRecords(): Promise<RunRecord[]> {
    const names = (await readdir(RUNS_ROOT, { withFileTypes: true }).catch(() => []))
        .filter((entry) => entry.isDirectory() && isValidRunId(entry.name))
        .map((entry) => entry.name);
    const records: RunRecord[] = [];
    for (let at = 0; at < names.length; at += 8) {
        for (const record of await Promise.all(names.slice(at, at + 8).map(loadRunRecord))) if (record) records.push(record);
    }
    return records;
}

/**
 * Sets lastAccessedAt the first time a persisted run's report is read back.
 * A no-op once it's already set - this is a "has this ever been looked at"
 * signal, not a last-viewed timestamp.
 */
export function markRunAccessed(runId: string): Promise<void> {
    return onRunRecord(runId, async () => {
        const record = await loadRunRecord(runId);

        if (!record || record.lastAccessedAt !== null) {
            return;
        }

        record.lastAccessedAt = new Date().toISOString();
        await writeRunRecord(runId, record);
    });
}

export function setRunPinned(runId: string, pinned: boolean): Promise<RunRecord | null> {
    return onRunRecord(runId, async () => {
        const record = await loadRunRecord(runId);

        if (!record) {
            return null;
        }

        record.pinned = pinned;
        return (await writeRunRecord(runId, record)) ? record : null;
    });
}

/**
 * TFP-198 (Decision 2): which runs can supersede each other - the same
 * baseUrl, the same selected practices (in any order) and the same run type
 * (Standard, or Comprehensive for one area). A link audit never supersedes
 * an accessibility audit of the same site. Records written before runMode
 * existed are Standard, as they were.
 */
export function suiteIdentity(record: Pick<RunRecord, "baseUrl" | "selectedPractices" | "runMode">): string {
    const runType = record.runMode?.kind === "comprehensive" ? `comprehensive:${record.runMode.area}` : "standard";
    return JSON.stringify([record.baseUrl || "", [...(record.selectedPractices ?? [])].sort(), runType]);
}
