import { NextRequest, NextResponse } from "next/server";
import { approveCleanup, cleanupAnswer, type CountsFor, hideUntilRestart, turnCleanupOff } from "@/lib/run/evidence-cleanup";
import { statusFirst } from "./status-first";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The planning session's D: an approval file that can't be read, or written, answers 500 by its code, never a path.
 * Only for a failure before anything was removed (code review 2): it says so.
 */
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException)?.code ?? "unknown";
const failed = (what: string, error: unknown) => NextResponse.json({ error: `${what} (${codeOf(error)}); nothing was removed or changed.` }, { status: 500 });

/** Answers the screens' preview, counted only for one that shows the numbers, or 500 if its approval can't be read. */
async function withPreview(countsFor: CountsFor = "not on") {
    try {
        return NextResponse.json(await cleanupAnswer(countsFor));
    } catch (error) {
        return failed("The clean-up's approval couldn't be read", error);
    }
}

/**
 * Phase 49 (TFP-326): the evidence clean-up card. GET is its preview: counts and sizes only, with the fingerprint an
 * approval sends back (review item 9). Removes nothing.
 * TFP-329 (items 48 and 52): `counted` says whether it counted. ?counts=waiting is the line under the search box, which
 * shows only while the first approval waits; without it, the card's, which shows the numbers unless the clean-up is
 * on. Neither counts after "Not now", which hides both: then it answers the state alone, reading no saved run.
 */
export async function GET(req?: NextRequest) {
    return withPreview(req?.nextUrl.searchParams.get("counts") === "waiting" ? "waiting" : "not on");
}

/**
 * The card's buttons, as JSON POSTs the proxy guards (review item 15):
 * - { action: "approve", fingerprint }: "Clean up now and keep it on". 200 with what was cleared; 409 "changed" with the
 *   new counts if the set isn't the one the card showed (nothing removed); 409 "turned off" if "Turn off" came first;
 *   409 "busy" while a run or a clean-up works. Once cleared it answers 200 with what went, whatever fails after.
 * - { action: "turn-off" }: off until approved again, kept in the folder's approval file.
 * - { action: "not-now" }: hidden until the server restarts (review item 17).
 * An approval file that can't be read or written answers 500, and nothing is removed (D).
 */
export async function POST(req: NextRequest) {
    const body: unknown = await req.json().catch(() => null);
    const { action, fingerprint } = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};

    if (action === "approve") {
        if (typeof fingerprint !== "string" || !fingerprint) return NextResponse.json({ error: "fingerprint (the preview's) is required" }, { status: 400 });
        let done: Awaited<ReturnType<typeof approveCleanup>>;
        try {
            done = await approveCleanup(fingerprint);
        } catch (error) {
            return failed("The approval couldn't be read or written", error);
        }
        if (done.outcome === "busy") return NextResponse.json({ outcome: "busy", error: done.reason }, { status: 409 });
        if (done.outcome === "changed") return NextResponse.json({ outcome: "changed", error: "What would be cleared has changed since the card was shown; nothing was removed.", preview: { ...done.preview, counted: true } }, { status: 409 });
        if (done.outcome === "turned off") return NextResponse.json({ outcome: "turned off", error: "The clean-up was turned off before this approval took effect; nothing was removed." }, { status: 409 });
        // TFP-329: the 200 goes once the clean-up has ended; the card's new state follows in the body.
        const recorded = done.notRecorded ? `What was cleared couldn't be recorded (${done.notRecorded}).` : null;
        // An error after it is said in the body, never as "nothing was removed" (code review 2); the card reads again.
        return statusFirst(
            { outcome: "cleaned", result: done.result },
            async () => ({ preview: await cleanupAnswer(), ...(recorded ? { error: recorded } : {}) }),
            (error) => [recorded, `The card's new counts couldn't be read (${codeOf(error)}).`].filter(Boolean).join(" "),
        );
    }
    if (action === "turn-off") {
        try {
            await turnCleanupOff();
        } catch (error) {
            return failed("Turning the clean-up off failed", error);
        }
        return withPreview();
    }
    if (action === "not-now") {
        hideUntilRestart();
        return withPreview();
    }
    return NextResponse.json({ error: 'action must be "approve", "turn-off" or "not-now"' }, { status: 400 });
}
