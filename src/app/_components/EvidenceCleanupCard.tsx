"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { postJson, replyOf } from "@/app/_lib/api-reply";
import { CLEANUP_CHANGED, count, dayOf, EVIDENCE_CLEARED, NO_ANSWER_CLEARING, runsAndSize } from "@/app/_lib/evidence-words";
import { RUN_STARTED } from "@/lib/run/cleanup-reasons";
import type { CleanupPreview, LastCleanup } from "@/lib/run/evidence-cleanup";
import type { CleanupResult } from "@/lib/run/retention";

/**
 * Phase 49 (TFP-327, Decision 6, wireframes 2, 3 and 7 as items 33 and 34 changed them, items 17, 29, 31 and 35): the
 * evidence clean-up's card, at the bottom of Site lookup, shown after a search or "Review" (item 33: before a search
 * its numbers read as a site's own, when they are every site's). It shows what GET /api/evidence-cleanup answers,
 * counts and sizes only, and its buttons are that route's actions; what goes, when and why are the API's (one function
 * decides). States:
 * - waiting (never approved) or off: what would go and what stays, "Clean up now and keep it on" and "Not now";
 *   with nothing to remove it says so and offers "Turn it on"; runs that couldn't be read leave no approve button,
 *   and no table (item 31: its zeros would look like an answer);
 * - on (item 34): an "On" label, "Runs by itself, at most once a day. Last cleaned ...", "Turn off automatic clean-up";
 * - "Not now": hidden until the server restarts (the server keeps it, so a reload keeps it too).
 * One status line, its text changing, announces each answer once; a refusal or a partly failed clean-up is an alert
 * beside the buttons, in the card's words or the API's. Each change of state tells the line under the search box.
 */

const CHANGED = "This has changed since you opened it, so nothing was removed. Here are the new numbers.";
/** Item 31: changed because it was approved elsewhere: there are no new numbers to show. */
const ALREADY_ON = "The clean-up is already on, so nothing more was removed.";
/** Item 35: the connection can drop once the change is made, so the card can't say nothing changed (item 31's rule). */
const NO_ANSWER = "Mr Onion didn't answer, so this may not have changed.";

/** What couldn't be removed, said with what was. */
const partly = (result: Pick<CleanupResult, "clearedRuns" | "clearedBytes" | "notCleared">) =>
    `${runsAndSize(result.clearedRuns, result.clearedBytes)} removed; ${runsAndSize(result.notCleared.runs, result.notCleared.bytes)} couldn't be removed. The next clean-up tries again.`;

type Read = { preview: CleanupPreview | null; error: string };

/** The card as the API has it now, or why it couldn't be read. */
async function readPreview(): Promise<Read> {
    try {
        const reply = await replyOf(await fetch("/api/evidence-cleanup", { cache: "no-store" }));
        return reply.error ? { preview: null, error: reply.error } : { preview: reply.data as unknown as CleanupPreview, error: "" };
    } catch {
        return { preview: null, error: "Mr Onion didn't answer." };
    }
}

/** Why the last clean-up stopped early: a run's stop carries on by itself; any other says the API's reason. */
function stoppedLine(last: LastCleanup) {
    const removed = `${runsAndSize(last.clearedRuns, last.clearedBytes)} removed so far.`;
    return last.stoppedEarly === RUN_STARTED ? `Stopped when a run started: ${removed} It carries on after the next run.` : `Stopped early: ${removed} ${last.stoppedEarly}`;
}

/** Item 34: what "On" does, beside the "On" label, so the "Turn off" button can't be read as the state. */
function onLine(last: LastCleanup | null) {
    const runs = "Runs by itself, at most once a day.";
    return last ? `${runs} Last cleaned ${dayOf(last.at)}: ${runsAndSize(last.clearedRuns, last.clearedBytes)} removed.` : `${runs} Not cleaned yet.`;
}

