"use client";

import { COUNTING, NOT_COUNTED } from "@/app/_lib/evidence-words";
import { stepText, useSlowStep } from "@/app/_lib/slow-step";
import type { CleanupView } from "@/app/_lib/use-cleanup-answer";

/**
 * Phase 49 (TFP-327, item 33, from the owner's first look): one line under Site lookup's search box, only while the
 * first approval waits, there is something to remove, and "Not now" hasn't hidden it. No numbers: before a search they
 * read as a site's own, when they are every site's. "Review" opens the clean-up's card, at the bottom, and moves focus
 * to it. TFP-329 (item 59): the answer is Site lookup's, shared with the card (useCleanupAnswer). While it is counted,
 * past 0.3 s, it says "Counting old evidence..." (and, past 10 s, that it can take a few minutes); a count that fails
 * says so in its place, with "Try again". Once the clean-up is on or off, or after "Not now", it shows nothing.
 */
export function EvidenceCleanupLine({ view, onReview }: { view: CleanupView; onReview: () => void }) {
    const { answer, error, reading } = view;
    // Counting for the line: nothing known yet, or a waiting answer read again.
    const counting = reading !== null && (answer === null || (answer.state === "waiting" && !answer.notNow));
    const shown = useSlowStep(counting ? reading : null);
    const offered = answer !== null && answer.counted && answer.state === "waiting" && !answer.notNow && answer.clear.runs > 0;

    return (
        <>
            {/* Always in the page, only its text changing, so each message is announced once; out of the layout while
                it is empty (sr-only), so it leaves no gap under the search box. */}
            <p role="status" aria-atomic="false" className={`px-1 text-sm text-zinc-700 ${counting && shown !== "quiet" ? "" : "sr-only"}`}>{counting ? stepText(COUNTING, shown) : null}</p>
            {error && !counting ? (
                <p role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-sm text-rose-900">
                    <span>{NOT_COUNTED}</span>
                    <button type="button" onClick={view.readAgain} className="font-semibold text-indigo-700 underline hover:text-indigo-900">
                        Try again
                    </button>
                </p>
            ) : null}
            {offered && !counting ? (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-sm text-zinc-700">
                    <span>Old evidence from all sites can be cleaned up.</span>
                    <button type="button" onClick={onReview} className="font-semibold text-indigo-700 underline hover:text-indigo-900">
                        Review
                    </button>
                </p>
            ) : null}
        </>
    );
}
