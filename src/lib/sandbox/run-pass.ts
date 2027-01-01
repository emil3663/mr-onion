/**
 * Phase 45 (TFP-230, Decisions 1, 4 and 5): a run's model-written tests (split.ts's sandbox unit), run in the sandbox,
 * their results back as a Playwright JSON report the run merges with its host passes.
 *
 * The three conditions from Gate A's D28 review, which this is where they're met:
 * 1. an attachment's path in the sandbox's report is the container's (/sandbox/out/...): it's mapped to a path in the
 *    output folder and read through readSandboxOutput into the run's own artifacts folder. A path anywhere else is
 *    dropped, never resolved on the host;
 * 2. the report is redacted with the run's secrets before it's written (and the copied files are scrubbed with the
 *    run's other artifacts, by a scan that doesn't follow links: redact.ts);
 * 3. the container's environment is an explicit allow-list: SANDBOX_ENV_ALLOWED, nothing else a caller holds.
 *
 * Decision 5: with no Docker, or the image or proxy unable to start, every test in the unit is Not run with the reason,
 * in a report built from the unit's parsed titles. The unit's code is never loaded on the host: a describe's body runs
 * when Playwright loads a file, so even a skipped spec would run model-written code.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { originOf, urlsTheCrawlRecorded } from "@/lib/ownership/confirmation";
import type { JsonReport, JsonSuite, JsonTestResult } from "@/lib/report/types";
import { buildRedactor, redactDeep, type Redactor } from "@/lib/run/redact";
import { countsAgainstCap } from "@/lib/run/host-limits";
import { buildTimingReporterSource, TIMING_FILE_ENV_VAR } from "@/lib/run/timing";
import { REQUEST_CAP_MODULE, withRequestCap } from "@/lib/run/request-cap";
import { parseTestUnits, playwrightTitle } from "@/lib/site-suites/units";
import type { ProxyConnections, RelayConnections } from "./connections";
import { describeRefusal, mrOnionOwnPorts, sandboxAllowList, showEndpoint, type SandboxAllowList, type SandboxRefusal } from "./network";
import { readSandboxOutput, SANDBOX_OUTPUT_MAX_BYTES } from "./output";
import type { OutputCap } from "./output-watch";
import { runInSandbox, SANDBOX_ENV_ALLOWED, SANDBOX_OUTPUT_CAPPED, SANDBOX_PROGRESS_REPORTER, SANDBOX_PROXY, SANDBOX_TIMING_FILE, SANDBOX_TIMING_REPORTER } from "./sandbox";
import { sandboxProgressReader, type SandboxProgressEvent, type SandboxTestStatus } from "./progress";
import { buildProgressReporterSource } from "@/lib/run/progress-reporter";

/** Re-exported: the list lives with runInSandbox, which enforces it (sandbox.ts). */
export { SANDBOX_ENV_ALLOWED };


const CONTAINER_OUT = "/sandbox/out/";

