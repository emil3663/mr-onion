// TFP-315: the rules for the proxy and relay's share of the tests' time, and for the stall's reading, fixed before
// measuring (the Phase 45 record, TFP-315, owner rulings of 2026-12-05).
import { median, testKey, type Status } from "./rules.mts";

/** The attachment the traced copies' listener writes (make-specs.mts, REQUEST_LISTENER). */
export const REQUESTS_ATTACHMENT = "tfp-315-requests";

/** One request as the listener recorded it: request.timing(), relative to its startTime, -1 where unknown. */
export interface RequestRecord {
    method: string;
    url: string;
    failed?: string;
    startTime: number;
    requestStart: number;
    responseStart: number;
    responseEnd: number;
}

/** One test's last result: its status, duration, and the listener's requests (null when it attached none). */
export interface TestRun {
    key: string;
    status: Status;
    durationMs: number;
    requests: RequestRecord[] | null;
}

type Attachment = { name?: string; body?: string };
type Result = { status: Status; duration: number; attachments?: Attachment[] };
type Suite = { title?: string; specs?: Array<{ title: string; tests: Array<{ results: Result[] }> }>; suites?: Suite[] };

/** Each test's last result from a Playwright JSON report, keyed as statusesOf keys it. */
export function testRuns(report: unknown, spec: string): TestRun[] {
    const runs: TestRun[] = [];
    const walk = (suite: Suite, path: string[]) => {
        for (const entry of suite.specs ?? []) {
            for (const test of entry.tests) {
                const last = test.results.at(-1);
                if (!last) continue;
                const body = (last.attachments ?? []).find((a) => a.name === REQUESTS_ATTACHMENT)?.body;
                runs.push({
                    key: testKey(spec, [...path, entry.title]),
                    status: last.status,
                    durationMs: last.duration,
                    requests: body ? (JSON.parse(Buffer.from(body, "base64").toString("utf8")) as RequestRecord[]) : null,
                });
            }
        }
        for (const child of suite.suites ?? []) walk(child, [...path, child.title ?? ""]);
    };
    for (const file of (report as { suites?: Suite[] }).suites ?? []) walk(file, []);
    return runs;
}

/**
 * A request's interval, sent to response end (ruling 4: the send, wait and receive timings, not the time it waited in
 * the browser), on the page's clock; null when either end is unknown.
 */
export function interval(request: RequestRecord): [number, number] | null {
    if (request.requestStart < 0 || request.responseEnd < 0 || request.responseEnd < request.requestStart) return null;
    return [request.startTime + request.requestStart, request.startTime + request.responseEnd];
}

/** Ruling 1: the time during which at least one request is in flight (the intervals' union), not their plain sum. */
export function inFlightMs(intervals: Array<[number, number]>): number {
    const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
    let total = 0;
    let end = -Infinity;
    let start = -Infinity;
    for (const [from, to] of sorted) {
        if (from > end) {
            if (end > start) total += end - start;
            start = from;
            end = to;
        } else if (to > end) end = to;
    }
    if (end > start) total += end - start;
    return total;
}

/**
 * The same requests on both sides: matched by method, URL and their order among requests with that method and URL.
 * Ruling 7: a request seen on one side only is listed and left out; so is one without both timings on either side.
 */
export function matchRequests(host: RequestRecord[], sandbox: RequestRecord[]) {
    const keyed = (requests: RequestRecord[]) => {
        const seen = new Map<string, number>();
        return new Map(requests.map((request) => {
            const base = `${request.method} ${request.url}`;
            const n = (seen.get(base) ?? 0) + 1;
            seen.set(base, n);
            return [`${base} #${n}`, request] as const;
        }));
    };
    const h = keyed(host);
    const s = keyed(sandbox);
    const matched: Array<{ key: string; host: [number, number]; sandbox: [number, number] }> = [];
    const untimed: string[] = [];
    for (const [key, request] of h) {
        const other = s.get(key);
        if (!other) continue;
        const a = interval(request);
        const b = interval(other);
        if (a && b) matched.push({ key, host: a, sandbox: b });
        else untimed.push(key);
    }
    return { matched, untimed, hostOnly: [...h.keys()].filter((key) => !s.has(key)), sandboxOnly: [...s.keys()].filter((key) => !h.has(key)) };
}

export interface PairComparison {
    tests: Array<{ key: string; hostStatus: Status; sandboxStatus: Status; hostDurationMs: number; sandboxDurationMs: number; hostInFlightMs: number; sandboxInFlightMs: number; matched: number; untimed: string[]; hostOnly: string[]; sandboxOnly: string[] }>;
    /** Over the tests with request records on both sides: sandbox minus host, in-flight time and summed durations. */
    extraInFlightMs: number;
    durationDiffMs: number;
    /** extraInFlightMs / durationDiffMs; null when sandbox minus host isn't above 0 (the rule doesn't apply). */
    ratio: number | null;
    /** Every test's summed durations, the template's shared-visit tests (no request records) included. */
    allTests: { hostSumMs: number; sandboxSumMs: number };
}

/**
 * One pair's comparison (rulings 1, 3, 4 and 7). The ratio's durations are the tests whose requests the listener saw on
 * both sides, so the numerator and the denominator cover the same tests; every test's sum is recorded beside it.
 */
