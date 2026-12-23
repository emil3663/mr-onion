"use client";

import { useEffect, useState } from "react";
import { replyOf } from "@/app/_lib/api-reply";
import { CLEANUP_CHANGED, EVIDENCE_CLEARED } from "@/app/_lib/evidence-words";
import type { CleanupPreview } from "@/lib/run/evidence-cleanup";

/**
 * Phase 49 (TFP-327, item 33, from the owner's first look): one line under Site lookup's search box, only while the
 * first approval waits, there is something to remove, and "Not now" hasn't hidden it. No numbers: before a search they
 * read as a site's own, when they are every site's. "Review" opens the clean-up's card, at the bottom, and moves focus
 * to it. Read when the lookup opens, and again when the card or a site's clear changes what it shows; the preview
 * reads every saved run (about 2 s on 3,779 runs).
 */
export function EvidenceCleanupLine({ onReview }: { onReview: () => void }) {
    const [preview, setPreview] = useState<CleanupPreview | null>(null);

    useEffect(() => {
        // A preview that can't be read shows no line: the card says why, where it can be acted on.
        const reread = () => void fetch("/api/evidence-cleanup", { cache: "no-store" })
            .then(replyOf)
            .then((reply) => setPreview(reply.error ? null : (reply.data as unknown as CleanupPreview)), () => setPreview(null));
        reread();
        window.addEventListener(CLEANUP_CHANGED, reread);
        window.addEventListener(EVIDENCE_CLEARED, reread);
        return () => {
            window.removeEventListener(CLEANUP_CHANGED, reread);
            window.removeEventListener(EVIDENCE_CLEARED, reread);
        };
    }, []);

    if (!preview || preview.state !== "waiting" || preview.notNow || preview.clear.runs === 0) return null;
    return (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-sm text-zinc-700">
            <span>Old evidence from all sites can be cleaned up.</span>
            <button type="button" onClick={onReview} className="font-semibold text-indigo-700 underline hover:text-indigo-900">
                Review
            </button>
        </p>
    );
}
