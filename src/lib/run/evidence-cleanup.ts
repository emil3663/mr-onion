// Phase 49 (TFP-326): when evidence is cleared, and on whose say. What goes and what stays is retention.ts's
// decideRetention alone, the one function every path here asks (the record's invariant): the daily clean-up and its
// preview by the rule, one site's clear with { site }.
//
// - The approval is a file in RUNS_ROOT (evidence-cleanup.json), so it applies to the folder it was given for, written
//   whole by writeFileAtomic. Missing, unreadable or shaped wrong, it is "waiting": nothing is removed (attack 7).
// - The clean-up runs after a run is saved, at most once a day, only when the app's route asked for it on that run
//   (cleanUpAfterSave): the shared run code never decides to clean up, so `mr-onion run` on the same folder never uses
//   the app's approval (review items 10 and 12, attack 9). A failure of its own is reported, never thrown at the run.
// - One clean-up at a time, and none while a run is going, in this process (review item 11): checked before each run
//   is cleared, so a run that starts meanwhile stops it there, and it stays due (the planning session's B).
// - The approval is written one change at a time, each on the file as it is then: a clean-up adds its result to the
//   state the file has when it ends, so "Turn off" during one stays off, and stops it before its next run (A). An
//   approval is written before anything is cleared (C). A file that can't be read, other than one that isn't there,
//   is an error, never "waiting": the clean-up removes nothing and "Turn off" says it failed (D).
// - An approval removes the set its card showed: it sends back the preview's fingerprint, and if the set has changed
//   nothing is removed (review item 9). A site's clear sends back the runs its warning counted (the record's
//   invariant); one that isn't that site's saved run refuses the whole request (attack 4).
import { join } from "path";
import { mkdir, readFile } from "fs/promises";
import { originOf } from "@/lib/ownership/confirmation";
import { runJobs } from "@/lib/run/jobs";
import { isValidRunId, RUNS_ROOT, saveUnderWay } from "@/lib/run/persistence";
import { NOT_READ, RUN_STARTED, TURNED_OFF } from "@/lib/run/cleanup-reasons";
import { applyDecisions, decideRetention, summarizeRetention, type CleanupResult } from "@/lib/run/retention";
import { readSavedRuns, type SavedRun } from "@/lib/run/saved-run-reader";
import { savedRunsForCounts } from "@/lib/run/saved-runs-remembered";
import { writeFileAtomic } from "@/lib/storage/atomic-write";

/** Waiting: never approved, or the file can't be trusted, so the card asks. On: approved. Off: turned off since. */
export type CleanupState = "waiting" | "on" | "off";

/** at: when it ended. stoppedEarly: it stopped before the end, so the next saved run carries it on (B). */
export interface LastCleanup extends CleanupResult {
    at: string;
}

export interface Approval {
    state: CleanupState;
    approvedAt: string | null;
    lastCleanup: LastCleanup | null;
}

export interface CleanupPreview {
    state: CleanupState;
    /** "Not now" was chosen since the server started (review item 17). */
    notNow: boolean;
    /** A run is going, so nothing can be cleared just now (review item 11). */
    runGoing: boolean;
    clear: { runs: number; bytes: number };
    keptNewest: { runs: number; bytes: number };
    keptPinned: { runs: number };
    notRead: number;
    evidenceUnreadable: number;
    /** Sent back with the approval. A hash of the runs to clear: it names no run or site (review item 9). */
    fingerprint: string;
    lastCleanup: LastCleanup | null;
}

export type Busy = { outcome: "busy"; reason: string };

const APPROVAL_FILE = () => join(RUNS_ROOT, "evidence-cleanup.json");
const DAY_MS = 24 * 60 * 60 * 1000;
const WAITING: Approval = { state: "waiting", approvedAt: null, lastCleanup: null };

// ---- The approval file ----

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const isCount = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0;

function isLastCleanup(value: unknown): value is LastCleanup {
    if (!isObject(value) || !isTime(value.at) || !isObject(value.notCleared)) return false;
    const counts = [value.clearedRuns, value.clearedBytes, value.notCleared.runs, value.notCleared.bytes, value.recordsNotMarked, value.notRead, value.evidenceUnreadable, value.marked];
    return counts.every(isCount) && (value.stoppedEarly === undefined || typeof value.stoppedEarly === "string");
}

