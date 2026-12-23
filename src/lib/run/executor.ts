import { originOf } from "@/lib/ownership/confirmation";
import { ownHostsOfSite } from "@/lib/ownership/site-hosts";
import { SITE_HOSTS_ENV_VAR } from "@/lib/run/active-gate-names";
import type { GenerationRecord, JsonReport } from "@/lib/report/types";
import { spawn } from "child_process";
import { randomUUID } from "crypto";
import { mkdir, readdir, readFile, writeFile } from "fs/promises";
import { join } from "path";
import type { ContentProfile } from "@/lib/generate/mock/types";
import { buildRunSnapshot, createEmptyProgress, plannedPlaceholders, finalizeRunJob, runJobs } from "@/lib/run/jobs";
import { proxySecrets, runEnv } from "@/lib/run/child-env";
import { authDirFor, prepareRunLogin, removeAuthState, removeStaleAuthDirs, STORAGE_STATE_ENV_VAR } from "@/lib/run/auth";
import type { LoginConfig } from "@/lib/run/auth";
import { INTERACTIVE_ENV_VAR } from "@/lib/run/interactive";
import type { RunJob } from "@/lib/run/jobs";
import { appendProcessOutput } from "@/lib/run/output";
import { buildRunSelection, estimateTestCount, extractSeedableTitles } from "@/lib/run/selection";
import { CAPPED_RUN_BUDGET_MS, DEEP_RUN_MAX_MS, FAST_RUN_MAX_MS } from "@/lib/run/run-budget";
import { createRunFolder, PLAYWRIGHT_RUNS_DIR, removeRunFolder, removeStaleRunFolders, STALE_RUN_FOLDER_MS } from "@/lib/run/run-folders";
import { removeOrphanedArtifactFolders } from "@/lib/run/persistence";
import { recheckSiteSuiteAfterRun } from "@/lib/run/stale-recheck";
import { buildTimingReporterSource, TIMING_FILE_ENV_VAR } from "@/lib/run/timing";
import { underBothNames } from "@/lib/settings";
import type { RawTiming } from "@/lib/run/timing";
import { STANDARD_RUN } from "@/lib/comprehensive/run-mode";
import { hostUnitRefusal, openAiGates, splitSuite } from "@/lib/run/split";
import { openAiSuiteNotLoaded } from "@/lib/generate/gap-fill";
import { trustedParts } from "@/lib/run/provenance";
import { startSandboxPass } from "@/lib/sandbox/run-pass";
import { buildProgressReporterSource } from "@/lib/run/progress-reporter";
import { progressLine } from "@/lib/sandbox/progress";
import { hostLimitsFor } from "@/lib/run/host-limits";
import { currentVersion } from "@/lib/version";
import { activeGateEnv, confirmationCoversHost, confirmationForRun, decideActiveGate, describeActiveGate, type ActiveRequest } from "@/lib/run/active-gate";
import { requestCapEnv, startRequestCap, withRequestCap, writeRequestCapModule } from "@/lib/run/request-cap";
import { markCapStarved } from "@/lib/run/cap-starved";
import type { RequestCap } from "@/lib/run/request-cap";
import type { RunMode } from "@/lib/comprehensive/run-mode";

export type TestAuditMode = "fast" | "deep";

const RUN_TIMEOUT_GRACE_MS = 15_000;

/**
 * TFP-296: the planned list's seed: the units' plain titles in the order the passes run them, each kept as often as the
 * selection runs it (a Continue or a rerun runs fewer). A title it can't seed is added by the reporter as it runs.
 */
function seededTitles(units: Array<{ kind: string; code: string }>, runnable: string[]): string[] {
    const left = new Map<string, number>();
    for (const title of runnable) left.set(title, (left.get(title) ?? 0) + 1);
    const ordered = [...units.filter((unit) => unit.kind !== "serial"), ...units.filter((unit) => unit.kind === "serial")];
    return ordered.flatMap((unit) => extractSeedableTitles(unit.code)).filter((title) => {
        const count = left.get(title) ?? 0;
        if (count === 0) return false;
        left.set(title, count - 1);
        return true;
    });
}

