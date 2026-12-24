"use client";

import { useEffect, useId, useRef, useState } from "react";
import { postJson } from "@/app/_lib/api-reply";
import { checkingThenRemoving, CLEANUP_CUT_OFF, count, COUNTING, dayOf, NO_ANSWER_CLEARING, NOT_COUNTED, READ_AGAIN, runsAndSize, UPDATING } from "@/app/_lib/evidence-words";
import { stepText, useSlowStep } from "@/app/_lib/slow-step";
import type { CleanupView } from "@/app/_lib/use-cleanup-answer";
import { RUN_STARTED } from "@/lib/run/cleanup-reasons";
import type { CleanupAnswer, LastCleanup } from "@/lib/run/evidence-cleanup";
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
 * beside the buttons, in the card's words or the API's.
 * TFP-329: the answer is Site lookup's, shared with the line under the search box (useCleanupAnswer): the card uses
 * the line's count, and a button's answer is the new state for both, so nothing is read again. While a button works,
 * past 0.3 s, the status line says what it is doing (item 59): approving, "Checking, then removing evidence from <n>
 * runs...", then "Updating the numbers..." once the clean-up's status has come; the button pressed is busy.
 */

const CHANGED = "This has changed since you opened it, so nothing was removed. Here are the new numbers.";
/** Item 31: changed because it was approved elsewhere: there are no new numbers to show. */
const ALREADY_ON = "The clean-up is already on, so nothing more was removed.";
/** Item 35: the connection can drop once the change is made, so the card can't say nothing changed (item 31's rule). */
const NO_ANSWER = "Mr Onion didn't answer, so this may not have changed.";

/** What couldn't be removed, said with what was. */
const partly = (result: Pick<CleanupResult, "clearedRuns" | "clearedBytes" | "notCleared">) =>
    `${runsAndSize(result.clearedRuns, result.clearedBytes)} removed; ${runsAndSize(result.notCleared.runs, result.notCleared.bytes)} couldn't be removed. The next clean-up tries again.`;

