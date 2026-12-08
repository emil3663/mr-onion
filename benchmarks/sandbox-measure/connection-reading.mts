// TFP-316, Step 2: the reading rule, fixed before measuring (the Phase 45 record, TFP-316, owner rulings of 2026-12-08,
// both reviews). Pure: it reads one sandbox run's two connection logs (sandbox/connections.json and
// sandbox/relay-connections.json, as runSandboxPass stores them) and says where its unanswered requests stopped.
//
// - Counted per run, per stage, never request by request across the two logs: the stages are logged, asked, connected,
//   relay accepted, relay connected onward, relay first byte, proxy first byte, answered.
// - A counted drop is a request the proxy logged whose first byte didn't come within DROP_MS of its arrival, however it
//   ended (finished, client gone, open-at-stop); requests the browser never sent to the proxy aren't in the log at all.
//   Requests to a host outside the allowed set, refused or bad, aren't requests that could be answered: left out.
// - One rule per hop:
//   1. logged, never asked upstream: the proxy;
//   2. asked, never connected: with an error code, the proxy; with none (still connecting when the client left),
//      Docker's route out;
//   3. connected, but the relay never accepted: Docker's route out, or the relay's accept queue (the proxy's connected
//      requests to relayed targets, less the connections the relay accepted);
//   4. relay accepted, never connected onward within DROP_MS: the relay's own connect, a hung IPv6 attempt included;
//   5. relay connected onward, no first byte within DROP_MS of accepting: WSL's forwarding, or the Toolshop;
//   6. the relay got its first byte in time, the proxy didn't: Docker's route back (relay connections with a first byte
//      in time, less the proxy's relayed requests with one in time from connecting).
//   The relay's counts are matched to the proxy's connected drops in the path's order (3, 4, 5, 6); a drop none of them
//   accounts for is unclassified, and relay stalls beyond the drops are reported, not counted.
// - Rule 7 (the proxy got its first byte, the browser recorded none) can't be a drop by the drop's own definition (a
//   first byte in time): it's reported beside the reading as plain HTTP answers that never finished for the client,
//   and decides nothing.
// - Ranked by hop, not by rule: rules 1 and 2 with an error code both name the proxy.
// - TFP-316 A (the proxy retries the connect phase; owner rulings of 2026-12-08): rule 2 reads the attempts, so a
//   request with any attempt that timed out is Docker's route out whatever its last attempt's code; relay connections
//   with 0 bytes from the proxy (an attempt the proxy gave up, connected on the host side after) are left out of rules
//   3 to 6 and counted as abandoned; each run counts its retried requests and its no-connect requests.
export const DROP_MS = 5000;
export const HOP_SHARE = 0.7;
export const UNCLASSIFIED_LIMIT = 0.3;

export const HOPS = {
    "proxy": "the proxy (rule 1: logged, never asked upstream; rule 2: never connected, with an error code)",
    "docker-route-out": "Docker's route out (rule 2: asked, never connected, no error code)",
    "docker-route-out-or-relay-accept": "Docker's route out, or the relay's accept queue (rule 3: connected, the relay never accepted)",
    "relay-onward-connect": "the relay's own connect (rule 4: accepted, never connected onward), a hung IPv6 attempt included",
    "wsl-or-toolshop": "WSL's forwarding or the Toolshop (rule 5: connected onward, no first byte)",
    "docker-route-back": "Docker's route back (rule 6: the relay got its first byte, the proxy didn't)",
} as const;
export type Hop = keyof typeof HOPS;

interface ProxyRequest { k: "req"; type: "http" | "connect"; target: string; arrived: number; asked: number | null; connected: number | null; firstByte: number | null; closed: number | null; end: string; code?: string; attempts?: Array<{ result: string; code?: string }> }
interface RelayLine { accepted: number; connectedOnward: number | null; firstByte: number | null; end: string; up?: number }
export interface ProxyLog { requests: ProxyRequest[]; end?: { droppedNormal: number; droppedAbnormal: number } | null; full?: boolean; abnormalFull?: boolean; problem?: string | null }
export interface RelayLog { connections: RelayLine[]; droppedNormal: number; droppedAbnormal: number }

export interface RunReading {
    stages: { logged: number; asked: number; connected: number; relayAccepted: number | null; relayConnectedOnward: number | null; relayFirstByte: number | null; proxyFirstByte: number; answered: number };
    drops: number;
    byHop: Record<Hop, number>;
    unclassified: number;
    /** Relay stalls the proxy's connected drops can't hold: reported, not counted. */
    relayExcess: number;
    /** Rule 7, reported only: plain HTTP answers with a first byte in time that never finished for the client. */
    answerNotFinished: number;
    /** The hop with the most of this run's counted drops; "tie" if two share it; "unclassified" if those outnumber it. */
    topHop: Hop | "tie" | "unclassified" | null;
    /** Lines either log dropped at its cap: the counts are then lower bounds. */
    capped: boolean;
    /** TFP-316 A: requests that needed more than one connect attempt, answered or not. */
    retried: number;
    /** TFP-316 A: requests whose every attempt failed (the client got a 502). */
    noConnect: number;
    /** TFP-316 A: relay connections with 0 bytes from the proxy, left out of rules 3 to 6. */
    abandoned: number;
}