function getRunTimeoutBudget(auditMode: TestAuditMode, isLinkHeavySuite: boolean) {
    if (auditMode === "deep") {
        return {
            baseTimeout: isLinkHeavySuite ? 300_000 : 180_000,
            perExecutionBudget: isLinkHeavySuite ? 30_000 : 20_000,
            minTimeout: 240_000,
            maxTimeout: DEEP_RUN_MAX_MS,
        };
    }

    return {
        baseTimeout: 60_000,
        perExecutionBudget: isLinkHeavySuite ? 15_000 : 10_000,
        minTimeout: 120_000,
        maxTimeout: FAST_RUN_MAX_MS,
    };
}

export function calculateRunTimeout(
    code: string,
    browserProjectCount: number,
    auditMode: TestAuditMode
) {
    const estimatedExecutions = estimateTestCount(code) * browserProjectCount;
    const isLinkHeavySuite = /link health|navigation destination|link types|href|links?/i.test(code);
    const timeoutBudget = getRunTimeoutBudget(auditMode, isLinkHeavySuite);
    const timeout = timeoutBudget.baseTimeout + estimatedExecutions * timeoutBudget.perExecutionBudget;

    return Math.min(Math.max(timeout, timeoutBudget.minTimeout), timeoutBudget.maxTimeout);
}

