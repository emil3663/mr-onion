// TFP-231: the harness's rules as pure functions, each tested red first (harness.test.mts). Nothing here runs a test.
import { createHash } from "node:crypto";
import { isLocalDevelopmentHost } from "@/lib/comprehensive/run-mode";
import { splitSuite } from "@/lib/run/split";
import { SANDBOX_CPU_REFUSED, SANDBOX_OUTPUT_CAPPED, SANDBOX_UNAVAILABLE_PREFIX } from "@/lib/sandbox/sandbox";
import { parseTestUnits } from "@/lib/site-suites/units";
import { BAND_MS, CHECKS_PER_GENERATION, LIMIT_MS, MAX_REPEATS_IN_A_ROW, PAIRS, QUIET_BUSY_PERCENT, QUIET_WAIT_LIMIT_MS, REGRESSION_MARGIN } from "./constants.mts";

export const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

/**
 * Invariant 1: the harness runs only its own committed stand-in specs, each by its exact hash, and nothing the product
 * would call model-written (split.ts's own judgment). Null when admitted; otherwise why not.
 */
export function admitSpec(name: string, bytes: string | Buffer, allowed: Record<string, string>): string | null {
    const text = typeof bytes === "string" ? bytes : bytes.toString("utf8");
    if (splitSuite(text).some((unit) => unit.kind === "sandbox")) return `${name} holds a model-written test (split.ts marks it), and the harness never runs one on the host`;
    const expected = allowed[name];
    if (!expected) return `${name} isn't one of the harness's committed stand-in specs`;
    const actual = sha256(bytes);
    if (actual !== expected) return `${name}'s bytes don't match its committed hash (${actual.slice(0, 12)} vs ${expected.slice(0, 12)})`;
    return null;
}

/** Attack 2: both sides got byte-identical spec text, or the pair stops. */
export function sidesDiffer(hostHash: string, sandboxHash: string): string | null {
    return hostHash === sandboxHash ? null : `the two sides received different bytes (host ${hostHash.slice(0, 12)}, sandbox ${sandboxHash.slice(0, 12)})`;
}

/** Attack 2 (ruling 7): Decision 7 stops if the Playwright versions differ. */
export function versionsDiffer(host: string, sandbox: string): string | null {
    return host === sandbox ? null : `Playwright differs: ${host} on the host, ${sandbox} in the sandbox, so Decision 7's comparison isn't run`;
}

/** Invariant 2 (fourth review, ruling 2): the product's own check on the base URL; the harness stops unless it's local. */
export function requestCapCheck(baseUrl: string): { local: boolean; recorded: string; stop: string | null } {
    const local = isLocalDevelopmentHost(baseUrl);
    return {
        local,
        recorded: local ? `isLocalDevelopmentHost(${baseUrl}) = true: no request cap, as in the product` : `isLocalDevelopmentHost(${baseUrl}) = false`,
        stop: local ? null : `${baseUrl} isn't a local development host, so the product would cap it and the harness's uncapped sides wouldn't match it`,
    };
}

/** One Docker event, as `docker events --format "{{json .}}"` writes it. */
export interface DockerEvent {
    Type: string;
    Action: string;
    Actor: { ID: string; Attributes: Record<string, string> };
    timeNano: number;
}

/** The most Docker's clock may run ahead of the call's own before the split is refused. */
export const OTHER_SLACK_MS = 500;

export interface SandboxSplit {
    /** The run's network made, to the test container's creation: the network, the proxy and its readiness. */
    setUpMs: number;
    /** The test container's creation to its start: Docker's own container start. */
    containerStartMs: number;
    /** The test container's life: Playwright's start and the tests' own time. */
    testsMs: number;
    /** The test container's end to the network's removal: the container, the proxy and the network removed. */
    removalMs: number;
    /** The rest of the call's wall time: the readiness check, the prune, and the host's own file work. */
    otherMs: number;
    /** A proxy container started: the sandbox had a non-empty allowed set. */
    proxied: boolean;
}

/**
 * The split of one sandbox call from Docker's own events (the ones that arrived during the call, taken by their place
 * in the stream, not by the host's clock, which the Docker VM's needn't match), or why it can't be had. Intervals are
 * between Docker's own timestamps only; what's left of the call's wall time is `otherMs`.
 */