const within = (from: number | null, to: number | null) => from !== null && to !== null && to - from <= DROP_MS;

/**
 * One sandbox run's reading. `relayed` is the run's relayed targets (host:port, as the proxy's log shows them); with
 * no relay log, connected drops to them can't be told apart and are unclassified.
 */
export function readRun(proxy: ProxyLog, relay: RelayLog | null, relayed: ReadonlySet<string>): RunReading {
    const counted = proxy.requests.filter((r) => r.target !== "not allowed" && r.end !== "refused" && r.end !== "bad-request");
    const byHop = Object.fromEntries(Object.keys(HOPS).map((hop) => [hop, 0])) as Record<Hop, number>;
    let connectedDrops = 0;
    let unclassified = 0;
    let answerNotFinished = 0;
    for (const r of counted) {
        if (within(r.arrived, r.firstByte)) {
            // HTTP only: a tunnel (a WebSocket, the dev server's live reload) stays open by design.
            const unfinished = r.type === "http" && (r.end === "client-gone" || r.end === "open-at-stop" || r.end === "upstream-error" || r.end === "timeout");
            if (unfinished && (r.closed === null || r.closed - (r.firstByte as number) > DROP_MS)) answerNotFinished++;
            continue;
        }
        if (r.asked === null) byHop.proxy++;
        // An error code (the line's or an attempt's) names the proxy only when no attempt timed out: a timeout is
        // Docker's route out (TFP-316 A).
        else if (r.connected === null) byHop[(r.code || r.attempts?.some((attempt) => attempt.code)) && !r.attempts?.some((attempt) => attempt.result === "timeout") ? "proxy" : "docker-route-out"]++;
        else if (relayed.has(r.target)) connectedDrops++;
        // Connected to a target the relay doesn't serve (a remote host): no relay log to read it by.
        else unclassified++;
    }
    const relayedConnected = counted.filter((r) => relayed.has(r.target) && r.connected !== null);
    let relayStages: Pick<RunReading["stages"], "relayAccepted" | "relayConnectedOnward" | "relayFirstByte"> = { relayAccepted: null, relayConnectedOnward: null, relayFirstByte: null };
    let relayExcess = 0;
    // An attempt the proxy gave up shows at the relay with 0 bytes from it: not a connection the path dropped.
    const relayKept = relay ? relay.connections.filter((c) => c.up !== 0) : [];
    const abandoned = relay ? relay.connections.length - relayKept.length : 0;
    if (relay) {
        // Kept lines on both sides: lines either log dropped at its cap are marked by `capped`.
        const accepted = relayKept.length;
        relayStages = {
            relayAccepted: accepted,
            relayConnectedOnward: relayKept.filter((c) => within(c.accepted, c.connectedOnward)).length,
            relayFirstByte: relayKept.filter((c) => within(c.accepted, c.firstByte)).length,
        };
        const counts: Array<[Hop, number]> = [
            ["docker-route-out-or-relay-accept", Math.max(0, relayedConnected.length - accepted)],
            ["relay-onward-connect", relayKept.filter((c) => !within(c.accepted, c.connectedOnward)).length],
            ["wsl-or-toolshop", relayKept.filter((c) => within(c.accepted, c.connectedOnward) && !within(c.accepted, c.firstByte)).length],
            // The proxy's window from connecting, as the relay's is from accepting: the same stretch of the path.
            ["docker-route-back", Math.max(0, (relayStages.relayFirstByte ?? 0) - relayedConnected.filter((r) => within(r.connected, r.firstByte)).length)],
        ];
        let left = connectedDrops;
        for (const [hop, count] of counts) {
            const taken = Math.min(left, count);
            byHop[hop] += taken;
            left -= taken;
            relayExcess += count - taken;
        }
        unclassified += left;
    } else unclassified += connectedDrops;
    const drops = Object.values(byHop).reduce((a, b) => a + b, 0) + unclassified;
    const ranked = (Object.entries(byHop) as Array<[Hop, number]>).sort((a, b) => b[1] - a[1]);
    let topHop: RunReading["topHop"] = null;
    if (drops > 0) {
        if (unclassified > ranked[0][1]) topHop = "unclassified";
        else if (ranked[0][1] === ranked[1][1] || ranked[0][1] === unclassified) topHop = "tie";
        else topHop = ranked[0][0];
    }
    return {
        stages: {
            logged: counted.length,
            asked: counted.filter((r) => r.asked !== null).length,
            connected: counted.filter((r) => r.connected !== null).length,
            ...relayStages,
            proxyFirstByte: counted.filter((r) => within(r.arrived, r.firstByte)).length,
            answered: counted.filter((r) => r.end === "finished" || r.end === "closed").length,
        },
        drops,
        byHop,
        unclassified,
        relayExcess,
        answerNotFinished,
        topHop,
        retried: counted.filter((r) => (r.attempts?.length ?? 0) > 1).length,
        noConnect: counted.filter((r) => r.end === "no-connect").length,
        abandoned,
        capped: Boolean(proxy.full || proxy.abnormalFull || (proxy.end && (proxy.end.droppedNormal > 0 || proxy.end.droppedAbnormal > 0)) || (relay && (relay.droppedNormal > 0 || relay.droppedAbnormal > 0))),
    };
}

