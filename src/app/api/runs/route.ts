import { NextRequest, NextResponse } from "next/server";
import { originOf } from "@/lib/ownership/confirmation";
import { isValidRunId, listRunRecords, setRunPinned } from "@/lib/run/persistence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/runs?baseUrl=<url>: one site's saved runs. A request must name its site, and there is no form of it that
 * lists every site's (owner ruling at TFP-232's verification, 2026-11-17; Phase 46 Decision 1, review item 7): a list
 * of every run is a list of the sites tested.
 */
export async function GET(req: NextRequest) {
    const origin = originOf(req.nextUrl.searchParams.get("baseUrl"));
    if (!origin) return NextResponse.json({ error: "baseUrl must be a valid http(s) URL: runs are read one site at a time" }, { status: 400 });
    const records = await listRunRecords();
    return NextResponse.json({ origin, runs: records.filter((record) => originOf(record.baseUrl) === origin) });
}

/**
 * PATCH /api/runs { runId, pinned }: pins or unpins a saved run. TFP-325 (Phase 49, review item 13; Emil,
 * 2026-12-22): `archive: true`, which deleted any run's evidence at once with no approval, is gone, and so is
 * POST's `action: "sweep"`. Evidence is removed only by Phase 49's clean-up.
 */
export async function PATCH(req: NextRequest) {
    const { runId, pinned } = await req.json().catch(() => ({}));

    if (!runId || typeof runId !== "string") {
        return NextResponse.json({ error: "runId is required" }, { status: 400 });
    }

    if (!isValidRunId(runId)) {
        return NextResponse.json({ error: "runId must be a valid UUID" }, { status: 400 });
    }

    if (typeof pinned !== "boolean") {
        return NextResponse.json({ error: "pinned (boolean) is required" }, { status: 400 });
    }

    const record = await setRunPinned(runId, pinned);
    return record ? NextResponse.json(record) : NextResponse.json({ error: "Run not found" }, { status: 404 });
}