export async function startRunJob(
    code: string,
    selectedPractices: string[],
    auditMode: TestAuditMode,
    baseUrl?: string,
    excludedTestTitles: string[] = [],
    includedTestTitles: string[] = [],
    description = "",
    contentProfile: ContentProfile | null = null,
    enableInteractive = false,
    login: LoginConfig | null = null,
    generation: GenerationRecord | null = null,
    runMode: RunMode = STANDARD_RUN,
    // Phase 43 (TFP-219, Decision 4): whether the run asks for active tests. Off unless the request says so; "ci" for a
    // CLI run, which can't ask yet (review item 3, TFP-249).
    enableActive: ActiveRequest = false
) {
    const browserProjects = ["chromium"];
    const runSelection = buildRunSelection(code, excludedTestTitles, includedTestTitles);

    if (runSelection.runnableTestCount === 0) {
        throw new Error("No remaining tests are available to run.");
    }

    // TFP-155: the suite runs as units (one file each), which Playwright hands out to its workers. TFP-157 (Decision
    // 10): how many workers, and whether they share a request cap, comes from the host, for Standard and Comprehensive
    // alike (replacing Phase 35 Decision 2's one worker and Standard's fixed 4 or 2). The data-changing tests run in the
    // serial group, on one worker, after the rest (TFP-156, Decision 9).
    // Phase 45 (TFP-230, review item 3): a suite OpenAI wrote is the model's whole, imports and top-level code included,
    // so it runs in the sandbox entire. The run knows it from the generation record sent with it.
    // Owner decision (2026-11-29): only what the server generated and recorded for this site runs on the host
    // (provenance.ts); anything else, a client's suite, a hand edit or an OpenAI suite sent without its record, runs in
    // the sandbox. The generation record isn't trusted for that: it comes from the client too.
    const trusted = await trustedParts(baseUrl);
    const units = splitSuite(code, { wholeSuiteModelWritten: generation?.generatedBy === "openai", trusted });
    // TFP-319 (planning session, 2026-12-11): a suite OpenAI wrote, by its record or by its describe, isn't loaded when
    // its gate is closed for the run: its describe's own code runs as the file loads, past its test.skip.
    const gatesOfOpenAi = openAiGates(code);
    const openAiNotLoaded = generation?.generatedBy === "openai" || gatesOfOpenAi.length > 0 ? openAiSuiteNotLoaded(gatesOfOpenAi, enableInteractive, generation?.model ?? "unknown model") : null;
    // TFP-220 (Decision 3): the site's confirmation, read once as the run starts, gives both the host's row (the caps are
    // lifted on a host it covers while it is valid, replacing TFP-157's stub) and, with TFP-219 (Decisions 4, 7 and 8),
    // the active gate. The run keeps that copy (Decision 1). A closed gate never stops the run.
    const confirmation = await confirmationForRun(baseUrl);
    const hostLimits = hostLimitsFor(baseUrl, { ownershipConfirmed: confirmationCoversHost(confirmation, baseUrl) });
    const activeGate = decideActiveGate(enableActive, baseUrl, confirmation);
    const siteOrigin = activeGate.open ? originOf(baseUrl) : null;
    const siteHosts = siteOrigin ? [...(await ownHostsOfSite(siteOrigin))].filter((host) => !activeGate.coveredHosts.includes(host)) : [];
    const workerCount = hostLimits.workers;
    const estimatedExecutions = estimateTestCount(code) * browserProjects.length;
    // Ruling 5 (decided by ruling 4 amended, 2026-10-28; TFP-264): a capped run's budget is 60 minutes, as the cap,
    // not the suite's size, sets how long it takes.
    const runTimeout = hostLimits.row === "capped" ? CAPPED_RUN_BUDGET_MS : calculateRunTimeout(
        code,
        browserProjects.length,
        auditMode
    );

    const runsDir = PLAYWRIGHT_RUNS_DIR;
    await mkdir(runsDir, { recursive: true });
    const runId = randomUUID();

    // TFP-222: the run in a folder of its own (run-<id>), with a config whose testDir is that folder, so Playwright's
    // start-up walk sees only this run's files: another run's folder made or removed meanwhile can't fail it. The
    // folder holds the spec, the reporters, the report, the timing file and the login state; the artifacts stay where
    // they were (artifacts-<id>), which persistence reads. Removed when the run is finalized.
    const runFolders = [...runJobs.keys()].map((id) => `run-${id}`);
    await removeStaleRunFolders(runsDir, (name, ageMs) => /^(run|gap|recheck)-/.test(name) && !runFolders.includes(name) && ageMs > STALE_RUN_FOLDER_MS);
    await removeOrphanedArtifactFolders(runsDir, [...runJobs.keys()]);
    // TFP-156: the serial group runs in a second pass, from a folder of its own the first pass's config leaves out.
    const { dir: runDir, config: configFile } = await createRunFolder(runsDir, `run-${runId}`, ", testIgnore: ['serial/**']");

    // TFP-092: log in once, before any test starts. A failure throws a named
    // RunLoginError and the run never starts - there is no fallback to an
    // unauthenticated run. The state file is per-run, outside the evidence
    // directory, and removed when the run's process closes (or right here if
    // the run never starts). Any left behind by a crashed run are swept first:
    // at the top level (before TFP-222) and in every run's folder.
    const active = [...runJobs.keys()];
    await removeStaleAuthDirs(runsDir, active);
    for (const entry of await readdir(runsDir).catch(() => [] as string[])) {
        if (entry.startsWith("run-")) await removeStaleAuthDirs(join(runsDir, entry), active);
    }
    const authDir = login ? authDirFor(runDir, runId) : null;
    const preparedLogin = login ? await prepareRunLogin(login, runDir, runId).catch(async (error: unknown) => {
        await removeRunFolder(runDir);
        throw error;
    }) : null;
    const storageStateFile = preparedLogin?.stateFile ?? null;
    // TFP-157: on a capped host, the slot server all the run's workers take their requests' slots from, and the module
    // the units import in place of @playwright/test to take them. Closed once the run is finalized.
    const requestCap: RequestCap | null = hostLimits.requestsPerSecond ? await startRequestCap(hostLimits.requestsPerSecond) : null;
    if (requestCap) await writeRequestCapModule(runDir);
    const capped = (unitCode: string, unitDir: string) => (requestCap ? withRequestCap(unitCode, unitDir, runDir) : unitCode);
    // The whole suite, as generated: what persistence saves and the stale re-check reads. Not a .spec.ts, so Playwright
    // runs the units beside it, not this.
    const testFile = join(runDir, `suite-${runId}.ts`);
    const jsonReportFile = join(runDir, `report-${runId}.json`);
    const reporterFile = join(runDir, `progress-reporter-${runId}.cjs`);
    // TFP-211: a second reporter records where the time goes, so the generated suite stays as it is.
    const timingReporterFile = join(runDir, `timing-reporter-${runId}.cjs`);
    const timingFile = join(runDir, `timing-${runId}.json`);
    const artifactDir = join(runsDir, `artifacts-${runId}`);

    await writeFile(testFile, code, "utf8");
    // Phase 45 (TFP-230, Decision 1, review item 6): the model-written tests run in the sandbox, never here. The sandbox
    // unit is never written to a host folder, and a host unit that still holds a model-written test is refused before
    // anything starts: there's no path that runs one on the host.
    const sandboxUnit = units.find((unit) => unit.kind === "sandbox") ?? null;
    const parallelUnits = units.filter((unit) => unit.kind !== "serial" && unit.kind !== "sandbox");
    const serialUnit = units.find((unit) => unit.kind === "serial") ?? null;
    const refusal = hostUnitRefusal(units, trusted);
    if (refusal) {
        await removeRunFolder(runDir);
        throw new Error(refusal);
    }
    for (const unit of parallelUnits) await writeFile(join(runDir, unit.name), capped(unit.code, runDir), "utf8");
    const serialFolder = serialUnit ? await createRunFolder(runDir, "serial") : null;
    if (serialUnit && serialFolder) await writeFile(join(serialFolder.dir, serialUnit.name), capped(serialUnit.code, serialFolder.dir), "utf8");
    await writeFile(reporterFile, buildProgressReporterSource(), "utf8");
    await writeFile(timingReporterFile, buildTimingReporterSource(), "utf8");
    await mkdir(artifactDir, { recursive: true });

    const playwrightCli = join(
        process.cwd(),
        "node_modules",
        "playwright",
        "cli.js"
    );

    const job: RunJob = {
        id: runId,
        status: "running",
        cancellationRequested: false,
        createdAt: Date.now(),
        finishedAt: null,
        pendingOutput: "",
        outputChunks: [],
        // TFP-296: the planned list seeded with the runnable tests, in the order they run (the read-only units, then the
        // serial group), so a second pass's tests are listed from the start.
        progress: { ...createEmptyProgress(runSelection.runnableTestCount * browserProjects.length), plannedExecutions: plannedPlaceholders(seededTitles(units, runSelection.runnableTitles), browserProjects.length) },
        activeExecutions: new Map(),
        process: null,
        testFile,
        jsonReportFile,
        reporterFile,
        timingReporterFile,
        timingFile,
        artifactDir,
        runDir,
        baseUrl,
        description,
        auditMode,
        selectedPractices,
        contentProfile,
        enableInteractive,
        activeGate,
        login,
        generation,
        runMode,
        workerCount,
        hostLimits,
        producedBy: currentVersion(),
        requestCap: null,
        // TFP-309: a proxy password the run passes on is a secret too.
        redactions: [...(preparedLogin?.secrets ?? []), ...proxySecrets()],
        artifactFiles: new Map(),
        result: null,
    };

    // Phase 42 (TFP-202): only what the run needs, never Mr Onion's own environment (keys, tokens,
    // settings) - a run can hold tests a model wrote (gap tests, candidates, promoted entries).
    const childEnv = runEnv({
        // Always set, never inherited: skipped-by-default interactive tests
        // (journeys) run only when this run explicitly asked.
        [INTERACTIVE_ENV_VAR]: enableInteractive ? "1" : "0",
        // TFP-219 (review item 2): likewise always set, from the run's request and its confirmation, never inherited.
        ...activeGateEnv(activeGate),
        // TFP-297: the site's own hosts its crawl recorded and the gate doesn't cover, for the guard's notes.
        [SITE_HOSTS_ENV_VAR]: siteHosts.join(","),
        PLAYWRIGHT_JSON_OUTPUT_FILE: jsonReportFile,
        [TIMING_FILE_ENV_VAR]: timingFile,
        FORCE_COLOR: "0",
        HOME:
            process.env.HOME ??
            process.env.USERPROFILE ??
            process.cwd(),
        // Likewise never inherited: only this run's own login state, if any.
        ...(storageStateFile ? { [STORAGE_STATE_ENV_VAR]: storageStateFile } : {}),
        ...(requestCap && hostLimits.siteDomain !== null ? requestCapEnv(requestCap, hostLimits.siteDomain) : {}),
    });

    // TFP-156 (Decision 9): the read-only units first, on the run's workers; then the serial group, on one worker, so its
    // tests run one at a time and none alongside a read-only test. Two Playwright runs, each with its own report, timing
    // file and artifact folder (a run clears its output folder as it starts), merged into the run's own after the last.
    // Not Playwright's project dependencies: a dependent project doesn't run once any test it depends on fails.
    // A pass the run's selection leaves empty is skipped: Playwright would report "No tests found" as an error.
    const selects = (unitCodes: string[]) => unitCodes.some((unitCode) => buildRunSelection(unitCode, excludedTestTitles, includedTestTitles).runnableTestCount > 0);
    const passes = [
        ...(selects(parallelUnits.map((unit) => unit.code)) || (!serialUnit && !sandboxUnit) ? [{ config: configFile, workers: workerCount, output: artifactDir, report: jsonReportFile, timing: timingFile }] : []),
        ...(serialFolder && serialUnit && selects([serialUnit.code]) ? [{ config: serialFolder.config, workers: 1, output: join(artifactDir, "serial"), report: join(runDir, `report-${runId}-serial.json`), timing: join(runDir, `timing-${runId}-serial.json`) }] : []),
    ];
    const spawnPass = (pass: (typeof passes)[number]) => spawn(
        process.execPath,
        [
            playwrightCli,
            "test",
            "--config",
            pass.config,
            `--reporter=${reporterFile},${timingReporterFile},json`,
            "--timeout=30000",
            `--output=${pass.output.replace(/\\/g, "/")}`,
            `--workers=${pass.workers}`,
            ...(runSelection.grepPattern ? [`--grep=${runSelection.grepPattern}`] : []),
            ...(runSelection.grepInvertPattern ? [`--grep-invert=${runSelection.grepInvertPattern}`] : []),
            ...browserProjects.flatMap((project) => [`--project=${project}`]),
        ],
        {
            cwd: process.cwd(),
            env: { ...childEnv, ...underBothNames({ PLAYWRIGHT_JSON_OUTPUT_FILE: pass.report, [TIMING_FILE_ENV_VAR]: pass.timing }) },
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        }
    );
    const attach = (child: ReturnType<typeof spawnPass>) => {
        child.stdout?.setEncoding("utf8");
        child.stderr?.setEncoding("utf8");
        child.stdout?.on("data", (chunk: string) => appendProcessOutput(job, chunk));
        child.stderr?.on("data", (chunk: string) => appendProcessOutput(job, chunk));
        child.on("error", (error) => {
            job.outputChunks.push(`${error.message}\n`);
        });
    };

    // A run whose selected tests are all model-written has no host pass: it goes straight to the sandbox's.
    const first = passes.length > 0 ? spawnPass(passes[0]) : null;
    job.process = first;
    runJobs.set(runId, job);
    job.outputChunks.push(
        `Run budget: up to ${Math.round(runTimeout / 1000)}s for ~${estimatedExecutions} execution(s) across ${browserProjects.length} browser project(s) in ${auditMode} mode.\n`
    );
    // TFP-157 (Decision 11): the worker count, the host's row, and why.
    job.outputChunks.push(`Host limits: ${hostLimits.note}\n`);
    job.outputChunks.push(`Active gate: ${describeActiveGate(activeGate)}.\n`);
    // TFP-155: how the suite was split, and how many workers take its units.
    const pageUnits = parallelUnits.filter((unit) => unit.kind === "page").length;
    job.outputChunks.push(
        `Split into ${parallelUnits.length} unit file(s) (${pageUnits} page(s), ${parallelUnits.length - pageUnits} other), run by ${workerCount} worker(s).\n`
    );
    if (serialUnit) {
        job.outputChunks.push("The serial group (data-changing tests) runs after them, one test at a time (Decision 9).\n");
    }
    if (sandboxUnit) {
        job.outputChunks.push("The model-written tests run after them, in the Docker sandbox only (Phase 45).\n");
    }
    if (first) attach(first);

    let forceStopTimer: NodeJS.Timeout | null = null;

    // One budget for both passes: the timer stops whichever is running.
    const budgetEndsAt = Date.now() + runTimeout;
    const timeoutId = setTimeout(() => {
        const child = job.process;
        if (job.status === "running" && child && child.exitCode === null) {
            job.cancellationRequested = true;
            job.outputChunks.push(
                `Run timed out after ${Math.round(runTimeout / 1000)}s and Mr Onion requested a graceful stop.\n`
            );
            child.kill("SIGINT");

            forceStopTimer = setTimeout(() => {
                if (job.status === "running" && child.exitCode === null) {
                    child.kill("SIGTERM");
                    job.outputChunks.push("Playwright did not stop in time, so Mr Onion forced termination.\n");
                }
            }, RUN_TIMEOUT_GRACE_MS);
        }
    }, runTimeout);

    let passIndex = 0;
    const onClose = () => {
        appendProcessOutput(job, "", true);
        passIndex += 1;
        if (passIndex < passes.length && !job.cancellationRequested) {
            const next = spawnPass(passes[passIndex]);
            job.process = next;
            attach(next);
            next.on("close", onClose);
            return;
        }
        clearTimeout(timeoutId);
        if (forceStopTimer) {
            clearTimeout(forceStopTimer);
        }
        // TFP-264: on a capped host, the failures the cap starved are marked before the stale re-check reads the
        // report's failures (a starved test isn't one). The re-check has no timing reporter, so its re-runs aren't judged.
        const markStarved = () => (requestCap ? markCapStarved(jsonReportFile, timingFile).catch(() => 0) : Promise.resolve(0));
        // Phase 45 (TFP-230): the model-written tests, in the sandbox, inside what is left of the run's budget. Its report
        // joins the host passes' in the merge; with no sandbox, each of its tests is Not run with the reason.
        const sandboxReport = join(runDir, `report-${runId}-sandbox.json`);
        // Its timing too, merged with the host passes', so the starved rule covers sandboxed failures (owner, 2026-11-29).
        const sandboxTiming = join(runDir, `timing-${runId}-sandbox.json`);
        const sandboxSelection = { grep: runSelection.grepPattern, grepInvert: runSelection.grepInvertPattern };
        const sandboxPass = !sandboxUnit || !selects([sandboxUnit.code])
            ? Promise.resolve([] as string[])
            : startSandboxPass(job, budgetEndsAt, {
                code: sandboxUnit.code,
                ...(sandboxUnit.unrecorded ? { unrecorded: true } : {}),
                baseUrl: baseUrl ?? "",
                reportFile: sandboxReport,
                artifactDir,
                redactions: job.redactions,
                timingFile: sandboxTiming,
                storageState: storageStateFile,
                env: underBothNames({ [INTERACTIVE_ENV_VAR]: enableInteractive ? "1" : "0" }),
                // The run's selection, as the host's passes get it.
                selection: sandboxSelection,
                // TFP-230 (owner, 2026-11-30): its live progress, each event parsed and redacted (progress.ts), then written
                // out again by Mr Onion for the host's own progress reader: never the container's text.
                onProgress: (event) => appendProcessOutput(job, `${progressLine(event)}
`),
                // TFP-230 (owner, 2026-11-29): the same cap as the host's passes, its slot server relayed into the sandbox.
                ...(requestCap && hostLimits.siteDomain !== null ? { requestCap: (() => {
                    const capEnv = requestCapEnv(requestCap, hostLimits.siteDomain);
                    return { url: requestCap.url, token: requestCap.token, perSecond: requestCap.stats().perSecond, siteDomain: hostLimits.siteDomain, notJudgedTitles: capEnv.MRONION_NOT_JUDGED_TITLES, notJudgedReason: capEnv.MRONION_NOT_JUDGED_REASON };
                })() } : {}),
            }, openAiNotLoaded);
        void sandboxPass.then((extra) => mergePasses([...passes.map((pass) => pass.report), ...extra], jsonReportFile, [...passes.map((pass) => pass.timing), ...(extra.length > 0 ? [sandboxTiming] : [])], timingFile))
            .then(markStarved)
            // Phase 42 (TFP-191): failing reused tests on a page that changed are regenerated and re-run
            // first, with this run's login state, so the report has only the re-run's results.
            // Ruling 5: on a capped host the re-check has what is left of the run's 60 minutes, not 60 more.
            .then(() => recheckSiteSuiteAfterRun(job, { env: childEnv, workerCount, browserProjects, timeoutMs: hostLimits.row === "capped" ? Math.max(1000, budgetEndsAt - Date.now()) : runTimeout, prepare: (code, dir) => capped(code, dir) }))
            .catch((error: unknown) => {
                job.outputChunks.push(`Site suite: the failing reused tests' pages could not be read again (${error instanceof Error ? error.message : String(error)}); their failures stand.\n`);
            })
            .finally(async () => {
                if (requestCap) {
                    job.requestCap = requestCap.stats();
                    // TFP-265 (ruling 3): slots given and requests that gave up apart; "took a slot" counted both.
                    job.outputChunks.push(`Request cap: ${job.requestCap.granted} slot(s) given; ${job.requestCap.gaveUp} request(s) gave up waiting when their test ended; ${job.requestCap.waited} request(s) waited for a slot, the ones given one ${Math.round(job.requestCap.waitedMs / 1000)} s in all.\n`);
                    await requestCap.close();
                }
                void removeAuthState(authDir);
                // Phase 49 item 40: a save that fails is said here, not left unhandled (under `mr-onion run`, an
                // unhandled rejection is a crash, exit 2). The run's result stays in memory; job.saving tells whoever waits.
                void finalizeRunJob(job).catch((error: unknown) => {
                    console.error(`Mr Onion: run ${job.id} couldn't be saved: ${error instanceof Error ? error.message : String(error)}`);
                });
            });
    };
    if (first) first.on("close", onClose);
    else setImmediate(onClose);

    return buildRunSnapshot(job);
}