/** Windows refuses an open while a rename replaces the file: tried again, as writeFileAtomic tries its rename. */
const OPEN_BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);
const OPEN_TRIES = 10;

/** The file's text, or null if it isn't there. Code review 4: a refusal that lasts is thrown. */
async function readApprovalText(): Promise<string | null> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await readFile(APPROVAL_FILE(), "utf8");
        } catch (error) {
            const code = (error as NodeJS.ErrnoException)?.code ?? "";
            if (code === "ENOENT") return null;
            if (!OPEN_BUSY.has(code) || attempt >= OPEN_TRIES) throw error;
            await new Promise((resolve) => setTimeout(resolve, 5 * attempt));
        }
    }
}

/**
 * The approval as the file says, every field present and of its type. A file that isn't there, or is shaped wrong,
 * is "waiting" (attack 7); one that can't be read is thrown, as review item 19 treats a run.json (D).
 */
export async function readApproval(): Promise<Approval> {
    const text = await readApprovalText();
    if (text === null) return WAITING;
    let file: unknown;
    try {
        file = JSON.parse(text);
    } catch {
        return WAITING;
    }
    if (!isObject(file) || file.version !== 1 || (file.state !== "on" && file.state !== "off")) return WAITING;
    if (!isTime(file.approvedAt) || (file.lastCleanup !== null && !isLastCleanup(file.lastCleanup))) return WAITING;
    return { state: file.state, approvedAt: file.approvedAt as string, lastCleanup: file.lastCleanup as LastCleanup | null };
}

/** Review finding 3: runs/ is made if it isn't there yet, so approving before the first run works. */
async function writeApproval(approval: Approval) {
    await mkdir(RUNS_ROOT, { recursive: true });
    await writeFileAtomic(APPROVAL_FILE(), JSON.stringify({ version: 1, ...approval }, null, 2));
}

/** Last cleaned long enough ago, or never; stopped early; or dated after now, by a clock put right since (finding 2). */
function isDue(approval: Approval, now: number) {
    const last = approval.lastCleanup;
    if (!last || last.stoppedEarly !== undefined) return true;
    const at = Date.parse(last.at);
    return at > now || now - at >= DAY_MS;
}

// ---- Server state: "Not now", and the one clean-up at a time ----

/** Kept on globalThis, as runJobs is, so it lasts until the server restarts and not merely until a module reloads. */
/**
 * notNow: "Not now" chosen. working: a clean-up is under way. approvalWrites: the queue changeApproval keeps. offAsked:
 * how many times "Turn off" was asked (code review 1). askedAgain: a saved run asked while one worked (code review 3).
 */
const server = globalThis as typeof globalThis & {
    __mrOnionEvidenceCleanup?: { notNow: boolean; working: boolean; approvalWrites?: Promise<unknown>; offAsked?: number; askedAgain?: boolean };
};
const state = (server.__mrOnionEvidenceCleanup ??= { notNow: false, working: false });

/**
 * Changes the approval file, one change at a time in this process, each made to the file as it is when its turn
 * comes (A). `change` answers the new approval, or null to leave the file as it is. Answers the approval it leaves.
 */
function changeApproval(change: (current: Approval) => Approval | null): Promise<Approval> {
    const done = (state.approvalWrites ?? Promise.resolve()).catch(() => undefined).then(async () => {
        const current = await readApproval();
        const next = change(current);
        if (!next) return current;
        await writeApproval(next);
        return next;
    });
    state.approvalWrites = done;
    return done;
}

/** Asked before each run one site's clear removes: a run that has started stops it (B). */
const stopForRun = async () => (runGoing() ? RUN_STARTED : null);
/** Asked before each run the clean-up removes: a run that has started, or the clean-up turned off, stops it (A, B). */
const stopForRunOrOff = async () => {
    if (runGoing()) return RUN_STARTED;
    const approval = await readApproval().catch(() => null);
    return !approval ? NOT_READ : approval.state !== "on" ? TURNED_OFF : null;
};

/** Adds a clean-up's result to the approval as the file has it now: its state is kept, so an "off" stays off (A). */
const recordResult = (result: CleanupResult, now: number) =>
    changeApproval((current) => (current.state === "waiting" ? null : { ...current, lastCleanup: { at: new Date(now).toISOString(), ...result } }));

