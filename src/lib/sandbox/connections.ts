/**
 * Phase 45, TFP-316 (owner decision, 2026-12-08: permanent, capped, kept with the run's evidence): the sandbox's
 * connection logs, so a request that got no answer can be traced to the hop that dropped it.
 *
 * - The proxy's log (sandbox/proxy.mjs, `connections.jsonl` in its output folder) is the container's output, so it's
 *   untrusted data: read through readSandboxOutput's rules after the proxy is gone, capped, and each line checked field
 *   by field against what the proxy writes. A line that isn't is counted, never shown.
 * - The relay's log is kept here, in Mr Onion's own process, one record per relayed connection, with the same caps:
 *   normal endings stop at a line or byte cap and are then only counted; the rest are kept up to a cap of their own.
 *
 * Neither holds a path, a query, a header or a body: ids, an allowed host:port (or "not allowed"), a method from a
 * fixed set, times in ms from each component's own start, byte counts and how it ended.
 */
import { isIP } from "node:net";
import { HOST_NAME } from "./network";
import { readSandboxOutput } from "./output";

/** The reader's host shape (network.ts), the proxy's too: one rule, not a copy (TFP-319, Ponytail). */
export { HOST_NAME };

/** The proxy's connection log, in its output folder: a file of its own, apart from the refusal log (refused.jsonl). */
export const CONNECTION_LOG = "connections.jsonl";

/** The proxy's write caps (sandbox/proxy.mjs's CONNECTION_CAPS, checked equal by the tests). */
export const CONNECTION_CAPS = { lines: 10_000, bytes: 4 * 1024 * 1024, abnormalLines: 2_000, abnormalBytes: 1024 * 1024 } as const;
const MAX_LINE = 1024;
/** Read at most both write caps together, plus room for the log's "full" lines and its last line. */
export const CONNECTION_LOG_MAX_BYTES = CONNECTION_CAPS.bytes + CONNECTION_CAPS.abnormalBytes + 4 * MAX_LINE;

const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "CONNECT", "OTHER"]);
const REQUEST_ENDS = new Set(["finished", "closed", "refused", "bad-request", "client-gone", "upstream-error", "timeout", "open-at-stop", "no-connect"]);
const CLIENT_ENDS = new Set(["closed", "error", "open-at-stop"]);
const CODE = /^[A-Z][A-Z0-9_]{1,31}$/;

export interface ProxyRequestLine {
    k: "req";
    id: number;
    cid: number | null;
    type: "http" | "connect";
    target: string;
    method: string;
    arrived: number;
    asked: number | null;
    connected: number | null;
    firstByte: number | null;
    closed: number | null;
    up?: number;
    down?: number;
    end: string;
    code?: string;
    /** TFP-316 A: each connect attempt, at most 4 (CONNECT_TIMEOUTS_MS) (absent before the request was asked upstream). */
    attempts?: ConnectAttempt[];
}

export interface ConnectAttempt {
    at: number;
    result: "connected" | "timeout" | "failed";
    code?: string;
}

export interface ProxyClientLine {
    k: "client";
    cid: number;
    opened: number;
    closed: number | null;
    end: string;
    code?: string;
}

export interface ProxyLogEnd {
    at: number;
    signal: string;
    droppedNormal: number;
    droppedAbnormal: number;
    writeErrors: number;
    tooLong: number;
}

export interface ProxyConnections {
    requests: ProxyRequestLine[];
    clients: ProxyClientLine[];
    /** Lines that weren't what the proxy writes: counted, never shown. */
    unreadable: number;
    /** The proxy stopped keeping normal endings at its cap (they're counted in `end`). */
    full: boolean;
    /** It stopped keeping the other endings too. */
    abnormalFull: boolean;
    /** Its last line, written at the stop: null if the proxy never got to write it (it was killed, not stopped). */
    end: ProxyLogEnd | null;
    problem: string | null;
}

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 86_400_000;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1e15;
const timeOrNull = (value: unknown) => value === null || isTime(value);

/** "host:port" with a host name or an IP address (bracketed if IPv6), or "not allowed". */
function isTarget(value: unknown): value is string {
    if (value === "not allowed") return true;
    if (typeof value !== "string" || value.length > 270) return false;
    const match = /^(?:\[([0-9a-f:.]{2,45})\]|([^:[\]]+)):(\d{1,5})$/.exec(value);
    if (!match) return false;
    const port = Number(match[3]);
    if (port < 1 || port > 65535) return false;
    return match[1] ? isIP(match[1]) === 6 : HOST_NAME.test(match[2]) || isIP(match[2]) === 4;
}

