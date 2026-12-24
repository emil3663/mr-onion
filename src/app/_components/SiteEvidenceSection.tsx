"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { postJson, replyOf } from "@/app/_lib/api-reply";
import { CHECKING, CLEAR_CUT_OFF, count, formatBytes, NO_ANSWER_CLEARING, READ_AGAIN, removing, runsAndSize, UPDATING } from "@/app/_lib/evidence-words";
import { LOOKUP_LABELS, withLabels } from "@/app/_lib/field-labels";
import { stepText, useSlowStep } from "@/app/_lib/slow-step";
import type { CleanupView } from "@/app/_lib/use-cleanup-answer";
import type { CleanupAnswer, SitePreview } from "@/lib/run/evidence-cleanup";
import type { CleanupResult } from "@/lib/run/retention";

/**
 * Phase 49 (TFP-327, Decision 5, wireframes 4 to 6, items 26 and 29): a looked-up site's saved evidence, below its
 * Saved suites. What it shows and sends back is /api/evidence-cleanup/site's: what clearing would remove, the failures
 * not shown fixed by name, and the run ids the warning counted, which the clear sends back so a run saved since stays.
 * - The first click reads the warning again and removes nothing; focus moves to "Clear: yes, remove <size>".
 * - "Keep it" goes back, focus on the first button; the second click clears, and the status line says what went.
 * - A refusal or a partly failed clear is an alert beside the buttons, in the API's words with the lookup's labels;
 *   a refusal because the site's runs changed, and no answer at all, in the screen's own (item 31).
 * - onRead tells the lookup whether the site has saved runs, so it doesn't say "Nothing saved" over them (item 31).
 * TFP-329 (items 46, 48, 52 and 59): the clear's answer brings this section's and the card's new numbers, from one
 * read, so the page asks for nothing more (`cleanup`, Site lookup's shared answer); a clear with no answer, or whose
 * numbers couldn't be read, reads both again. Its read is cancelled when the section goes (the window closed, another
 * site searched); a clear already sent never is. Past 0.3 s each click says what it is doing: "Checking what would be
 * removed...", then "Removing evidence from <n> runs..." and "Updating the numbers..."; the button pressed is busy.
 * It shows nothing about any other site (Phase 46 Decision 1).
 */

const SHOWN_FIRST = 3;
/** Item 31: the screen's own sentence for the only refusal its own request can meet; the API's stays in the API. */
const RUNS_CHANGED = "This site's saved runs have changed, so nothing was removed. Look again before clearing.";

type Read = { preview: SitePreview | null; error: string };

/** The site's saved evidence as the API has it now, or why it couldn't be read; null if the read was cancelled. */
async function readSite(origin: string, signal: AbortSignal): Promise<Read | null> {
    try {
        const reply = await replyOf(await fetch(`/api/evidence-cleanup/site?baseUrl=${encodeURIComponent(origin)}`, { cache: "no-store", signal }));
        return reply.error ? { preview: null, error: reply.error } : { preview: reply.data as unknown as SitePreview, error: "" };
    } catch {
        return signal.aborted ? null : { preview: null, error: "Mr Onion didn't answer." };
    }
}

/** What a click is doing, by number (for useSlowStep), and what to say. */
type Step = { id: number; button: "warn" | "clear"; message: string };

function sectionLine(preview: SitePreview) {
    const reports = preview.reports === 1 ? "Its 1 report is kept." : `Its ${preview.reports} reports are kept.`;
    if (preview.runs > 0) return `${count(preview.runs, "run", "runs")} with videos, traces or screenshots, ${formatBytes(preview.bytes)}.`;
    if (preview.keptPinned > 0) return `No saved evidence to clear for this site. ${reports}`;
    return preview.reports > 0 ? `No saved evidence for this site. ${reports}` : "No saved evidence for this site.";
}

function warningLine(unfixed: number) {
    return unfixed === 1
        ? "1 failure on this site isn't shown fixed. Its videos and traces will be gone for good."
        : `${unfixed} failures on this site aren't shown fixed. Their videos and traces will be gone for good.`;
}

