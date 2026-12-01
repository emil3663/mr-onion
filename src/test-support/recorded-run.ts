/**
 * Phase 45 (TFP-230, owner decision 2026-11-29): only what the server generated and recorded runs on the host
 * (src/lib/run/provenance.ts). A test that hands a run a suite it wrote, standing in for one the server generated, and
 * tests what happens on the host, records that suite first, as a generation does, with the real recordProvenance.
 * Imported lazily, so the test's own data folder (set before its imports) is the one recorded in.
 */
type StartRunJob = typeof import("../lib/run/executor.ts").startRunJob;

export async function startRecordedRun(...args: Parameters<StartRunJob>): ReturnType<StartRunJob> {
    const { startRunJob } = await import("../lib/run/executor.ts");
    const { recordProvenance } = await import("../lib/run/provenance.ts");
    const [code, , , baseUrl] = args;
    if (!baseUrl) throw new Error("startRecordedRun: a recorded run needs its address, as the server's record is per site");
    await recordProvenance(baseUrl, code);
    return startRunJob(...args);
}
