// Phase 49 (TFP-326): when evidence is cleared, and on whose say. What goes and what stays is retention.ts's
// decideRetention alone, the one function every path here asks (the record's invariant): the daily clean-up and its
// preview by the rule, one site's clear with { site }.
//
// - The approval is a file in RUNS_ROOT (evidence-cleanup.json), so it applies to the folder it was given for, written
//   whole by writeFileAtomic. Missing, unreadable or shaped wrong, it is "waiting": nothing is removed (attack 7).
// - The clean-up runs after a run is saved, at most once a day, only when the app's route asked for it on that run
//   (cleanUpAfterSave): the shared run code never decides to clean up, so `mr-onion run` on the same folder never uses
//   the app's approval (review items 10 and 12, attack 9). A failure of its own is reported, never thrown at the run.
// - One clean-up at a time, and none while a run is going, in this process (review item 11).
// - An approval removes the set its card showed: it sends back the preview's fingerprint, and if the set has changed
//   nothing is removed (review item 9). A site's clear sends back the runs its warning counted (the record's
//   invariant); one that isn't that site's saved run refuses the whole request (attack 4).
import { join } from "path";
import { readFile } from "fs/promises";
import { originOf } from "@/lib/ownership/confirmation";
import { runJobs } from "@/lib/run/jobs";
import { isValidRunId, RUNS_ROOT } from "@/lib/run/persistence";
import { applyDecisions, decideRetention, summarizeRetention, type CleanupResult } from "@/lib/run/retention";
import { readSavedRuns } from "@/lib/run/saved-run-reader";
import { writeFileAtomic } from "@/lib/storage/atomic-write";

/** Waiting: never approved, or the file can't be trusted, so the card asks. On: approved. Off: turned off since. */
export type CleanupState = "waiting" | "on" | "off";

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
    return counts.every(isCount);
}