export function splitFromEvents(events: DockerEvent[], wallMs: number, returnedAt: number = events.length): SandboxSplit | string {
    const name = (event: DockerEvent) => event.Actor.Attributes.name ?? "";
    const find = (type: string, action: string, named: (name: string) => boolean) => events.find((event) => event.Type === type && event.Action === action && named(name(event)));
    const start = find("container", "start", (n) => !n.endsWith("-proxy"));
    if (!start) return "Docker's events for the call have no test container start";
    const test = name(start);
    const die = find("container", "die", (n) => n === test);
    if (!die) return "Docker's events for the call have no test container end";
    // This call's own network, by name: the call's prune can remove an older run's network first (the build review).
    const created = find("network", "create", (n) => n === `${test}-net`);
    const destroyed = find("network", "destroy", (n) => n === `${test}-net`);
    const made = find("container", "create", (n) => n === test);
    // Every part from Docker's own events, or no split: a missing event is never recorded as 0 (the build review).
    if (!created || !destroyed || !made) return `Docker's events for the call have no ${!created ? "network creation" : !destroyed ? "network removal" : "test container creation"}`;
    const setUpMs = (made.timeNano - created.timeNano) / 1e6;
    const containerStartMs = (start.timeNano - made.timeNano) / 1e6;
    const testsMs = (die.timeNano - start.timeNano) / 1e6;
    const removalMs = (destroyed.timeNano - die.timeNano) / 1e6;
    // The build review: the container's end and the network's removal must have arrived before the call returned
    // (returnedAt: how many events had come by then), or part of the cost fell outside the timed call.
    for (const late of [die, destroyed]) {
        if (events.indexOf(late) >= returnedAt) return `Docker's ${late === die ? "container end" : "network removal"} came after the call returned, so part of the sandbox's cost fell outside the timed call`;
    }
    const otherMs = wallMs - setUpMs - containerStartMs - testsMs - removalMs;
    // Docker's events past the call's own return: removal (or more) happened outside the timed call (the build review).
    if (otherMs < -OTHER_SLACK_MS) return `Docker's events run ${Math.round(-otherMs)} ms past the call's return, so part of the sandbox's cost fell outside the timed call`;
    return { setUpMs, containerStartMs, testsMs, removalMs, otherMs, proxied: Boolean(find("container", "start", (n) => n === `${test}-proxy`)) };
}

/** The proxy's config as runInSandbox wrote it for the call (read while the call ran). */
export interface ProxyConfig {
    allow?: Array<{ host: string; port: number }>;
    local?: Array<{ host: string; port: number }>;
}

/**
 * Fourth review, ruling 1 (and the build review): a time is recorded only from a sandbox whose allowed set, as its
 * proxy was given it, holds the target. Null when it does; otherwise why the time isn't recorded.
 */
export function allowedSetMissing(config: ProxyConfig | null, targets: Array<{ host: string; port: number }>): string | null {
    if (!config) return "the sandbox's proxy config wasn't seen (no allowed set): its time would leave out the network's cost, so it isn't recorded";
    const pairs = [...(config.allow ?? []), ...(config.local ?? [])];
    if (pairs.length === 0) return "the sandbox ran with an empty allowed set: its time isn't recorded";
    // The page and the API its pages call (the build review): without the API the Toolshop's pages fail fast.
    for (const target of targets) {
        if (!pairs.some((pair) => pair.host === target.host && pair.port === target.port)) return `the sandbox's allowed set doesn't hold ${target.host}:${target.port}: its time isn't recorded`;
    }
    return null;
}

/** A test's key: its spec, describe path and title, so tests sharing a title in different describes stay apart. */
export const testKey = (spec: string, path: string[]) => [spec, ...path].join(" › ");

/** The keys a spec's report must hold, from the product's own parse of its tests. Throws on a repeated key. */
export function expectedKeys(spec: string, text: string): string[] {
    const keys = parseTestUnits(text).map((unit) => testKey(spec, [...unit.describe, unit.id ? `${unit.id}: ${unit.title}` : unit.title]));
    if (new Set(keys).size !== keys.length) throw new Error(`${spec} has two tests with the same describe path and title`);
    return keys;
}