/** TFP-331 (review item 54): a run is going until its save has ended, as its status is final before it is saved. */
const runGoing = () => saveUnderWay() || [...runJobs.values()].some((job) => job.status === "queued" || job.status === "running");

/**
 * Runs `work` as the one clean-up, or answers busy: while another clean-up works, or while a run is going. Taken
 * before anything is awaited, so two callers at once can't both start (review test 14).
 */
async function asTheOneCleanup<T>(work: () => Promise<T>, { askAgain = false } = {}): Promise<T | Busy> {
    if (state.working) {
        if (askAgain) state.askedAgain = true;
        return { outcome: "busy", reason: "Another clean-up is working; try again in a moment." };
    }
    if (runGoing()) return { outcome: "busy", reason: "A run is going; evidence is cleared only once it has finished and been saved." };
    state.working = true;
    try {
        return await work();
    } finally {
        state.working = false;
        // Code review 3: a saved run asked while this one worked; its ask comes once, so it is answered now.
        if (state.askedAgain) {
            state.askedAgain = false;
            setImmediate(() => cleanUpInBackground("a run saved during another clean-up"));
        }
    }
}

// ---- The card: preview, approve, turn off, Not now ----

/**
 * TFP-330: read is readSavedRuns, from the disk, for anything that deletes after it (the approval, the daily
 * clean-up); only the card's preview counts from the remembered reports.
 */
async function decideNow(now: number, read: () => Promise<SavedRun[]> = readSavedRuns) {
    const decisions = decideRetention(await read(), now);
    return { decisions, summary: summarizeRetention(decisions) };
}

function previewOf(approval: Approval, summary: ReturnType<typeof summarizeRetention>): CleanupPreview {
    return {
        state: approval.state,
        notNow: state.notNow,
        runGoing: runGoing(),
        clear: summary.clear,
        keptNewest: summary.keptNewest,
        keptPinned: summary.keptPinned,
        notRead: summary.notRead,
        evidenceUnreadable: summary.evidenceUnreadable,
        fingerprint: summary.fingerprint,
        lastCleanup: approval.lastCleanup,
    };
}


/** TFP-329: what the screens show without counting: the clean-up on, or "Not now" chosen. */
export type CleanupStatus = Pick<CleanupPreview, "state" | "notNow" | "runGoing" | "lastCleanup">;
/** The screens' answer: counted only where one of them shows the numbers. */
export type CleanupAnswer = (CleanupPreview & { counted: true }) | (CleanupStatus & { counted: false });
/**
 * Who asks (items 48 and 52): "waiting", the line under the search box, shown only while the first approval waits;
 * "not on", the card, which shows the numbers unless the clean-up is on. "Not now" hides both.
 */
export type CountsFor = "waiting" | "not on";

const countsShown = (approval: Approval, countsFor: CountsFor) => !state.notNow && (countsFor === "waiting" ? approval.state === "waiting" : approval.state !== "on");
const statusOf = (approval: Approval): CleanupAnswer => ({ state: approval.state, notNow: state.notNow, runGoing: runGoing(), lastCleanup: approval.lastCleanup, counted: false });
/** The one count the screens' numbers come from, of the runs given, or of the remembered reports (TFP-330). */
async function countedOf(approval: Approval, now: number, runs?: SavedRun[]): Promise<CleanupPreview & { counted: true }> {
    const { summary } = await decideNow(now, runs ? async () => runs : savedRunsForCounts);
    return { ...previewOf(approval, summary), counted: true };
}

/** The screens' answer, counting every saved run only if the one asking shows the numbers. Removes nothing. */
export async function cleanupAnswer(countsFor: CountsFor = "not on", now = Date.now()): Promise<CleanupAnswer> {
    const approval = await readApproval();
    return countsShown(approval, countsFor) ? countedOf(approval, now) : statusOf(approval);
}

/**
 * The card's numbers whatever its state, by the same count as cleanupAnswer's (the product asks only through that).
 * Its tests count while the clean-up is on, which no screen does.
 */
export async function previewCleanup(now = Date.now()): Promise<CleanupPreview> {
    return countedOf(await readApproval(), now);
}