/** focusKey: each "Review" press (item 33) moves focus to the card's title, once it is shown. */
export function EvidenceCleanupCard({ onHidden, focusKey = 0 }: { onHidden?: () => void; focusKey?: number }) {
    const headingId = useId();
    const runGoingId = useId();
    const [preview, setPreview] = useState<CleanupPreview | null>(null);
    const [loadError, setLoadError] = useState("");
    const [hidden, setHidden] = useState(false);
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState("");
    const [alert, setAlert] = useState("");
    const statusRef = useRef<HTMLParagraphElement>(null);
    const headingRef = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (focusKey) headingRef.current?.focus();
    }, [focusKey]);

    /** Shows what the API answered: state is set only once it has answered. */
    const apply = useCallback(({ preview: read, error }: Read) => {
        setLoadError(error);
        if (read) setPreview(read);
    }, []);
    const load = useCallback(() => readPreview().then((read) => {
        apply(read);
        return read.preview;
    }), [apply]);

    useEffect(() => {
        void readPreview().then(apply);
        // Item 31: a site's evidence cleared below changes these numbers too.
        const reread = () => void readPreview().then(apply);
        window.addEventListener(EVIDENCE_CLEARED, reread);
        return () => window.removeEventListener(EVIDENCE_CLEARED, reread);
    }, [apply]);

    const approve = async () => {
        if (!preview || busy) return;
        setBusy(true);
        setAlert("");
        setStatus("Cleaning up...");
        const { data, error } = await postJson("/api/evidence-cleanup", { action: "approve", fingerprint: preview.fingerprint }, NO_ANSWER_CLEARING);
        if (data.outcome === "changed") {
            const now = data.preview as CleanupPreview;
            setStatus("");
            setAlert(now.state === "on" ? ALREADY_ON : CHANGED);
            setPreview(now);
        } else if (data.outcome === "cleaned") {
            const result = data.result as CleanupResult;
            setStatus(`Cleaned up: ${runsAndSize(result.clearedRuns, result.clearedBytes)} removed.`);
            const notes = [result.notCleared.runs > 0 ? partly(result) : "", typeof data.error === "string" ? data.error : ""].filter(Boolean);
            setAlert(notes.join(" "));
            if (data.preview) setPreview(data.preview as CleanupPreview);
            else await load();
            // The approve button is gone once it is on: focus goes to what was done.
            statusRef.current?.focus();
        } else {
            setStatus("");
            setAlert(error);
            await load();
        }
        window.dispatchEvent(new Event(CLEANUP_CHANGED));
        setBusy(false);
    };

    const turnOff = async () => {
        if (busy) return;
        setBusy(true);
        setAlert("");
        const { data, error, answered } = await postJson("/api/evidence-cleanup", { action: "turn-off" }, NO_ANSWER);
        if (!answered) {
            setAlert(error);
            // If it did turn off, this button is gone: focus goes to the card, not to the page.
            if ((await load())?.state !== "on") headingRef.current?.focus();
        } else if (error) {
            setAlert(error);
        } else {
            setPreview(data as unknown as CleanupPreview);
            setStatus("Turned off.");
            statusRef.current?.focus();
        }
        window.dispatchEvent(new Event(CLEANUP_CHANGED));
        setBusy(false);
    };

    const notNow = async () => {
        if (busy) return;
        setBusy(true);
        setAlert("");
        const { error, answered } = await postJson("/api/evidence-cleanup", { action: "not-now" }, NO_ANSWER);
        // With no answer, the state read again says whether "Not now" was recorded; if it was, the card goes as if answered.
        const now = answered ? null : await load();
        setBusy(false);
        window.dispatchEvent(new Event(CLEANUP_CHANGED));
        if (error && !(now?.notNow && now.state !== "on")) {
            setAlert(error);
            return;
        }
        setHidden(true);
        onHidden?.();
    };

    // "Not now" hides the card until the server restarts, unless the clean-up is on (then it has nothing to ask).
    if (hidden || (preview && preview.notNow && preview.state !== "on")) return null;

    const asking = preview !== null && preview.state !== "on";
    const nothingOld = preview !== null && preview.clear.runs === 0 && preview.notRead === 0;
    // Item 31: with runs unread, every row would read 0, which looks like an answer.
    const counted = preview !== null && preview.notRead === 0;
    const last = preview?.lastCleanup ?? null;

    return (
        <section aria-labelledby={headingId} className="rounded-[28px] border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
                <h2 ref={headingRef} id={headingId} tabIndex={-1} className="text-lg font-semibold text-zinc-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
                    Clean up old evidence, all sites
                </h2>
                {preview?.state === "on" ? <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">On</span> : null}
            </div>
            {preview === null && !loadError ? <p className="mt-2 text-sm text-zinc-500">Counting old evidence...</p> : null}
            {preview?.state === "on" ? (
                <div className="mt-2 space-y-1 text-sm text-zinc-800">
                    <p>{onLine(last)}</p>
                    {last?.stoppedEarly !== undefined ? <p>{stoppedLine(last)}</p> : null}
                    {last && last.notCleared.runs > 0 ? <p>{runsAndSize(last.notCleared.runs, last.notCleared.bytes)} couldn&apos;t be removed. The next clean-up tries again.</p> : null}
                </div>
            ) : null}
            {asking ? (
                <div className="mt-2 space-y-3 text-sm text-zinc-800">
                    <p className="text-zinc-600">Videos, traces and screenshots more than 30 days old, from every site you&apos;ve tested. Reports and history always stay.</p>
                    {preview.state === "off" ? <p>The clean-up is off.</p> : null}
                    {counted ? (
                    <dl className="grid grid-cols-[1fr_max-content] gap-x-6 gap-y-1 rounded-2xl border border-zinc-200 px-4 py-3">
                        <dt className="text-zinc-600">Would be removed</dt>
                        <dd className="text-right font-medium text-zinc-950">{runsAndSize(preview.clear.runs, preview.clear.bytes)}</dd>
                        <dt className="text-zinc-600">Kept, newest evidence of a failure not shown fixed</dt>
                        <dd className="text-right font-medium text-zinc-950">{runsAndSize(preview.keptNewest.runs, preview.keptNewest.bytes)}</dd>
                        <dt className="text-zinc-600">Kept, pinned</dt>
                        <dd className="text-right font-medium text-zinc-950">{count(preview.keptPinned.runs, "run", "runs")}</dd>
                    </dl>
                    ) : null}
                    {nothingOld ? <p>There&apos;s nothing to remove right now.</p> : null}
                    {counted ? <p>After this, it runs by itself at most once a day, after a run. This can&apos;t be undone.</p> : null}
                </div>
            ) : null}
            {preview && preview.notRead > 0 ? (
                <p className="mt-3 text-sm text-amber-900">{count(preview.notRead, "saved run", "saved runs")} couldn&apos;t be read, so nothing is cleared for now.</p>
            ) : null}
            {preview && preview.evidenceUnreadable > 0 ? (
                <p className="mt-2 text-sm text-amber-900">
                    {preview.evidenceUnreadable === 1 ? "1 run is kept because its evidence couldn't be read." : `${preview.evidenceUnreadable} runs are kept because their evidence couldn't be read.`}
                </p>
            ) : null}
            {asking && preview.runGoing ? <p id={runGoingId} className="mt-2 text-sm text-amber-900">A run is going. You can clean up when it has finished.</p> : null}

            <p ref={statusRef} tabIndex={-1} role="status" className="mt-3 text-sm text-emerald-700 focus:outline-none">{status}</p>
            <div data-testid="cleanup-actions" className="mt-2 flex flex-wrap items-center gap-3">
                {asking && preview.notRead === 0 ? (
                    <button
                        type="button"
                        disabled={busy || preview.runGoing}
                        aria-describedby={preview.runGoing ? runGoingId : undefined}
                        onClick={() => void approve()}
                        className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                        {nothingOld ? "Turn it on" : "Clean up now and keep it on"}
                    </button>
                ) : null}
                {asking ? (
                    <button type="button" disabled={busy} onClick={() => void notNow()} className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 disabled:opacity-50">
                        Not now
                    </button>
                ) : null}
                {preview?.state === "on" ? (
                    <button type="button" disabled={busy} onClick={() => void turnOff()} className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 disabled:opacity-50">
                        Turn off automatic clean-up
                    </button>
                ) : null}
                {alert || loadError ? <p role="alert" className="basis-full rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{alert || loadError}</p> : null}
            </div>
        </section>
    );
}