type ReportStats = { startTime?: string; duration?: number; expected?: number; unexpected?: number; flaky?: number; skipped?: number };

/**
 * TFP-156: the passes' JSON reports and timing files, merged into the run's own, in pass order (the read-only units,
 * then the serial group). A pass that wrote nothing adds nothing; a single pass that wrote the run's own files is left
 * as it is.
 */
export async function mergePasses(reports: string[], report: string, timings: string[], timing: string) {
    if (reports.length > 1 || reports[0] !== report) {
        const found = (await Promise.all(reports.map((file) => readFile(file, "utf8").then((text) => JSON.parse(text) as JsonReport & { stats?: ReportStats }).catch(() => null))))
            .filter((entry): entry is JsonReport & { stats?: ReportStats } => entry !== null);
        if (found.length > 0) {
            const stats = found.map((entry) => entry.stats ?? {});
            const starts = stats.map((entry) => Date.parse(entry.startTime ?? "")).filter((value) => Number.isFinite(value));
            const ends = stats.map((entry) => Date.parse(entry.startTime ?? "") + (entry.duration ?? 0)).filter((value) => Number.isFinite(value));
            const total = (key: "expected" | "unexpected" | "flaky" | "skipped") => stats.reduce((sum, entry) => sum + (entry[key] ?? 0), 0);
            const span = starts.length > 0 ? { startTime: new Date(Math.min(...starts)).toISOString(), duration: Math.max(...ends) - Math.min(...starts) } : {};
            await writeFile(report, JSON.stringify({
                ...found[0],
                suites: found.flatMap((entry) => entry.suites ?? []),
                errors: found.flatMap((entry) => entry.errors ?? []),
                stats: { ...stats[0], ...span, expected: total("expected"), unexpected: total("unexpected"), flaky: total("flaky"), skipped: total("skipped") },
            }), "utf8");
        }
    }
    if (timings.length > 1 || timings[0] !== timing) {
        const found = (await Promise.all(timings.map((file) => readFile(file, "utf8").then((text) => JSON.parse(text) as RawTiming).catch(() => null))))
            .filter((entry): entry is RawTiming => entry !== null);
        if (found.length > 0) await writeFile(timing, JSON.stringify({ version: 1, tests: found.flatMap((entry) => entry.tests) }), "utf8");
    }
}