/** The proxy's connect attempts (sandbox/connect-retry.mjs's CONNECT_TIMEOUTS_MS): 1 to 4, each a time, a result and a code only on a failure. */
const MAX_ATTEMPTS = 4;
function isAttempts(value: unknown): boolean {
    if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ATTEMPTS) return false;
    return value.every((attempt: unknown) => {
        if (!attempt || typeof attempt !== "object" || Array.isArray(attempt)) return false;
        const a = attempt as Record<string, unknown>;
        if (!only(a, ["at", "result", "code"]) || !isTime(a.at)) return false;
        if (a.result === "failed") return typeof a.code === "string" && CODE.test(a.code);
        return (a.result === "connected" || a.result === "timeout") && a.code === undefined;
    });
}

function only(value: Record<string, unknown>, allowed: string[]): boolean {
    return Object.keys(value).every((key) => allowed.includes(key));
}

/**
 * One line of the proxy's connection log, checked field by field; null if any field isn't what the proxy writes. With
 * `allowed` (the run's allowed host:port pairs, as the proxy shows them), a target outside it is a line the proxy
 * wouldn't write either: the proxy logs any other host as "not allowed".
 */
export function parseConnectionLine(line: string, allowed?: ReadonlySet<string>): ProxyRequestLine | ProxyClientLine | { k: "full" | "abnormalFull" } | { k: "end"; end: ProxyLogEnd } | null {
    if (line.length > MAX_LINE) return null;
    let value: unknown;
    try {
        value = JSON.parse(line);
    } catch {
        return null;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const v = value as Record<string, unknown>;
    if (v.k === "full" || v.k === "abnormalFull") return only(v, ["k", "at"]) && isTime(v.at) ? { k: v.k } : null;
    if (v.k === "end") {
        if (!only(v, ["k", "at", "signal", "droppedNormal", "droppedAbnormal", "writeErrors", "tooLong"])) return null;
        if (!isTime(v.at) || (v.signal !== "SIGTERM" && v.signal !== "SIGINT" && v.signal !== "none")) return null;
        if (![v.droppedNormal, v.droppedAbnormal, v.writeErrors, v.tooLong].every(isCount)) return null;
        return { k: "end", end: { at: v.at as number, signal: v.signal as string, droppedNormal: v.droppedNormal as number, droppedAbnormal: v.droppedAbnormal as number, writeErrors: v.writeErrors as number, tooLong: v.tooLong as number } };
    }
    if (v.code !== undefined && (typeof v.code !== "string" || !CODE.test(v.code))) return null;
    if (v.k === "client") {
        if (!only(v, ["k", "cid", "opened", "closed", "end", "code"])) return null;
        if (!isCount(v.cid) || !isTime(v.opened) || !timeOrNull(v.closed) || typeof v.end !== "string" || !CLIENT_ENDS.has(v.end)) return null;
        return v as unknown as ProxyClientLine;
    }
    if (v.k === "req") {
        if (!only(v, ["k", "id", "cid", "type", "target", "method", "arrived", "asked", "connected", "firstByte", "closed", "up", "down", "end", "code", "attempts"])) return null;
        if (!isCount(v.id) || !(v.cid === null || isCount(v.cid)) || (v.type !== "http" && v.type !== "connect")) return null;
        if (!isTarget(v.target) || (allowed && v.target !== "not allowed" && !allowed.has(v.target as string)) || typeof v.method !== "string" || !METHODS.has(v.method)) return null;
        if (!isTime(v.arrived) || ![v.asked, v.connected, v.firstByte, v.closed].every(timeOrNull)) return null;
        if ((v.up !== undefined && !isCount(v.up)) || (v.down !== undefined && !isCount(v.down))) return null;
        if (typeof v.end !== "string" || !REQUEST_ENDS.has(v.end)) return null;
        if (v.attempts !== undefined && !isAttempts(v.attempts)) return null;
        return v as unknown as ProxyRequestLine;
    }
    return null;
}

/** host:port as the proxy's log shows a pair: an IPv6 address in brackets. */
export function shownTarget(endpoint: { host: string; port: number }): string {
    return `${endpoint.host.includes(":") ? `[${endpoint.host}]` : endpoint.host}:${endpoint.port}`;
}

/** The proxy's connection log, read as data once the proxy is gone, each target held to the run's allowed set. */
export async function readProxyConnections(proxyOutputDir: string, allowed?: ReadonlySet<string>): Promise<ProxyConnections> {
    const empty: ProxyConnections = { requests: [], clients: [], unreadable: 0, full: false, abnormalFull: false, end: null, problem: null };
    const read = await readSandboxOutput(proxyOutputDir, CONNECTION_LOG, CONNECTION_LOG_MAX_BYTES);
    if (!read.ok) return { ...empty, problem: read.reason };
    const out = { ...empty, requests: [] as ProxyRequestLine[], clients: [] as ProxyClientLine[] };
    for (const line of read.content.toString("utf8").split("\n")) {
        if (!line.trim()) continue;
        const parsed = parseConnectionLine(line, allowed);
        if (!parsed) out.unreadable++;
        else if (parsed.k === "req") out.requests.push(parsed);
        else if (parsed.k === "client") out.clients.push(parsed);
        else if (parsed.k === "full") out.full = true;
        else if (parsed.k === "abnormalFull") out.abnormalFull = true;
        else if (parsed.k === "end") out.end = parsed.end;
    }
    return out;
}

/** One relayed connection, as the relay saw it. */
export interface RelayConnectionLine {
    id: number;
    /** The local endpoint it relays to: "localhost:4200". */
    endpoint: string;
    accepted: number;
    /** Each onward connect attempt with its address family, so a hung IPv6 attempt shows, not only the one that won. */
    attempts: Array<{ family: 4 | 6; at: number; result: "connected" | "failed" | "timed-out" | "pending"; code?: string }>;
    connectedOnward: number | null;
    firstByte: number | null;
    closed: number | null;
    up: number;
    down: number;
    /** finished: it got its first byte; no-onward / no-first-byte: the far side closed before that; error; open-at-stop. */
    end: RelayEnd;
    code?: string;
}

export type RelayEnd = "finished" | "no-onward" | "no-first-byte" | "error" | "open-at-stop";
/** As the proxy's LATE_MS: a first byte later than this after the relay accepted is a stall, kept as abnormal. */
const RELAY_LATE_MS = 5000;

export interface RelayConnections {
    connections: RelayConnectionLine[];
    droppedNormal: number;
    droppedAbnormal: number;
    full: boolean;
    abnormalFull: boolean;
}

/** The relay's own log, in memory, capped as the proxy's is. */
export function relayConnectionLog(caps: { lines: number; bytes: number; abnormalLines: number; abnormalBytes: number } = CONNECTION_CAPS) {
    const t0 = performance.now();
    const now = () => Math.round(performance.now() - t0);
    const kept: RelayConnectionLine[] = [];
    const open = new Set<RelayConnectionLine>();
    const state: Omit<RelayConnections, "connections"> = { droppedNormal: 0, droppedAbnormal: 0, full: false, abnormalFull: false };
    const normal = { lines: 0, bytes: 0 };
    const abnormal = { lines: 0, bytes: 0 };
    let nextId = 0;

    function keep(line: RelayConnectionLine) {
        const bytes = JSON.stringify(line).length + 1;
        if (line.end === "finished" && line.firstByte !== null && line.firstByte - line.accepted <= RELAY_LATE_MS) {
            // Once full, every later normal line is only counted.
            if (!state.full && normal.lines < caps.lines && normal.bytes + bytes <= caps.bytes) {
                normal.lines++;
                normal.bytes += bytes;
                kept.push(line);
            } else {
                state.droppedNormal++;
                state.full = true;
            }
            return;
        }
        if (!state.abnormalFull && abnormal.lines < caps.abnormalLines && abnormal.bytes + bytes <= caps.abnormalBytes) {
            abnormal.lines++;
            abnormal.bytes += bytes;
            kept.push(line);
        } else {
            state.droppedAbnormal++;
            state.abnormalFull = true;
        }
    }

    return {
        now,
        start(endpoint: string) {
            const line: RelayConnectionLine = { id: ++nextId, endpoint, accepted: now(), attempts: [], connectedOnward: null, firstByte: null, closed: null, up: 0, down: 0, end: "finished" };
            open.add(line);
            return {
                line,
                end(how: Exclude<RelayEnd, "open-at-stop">, extra: { up: number; down: number; code?: string }) {
                    if (!open.delete(line)) return;
                    keep({ ...line, ...extra, closed: now(), end: how });
                },
            };
        },
        /** Every connection still open, as open-at-stop. */
        stop(bytes: (line: RelayConnectionLine) => { up: number; down: number } = () => ({ up: 0, down: 0 })) {
            for (const line of [...open]) {
                open.delete(line);
                keep({ ...line, ...bytes(line), closed: null, end: "open-at-stop" });
            }
        },
        read(): RelayConnections {
            return { connections: [...kept], ...state };
        },
    };
}