export interface SandboxPassOptions {
    /** The sandbox unit's code (split.ts). */
    code: string;
    baseUrl: string;
    /** Where the pass's JSON report is written, for mergePasses. */
    reportFile: string;
    /** The run's artifacts folder: attachments are copied under its `sandbox/` folder. */
    artifactDir: string;
    redactions: string[];
    timeoutMs: number;
    storageState?: string | null;
    env?: Partial<Record<(typeof SANDBOX_ENV_ALLOWED)[number], string>>;
    /** The run's selection (selection.ts's grep patterns): a test the run leaves out isn't run here either. */
    selection?: { grep?: string | null; grepInvert?: string | null };
    /** TFP-230: where the sandbox's timing (each test's steps) is written on the host, so the starved rule can read it. */
    timingFile?: string;
    /** The tester stopping the run: the sandbox's container is removed, and its tests are Not run, stopped. */
    signal?: AbortSignal;
    /** Tests only: the allowed set, in place of the one read from the site's crawls. */
    network?: SandboxAllowList;
    /**
     * TFP-230 (owner, 2026-11-29): a capped host's request cap, shared with the host's passes. Its slot server is
     * relayed into the sandbox as one more allowed endpoint, its port only, and the capped host gets at most `perSecond`
     * connections at once through the proxy (the slot count), so a test that ignores the fixture is bounded too.
     */
    requestCap?: { url: string; token: string; perSecond: number; siteDomain: string; notJudgedTitles: string; notJudgedReason: string };
    /**
     * TFP-230 (owner, 2026-11-30): each progress event the sandbox's reporter wrote, once it parsed against the schema
     * and was redacted (progress.ts). Live progress only: the report decides the results when it comes back.
     */
    onProgress?: (event: SandboxProgressEvent) => void;
    /** TFP-319 (finding 31): the server has no record of the suite, so all of it is here (split.ts): said when it's Not run. */
    unrecorded?: true;
    /** Tests only: the Docker CLI and its environment, and a smaller output cap (TFP-322). */
    docker?: string;
    dockerEnv?: NodeJS.ProcessEnv;
    outputCap?: OutputCap;
}

/** TFP-319 (finding 31): why a suite's own tests are in the sandbox, added to Docker's reason when it isn't there. */
const UNRECORDED_SUITE = "Mr Onion has no record of generating this suite's top-level code (edited, older than its last 20 generations, saved before this release, or from a saved run), so all of it runs in the sandbox: generate it again to run its own tests on the host";

export interface SandboxPassResult {
    ran: boolean;
    /** For the run's output: what ran where, what was refused, what was dropped. */
    notes: string[];
    refused: SandboxRefusal[];
}

/** Only the allowed names, each a plain value (Gate A's condition 3). */
export function sandboxEnv(env: Record<string, string | undefined> = {}): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [name, value] of Object.entries(env)) {
        if (!(SANDBOX_ENV_ALLOWED as readonly string[]).includes(name)) throw new Error(`sandbox: ${name} isn't one of the settings a sandbox run is given (${SANDBOX_ENV_ALLOWED.join(", ")})`);
        if (value !== undefined) out[name] = value;
    }
    return out;
}

/** Whether the run's selection keeps a test (as Playwright's --grep and --grep-invert match its title path). */
function selected(path: string, selection?: { grep?: string | null; grepInvert?: string | null }) {
    if (selection?.grep && !new RegExp(selection.grep).test(path)) return false;
    if (selection?.grepInvert && new RegExp(selection.grepInvert).test(path)) return false;
    return true;
}

/**
 * A report with every test of the unit the run kept Not run, with the reason; built from the unit's parsed titles,
 * never run, each as Playwright reports it, its id kept (TFP-319 part 4). A test the run's selection leaves out isn't listed, as it wouldn't be had it run.
 */
