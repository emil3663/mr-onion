import { NextRequest, NextResponse } from "next/server";
import { approveCleanup, hideUntilRestart, previewCleanup, turnCleanupOff } from "@/lib/run/evidence-cleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Phase 49 (TFP-326): the evidence clean-up card. GET is its preview: counts and sizes only, with the fingerprint an
 * approval sends back (review item 9). Removes nothing.
 */
export async function GET() {
    return NextResponse.json(await previewCleanup());
}

/**
 * The card's buttons, as JSON POSTs the proxy guards (review item 15):
 * - { action: "approve", fingerprint }: "Clean up now and keep it on". 200 with what was cleared; 409 "changed" with the
 *   new counts if the set isn't the one the card showed (nothing removed); 409 "busy" while a run or a clean-up works.
 * - { action: "turn-off" }: off until approved again, kept in the folder's approval file.
 * - { action: "not-now" }: hidden until the server restarts (review item 17).
 */
export async function POST(req: NextRequest) {
    const body: unknown = await req.json().catch(() => null);
    const { action, fingerprint } = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};

    if (action === "approve") {
        if (typeof fingerprint !== "string" || !fingerprint) return NextResponse.json({ error: "fingerprint (the preview's) is required" }, { status: 400 });
        const done = await approveCleanup(fingerprint);
        if (done.outcome === "busy") return NextResponse.json({ outcome: "busy", error: done.reason }, { status: 409 });
        if (done.outcome === "changed") return NextResponse.json({ outcome: "changed", error: "What would be cleared has changed since the card was shown; nothing was removed.", preview: done.preview }, { status: 409 });
        return NextResponse.json({ outcome: "cleaned", result: done.result, preview: await previewCleanup() });
    }
    if (action === "turn-off") {
        await turnCleanupOff();
        return NextResponse.json(await previewCleanup());
    }
    if (action === "not-now") {
        hideUntilRestart();
        return NextResponse.json(await previewCleanup());
    }
    return NextResponse.json({ error: 'action must be "approve", "turn-off" or "not-now"' }, { status: 400 });
}