/** The approval as the file says, every field present and of its type; anything else is "waiting" (attack 7). */
export async function readApproval(): Promise<Approval> {
    const text = await readFile(APPROVAL_FILE(), "utf8").catch(() => null);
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

async function writeApproval(approval: Approval) {
    await writeFileAtomic(APPROVAL_FILE(), JSON.stringify({ version: 1, ...approval }, null, 2));
}

// ---- Server state: "Not now", and the one clean-up at a time ----

/** Kept on globalThis, as runJobs is, so it lasts until the server restarts and not merely until a module reloads. */
const server = globalThis as typeof globalThis & { __mrOnionEvidenceCleanup?: { notNow: boolean; working: boolean } };
const state = (server.__mrOnionEvidenceCleanup ??= { notNow: false, working: false });

const runGoing = () => [...runJobs.values()].some((job) => job.status === "queued" || job.status === "running");

/**
 * Runs `work` as the one clean-up, or answers busy: while another clean-up works, or while a run is going. Taken
 * before anything is awaited, so two callers at once can't both start (review test 14).
 */
async function asTheOneCleanup<T>(work: () => Promise<T>): Promise<T | Busy> {
    if (state.working) return { outcome: "busy", reason: "Another clean-up is working; try again in a moment." };
    if (runGoing()) return { outcome: "busy", reason: "A run is going; evidence is cleared only once it has finished." };
    state.working = true;
    try {
        return await work();
    } finally {
        state.working = false;
    }
}

// ---- The card: preview, approve, turn off, Not now ----

async function decideNow(now: number) {
    const decisions = decideRetention(await readSavedRuns(), now);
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

/** What the card shows: counts and sizes only (Decision 6), read now. Removes nothing. */
export async function previewCleanup(now = Date.now()): Promise<CleanupPreview> {
    const [approval, { summary }] = await Promise.all([readApproval(), decideNow(now)]);
    return previewOf(approval, summary);
}

/**
 * "Clean up now and keep it on": clears what the card showed, if it is still that set (review item 9), and turns the
 * clean-up on. A set changed since removes nothing and answers the new counts (review test 13).
 */
export async function approveCleanup(fingerprint: string, now = Date.now()): Promise<{ outcome: "cleaned"; result: CleanupResult } | { outcome: "changed"; preview: CleanupPreview } | Busy> {
    return asTheOneCleanup(async () => {
        const [approval, { decisions, summary }] = await Promise.all([readApproval(), decideNow(now)]);
        if (summary.fingerprint !== fingerprint) return { outcome: "changed" as const, preview: previewOf(approval, summary) };
        const result = await applyDecisions(decisions, now);
        await writeApproval({ state: "on", approvedAt: new Date(now).toISOString(), lastCleanup: { at: new Date(now).toISOString(), ...result } });
        return { outcome: "cleaned" as const, result };
    });
}

/** "Turn off": stays off, in the file, until approved again. */
export async function turnCleanupOff(): Promise<Approval> {
    const approval = await readApproval();
    const off: Approval = { ...approval, state: approval.state === "waiting" ? "waiting" : "off" };
    if (approval.state !== "waiting") await writeApproval(off);
    return off;
}

/** "Not now": the card stays hidden until the server restarts (Decision 4; review item 17). */
export function hideUntilRestart(): void {
    state.notNow = true;
}

// ---- After a run is saved ----

/**
 * The daily clean-up (Decision 4, amended by review item 12): if approved and none has run for a day, clears by the
 * rule and records it. Never throws: a failure is the answer, so the run that asked never fails for it.
 */
export async function cleanUpAfterRun(now = Date.now()): Promise<{ outcome: "off" | "not due" | "cleaned" | "failed"; result?: CleanupResult; error?: string } | Busy> {
    try {
        const first = await readApproval();
        if (first.state !== "on") return { outcome: "off" };
        if (first.lastCleanup && now - Date.parse(first.lastCleanup.at) < DAY_MS) return { outcome: "not due" };
        return await asTheOneCleanup(async () => {
            // Read again inside: another clean-up may have finished while this one waited for its turn.
            const approval = await readApproval();
            if (approval.state !== "on") return { outcome: "off" as const };
            if (approval.lastCleanup && now - Date.parse(approval.lastCleanup.at) < DAY_MS) return { outcome: "not due" as const };
            const result = await applyDecisions((await decideNow(now)).decisions, now);
            await writeApproval({ ...approval, lastCleanup: { at: new Date(now).toISOString(), ...result } });
            return { outcome: "cleaned" as const, result };
        });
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
    job.afterSaved = () => {
        void cleanUpAfterRun().then((done) => {
            if (done.outcome === "failed") console.error(`Mr Onion: the evidence clean-up after run ${runId} failed: ${done.error}`);
        });
    };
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
}

async function siteDecisions(origin: string, now: number) {
    const runs = await readSavedRuns();
    const decisions = decideRetention(runs, now, { site: origin });
    const reports = runs.filter((run) => run.record && originOf(run.record.baseUrl) === origin).length;
    return { decisions, reports };
}

/** The site's entry and its warning: what clearing it would remove. Removes nothing. Null for an address that isn't one. */
export async function previewSite(baseUrl: unknown, now = Date.now()): Promise<SitePreview | null> {
    const origin = originOf(baseUrl);
    if (!origin) return null;
    const { decisions, reports } = await siteDecisions(origin, now);
    const clear = decisions.flatMap((decision) => (decision.action === "clear" ? [decision] : []));
    const unfixed = new Map(clear.flatMap((decision) => decision.unfixed.map((failure) => [failure.key, failure.name] as const)));
    return {
        runs: clear.length,
        bytes: clear.reduce((total, decision) => total + decision.bytes, 0),
        runIds: clear.map((decision) => decision.runId),
        keptPinned: decisions.filter((decision) => decision.action === "keep" && decision.reason === "pinned").length,
        reports,
        unfixed: { count: unfixed.size, names: [...unfixed.values()].sort() },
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
        const result = await applyDecisions(sites.filter((decision) => wanted.has(decision.runId.toLowerCase())), now, { anyAge: true });
        const keptPinned = sites.filter((decision) => decision.action === "keep" && decision.reason === "pinned").length;
        return { outcome: "cleared" as const, result, keptPinned };
    });
}