export function notRunReport(code: string, reason: string, selection?: { grep?: string | null; grepInvert?: string | null }, finished?: FinishedBeforeStop): JsonReport {
    const root: JsonSuite = { title: "sandbox.spec.ts", specs: [], suites: [] };
    const stats = { duration: 0, expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
    for (const unit of parseTestUnits(code)) {
        // As Playwright's --grep sees it, the id included: selection.ts's patterns are the titles as written (part 2's review).
        if (!selected([...unit.describe, playwrightTitle(unit)].join(" "), selection)) continue;
        let suite = root;
        for (const title of unit.describe) {
            let next = (suite.suites ?? []).find((child) => child.title === title);
            if (!next) {
                next = { title, specs: [], suites: [] };
                (suite.suites ??= []).push(next);
            }
            suite = next;
        }
        const ended = finished?.take(playwrightTitle(unit));
        if (ended && ended.status !== "skipped" && ended.status !== "interrupted") {
            // TFP-230 (owner, 2026-11-30): after a stop, a test that finished keeps its result, from the progress lines.
            const passed = ended.status === "passed";
            stats[passed ? "expected" : "unexpected"]++;
            const errors = passed ? [] : [{ message: `${ended.status === "timedOut" ? "Timed out" : "Failed"} in the sandbox before the run was stopped (from its progress lines: no report came back)` }];
            suite.specs.push({ title: playwrightTitle(unit), id: unit.key, tests: [{ projectName: "chromium", status: passed ? "expected" : "unexpected", annotations: [{ type: "progress-lines", description: FROM_PROGRESS_LINES }], results: [{ status: ended.status, duration: ended.duration, retry: 0, errors }] }] });
            continue;
        }
        stats.skipped++;
        suite.specs.push({ title: playwrightTitle(unit), id: unit.key, tests: [{ projectName: "chromium", status: "skipped", annotations: [{ type: "skip", description: reason }], results: [{ status: "skipped", duration: 0, retry: 0, errors: [] }] }] });
    }
    return { suites: [root], errors: [], stats };
}

/** The record a stopped pass's finished tests carry: their results came from the progress lines, not a report. */
export const FROM_PROGRESS_LINES = "the run was stopped, so the sandbox's report never came back: this result is from its progress lines";

/** The tests that ended before a stop, by title, in the order they ended (a title can be more than one test's). */
export interface FinishedBeforeStop {
    take(title: string): { status: SandboxTestStatus; duration: number } | undefined;
}

export function finishedBeforeStop(events: SandboxProgressEvent[], redact: (text: string) => string, code: string): FinishedBeforeStop {
    // A title two of the unit's tests share can't say which one finished: neither takes a result (the review).
    const count = new Map<string, number>();
    // By the title the reporter sends, its id included (finding 17).
    for (const unit of parseTestUnits(code)) count.set(redact(playwrightTitle(unit)), (count.get(redact(playwrightTitle(unit))) ?? 0) + 1);
    const byTitle = new Map<string, Array<{ status: SandboxTestStatus; duration: number }>>();
    for (const event of events) {
        if (event.type !== "test-end") continue;
        byTitle.set(event.title, [...(byTitle.get(event.title) ?? []), { status: event.status, duration: event.duration }]);
    }
    return { take: (title) => (count.get(redact(title)) === 1 ? byTitle.get(redact(title))?.shift() : undefined) };
}

/**
 * runSandboxPass, and if it fails before or after the sandbox (a setting refused, the report unreadable, a copy that
 * can't be written), its tests are still in the report, Not run with why: a failure never drops them (the
 * fresh-context review of TFP-230).
 */
export async function runSandboxPassOrNotRun(options: SandboxPassOptions): Promise<SandboxPassResult> {
    try {
        return await runSandboxPass(options);
    } catch (error) {
        // Redacted: an error can quote what the container sent back (a parse error quotes the report; the review).
        const message = buildRedactor(options.redactions).redact((error instanceof Error ? error.message : String(error)).split("\n")[0]).slice(0, 300);
        const why = `sandbox: the model-written tests couldn't be run (${message})`;
        await writeFile(options.reportFile, JSON.stringify(notRunReport(options.code, why, options.selection)), "utf8");
        return { ran: false, notes: [`Sandbox: the model-written tests are Not run: ${why}.`], refused: [] };
    }
}

/** The run's side of the sandbox pass: what the executor needs of its job. */
export interface SandboxPassJob {
    outputChunks: string[];
    cancellationRequested: boolean;
    stopSandbox?: () => void;
}

/**
 * TFP-230: the executor's sandbox pass, after the host's. The tester's stop reaches it (`job.stopSandbox`: the
 * job's process is the finished host pass's by then). It's Not run when the run was stopped before it began, or
 * when the run's budget is spent: the budget is a hard limit, so the pass gets only what's left of it. Resolves
 * to the report files to merge with the host passes'.
 */
export function startSandboxPass(job: SandboxPassJob, budgetEndsAt: number, options: Omit<SandboxPassOptions, "timeoutMs" | "signal">, notLoaded: { reason: string; why: string } | null = null): Promise<string[]> {
    const stop = new AbortController();
    job.stopSandbox = () => stop.abort();
    const budgetLeft = budgetEndsAt - Date.now();
    const notRun = async (why: string, note = `Sandbox: the model-written tests are Not run: ${why}.`) => {
        await writeFile(options.reportFile, JSON.stringify(notRunReport(options.code, why, options.selection)), "utf8");
        job.outputChunks.push(`${note}\n`);
        return [options.reportFile];
    };
    // TFP-319: a suite whose gate is closed for the run is never loaded (openAiSuiteNotLoaded).
    const pass = notLoaded
        ? notRun(notLoaded.reason, `Sandbox: not loaded: ${notLoaded.why}; its tests are Not run: ${notLoaded.reason}.`)
        : job.cancellationRequested
        ? notRun("stopped: the run was stopped before the sandbox's tests began")
        : budgetLeft < 5_000
            ? notRun("the run's time budget was spent before the sandbox's tests began")
            : runSandboxPassOrNotRun({ ...options, timeoutMs: budgetLeft, signal: stop.signal }).then((outcome) => {
                for (const note of outcome.notes) job.outputChunks.push(`${note}\n`);
                return [options.reportFile];
            });
    void pass.finally(() => { job.stopSandbox = undefined; });
    return pass;
}

/**
 * TFP-319 (finding 19): the most copied out of one sandbox pass, all its attachments together, into the data folder that
 * keeps the run. Each file was already capped (64 MiB, readSandboxOutput); 2,000 of them weren't. One failing test's
 * trace, video and screenshot are a few MiB, so a pass of a hundred failing tests fits.
 */
export const SANDBOX_COPY_MAX_BYTES = 1024 * 1024 * 1024;

/**
 * Every result's attachments, each mapped into the output folder and copied, or dropped with a note (condition 1). Each
 * is read with what's left of `totalBytes` as its limit (finding 19), so past it one is dropped, and a smaller one that
 * still fits is kept.
 */
export async function bringAttachments(report: JsonReport, outputDir: string, artifactDir: string, notes: string[], totalBytes: number = SANDBOX_COPY_MAX_BYTES) {
    // The files Mr Onion writes there itself (TFP-316's review): an attachment never replaces one, in any letter case.
    const reserved = new Set([PROGRESS_LINES_FILE, CONNECTION_LOG_FILES.proxy, CONNECTION_LOG_FILES.relay].map((name) => join(artifactDir, "sandbox", name).toLowerCase()));
    const results: JsonTestResult[] = [];
    const walk = (suites: JsonSuite[] | undefined) => {
        for (const suite of suites ?? []) {
            for (const spec of suite.specs ?? []) for (const test of spec.tests ?? []) results.push(...(test.results ?? []));
            walk(suite.suites);
        }
    };
    walk(report.suites);
    let dropped = 0;
    let left = totalBytes;
    for (const result of results) {
        const kept: NonNullable<JsonTestResult["attachments"]> = [];
        for (const attachment of result.attachments ?? []) {
            if (!attachment.path) {
                kept.push(attachment);
                continue;
            }
            const path = attachment.path.replace(/\\/g, "/");
            const relative = path.startsWith(CONTAINER_OUT) ? path.slice(CONTAINER_OUT.length) : null;
            const read = relative ? await readSandboxOutput(outputDir, relative, Math.min(SANDBOX_OUTPUT_MAX_BYTES, left)) : { ok: false as const, reason: `${attachment.name ?? "an attachment"}: not a path in the output folder` };
            if (!read.ok) {
                dropped++;
                notes.push(`Sandbox: an attachment wasn't kept: ${read.reason}.`);
                continue;
            }
            const copy = join(artifactDir, "sandbox", ...relative!.split("/"));
            if (reserved.has(copy.toLowerCase())) {
                dropped++;
                notes.push(`Sandbox: an attachment wasn't kept: ${attachment.name ?? "an attachment"} has a name Mr Onion keeps for its own.`);
                continue;
            }
            await mkdir(dirname(copy), { recursive: true });
            await writeFile(copy, read.content);
            left -= read.content.length;
            kept.push({ ...attachment, path: copy });
        }
        result.attachments = kept;
    }
    return dropped;
}

/**
 * A capped run's allowed set: the slot server's port as a local pair of its own, out of the own-port refusal (the one
 * exception), and each capped pair limited at the proxy.
 */
export function cappedNetwork(built: SandboxAllowList, cap: { url: string; perSecond: number; siteDomain: string }): SandboxAllowList {
    const slotPort = Number(new URL(cap.url).port);
    return {
        ...built,
        own: built.own.filter((entry) => entry.port !== slotPort),
        local: [...built.local, { host: "localhost", port: slotPort }],
        // Owner decisions (2026-11-29): the slot count itself, so the slot server stays the only limit the starved rule
        // reads and the proxy only bounds a test that bypasses the fixture; and keyed as the slot server keys its cap, one
        // pool for the run, its members the pairs countsAgainstCap counts (the same function), so a site's hosts share it.
        limits: built.remote
            .filter((endpoint) => countsAgainstCap(`http://${showEndpoint(endpoint)}/`, cap.siteDomain))
            .map((endpoint) => ({ ...endpoint, limit: cap.perSecond, pool: "request-cap" })),
    };
}

export async function runSandboxPass(options: SandboxPassOptions): Promise<SandboxPassResult> {
    const notes: string[] = [];
    const origin = originOf(options.baseUrl);
    const recorded = origin ? await urlsTheCrawlRecorded(origin) : { pageUrls: [], requestUrls: [] };
    // A suite with no address (its tests build their own pages) has no target to allow: it runs with no network at all.
    const cap = origin ? options.requestCap : undefined;
    const slotPort = cap ? Number(new URL(cap.url).port) : null;
    // The slot server is in Mr Onion's own process, so its port is one of the own ports refused everywhere else: here,
    // and only here, it's let through, as a local pair of its own.
    const own = (await mrOnionOwnPorts()).filter((entry) => entry.port !== slotPort);
    const built = options.network ?? (origin ? sandboxAllowList({ target: options.baseUrl, ...recorded, own }) : null);
    const network: SandboxAllowList | null = built && cap && slotPort ? cappedNetwork(built, cap) : built;
    const code = cap ? withRequestCap(options.code, ".", ".") : options.code;
    const capEnv = cap && slotPort
        ? {
            MRONION_REQUEST_CAP_URL: `http://localhost:${slotPort}`,
            MRONION_REQUEST_CAP_SLOT: cap.token,
            MRONION_REQUEST_CAP_DOMAIN: cap.siteDomain,
            MRONION_REQUEST_CAP_PROXY: SANDBOX_PROXY,
            MRONION_NOT_JUDGED_TITLES: cap.notJudgedTitles,
            MRONION_NOT_JUDGED_REASON: cap.notJudgedReason,
        }
        : {};
    const redactor = buildRedactor(options.redactions);
    const redactText = (text: string) => redactor.redact(text);
    // The titles as the reporter sends them, ids included: by the id-less title, every line of an IDed test was dropped (finding 17).
    // And its begin event's limit by the unit's tests, not its distinct titles (finding 22).
    const units = parseTestUnits(options.code);
    const progress = sandboxProgressReader(new Set(units.map(playwrightTitle)), redactText, (event) => options.onProgress?.(event), units.length);
    const outputDir = await mkdtemp(join(tmpdir(), "mr-onion-sandbox-out-"));
    try {
        const result = await runInSandbox({
            specs: [{ name: "sandbox.spec.ts", content: code }],
            support: [
                ...(cap ? [{ name: REQUEST_CAP_MODULE, content: await readFile(join(process.cwd(), "src", "lib", "run", "request-cap-fixture.ts"), "utf8") }] : []),
                ...(options.timingFile ? [{ name: SANDBOX_TIMING_REPORTER, content: buildTimingReporterSource() }] : []),
                { name: SANDBOX_PROGRESS_REPORTER, content: buildProgressReporterSource() },
            ],
            onStdout: (chunk) => progress.feed(chunk),
            outputDir,
            ...(network ? { network } : {}),
            timeoutMs: options.timeoutMs,
            env: sandboxEnv({ ...options.env, ...capEnv, ...(options.timingFile ? { [TIMING_FILE_ENV_VAR]: SANDBOX_TIMING_FILE } : {}) }),
            ...(options.selection ? { selection: options.selection } : {}),
            ...(options.signal ? { signal: options.signal } : {}),
            ...(options.storageState ? { storageState: options.storageState } : {}),
            ...(options.docker ? { docker: options.docker } : {}),
            ...(options.dockerEnv ? { dockerEnv: options.dockerEnv } : {}),
            ...(options.outputCap ? { outputCap: options.outputCap } : {}),
        });
        // A stop first: a run stopped during the sandbox's set-up comes back unavailable, but it's Not run because it was stopped.
        // Not when the output cap stopped it: its tests ran, and the cap is why they're Not run (TFP-322's review).
        if (result.status === "unavailable" && options.signal?.aborted && !result.reason.startsWith(SANDBOX_OUTPUT_CAPPED)) {
            const reason = "stopped: the run was stopped before the sandbox's tests began";
            notes.push(`Sandbox: the model-written tests are Not run: ${reason}.`);
            await writeFile(options.reportFile, JSON.stringify(notRunReport(options.code, reason, options.selection)), "utf8");
            return { ran: false, notes, refused: [] };
        }
        if (result.status === "unavailable") {
            // Redacted whole, then cut, so no part of a secret is left at the cut (TFP-334).
            const why = redactText(result.reason).slice(0, 500);
            const detail = redactText(result.detail).slice(0, 400);
            const reason = options.unrecorded ? `${why}; ${UNRECORDED_SUITE}` : why;
            // TFP-334: Docker's own words can be in the reason already; said once.
            notes.push(`Sandbox: the model-written tests are Not run: ${reason}${why.includes(detail) ? "" : ` (${detail})`}.`);
            await writeFile(options.reportFile, JSON.stringify(notRunReport(options.code, reason, options.selection)), "utf8");
            return { ran: false, notes, refused: [] };
        }
        progress.end();
        await storeConnectionLogs(result, options.artifactDir, redactText, notes);
        if (progress.state.dropped > 0) notes.push(`Sandbox: ${progress.state.dropped} line(s) of the sandbox's output weren't progress events Mr Onion reads, and were dropped, never shown.`);
        const outcome = sandboxPassOutcome(result.report !== null, Boolean(options.signal?.aborted));
        if (outcome !== "report" || result.report === null) {
            const stopped = outcome === "stopped";
            const reason = stopped ? "stopped: the run was stopped before the sandbox's tests ended" : `sandbox: no report came back (${result.reportProblem ?? (result.timedOut ? "the run reached its time limit" : `exit ${result.exitCode}`)})`;
            // After a stop the progress lines are the only record of what finished: they decide those tests' results
            // (and nothing else), and are stored with the run's artifacts. Without a stop, no report means Not run.
            const finished = stopped ? finishedBeforeStop(progress.state.kept, redactText, options.code) : undefined;
            const stoppedReport = notRunReport(options.code, reason, options.selection, finished);
            await writeFile(options.reportFile, redactedJson(stoppedReport, redactor), "utf8");
            if (stopped) {
                const ended = stoppedReport.stats.expected + stoppedReport.stats.unexpected;
                await mkdir(join(options.artifactDir, "sandbox"), { recursive: true });
                await writeFile(join(options.artifactDir, "sandbox", PROGRESS_LINES_FILE), JSON.stringify({ note: FROM_PROGRESS_LINES, dropped: progress.state.dropped, events: progress.state.kept }, null, 2), "utf8");
                notes.push(`Sandbox: the run was stopped, so no report came back. ${ended} test(s) that finished before the stop are reported from the sandbox's progress lines (kept with the run's artifacts); the rest are Not run: ${reason}.`);
            } else {
                notes.push(`Sandbox: the model-written tests are Not run: ${reason}.`);
            }
            return { ran: false, notes, refused: result.refused };
        }
        // Condition 2: redacted before anything is stored, as the host's report is (jobs.ts): value by value (finding 29).
        const parsedReport = redactDeep(JSON.parse(result.report) as JsonReport, redactor);
        // TFP-319: a report holding no test, only Playwright's errors (a `.only` under forbidOnly, a file that throws as
        // it loads), would drop every test from the run's report. Each is Not run with Playwright's first error line.
        if (!holdsATest(parsedReport) && (parsedReport.errors ?? []).length > 0) {
            const first = (parsedReport.errors ?? []).map((error) => (error.message ?? "").split("\n").find((line) => line.trim() !== "") ?? "").find((line) => line !== "") ?? "no message";
            const reason = `sandbox: Playwright ran no test (${first.trim().slice(0, 200)})`;
            // Redacted before it's stored (condition 2): the titles are the model's, as the stopped branch's are.
            await writeFile(options.reportFile, redactedJson(notRunReport(options.code, reason, options.selection), redactor), "utf8");
            notes.push(`Sandbox: the model-written tests are Not run: ${reason}.`);
            return { ran: false, notes, refused: result.refused };
        }
        // The timing, read as data like everything else the container left (readSandboxOutput), for the starved rule.
        const rawTiming = options.timingFile ? await readSandboxOutput(outputDir, SANDBOX_TIMING_FILE.slice(CONTAINER_OUT.length)) : null;
        // Its ids in a namespace of their own (TFP-230's review): a timing entry, or a report test, naming a host test's
        // id would otherwise be read as that host test's by the starved rule.
        const namespaced = namespaceSandboxIds(parsedReport, rawTiming?.ok ? rawTiming.content.toString("utf8") : null);
        const report = namespaced.report;
        const timing = namespaced.timing === null ? null : redactedJson(JSON.parse(namespaced.timing), redactor);
        const dropped = await bringAttachments(report, outputDir, options.artifactDir, notes);
        if (options.timingFile && timing !== null) await writeFile(options.timingFile, timing, "utf8");
        await writeFile(options.reportFile, JSON.stringify(report), "utf8");
        notes.unshift(`Sandbox: the model-written tests ran in the Docker sandbox${dropped > 0 ? `; ${dropped} attachment(s) not kept` : ""}.`);
        if (result.refused.length > 0) notes.push(`Sandbox: refused ${result.refused.length} host(s): ${result.refused.map(describeRefusal).join("; ")}${result.refusalsCapped ? "; more were refused than are named" : ""}.`);
        if (result.networkProblem) notes.push(`Sandbox: ${result.networkProblem}.`);
        return { ran: true, notes, refused: result.refused };
    } finally {
        await rm(outputDir, { recursive: true, force: true });
    }
}

/** TFP-316: where the connection logs are kept with the run's evidence, in its artifact folder. */
export const CONNECTION_LOG_FILES = { proxy: "connections.json", relay: "relay-connections.json" } as const;
const PROGRESS_LINES_FILE = "progress-lines.json";
/** The connection logs' only fields their schema doesn't fix (connections.ts): an error code, a read problem's text. */
const FREE_TEXT = new Set(["code", "problem"]);

/**
 * TFP-316 (owner decision, 2026-12-08): the proxy's and the relay's connection logs, stored with the run's evidence as
 * sandbox/connections.json and sandbox/relay-connections.json, redacted as everything stored from the sandbox is. The
 * proxy's was read as data (connections.ts); one that couldn't be read, or lines that weren't the proxy's, get a note.
 */
export async function storeConnectionLogs(result: { connections?: ProxyConnections | null; relayConnections?: RelayConnections | null }, artifactDir: string, redact: (text: string) => string, notes: string[]) {
    if (!result.connections && !result.relayConnections) return;
    // Each free-text value redacted, not the JSON text (a redacted number would break the file), and never a field the
    // schema fixes: redacting a port in an allowed host:port broke the reading rule (Step 1's second review).
    const stored = (value: unknown) => JSON.stringify(value, (key, field: unknown) => (typeof field === "string" && FREE_TEXT.has(key) ? redact(field) : field), 1);
    try {
        await mkdir(join(artifactDir, "sandbox"), { recursive: true });
        if (result.connections) {
            await writeFile(join(artifactDir, "sandbox", CONNECTION_LOG_FILES.proxy), stored(result.connections), "utf8");
            if (result.connections.problem && !/wasn't written$/.test(result.connections.problem)) notes.push(`Sandbox: the proxy's connection log isn't read: ${redact(result.connections.problem)}.`);
            if (result.connections.unreadable > 0) notes.push(`Sandbox: ${result.connections.unreadable} line(s) of the proxy's connection log weren't what it writes, and were dropped, never shown.`);
        }
        if (result.relayConnections) await writeFile(join(artifactDir, "sandbox", CONNECTION_LOG_FILES.relay), stored(result.relayConnections), "utf8");
    } catch (error) {
        // The logs never stop a run (invariant 4): the run's own results are stored either way.
        notes.push(`Sandbox: the connection logs weren't stored (${redact(String((error as NodeJS.ErrnoException)?.code ?? "a write failed"))}).`);
    }
}

/**
 * TFP-319 (finding 29): JSON the sandbox sent back, redacted value by value (its strings), never as text: a secret that
 * is also a number or a word like `true` would otherwise break the JSON, and every test would come back Not run.
 */
function redactedJson(value: unknown, redactor: Redactor): string {
    return JSON.stringify(redactDeep(value, redactor));
}

/** Whether a report holds any test at all. */
function holdsATest(report: JsonReport): boolean {
    const walk = (suite: JsonSuite): boolean => (suite.specs ?? []).some((spec) => spec.tests.length > 0) || (suite.suites ?? []).some(walk);
    return (report.suites ?? []).some(walk);
}

/** TFP-230 (review): whether the sandbox's report decides, the pass was stopped before one came back, or none did. */
export function sandboxPassOutcome(reportCameBack: boolean, stopped: boolean): "report" | "stopped" | "no-report" {
    if (reportCameBack) return "report";
    return stopped ? "stopped" : "no-report";
}

/** TFP-230 (review): the sandbox's report and timing, its ids in a namespace of their own so none can be a host test's. */
export function namespaceSandboxIds(report: JsonReport, timing: string | null): { report: JsonReport; timing: string | null } {
    const own = (id: string | undefined) => `sandbox-${id ?? ""}`;
    const walk = (suite: JsonSuite) => {
        for (const spec of suite.specs ?? []) spec.id = own(spec.id);
        for (const child of suite.suites ?? []) walk(child);
    };
    for (const suite of report.suites ?? []) walk(suite);
    if (timing === null) return { report, timing };
    try {
        const parsed = JSON.parse(timing) as { tests?: Array<{ id?: string }> };
        for (const entry of parsed.tests ?? []) if (entry.id !== undefined) entry.id = own(entry.id);
        return { report, timing: JSON.stringify(parsed) };
    } catch {
        // Not the timing the reporter writes: none, rather than one read as given.
        return { report, timing: null };
    }
}