type ReportSuite = { title?: string; specs?: Array<{ title: string; tests: Array<{ results: Array<{ status: Status }> }> }>; suites?: ReportSuite[] };

/** Each test's last result, keyed by testKey, from a Playwright JSON report. The file's own suite isn't in the path. */
export function statusesOf(report: unknown, spec: string): Record<string, Status> {
    const statuses: Record<string, Status> = {};
    const walk = (suite: ReportSuite, path: string[]) => {
        for (const entry of suite.specs ?? []) {
            const key = testKey(spec, [...path, entry.title]);
            if (key in statuses) throw new Error(`the report has ${key} twice`);
            for (const run of entry.tests) statuses[key] = run.results.at(-1)?.status ?? "skipped";
        }
        for (const child of suite.suites ?? []) walk(child, [...path, child.title ?? ""]);
    };
    for (const file of (report as { suites?: ReportSuite[] }).suites ?? []) walk(file, []);
    return statuses;
}

/** What runGapSpec says when the sandbox gave no test result (gap-run.ts and sandbox.ts's own wording). */
// The product's own constant for no sandbox (so a change to its wording can't slip past), and gap-run.ts's wording for
// a report that never came or was cut short: every other "failed" runGapSpec returns comes from a parsed report.
// TFP-317's code review: a CPU limit Docker refused is no test result either; nor, since TFP-322, a run stopped at its output cap.
const NO_TEST_RESULT = [(message: string) => message.includes(SANDBOX_UNAVAILABLE_PREFIX), (message: string) => message.includes(SANDBOX_CPU_REFUSED), (message: string) => message.includes(SANDBOX_OUTPUT_CAPPED),(message: string) => message.startsWith("Playwright reported no result"), (message: string) => message.startsWith("Playwright's report couldn't be read")];

/**
 * A gap check's verdict as a test result (the build review, round 2): "passed", or "failed" from a test that ran and
 * failed. No sandbox, no report, a report cut short (its 3-minute limit), a breach or an invalid spec isn't a test
 * result: null, and the pair stops.
 */
export function gapCheckStatus(verdict: string, message = ""): "passed" | "failed" | null {
    if (verdict === "passed") return "passed";
    if (verdict === "failed" && !NO_TEST_RESULT.some((matches) => matches(message))) return "failed";
    return null;
}

/** runGapSpec reports only pass or not, so the host's side of the gap check is compared the same way. */
export const passOrFail = (status: Status): Status => (status === "passed" ? "passed" : "failed");

/** The build review: a side counts only when it ran and its report holds exactly the spec's tests. */
export function sideIncomplete(side: string, expected: string[], statuses: Record<string, Status>, ran = true): string | null {
    if (!ran) return `the ${side} side didn't run its tests`;
    const missing = expected.filter((key) => !(key in statuses));
    const extra = Object.keys(statuses).filter((key) => !expected.includes(key));
    if (missing.length || extra.length) return `the ${side} side's report doesn't hold exactly the spec's tests (missing: ${missing.join("; ") || "none"}; extra: ${extra.join("; ") || "none"})`;
    return null;
}

/** Ruling 7: 1 worker, no retries and a 30 s test timeout, on the host's command and in each sandbox config. */
export function ruleSevenBroken(hostArgs: string[], sandboxConfigs: Record<string, string>): string | null {
    for (const flag of ["--workers=1", "--retries=0", "--timeout=30000"]) {
        if (!hostArgs.includes(flag)) return `the host's command lacks ${flag}`;
    }
    for (const [route, text] of Object.entries(sandboxConfigs)) {
        // The config's own top-level lines, as sandboxConfig writes them, not a nested timeout (the build review).
        if (!/^    workers: 1,$/m.test(text)) return `the sandbox's ${route} config doesn't set 1 worker`;
        if (!/^    timeout: 30000,$/m.test(text)) return `the sandbox's ${route} config doesn't set a 30 s timeout`;
        if (/\bretries: (?!0\b)/.test(text)) return `the sandbox's ${route} config sets retries`;
    }
    return null;
}