export function comparePair(host: TestRun[], sandbox: TestRun[]): PairComparison {
    const tests: PairComparison["tests"] = [];
    for (const h of host) {
        const s = sandbox.find((run) => run.key === h.key);
        // Only tests whose requests the listener saw on both sides: the shared-visit tests attach an empty list.
        if (!s || !h.requests?.length || !s.requests?.length) continue;
        const m = matchRequests(h.requests, s.requests);
        tests.push({
            key: h.key, hostStatus: h.status, sandboxStatus: s.status, hostDurationMs: h.durationMs, sandboxDurationMs: s.durationMs,
            hostInFlightMs: inFlightMs(m.matched.map((r) => r.host)), sandboxInFlightMs: inFlightMs(m.matched.map((r) => r.sandbox)),
            matched: m.matched.length, untimed: m.untimed, hostOnly: m.hostOnly, sandboxOnly: m.sandboxOnly,
        });
    }
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    const extraInFlightMs = sum(tests.map((t) => t.sandboxInFlightMs - t.hostInFlightMs));
    const durationDiffMs = sum(tests.map((t) => t.sandboxDurationMs - t.hostDurationMs));
    return {
        tests, extraInFlightMs, durationDiffMs,
        ratio: durationDiffMs > 0 ? extraInFlightMs / durationDiffMs : null,
        allTests: { hostSumMs: sum(host.map((t) => t.durationMs)), sandboxSumMs: sum(sandbox.map((t) => t.durationMs)) },
    };
}

/** The share of sandbox minus host the rule needs for "the cause". */
export const CAUSE_SHARE = 0.5;

/**
 * The one answer (ruling 7): the median of the per-pair ratios, over the pairs where sandbox minus host is above 0; the
 * proxy and relay are "the cause" when it is at least 50%. No pair with a ratio: no answer.
 */
export function ruleAnswer(ratios: Array<number | null>): { medianRatio: number | null; cause: boolean | null; pairsCounted: number; pairsLeftOut: number[] } {
    const counted = ratios.filter((ratio): ratio is number => ratio !== null);
    const pairsLeftOut = ratios.flatMap((ratio, index) => (ratio === null ? [index] : []));
    if (counted.length === 0) return { medianRatio: null, cause: null, pairsCounted: 0, pairsLeftOut };
    const medianRatio = median(counted);
    return { medianRatio, cause: medianRatio >= CAUSE_SHARE, pairsCounted: counted.length, pairsLeftOut };
}

/**
 * Ruling 5: the proxy gets exactly the CPU limit asked for, 1 in variant (b) and 0.5 everywhere else, read from the
 * product's own proxy arguments.
 */
export function proxyCpuProblem(expected: number, proxyArgs: string[]): string | null {
    const at = proxyArgs.indexOf("--cpus");
    const set = at >= 0 ? proxyArgs[at + 1] : undefined;
    return set === String(expected) ? null : `the proxy's CPU limit is ${set ?? "unset"}, not ${expected}`;
}

const failedStatus = (status: Status | undefined) => status !== undefined && status !== "passed" && status !== "skipped";

/** Part 1: each test's failures on each side, over the reproduction's runs. */
export function stallTally(runs: Array<{ host: Record<string, Status>; sandbox: Record<string, Status> }>): Record<string, { runs: number; sandboxFailures: number; hostFailures: number }> {
    const tally: Record<string, { runs: number; sandboxFailures: number; hostFailures: number }> = {};
    for (const run of runs) {
        for (const key of new Set([...Object.keys(run.host), ...Object.keys(run.sandbox)])) {
            tally[key] ??= { runs: 0, sandboxFailures: 0, hostFailures: 0 };
            tally[key].runs += 1;
            if (failedStatus(run.sandbox[key])) tally[key].sandboxFailures += 1;
            if (failedStatus(run.host[key])) tally[key].hostFailures += 1;
        }
    }
    return tally;
}

/**
 * Ruling 6: a test's failures read for Gate B. None in the sandbox: not seen. Seen on the host at least half as often as
 * in the sandbox: the Toolshop's. Otherwise sandbox-only, and it stays open until found and fixed.
 */
export function stallReading(entry: { sandboxFailures: number; hostFailures: number }): "not seen" | "the Toolshop's" | "sandbox-only" {
    if (entry.sandboxFailures === 0) return "not seen";
    return entry.hostFailures * 2 >= entry.sandboxFailures ? "the Toolshop's" : "sandbox-only";
}

/**
 * One line of `docker stats --format "{{json .}}"` as it streams to a pipe: each frame is wrapped in terminal escapes
 * (a cursor move before, a line clear after), so the JSON is read between its first and last brace. Null for any line
 * that isn't one of the sandbox's containers.
 */
export function dockerStatsLine(line: string): { name: string; cpu: string; memory: string } | null {
    const from = line.indexOf("{");
    const to = line.lastIndexOf("}");
    if (from < 0 || to < from) return null;
    try {
        const parsed = JSON.parse(line.slice(from, to + 1)) as { Name?: string; CPUPerc?: string; MemUsage?: string };
        return (parsed.Name ?? "").startsWith("mr-onion-sandbox-") ? { name: parsed.Name as string, cpu: parsed.CPUPerc ?? "", memory: parsed.MemUsage ?? "" } : null;
    } catch {
        return null;
    }
}
