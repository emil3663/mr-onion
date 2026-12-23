import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { resolve } from "path";
import { normalizeLoginConfig, RunLoginError } from "@/lib/run/auth";
import { cleanUpAfterSave } from "@/lib/run/evidence-cleanup";
import { startRunJob } from "@/lib/run/executor";
import { buildRunSnapshot, runJobs } from "@/lib/run/jobs";
import { withEvidenceCleared } from "@/lib/run/output";
import type { RunStatusPayload } from "@/lib/run/jobs";
import { isInside, isValidRunId, loadRunRecord, markRunAccessed, runEvidenceDir } from "@/lib/run/persistence";
import { readRunRequest } from "@/lib/run/run-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
    // TFP-235: the request read into the run's options, on its own so it is tested on its own (src/lib/run/run-request.ts).
    const read = readRunRequest(await req.json().catch(() => ({})));
    if ("error" in read) return NextResponse.json({ error: read.error }, { status: 400 });
    const options = read.options;

    // TFP-092: a login the request asked for must be valid and must succeed.
    // Any failure is a named error and the run does not start - never a quiet
    // fall back to unauthenticated tests.
    let job;
    try {
        const loginConfig = normalizeLoginConfig(options.login, options.baseUrl);
        job = await startRunJob(
            options.code,
            options.selectedPractices,
            options.auditMode,
            options.baseUrl,
            options.excludeTestTitles,
            options.includeTestTitles,
            options.description,
            options.contentProfile,
            options.enableInteractive,
            loginConfig,
            options.generation,
            options.runMode,
            options.enableActive
        );
    } catch (error) {
        if (error instanceof RunLoginError) {
            return NextResponse.json(
                { error: error.message, errorKind: error.kind },
                { status: error.kind === "config-invalid" ? 400 : 422 }
            );
        }

        throw error;
    }

    // TFP-326 (Phase 49, review items 10 and 12): the app asks for the daily evidence clean-up once this run is saved,
    // under the app's approval. The shared run code never decides it, so `mr-onion run` doesn't (attack 9).
    cleanUpAfterSave(job.runId);
    return NextResponse.json(job, { status: 202 });
}

export async function GET(req: NextRequest) {
    const runId = req.nextUrl.searchParams.get("runId");
    const artifactId = req.nextUrl.searchParams.get("artifactId");

    if (!runId) {
        return NextResponse.json({ error: "runId is required" }, { status: 400 });
    }

    if (!isValidRunId(runId)) {
        return NextResponse.json({ error: "runId must be a valid UUID" }, { status: 400 });
    }

    const job = runJobs.get(runId);

    if (artifactId) {
        // TFP-208: a run reads as finished once its result is set, before its evidence has been moved into its
        // folder. An artifact asked for in between could name a file already moved: 404 "Artifact file is
        // unavailable" (a regression run, 2026-10-16). Wait for the save; a failed save falls through to the
        // paths as they are.
        await job?.saving?.catch(() => undefined);
        const liveArtifact = job?.artifactFiles.get(artifactId) ?? null;
        let artifact = liveArtifact;

        const record = artifact ? null : await loadRunRecord(runId);
        if (!artifact) artifact = record?.artifactFiles[artifactId] ?? null;
        // TFP-325 (Phase 49, review item 14): evidence the clean-up removed says so, in memory or on disk; Gate B
        // finding 4: also a file a clear removed when it couldn't remove them all.
        const cleared = async () => {
            if (job?.evidenceCleared) return true;
            const saved = record ?? await loadRunRecord(runId);
            return saved?.retention === "archived" || saved?.evidencePartlyCleared === true;
        };
        const CLEARED = { error: "This evidence was cleared by the evidence clean-up; the report and its results are kept." };

        if (!artifact) {
            return (await cleared()) ? NextResponse.json(CLEARED, { status: 404 }) : NextResponse.json({ error: "Artifact not found" }, { status: 404 });
        }

        const artifactPath = resolve(artifact.filePath);
        const allowedRoots = [
            ...(job ? [resolve(job.artifactDir)] : []),
            resolve(runEvidenceDir(runId)),
        ];

        // TFP-309: inside a root by path, not by a string prefix, as TFP-198 does in persistence.ts.
        if (!allowedRoots.some((root) => isInside(root, artifactPath))) {
            return NextResponse.json({ error: "Artifact path is invalid" }, { status: 400 });
        }

        const fileBuffer = await readFile(artifactPath).catch(() => null);
        if (!fileBuffer) {
            return (await cleared()) ? NextResponse.json(CLEARED, { status: 404 }) : NextResponse.json({ error: "Artifact file is unavailable" }, { status: 404 });
        }

        return new NextResponse(fileBuffer, {
            status: 200,
            headers: {
                "Content-Type": artifact.contentType,
                "Content-Disposition": `attachment; filename="${artifact.fileName}"`,
            },
        });
    }

    if (job) {
        if (job.result) {
            await markRunAccessed(runId).catch(() => { });
        }
        return NextResponse.json(buildRunSnapshot(job));
    }

    const record = await loadRunRecord(runId);

    if (!record) {
        return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    await markRunAccessed(runId).catch(() => { });

    const snapshot: RunStatusPayload = {
        runId: record.runId,
        runStatus: record.result.runStatus,
        duration: record.result.duration,
        progress: record.result.progress,
        cancellationRequested: false,
        result: record.retention === "archived" ? withEvidenceCleared(record.result) : record.result,
    };

    return NextResponse.json(snapshot);
}

export async function DELETE(req: NextRequest) {
    const { runId } = await req.json().catch(() => ({ runId: null }));

    if (!runId || typeof runId !== "string") {
        return NextResponse.json({ error: "runId is required" }, { status: 400 });
    }

    if (!isValidRunId(runId)) {
        return NextResponse.json({ error: "runId must be a valid UUID" }, { status: 400 });
    }

    const job = runJobs.get(runId);

    if (!job) {
        return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    if (job.status === "running" && job.process?.exitCode === null) {
        job.cancellationRequested = true;
        job.outputChunks.push("Cancellation requested by user.\n");
        job.process.kill("SIGTERM");
    } else if (job.status === "running" && job.stopSandbox) {
        // TFP-230: during the sandbox's pass the host's process has ended, so the stop goes to the sandbox.
        job.cancellationRequested = true;
        job.outputChunks.push("Cancellation requested by user.\n");
        job.stopSandbox();
    }

    return NextResponse.json(buildRunSnapshot(job));
}