export function SiteEvidenceSection({ origin, cleanup, onRead }: { origin: string; cleanup: CleanupView; onRead?: (preview: SitePreview) => void }) {
    const headingId = useId();
    const [preview, setPreview] = useState<SitePreview | null>(null);
    const [loadError, setLoadError] = useState("");
    const [armed, setArmed] = useState(false);
    const [showAll, setShowAll] = useState(false);
    const [step, setStep] = useState<Step | null>(null);
    const steps = useRef(0);
    const shown = useSlowStep(step?.id ?? null);
    const busy = step !== null;
    const begin = (button: Step["button"], message: string) => setStep({ id: ++steps.current, button, message });
    const [status, setStatus] = useState("");
    const [alert, setAlert] = useState("");
    const clearButton = useRef<HTMLButtonElement>(null);
    const confirmButton = useRef<HTMLButtonElement>(null);
    const statusRef = useRef<HTMLParagraphElement>(null);
    const onReadNow = useRef(onRead);
    useEffect(() => {
        onReadNow.current = onRead;
    });
    /** Counts the times focus goes back after the warning: to the first button, or the status line once nothing is left to clear. */
    const [refocus, setRefocus] = useState(0);

    useEffect(() => {
        if (armed) confirmButton.current?.focus();
    }, [armed]);
    useEffect(() => {
        if (refocus) (clearButton.current ?? statusRef.current)?.focus();
    }, [refocus]);

    /** Shows what the API answered, and answers it: state is set only once it has answered. */
    const apply = useCallback(({ preview: read, error }: Read) => {
        setLoadError(error ? `This site's saved evidence couldn't be read: ${withLabels(error, LOOKUP_LABELS)}` : "");
        if (read) {
            setPreview(read);
            onReadNow.current?.(read);
        }
        return read;
    }, []);
    // Items 48 and 52: the section's read is cancelled when it goes, so it doesn't keep a connection to the server.
    const reads = useRef<AbortController | null>(null);
    useEffect(() => {
        const controller = (reads.current = new AbortController());
        return () => controller.abort();
    }, [origin]);
    const load = useCallback(() => {
        const signal = reads.current?.signal;
        return signal ? readSite(origin, signal).then((read) => (read ? apply(read) : null)) : Promise.resolve(null);
    }, [origin, apply]);

    useEffect(() => {
        void load();
    }, [load]);

    /** The first click: the warning, read afresh. Removes nothing. */
    const warn = async () => {
        if (busy) return;
        begin("warn", CHECKING);
        setAlert("");
        setStatus("");
        const read = await load();
        setStep(null);
        if (read && read.runs > 0) setArmed(true);
    };

    const keep = () => {
        setShowAll(false);
        setArmed(false);
        setRefocus((times) => times + 1);
    };

    const clear = async () => {
        if (!preview || busy) return;
        begin("clear", removing(preview.runs));
        setAlert("");
        const updating = () => setStep((now) => (now ? { ...now, message: UPDATING } : now));
        const { data, error, answered, cutOff } = await postJson("/api/evidence-cleanup/site", { baseUrl: origin, runIds: preview.runIds }, NO_ANSWER_CLEARING, updating);
        setShowAll(false);
        setArmed(false);
        if (cutOff) {
            // Its status came, so the clear had ended; what it removed, and the new numbers, are what is missing.
            setStep(null);
            setAlert(CLEAR_CUT_OFF);
            setRefocus((times) => times + 1);
            return;
        }
        if (data.outcome === "cleared") {
            const result = data.result as CleanupResult;
            // A run that started stops the clear between runs (clearSite's only stop reason): the rest stays.
            const stopped = result.stoppedEarly !== undefined
                ? `Stopped when a run started: ${runsAndSize(result.clearedRuns, result.clearedBytes)} removed so far. Clear this site's evidence again once the run has finished.`
                : "";
            const left = result.notCleared.runs > 0
                ? `${runsAndSize(result.notCleared.runs, result.notCleared.bytes)} couldn't be removed. Clear this site's evidence again to remove the rest.`
                : "";
            // The new numbers came with it; if they couldn't be read, both are read again (and the reason said).
            const numbers = data.site ? (data as unknown as { site: SitePreview; cleanup: CleanupAnswer }) : null;
            setAlert([stopped, left, numbers ? "" : withLabels(typeof data.error === "string" ? data.error : "", LOOKUP_LABELS)].filter(Boolean).join(" "));
            if (numbers) {
                apply({ preview: numbers.site, error: "" });
                cleanup.set(numbers.cleanup);
            } else {
                await load();
                cleanup.readAgain();
            }
            setStep(null);
            setStatus(`Evidence cleared: ${runsAndSize(result.clearedRuns, result.clearedBytes)}.`);
            statusRef.current?.focus();
            return;
        }
        // Unless the answer says nothing was removed (refused, busy), the card's numbers may have changed too.
        if (!answered || (data.outcome !== "refused" && data.outcome !== "busy")) cleanup.readAgain();
        setStep(null);
        setAlert(data.outcome === "refused" ? RUNS_CHANGED : withLabels(error, LOOKUP_LABELS));
        // Back to the first button at once, and again after the re-read: it may leave nothing to clear, and so no
        // button, and then the status line.
        setRefocus((times) => times + 1);
        await load();
        setRefocus((times) => times + 1);
    };

    const saying = step ? stepText(step.message, shown) : null;
    const names = preview?.unfixed.names ?? [];
    const shownNames = showAll ? names : names.slice(0, SHOWN_FIRST);

    return (
        <section aria-labelledby={headingId}>
            <h3 id={headingId} className="text-base font-semibold text-zinc-900">Saved evidence for this site</h3>
            {preview === null && !loadError ? <p className="mt-1 text-sm text-zinc-500">Reading this site&apos;s saved evidence...</p> : null}
            {preview ? (
                <div className="mt-1 space-y-1 text-sm text-zinc-800">
                    <p>{sectionLine(preview)}</p>
                    {preview.keptPinned > 0 ? <p className="text-zinc-600">{preview.keptPinned === 1 ? "1 pinned run is skipped." : `${preview.keptPinned} pinned runs are skipped.`}</p> : null}
                </div>
            ) : null}
            {armed && preview ? (
                <div className="mt-3 space-y-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-950">
                    {preview.unfixed.count > 0 ? (
                        <>
                            <p id={`${headingId}-warning`}>{warningLine(preview.unfixed.count)}</p>
                            <ul aria-label="Failures not shown fixed" className="list-disc space-y-0.5 pl-5">
                                {/* By place too: two suites can fail a test of the same name and browser (Ponytail finding 1). */}
                                {shownNames.map((name, index) => <li key={`${index}:${name}`}>{name}</li>)}
                            </ul>
                            {!showAll && names.length > SHOWN_FIRST ? (
                                <button type="button" onClick={() => setShowAll(true)} className="font-medium text-rose-800 underline">
                                    Show all {preview.unfixed.count}
                                </button>
                            ) : null}
                        </>
                    ) : null}
                    {preview.notRead > 0 ? <p>{count(preview.notRead, "saved run", "saved runs")} couldn&apos;t be read, so this list may be missing failures.</p> : null}
                    <p>{preview.reports === 1 ? "The 1 report for this site stays." : `The ${preview.reports} reports for this site stay.`}</p>
                </div>
            ) : null}

            <p ref={statusRef} tabIndex={-1} role="status" aria-atomic="false" className={`mt-2 text-sm focus:outline-none ${saying ? "text-zinc-600" : "text-emerald-700"}`}>{saying ?? status}</p>
            <div data-testid="site-evidence-actions" className="mt-2 flex flex-wrap items-center gap-3">
                {armed && preview ? (
                    <>
                        <button
                            ref={confirmButton}
                            type="button"
                            aria-busy={step?.button === "clear"}
                            aria-describedby={preview.unfixed.count > 0 ? `${headingId}-warning` : undefined}
                            onClick={() => void clear()}
                            className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white aria-busy:cursor-wait aria-busy:opacity-60"
                        >
                            Clear: yes, remove {formatBytes(preview.bytes)}
                        </button>
                        {/* Disabled while the clear is with the API: clicking it then would look like a cancel. */}
                        <button type="button" disabled={busy} onClick={keep} className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 disabled:opacity-50">
                            Keep it
                        </button>
                    </>
                ) : preview && preview.runs > 0 ? (
                    // Not disabled while busy (warn ignores a click then): a refusal moves focus back to it.
                    <button ref={clearButton} type="button" aria-busy={step?.button === "warn"} onClick={() => void warn()} className="rounded-xl border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 aria-busy:cursor-wait aria-busy:opacity-60">
                        Clear this site&apos;s evidence
                    </button>
                ) : null}
                {alert || loadError ? (
                    <p role="alert" className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
                        <span>{alert || loadError}</span>
                        {alert === CLEAR_CUT_OFF ? (
                            <button type="button" onClick={() => { setAlert(""); void load(); cleanup.readAgain(); }} className="font-semibold text-indigo-700 underline hover:text-indigo-900">
                                {READ_AGAIN}
                            </button>
                        ) : null}
                    </p>
                ) : null}
            </div>
        </section>
    );
}