/**
 * Step 2's outcome, decided before measuring: a hop is named if it is the top hop in HOP_SHARE (70%) or more of the
 * failing runs, and no more than UNCLASSIFIED_LIMIT (30%) of all counted drops are unclassified; otherwise the top two
 * hops are named and the fix is the owner's call. No failing runs means 50 more. A failing run with no readable log
 * (`null`) or a capped reading gives no hop and no drops, but counts as a failing run. Failing runs with no counted
 * drop at all are "no-drops", with rule 7's answers that didn't finish (`answerNotFinished`) beside it.
 */
export function stepTwoOutcome(failingRuns: Array<RunReading | null>): { outcome: "named" | "top-two" | "no-hop" | "no-drops" | "no-failures"; hop: Hop | null; topTwo: Hop[]; perHop: Record<string, number>; unclassifiedShare: number | null; failingRuns: number; readable: number; unreadable: number; capped: number; answerNotFinished: number } {
    const readable = failingRuns.filter((r): r is RunReading => r !== null);
    const base = { failingRuns: failingRuns.length, readable: readable.length, unreadable: failingRuns.length - readable.length, capped: readable.filter((r) => r.capped).length, answerNotFinished: readable.reduce((a, r) => a + r.answerNotFinished, 0) };
    if (failingRuns.length === 0) return { outcome: "no-failures", hop: null, topTwo: [], perHop: {}, unclassifiedShare: null, ...base };
    // A capped reading lost lines on one side or both, so its matching can't be trusted: it gives no hop and no drops.
    const counted = readable.filter((r) => !r.capped);
    const perHop: Record<string, number> = {};
    for (const run of counted) if (run.topHop) perHop[run.topHop] = (perHop[run.topHop] ?? 0) + 1;
    const drops = counted.reduce((a, r) => a + r.drops, 0);
    const unclassifiedShare = drops === 0 ? null : counted.reduce((a, r) => a + r.unclassified, 0) / drops;
    // Only hops are named: a run's "tie" or "unclassified" counts in the share's denominator, never as a hop.
    const ranked = Object.entries(perHop).filter(([hop]) => hop in HOPS).sort((a, b) => b[1] - a[1]) as Array<[Hop, number]>;
    const topTwo = ranked.slice(0, 2).map(([hop]) => hop);
    if (counted.length === 0 || (unclassifiedShare !== null && unclassifiedShare > UNCLASSIFIED_LIMIT)) return { outcome: "no-hop", hop: null, topTwo, perHop, unclassifiedShare, ...base };
    // No counted drop in any failing run: nothing to name, and rule 7's answers that didn't finish are reported beside it.
    if (drops === 0) return { outcome: "no-drops", hop: null, topTwo: [], perHop, unclassifiedShare, ...base };
    const [first] = ranked;
    if (first && first[1] / failingRuns.length >= HOP_SHARE) return { outcome: "named", hop: first[0], topTwo, perHop, unclassifiedShare, ...base };
    return { outcome: "top-two", hop: null, topTwo, perHop, unclassifiedShare, ...base };
}

/**
 * TFP-316 A's clearance (owner ruling, 2026-12-08): per run and in total, the drops, the retried requests and the
 * no-connect requests, so a fault the retry absorbs still shows. A run with no readable log is listed with nulls.
 */
export function clearanceCounts(runs: Array<{ run: number; reading: RunReading | null }>) {
    const perRun = runs.map(({ run, reading }) => ({ run, drops: reading?.drops ?? null, retried: reading?.retried ?? null, noConnect: reading?.noConnect ?? null }));
    const readable = runs.flatMap(({ reading }) => (reading ? [reading] : []));
    const sum = (field: "drops" | "retried" | "noConnect") => readable.reduce((total, reading) => total + reading[field], 0);
    return { perRun, total: { runs: runs.length, readable: readable.length, drops: sum("drops"), retried: sum("retried"), noConnect: sum("noConnect") } };
}
