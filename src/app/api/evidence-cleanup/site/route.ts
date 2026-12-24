import { NextRequest, NextResponse } from "next/server";
import { clearSite, numbersAfterClear, previewSite } from "@/lib/run/evidence-cleanup";
import { statusFirst } from "../status-first";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Phase 49 (TFP-326, Decision 5): one site's saved evidence, for the site the tester looked up. GET ?baseUrl= is its
 * entry and its warning (the first click): what clearing would remove, the unfixed failures it would lose by name, and
 * the run ids to send back. Removes nothing. Named by its address only, as every site's entry is (Phase 46 Decision 1).
 */
export async function GET(req: NextRequest) {
    const preview = await previewSite(req.nextUrl.searchParams.get("baseUrl"));
    if (!preview) return NextResponse.json({ error: "baseUrl (a site's address) is required" }, { status: 400 });
    return NextResponse.json(preview);
}

/**
 * POST { baseUrl, runIds }: "Clear: yes, remove <size>", a JSON POST the proxy guards (review item 15). Clears the
 * runs the warning showed, each still that site's; a pin set since wins. A run id that isn't one of the site's saved
 * runs refuses the whole request, 400, and nothing is deleted (attack 4). 409 while a run or a clean-up works.
 * TFP-329: cleared, its 200 goes once the delete has ended, and the body adds the site's and the card's new numbers
 * (`site`, `cleanup`), from one read, so the page asks for nothing more.
 */
export async function POST(req: NextRequest) {
    const body: unknown = await req.json().catch(() => null);
    const { baseUrl, runIds } = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
    const done = await clearSite(baseUrl, runIds);
    if (done.outcome === "refused") return NextResponse.json({ outcome: "refused", error: done.reason }, { status: 400 });
    if (done.outcome === "busy") return NextResponse.json({ outcome: "busy", error: done.reason }, { status: 409 });
    return statusFirst(done, () => numbersAfterClear(baseUrl), (error) => `The new numbers couldn't be read (${(error as NodeJS.ErrnoException)?.code ?? "unknown"}).`);
}