export function median(values: number[]): number {
    if (values.length === 0) throw new Error("median of nothing");
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export interface Figures {
    pairs: number;
    perRun: { medianMs: number; minMs: number; maxMs: number };
    perCheck: { medianMs: number; minMs: number; maxMs: number };
    perGenerationMs: number;
}

const spread = (values: number[]) => ({ medianMs: median(values), minMs: Math.min(...values), maxMs: Math.max(...values) });

/** Decision 6's figures from the pairs' differences (sandbox minus host, same spec). */
export function figures(runDiffsMs: number[], checkDiffsMs: number[]): Figures {
    const perCheck = spread(checkDiffsMs);
    return { pairs: runDiffsMs.length, perRun: spread(runDiffsMs), perCheck, perGenerationMs: perCheck.medianMs * CHECKS_PER_GENERATION };
}

const inBand = (ms: number) => ms >= BAND_MS[0] && ms <= BAND_MS[1];

/** After the first 5 pairs: 5 more when either figure being judged is within 54-66 s (third review, ruling 2). */
export function needsMorePairs(first: Figures): boolean {
    return first.pairs === PAIRS && (inBand(first.perRun.medianMs) || inBand(first.perGenerationMs));
}

/** A machine's recorded per-check overhead (baseline.json): the machine named by its CPUs and the sandbox's limit. */
export interface Baseline { perCheckMedianMs: number; cpus: string; sandboxCpus: number; date: string; measured: string }

export function readBaseline(text: string): Baseline {
    const value = JSON.parse(text) as Partial<Baseline>;
    if (typeof value.perCheckMedianMs !== "number" || !(value.perCheckMedianMs > 0)) throw new Error("baseline: perCheckMedianMs must be a positive number of ms");
    if (typeof value.cpus !== "string" || !value.cpus.trim()) throw new Error("baseline: cpus must name the machine's CPUs");
    if (!Number.isInteger(value.sandboxCpus) || (value.sandboxCpus as number) < 1) throw new Error("baseline: sandboxCpus must be a whole number");
    if (typeof value.date !== "string" || typeof value.measured !== "string") throw new Error("baseline: date and measured must be text");
    return value as Baseline;
}

/** Another machine is its own baseline, never compared with this one (Decision 6, amended 2026-12-08). */
export function baselineMismatch(baseline: Baseline, now: { cpus: string; sandboxCpus: number }): string | null {
    if (now.cpus !== baseline.cpus) return `another machine (${now.cpus}, the baseline's is ${baseline.cpus}): record it as its own baseline`;
    if (now.sandboxCpus !== baseline.sandboxCpus) return `the sandbox ran at ${now.sandboxCpus} CPUs, the baseline at ${baseline.sandboxCpus}`;
    return null;
}

/**
 * Decision 6: the per-run limit (60 s) and, as amended 2026-12-08 (TFP-317), the per-check regression gate: a median
 * no more than 10 % above the baseline. The sum is recorded, ungated (second review, ruling 4).
 */
export function judgeDecision6(final: Figures, baseline: Baseline) {
    const limitMs = baseline.perCheckMedianMs * (1 + REGRESSION_MARGIN);
    return {
        perRunPasses: final.perRun.medianMs <= LIMIT_MS,
        perCheck: {
            medianMs: final.perCheck.medianMs,
            baselineMs: baseline.perCheckMedianMs,
            limitMs: Math.round(limitMs * 1000) / 1000,
            abovePercent: Math.round((final.perCheck.medianMs / baseline.perCheckMedianMs - 1) * 1000) / 10,
            // Rounded to the µs, so a median of exactly 10 % above passes despite floating point.
            passes: Math.round(final.perCheck.medianMs * 1000) <= Math.round(limitMs * 1000),
            baselineDate: baseline.date,
        },
        sumMsUngated: final.perRun.medianMs + final.perGenerationMs,
    };
}

export type Status = "passed" | "failed" | "timedOut" | "skipped" | "interrupted";

export interface Decision7Run {
    host: Record<string, Status>;
    sandbox: Record<string, Status>;
    /** The hosts the sandbox's proxy refused in that run, as the result names them, with the reason. */
    refused: Array<{ host: string; port: number; why: string }>;
}

export interface Decision7Result {
    passes: boolean;
    pairsScored: number;
    same: string[];
    flaky: string[];
    differences: Array<{ title: string; host: Status[]; sandbox: Status[]; why: string }>;
    expected: { title: string; seen: boolean; why: string };
}

function majority(statuses: Status[]): Status | null {
    const counts = new Map<Status, number>();
    for (const status of statuses) counts.set(status, (counts.get(status) ?? 0) + 1);
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return ranked.length > 1 && ranked[0][1] === ranked[1][1] ? null : ranked[0][0];
}

/**
 * Decision 7 (attack 6): scored on the first 5 pairs only (second review, ruling 2). A test's result is its majority on
 * each side. Inconsistent on the sandbox side, or tied: a difference. Inconsistent on the host: flaky, and a difference
 * too unless the sandbox gave the host's majority every time (ruling 2, 2026-12-04).
 * The one expected difference: the refused-host test, refused and named in the sandbox and passing on the host.
 */
export function scoreDecision7(runs: Decision7Run[], expectedTitle: string, expectedHost: { host: string; port: number }): Decision7Result {
    const scored = runs.slice(0, PAIRS);
    const titles = [...new Set(scored.flatMap((run) => [...Object.keys(run.host), ...Object.keys(run.sandbox)]))].sort();
    const result: Decision7Result = { passes: false, pairsScored: scored.length, same: [], flaky: [], differences: [], expected: { title: expectedTitle, seen: false, why: "" } };
    for (const title of titles) {
        const host = scored.map((run) => run.host[title] ?? "interrupted");
        const sandbox = scored.map((run) => run.sandbox[title] ?? "interrupted");
        if (title === expectedTitle) {
            const named = scored.every((run) => run.refused.some((refusal) => refusal.host === expectedHost.host && refusal.port === expectedHost.port && refusal.why === "not-allowed"));
            // Any non-pass in the sandbox: a refused connection can surface as a failure or a timeout (the build review).
            const ok = host.every((status) => status === "passed") && sandbox.every((status) => passOrFail(status) === "failed") && named;
            result.expected = { title, seen: ok, why: ok ? "refused and named in the sandbox (not in this run's allowed set) in every pair, passing on the host" : `host ${host.join(",")}, sandbox ${sandbox.join(",")}, refusal named in every pair: ${named}` };
            continue;
        }
        const hostConsistent = new Set(host).size === 1;
        const hostMajority = majority(host);
        const sandboxResult = majority(sandbox);
        if (!hostConsistent) result.flaky.push(title);
        // The sandbox side first: inconsistent or tied there is a difference whatever the host did (the build review).
        if (new Set(sandbox).size > 1) {
            result.differences.push({ title, host, sandbox, why: sandboxResult === null ? "tied in the sandbox" : "inconsistent in the sandbox" });
        } else if (sandboxResult !== hostMajority) {
            // Ruling 2 (2026-12-04): consistent in the sandbox and not the host's majority is a difference, even when the
            // host was inconsistent; flaky, not a difference, only when the sandbox matches the host's majority.
            const hostSide = hostConsistent ? `${hostMajority} on the host` : hostMajority === null ? "no majority on the host" : `${hostMajority} as the host's majority`;
            result.differences.push({ title, host, sandbox, why: `${hostSide}, ${sandboxResult} in the sandbox every time` });
        } else if (hostConsistent) result.same.push(title);
    }
    result.passes = scored.length === PAIRS && result.differences.length === 0 && result.expected.seen;
    return result;
}

/**
 * The build review: the pairs whose sandbox results differ from their own host's, apart from the expected difference.
 * Decision 6 is judged only when there are none, extra pairs (6 to 10) included, so a sandbox that did less work (failed
 * fast) can't pass the 60 s rule.
 */
export function pairsWithDifferentResults(runs: Decision7Run[], expectedTitle: string): number[] {
    // Each pair's sandbox result against the host's majority over all the kept pairs, so a host-side flake in one pair
    // doesn't count (attack 6: host-inconsistent is flaky, not a difference). A host with no majority uses that pair's own.
    const keys = [...new Set(runs.flatMap((run) => [...Object.keys(run.host), ...Object.keys(run.sandbox)]))].filter((key) => key !== expectedTitle);
    const hostMajority = Object.fromEntries(keys.map((key) => [key, majority(runs.map((run) => run.host[key] ?? "interrupted"))]));
    return runs.flatMap((run, index) => (keys.some((key) => (run.sandbox[key] ?? "interrupted") !== (hostMajority[key] ?? run.host[key])) ? [index + 1] : []));
}

/**
 * Ruling 1 (2026-12-04): a pair whose own host result differs from the host's majority over the kept pairs is kept for
 * Decision 6 (the median absorbs one distorted pair), and its flake is recorded against it: pair number (from 1), tests.
 */
export function hostFlakesByPair(runs: Decision7Run[], expectedTitle: string): Array<{ pair: number; tests: string[] }> {
    const keys = [...new Set(runs.flatMap((run) => Object.keys(run.host)))].filter((key) => key !== expectedTitle).sort();
    const hostMajority = Object.fromEntries(keys.map((key) => [key, majority(runs.map((run) => run.host[key] ?? "interrupted"))]));
    return runs.flatMap((run, index) => {
        const tests = keys.filter((key) => (run.host[key] ?? "interrupted") !== hostMajority[key]);
        return tests.length ? [{ pair: index + 1, tests }] : [];
    });
}

/** A Playwright config as loaded: what the settings check reads. */
export interface LoadedConfig {
    timeout?: number;
    retries?: number;
    expect?: unknown;
    use?: Record<string, unknown>;
    projects?: Array<{ name?: string; use?: Record<string, unknown> }>;
}

/** The runner's own differences, by design: the sandbox's proxy, the host's download switch (TFP-292), a session. */
export const RUNNER_SETTINGS = new Set(["proxy", "acceptDownloads", "storageState", "browserName", "defaultBrowserType"]);

/** What a test in the chromium project runs with: the top-level use, then the project's. */
export const chromiumUse = (config: LoadedConfig): Record<string, unknown> => ({ ...config.use, ...config.projects?.find((project) => project.name === "chromium")?.use });

/**
 * Invariant 2 (the build review): the settings each side's tests really run with, from the loaded configs, match apart
 * from the runner's own (RUN_CONTEXT_OPTIONS, recording, headless, any other key, the test timeout, retries, expect).
 */
export function settingsDiffer(host: LoadedConfig, sandbox: LoadedConfig): string | null {
    if ((host.timeout ?? 30_000) !== (sandbox.timeout ?? 30_000)) return `the test timeout differs: ${host.timeout} on the host, ${sandbox.timeout} in the sandbox`;
    if ((host.retries ?? 0) !== (sandbox.retries ?? 0)) return `retries differ: ${host.retries ?? 0} on the host, ${sandbox.retries ?? 0} in the sandbox`;
    if (JSON.stringify(host.expect ?? {}) !== JSON.stringify(sandbox.expect ?? {})) return "expect's settings differ";
    const hostUse = chromiumUse(host);
    const sandboxUse = chromiumUse(sandbox);
    for (const [side, use] of [["host", hostUse], ["sandbox", sandboxUse]] as const) {
        if ((use.browserName ?? use.defaultBrowserType) !== "chromium") return `the ${side}'s tests don't run in Chromium`;
    }
    for (const key of new Set([...Object.keys(hostUse), ...Object.keys(sandboxUse)])) {
        if (RUNNER_SETTINGS.has(key)) continue;
        if (JSON.stringify(hostUse[key]) !== JSON.stringify(sandboxUse[key])) return `${key} differs: ${JSON.stringify(hostUse[key])} on the host, ${JSON.stringify(sandboxUse[key])} in the sandbox`;
    }
    return null;
}

/** The host's run-folder config adds only its folder to the root config (createRunFolder), nothing that changes a test. */
export function runFolderConfigAddsOnlyItsFolder(text: string): string | null {
    return /^import base from '[^']+playwright\.config';\nexport default \{ \.\.\.base, testDir: '\.'(, testIgnore: \[[^\]]*\])? \};\n$/.test(text) ? null : `the host's run-folder config sets more than its folder: ${text.trim()}`;
}

/** CPU busy share between two os.cpus() snapshots, from the idle-time deltas (second review, ruling 3). */
export function busyPercent(before: Array<{ times: Record<string, number> }>, after: Array<{ times: Record<string, number> }>): number {
    let idle = 0;
    let total = 0;
    after.forEach((cpu, index) => {
        const was = before[index]?.times;
        if (!was) return;
        for (const [kind, value] of Object.entries(cpu.times)) {
            const delta = value - (was[kind] ?? 0);
            total += delta;
            if (kind === "idle") idle += delta;
        }
    });
    return total > 0 ? 100 * (1 - idle / total) : 0;
}

/**
 * The load rule (amended 2026-12-04, mid-build ruling 1): a 10 s window, just before or just after a pair, is busy over
 * 15%. A pair starts after a quiet window; a pair whose window after it was busy is repeated. The pair's own CPU is
 * recorded, ungated.
 */
export function windowTooBusy(busy: number): boolean {
    // Quiet means under 15%, so 15% itself is busy (the build review).
    return busy >= QUIET_BUSY_PERCENT;
}

/** Stop and record the load (no result; rescheduled): 30 minutes without a quiet window, or 3 pairs in a row repeated. */
export function loadStop(waitedMs: number, repeatsInARow: number): string | null {
    if (waitedMs >= QUIET_WAIT_LIMIT_MS) return `no quiet window (CPU under ${QUIET_BUSY_PERCENT}% for 10 s) in ${Math.round(waitedMs / 60_000)} minutes`;
    if (repeatsInARow >= MAX_REPEATS_IN_A_ROW) return `${repeatsInARow} pairs in a row had the CPU over ${QUIET_BUSY_PERCENT}% in the 10 s after them`;
    return null;
}

/** Attack 8: the side that goes first alternates between pairs. */
export function firstSide(pairIndex: number): "host" | "sandbox" {
    return pairIndex % 2 === 0 ? "host" : "sandbox";
}

/** TFP-314's Step 1: a CPU-limit variant gets 5 more pairs when its per-check median × 15 is within 54-66 s. */
export function diagnosticNeedsMorePairs(first: Figures): boolean {
    return first.pairs === PAIRS && inBand(first.perGenerationMs);
}

/**
 * TFP-314: a CPU-limit variant counts only when the container gets exactly the limit asked for. The product clamps it
 * at the machine's count, so a limit the machine can't give would otherwise be measured silently at another.
 */
export function cpuLimitProblem(requested: number, args: string[]): string | null {
    if (!Number.isInteger(requested) || requested < 1) return `--cpus takes a whole number of CPUs, 1 or more, not ${requested}`;
    const set = args[args.indexOf("--cpus") + 1];
    return set === String(requested) ? null : `the sandbox's CPU limit didn't take: asked for ${requested}, the container would get ${set}`;
}

/**
 * TFP-316's cost (Step 1's second review, owner ruling of 2026-12-08): a pair is a cost sample only if both sides' gap
 * checks passed. A check that failed may have stalled until its timeout, which measures the stall, not the logging.
 * The reason it isn't a sample, or null.
 */
export function costPairProblem(on: Record<string, Status>, off: Record<string, Status>): string | null {
    for (const [side, statuses] of [["logs-on", on], ["logs-off", off]] as const) {
        const values = Object.values(statuses);
        if (values.length === 0) return `the ${side} side's gap check reported no result`;
        const notPassed = values.find((status) => status !== "passed");
        if (notPassed) return `the ${side} side's gap check didn't pass (${notPassed})`;
    }
    return null;
}

/**
 * TFP-316 round 2, the logging's cost on the proxy alone (owner ruling, 2026-12-08, fixed before measuring): 300
 * requests in bursts of 50 through the proxy, logging on and off, 10 repetitions per side. The cost is the median of
 * each repetition's difference (on minus off); the logging stays if it adds no more than 0.2 s per 300 requests.
 */
export const PROXY_COST_LIMIT_MS = 200;
export function proxyCostAnswer(onMs: number[], offMs: number[]) {
    if (onMs.length === 0 || onMs.length !== offMs.length) throw new Error(`proxy cost: ${onMs.length} on and ${offMs.length} off repetitions`);
    const perRepetitionCostMs = onMs.map((on, i) => Math.round(on - offMs[i]));
    const costMs = median(perRepetitionCostMs);
    return { repetitions: onMs.length, medianOnMs: Math.round(median(onMs)), medianOffMs: Math.round(median(offMs)), perRepetitionCostMs, costMs, limitMs: PROXY_COST_LIMIT_MS, stays: costMs <= PROXY_COST_LIMIT_MS };
}