/**
 * "Clean up now and keep it on": clears what the card showed, if it is still that set (review item 9), and turns the
 * clean-up on. A set changed since removes nothing and answers the new counts (review test 13). The approval is
 * written first: if it can't be, nothing is removed (C). Turned off or a run started meanwhile, it stops (A, B).
 */
export async function approveCleanup(
    fingerprint: string,
    now = Date.now()
): Promise<{ outcome: "cleaned"; result: CleanupResult; notRecorded?: string } | { outcome: "changed"; preview: CleanupPreview } | { outcome: "turned off" } | Busy> {
    // Code review 1: a "Turn off" asked after this approval, even before it is written, wins.
    const offAsked = state.offAsked ?? 0;
    return asTheOneCleanup(async () => {
        const [approval, { decisions, summary }] = await Promise.all([readApproval(), decideNow(now)]);
        if (summary.fingerprint !== fingerprint) return { outcome: "changed" as const, preview: previewOf(approval, summary) };
        let turnedOff = false;
        await changeApproval((current) => {
            turnedOff = (state.offAsked ?? 0) !== offAsked;
            return turnedOff ? null : { state: "on", approvedAt: new Date(now).toISOString(), lastCleanup: current.lastCleanup };
        });
        if (turnedOff) return { outcome: "turned off" as const };
        const result = await applyDecisions(decisions, now, { stopBefore: stopForRunOrOff });
        // Code review 2: cleared is cleared; a result that can't be recorded is said, not thrown as "nothing removed".
        const notRecorded = await recordResult(result, now).then(() => undefined, (error: NodeJS.ErrnoException) => error?.code ?? "unknown");
        return { outcome: "cleaned" as const, result, ...(notRecorded ? { notRecorded } : {}) };
    });
}

/** "Turn off": stays off, in the file, until approved again; a clean-up under way stops before its next run (A). */
export function turnCleanupOff(): Promise<Approval> {
    state.offAsked = (state.offAsked ?? 0) + 1;
    return changeApproval((current) => (current.state === "waiting" ? null : { ...current, state: "off" }));
}

/** "Not now": the card stays hidden until the server restarts (Decision 4; review item 17). */
export function hideUntilRestart(): void {
    state.notNow = true;
}

// ---- After a run is saved ----

/**
 * The daily clean-up (Decision 4, amended by review item 12): if approved and due (isDue), clears by the rule and
 * records it. Never throws: a failure is the answer, so the run that asked never fails for it.
 */
export async function cleanUpAfterRun(now = Date.now()): Promise<{ outcome: "off" | "not due" | "cleaned" | "failed"; result?: CleanupResult; error?: string } | Busy> {
    try {
        return await asTheOneCleanup(async () => {
            const approval = await readApproval();
            if (approval.state !== "on") return { outcome: "off" as const };
            if (!isDue(approval, now)) return { outcome: "not due" as const };
            const result = await applyDecisions((await decideNow(now)).decisions, now, { stopBefore: stopForRunOrOff });
            const recorded = await recordResult(result, now).then(() => null, (error: unknown) => error);
            // Code review 2: still due, so the next saved run tries again; what was cleared is said.
            if (recorded) return { outcome: "failed" as const, result, error: `cleared ${result.clearedRuns} run(s), but the result couldn't be recorded: ${recorded instanceof Error ? recorded.message : String(recorded)}` };
            return { outcome: "cleaned" as const, result };
        }, { askAgain: true });
    } catch (error) {
        return { outcome: "failed", error: error instanceof Error ? error.message : String(error) };
    }
}

/**
 * Asked by POST /api/run for the run it started: once that run is saved, the daily clean-up may run. The shared run
 * code only calls the hook it is given (review item 10); `mr-onion run` gives none.
 */
export function cleanUpAfterSave(runId: string): void {
    const job = runJobs.get(runId);
    if (!job) return;
    job.afterSaved = () => cleanUpInBackground(`run ${runId}`);
}

/** The daily clean-up, not waited for; a failure is logged. */
function cleanUpInBackground(after: string): void {
    void cleanUpAfterRun().then((done) => {
        if (done.outcome === "failed") console.error(`Mr Onion: the evidence clean-up after ${after} failed: ${done.error}`);
    });
}

// ---- One site, on purpose (Decision 5) ----