/** What a button is doing, by number (for useSlowStep), and what to say. */
type Step = { id: number; button: "approve" | "turn-off" | "not-now"; message: string };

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
export function EvidenceCleanupCard({ view, onHidden, focusKey = 0 }: { view: CleanupView; onHidden?: () => void; focusKey?: number }) {
    const headingId = useId();
    const runGoingId = useId();
    const preview = view.answer;
    const [hidden, setHidden] = useState(false);
    const [step, setStep] = useState<Step | null>(null);
    const steps = useRef(0);
    const shown = useSlowStep(step?.id ?? null);
    const countShown = useSlowStep(view.reading);
    const [status, setStatus] = useState("");
    const [alert, setAlert] = useState("");
    const statusRef = useRef<HTMLParagraphElement>(null);
    const headingRef = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (focusKey) headingRef.current?.focus();
    }, [focusKey]);
    // Item 35: "Not now" without an answer, then found recorded by the state read again, goes as if answered.
    const notNowAsked = useRef(false);
    useEffect(() => {
        if (!notNowAsked.current || !preview?.notNow || preview.state === "on") return;
        notNowAsked.current = false;
        onHidden?.();
    }, [preview, onHidden]);
    const busy = step !== null;
    const begin = (button: Step["button"], message: string) => {
        setAlert("");
        setStatus("");
        setStep({ id: ++steps.current, button, message });
    };
    /** The status has come (a 2xx) and the new numbers are on their way: the same step, its message changed. */
    const updating = () => setStep((now) => (now ? { ...now, message: UPDATING } : now));

    const approve = async () => {
        if (!preview?.counted || busy) return;
        begin("approve", checkingThenRemoving(preview.clear.runs));
        const { data, error, cutOff } = await postJson("/api/evidence-cleanup", { action: "approve", fingerprint: preview.fingerprint }, NO_ANSWER_CLEARING, updating);
        setStep(null);
        if (cutOff) {
            // Its status came, so the clean-up had ended; what it removed, and the new state, are what is missing.
            setAlert(CLEANUP_CUT_OFF);
            headingRef.current?.focus();
        } else if (data.outcome === "changed") {
            const now = data.preview as CleanupAnswer;
            setAlert(now.state === "on" ? ALREADY_ON : CHANGED);
            view.set(now);
        } else if (data.outcome === "cleaned") {
            const result = data.result as CleanupResult;
            setStatus(`Cleaned up: ${runsAndSize(result.clearedRuns, result.clearedBytes)} removed.`);
            const notes = [result.notCleared.runs > 0 ? partly(result) : "", typeof data.error === "string" ? data.error : ""].filter(Boolean);
            setAlert(notes.join(" "));
            if (data.preview) view.set(data.preview as CleanupAnswer);
            else view.readAgain();
            // The approve button is gone once it is on: focus goes to what was done.
            statusRef.current?.focus();
        } else {
            setAlert(error);
            view.readAgain();
        }
    };

    const turnOff = async () => {
        if (busy) return;
        // Off, the card shows its numbers again, so its answer counts them.
        begin("turn-off", UPDATING);
        const { data, error, answered } = await postJson("/api/evidence-cleanup", { action: "turn-off" }, NO_ANSWER);
        setStep(null);
        if (!answered) {
            setAlert(error);
            view.readAgain();
            // Its button goes if it did turn off: focus goes to the card, not to the page.
            headingRef.current?.focus();
        } else if (error) {
            setAlert(error);
        } else {
            view.set(data as unknown as CleanupAnswer);
            setStatus("Turned off.");
            statusRef.current?.focus();
        }
    };

    const notNow = async () => {
        if (busy) return;
        begin("not-now", "");
        const { data, error, answered } = await postJson("/api/evidence-cleanup", { action: "not-now" }, NO_ANSWER);
        setStep(null);
        if (!answered) {
            // Item 35: the state read again says whether "Not now" was recorded; if it was, the card goes (below).
            setAlert(error);
            notNowAsked.current = true;
            view.readAgain();
            return;
        }
        if (error) return setAlert(error);
        view.set(data as unknown as CleanupAnswer);
        setHidden(true);
        onHidden?.();
    };

    // "Not now" hides the card until the server restarts, unless the clean-up is on (then it has nothing to ask).
    if (hidden || (preview && preview.notNow && preview.state !== "on")) return null;

    // Item 31: with runs unread, every row would read 0, which looks like an answer.
    const numbers = preview?.counted ? preview : null;
    const asking = preview !== null && preview.state !== "on";
    const nothingOld = numbers !== null && numbers.clear.runs === 0 && numbers.notRead === 0;
    const counted = numbers !== null && numbers.notRead === 0;
    const last = preview?.lastCleanup ?? null;
    const saying = step ? stepText(step.message, shown) : null;
    const waitingForNumbers = preview === null || (asking && !numbers);

    return (
        <section aria-labelledby={headingId} className="rounded-[28px] border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
                <h2 ref={headingRef} id={headingId} tabIndex={-1} className="text-lg font-semibold text-zinc-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
                    Clean up old evidence, all sites
                </h2>
                {preview?.state === "on" ? <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">On</span> : null}
            </div>
            {/* The line under the search box announces the count and its failure, once; the card shows them where they are
                acted on, not as live regions. Past 0.3 s only, as the line. */}
            {waitingForNumbers && view.reading !== null && countShown !== "quiet" ? <p className="mt-2 text-sm text-zinc-500">{COUNTING}</p> : null}
            {waitingForNumbers && view.reading === null && view.error ? (
                <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-rose-900">
                    <span>{NOT_COUNTED} {view.error}</span>
                    <button type="button" onClick={view.readAgain} className="font-semibold text-indigo-700 underline hover:text-indigo-900">
                        Try again
                    </button>
                </p>
            ) : null}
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
                    {numbers && counted ? (
                    <dl className="grid grid-cols-[1fr_max-content] gap-x-6 gap-y-1 rounded-2xl border border-zinc-200 px-4 py-3">
                        <dt className="text-zinc-600">Would be removed</dt>
                        <dd className="text-right font-medium text-zinc-950">{runsAndSize(numbers.clear.runs, numbers.clear.bytes)}</dd>
                        <dt className="text-zinc-600">Kept, newest evidence of a failure not shown fixed</dt>
                        <dd className="text-right font-medium text-zinc-950">{runsAndSize(numbers.keptNewest.runs, numbers.keptNewest.bytes)}</dd>
                        <dt className="text-zinc-600">Kept, pinned</dt>
                        <dd className="text-right font-medium text-zinc-950">{count(numbers.keptPinned.runs, "run", "runs")}</dd>
                    </dl>
                    ) : null}
                    {nothingOld ? <p>There&apos;s nothing to remove right now.</p> : null}
                    {counted ? <p>After this, it runs by itself at most once a day, after a run. This can&apos;t be undone.</p> : null}
                </div>
            ) : null}
            {numbers && numbers.notRead > 0 ? (
                <p className="mt-3 text-sm text-amber-900">{count(numbers.notRead, "saved run", "saved runs")} couldn&apos;t be read, so nothing is cleared for now.</p>
            ) : null}
            {numbers && numbers.evidenceUnreadable > 0 ? (
                <p className="mt-2 text-sm text-amber-900">
                    {numbers.evidenceUnreadable === 1 ? "1 run is kept because its evidence couldn't be read." : `${numbers.evidenceUnreadable} runs are kept because their evidence couldn't be read.`}
                </p>
            ) : null}
            {asking && preview.runGoing ? <p id={runGoingId} className="mt-2 text-sm text-amber-900">A run is going. You can clean up when it has finished.</p> : null}

            <p ref={statusRef} tabIndex={-1} role="status" aria-atomic="false" className={`mt-3 text-sm focus:outline-none ${saying ? "text-zinc-600" : "text-emerald-700"}`}>{saying ?? status}</p>
            <div data-testid="cleanup-actions" className="mt-2 flex flex-wrap items-center gap-3">
                {asking && counted ? (
                    <button
                        type="button"
                        disabled={busy || preview.runGoing}
                        aria-busy={step?.button === "approve"}
                        aria-describedby={preview.runGoing ? runGoingId : undefined}
                        onClick={() => void approve()}
                        className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 aria-busy:cursor-wait"
                    >
                        {nothingOld ? "Turn it on" : "Clean up now and keep it on"}
                    </button>
                ) : null}
                {asking ? (
                    <button type="button" disabled={busy} aria-busy={step?.button === "not-now"} onClick={() => void notNow()} className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 disabled:opacity-50 aria-busy:cursor-wait">
                        Not now
                    </button>
                ) : null}
                {preview?.state === "on" ? (
                    <button type="button" disabled={busy} aria-busy={step?.button === "turn-off"} onClick={() => void turnOff()} className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 disabled:opacity-50 aria-busy:cursor-wait">
                        Turn off automatic clean-up
                    </button>
                ) : null}
                {alert && !busy ? (
                    <p role="alert" className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
                        <span>{alert}</span>
                        {alert === CLEANUP_CUT_OFF ? (
                            <button type="button" onClick={() => { setAlert(""); view.readAgain(); }} className="font-semibold text-indigo-700 underline hover:text-indigo-900">
                                {READ_AGAIN}
                            </button>
                        ) : null}
                    </p>
                ) : null}
            </div>
        </section>
    );
}

