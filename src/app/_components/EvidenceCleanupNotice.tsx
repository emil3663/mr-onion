"use client";

import { useEffect, useState } from "react";
import { SITE_LOOKUP_CLOSED, SiteLookupDialog } from "@/app/_components/SiteLookupDialog";
import { replyOf } from "@/app/_lib/api-reply";
import { formatBytes } from "@/app/_lib/evidence-words";
import type { CleanupPreview } from "@/lib/run/evidence-cleanup";

/**
 * Phase 49 (TFP-327, wireframe 1): the run page's one line, only while the first approval waits and there is old
 * evidence to clear. "Review clean-up" opens Site lookup over the page (TFP-294's dialog), with the clean-up's card
 * above its search box, so the run form keeps what it holds. Read when the page opens and again when the lookup
 * closes, never while a run is going: the preview reads every saved run (about 2 s on 3,779 runs).
 */
export function EvidenceCleanupNotice({ paused }: { paused: boolean }) {
    const [preview, setPreview] = useState<CleanupPreview | null>(null);

    useEffect(() => {
        if (paused) return;
        // A preview that can't be read shows no notice here: the card says why, where it can be acted on.
        const reread = () => void fetch("/api/evidence-cleanup", { cache: "no-store" })
            .then(replyOf)
            .then((reply) => setPreview(reply.error ? null : (reply.data as unknown as CleanupPreview)), () => setPreview(null));
        reread();
        window.addEventListener(SITE_LOOKUP_CLOSED, reread);
        return () => window.removeEventListener(SITE_LOOKUP_CLOSED, reread);
    }, [paused]);

    if (paused || !preview || preview.state !== "waiting" || preview.notNow || preview.clear.runs === 0) return null;
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <span>{`Old test evidence is using ${formatBytes(preview.clear.bytes)}. Nothing is removed until you say so.`}</span>
            <SiteLookupDialog url="" className="font-semibold text-indigo-700 underline hover:text-indigo-900">
                Review clean-up
            </SiteLookupDialog>
        </div>
    );
}