export interface SitePreview {
    /** Runs whose evidence would go, and its size. */
    runs: number;
    bytes: number;
    /** Sent back with the clear: only these runs are cleared, so a run saved since is left alone. */
    runIds: string[];
    keptPinned: number;
    /** The site's saved runs; their reports all stay. */
    reports: number;
    /** The failures not shown fixed whose newest evidence would go, by name (the warning). */
    unfixed: { count: number; names: string[] };
    /**
     * Review item 26: saved runs, of any site, whose run.json couldn't be read. A missing newest run can make an open
     * failure look fixed, so the warning says so; the clear is still allowed.
     */
    notRead: number;
}

/** The site's entry and its warning: what clearing it would remove. Removes nothing. Null for an address that isn't one. */
export async function previewSite(baseUrl: unknown, now = Date.now()): Promise<SitePreview | null> {
    const origin = originOf(baseUrl);
    if (!origin) return null;
    // They count, so from the remembered reports (TFP-330). clearSite reads the disk.
    return sitePreviewOf(origin, await savedRunsForCounts(), now);
}

/**
 * TFP-329: after a site's clear, its section's and the card's new numbers, from one read of the remembered reports
 * (the clear's own change ends the sharing, so the read is new). The card's are counted only unless it is on.
 */
export async function numbersAfterClear(baseUrl: unknown, now = Date.now()): Promise<{ site: SitePreview | null; cleanup: CleanupAnswer }> {
    const origin = originOf(baseUrl);
    const runs = await savedRunsForCounts();
    const approval = await readApproval();
    const cleanup = countsShown(approval, "not on") ? await countedOf(approval, now, runs) : statusOf(approval);
    return { site: origin ? sitePreviewOf(origin, runs, now) : null, cleanup };
}

function sitePreviewOf(origin: string, runs: SavedRun[], now: number): SitePreview {
    const decisions = decideRetention(runs, now, { site: origin });
    const reports = runs.filter((run) => run.record && originOf(run.record.baseUrl) === origin).length;
    const notRead = runs.filter((run) => !run.record).length;
    const clear = decisions.flatMap((decision) => (decision.action === "clear" ? [decision] : []));
    const unfixed = new Map(clear.flatMap((decision) => decision.unfixed.map((failure) => [failure.key, failure.name] as const)));
    return {
        runs: clear.length,
        bytes: clear.reduce((total, decision) => total + decision.bytes, 0),
        runIds: clear.map((decision) => decision.runId),
        keptPinned: decisions.filter((decision) => decision.action === "keep" && decision.reason === "pinned").length,
        reports,
        unfixed: { count: unfixed.size, names: [...unfixed.values()].sort() },
        notRead,
    };
}

/**
 * "Clear: yes, remove <size>": the runs the warning counted, each still this site's and cleared by the same function
 * now (a pin set since wins). Any id that isn't one of this site's saved runs refuses the whole request first, so
 * nothing is deleted (attack 4).
 */
export async function clearSite(baseUrl: unknown, runIds: unknown, now = Date.now()): Promise<{ outcome: "cleared"; result: CleanupResult; keptPinned: number } | { outcome: "refused"; reason: string } | Busy> {
    const origin = originOf(baseUrl);
    if (!origin) return { outcome: "refused", reason: "baseUrl must be a site's address." };
    if (!Array.isArray(runIds) || runIds.length === 0 || !runIds.every((id) => typeof id === "string" && isValidRunId(id))) {
        return { outcome: "refused", reason: "runIds must be the list of run ids the warning showed." };
    }
    return asTheOneCleanup(async () => {
        const runs = await readSavedRuns();
        const sitesRuns = new Map(runs.filter((run) => run.record && originOf(run.record.baseUrl) === origin).map((run) => [run.folder.toLowerCase(), run.folder]));
        const asked = (runIds as string[]).map((id) => id.toLowerCase());
        if (!asked.every((id) => sitesRuns.has(id))) return { outcome: "refused" as const, reason: "Each run must be one of this site's saved runs." };
        const wanted = new Set(asked);
        const sites = decideRetention(runs, now, { site: origin });
        const result = await applyDecisions(sites.filter((decision) => wanted.has(decision.runId.toLowerCase())), now, { anyAge: true, stopBefore: stopForRun });
        const keptPinned = sites.filter((decision) => decision.action === "keep" && decision.reason === "pinned").length;
        return { outcome: "cleared" as const, result, keptPinned };
    });
}
