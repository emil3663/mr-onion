// Mr Onion's sandbox proxy: its connection log (TFP-316 Step 1; the Phase 45 record, TFP-316). Moved out of proxy.mjs
// whole (TFP-316 Step 3), which re-exports it, so the proxy stays within its file limit.

import { createWriteStream } from "node:fs";

/**
 * TFP-316 (owner decision, 2026-12-08: permanent): the connection log's caps while it's written, into a folder mounted
 * from the host for the whole run. Lines that ended normally stop at CONNECTION_LINES lines or CONNECTION_BYTES bytes,
 * then are only counted; lines that ended any other way go on being kept, so a stall late in a long suite still shows,
 * up to ABNORMAL_LINES or ABNORMAL_BYTES of their own, then are only counted too. A config may lower them (the tests),
 * never raise them. Mr Onion's reader (connections.ts) reads at most the sum of both, plus the last two lines.
 */
export const CONNECTION_CAPS = { lines: 10_000, bytes: 4 * 1024 * 1024, abnormalLines: 2_000, abnormalBytes: 1024 * 1024 };
/** No line is longer: one that would be is dropped and counted, so the caps above bound the file. */
export const MAX_CONNECTION_LINE = 1024;
/** The methods logged by name; any other is the test's own text and is logged as OTHER. */
export const LOGGED_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "CONNECT"]);
const NORMAL_ENDS = new Set(["finished", "closed", "refused"]);
/** TFP-316's drop: a request asked upstream with no first byte within this many ms. Kept as abnormal, however it ended. */
export const LATE_MS = 5000;
/** Whether a line is an ordinary ending, only counted past the cap; a request that stalled never is. */
export function endedNormally(entry) {
    if (!NORMAL_ENDS.has(entry.end)) return false;
    // A request that needed a retry is kept too, so a retry is never only counted past the cap (TFP-316 A).
    if (entry.k === "req" && Array.isArray(entry.attempts) && entry.attempts.length > 1) return false;
    return !(entry.k === "req" && entry.asked !== null && entry.asked !== undefined && (entry.firstByte === null || entry.firstByte === undefined || entry.firstByte - entry.arrived > LATE_MS));
}

/**
 * The connection log: one JSON line per client connection and per request or tunnel, written through a stream (never
 * blocking a request), its write errors counted and never thrown. Only ids, an allowed host:port or "not allowed", a
 * method from LOGGED_METHODS or OTHER, times in ms from the proxy's start, byte counts and how it ended. Never a path,
 * a query, a header or a body.
 */
export function connectionLog(path, configured = {}) {
    // No file named: nothing is recorded at all (the tests' proxies, and TFP-316's cost measurement with logging off).
    if (!path) {
        const none = { record: {}, mark() {}, end() {} };
        return { now: () => 0, start: () => none, stop: () => Promise.resolve(), counts: { droppedNormal: 0, droppedAbnormal: 0, writeErrors: 0, tooLong: 0 } };
    }
    const caps = Object.fromEntries(Object.entries(CONNECTION_CAPS).map(([name, most]) => [name, Math.max(0, Math.min(most, Number(configured[name] ?? most)))]));
    const t0 = performance.now();
    const now = () => Math.round(performance.now() - t0);
    const counts = { droppedNormal: 0, droppedAbnormal: 0, writeErrors: 0, tooLong: 0 };
    let normal = { lines: 0, bytes: 0 };
    let abnormal = { lines: 0, bytes: 0 };
    let fullWritten = false;
    let abnormalFullWritten = false;
    let broken = false;
    const stream = createWriteStream(path, { flags: "a" });
    // A failed write (a full disk, a folder gone) stops the log, never a request.
    stream.on("error", () => { broken = true; });
    const open = new Set();
    let ended = false;

    function put(entry) {
        if (broken || ended) {
            counts.writeErrors++;
            return;
        }
        // A line still queued when the stream fails is lost too: its callback counts it (Step 1's second review).
        stream.write(`${JSON.stringify(entry)}\n`, (error) => {
            if (error) counts.writeErrors++;
        });
    }

    function keep(entry) {
        const text = JSON.stringify(entry);
        const bytes = Buffer.byteLength(text) + 1;
        if (bytes > MAX_CONNECTION_LINE) {
            counts.tooLong++;
            return;
        }
        if (endedNormally(entry)) {
            // Once full, every later normal line is only counted, so "full" marks where writing stopped.
            if (!fullWritten && normal.lines < caps.lines && normal.bytes + bytes <= caps.bytes) {
                normal.lines++;
                normal.bytes += bytes;
                put(entry);
                return;
            }
            counts.droppedNormal++;
            if (!fullWritten) {
                fullWritten = true;
                put({ k: "full", at: now() });
            }
            return;
        }
        if (!abnormalFullWritten && abnormal.lines < caps.abnormalLines && abnormal.bytes + bytes <= caps.abnormalBytes) {
            abnormal.lines++;
            abnormal.bytes += bytes;
            put(entry);
            return;
        }
        counts.droppedAbnormal++;
        if (!abnormalFullWritten) {
            abnormalFullWritten = true;
            put({ k: "abnormalFull", at: now() });
        }
    }

    return {
        now,
        /** A record for one client connection or request, written once it ends (or at the stop, as open-at-stop). */
        start(fields) {
            const record = { ...fields };
            open.add(record);
            let done = false;
            return {
                record,
                mark(stage) {
                    if (record[stage] === undefined || record[stage] === null) record[stage] = now();
                },
                end(how, extra = {}) {
                    if (done) return;
                    done = true;
                    open.delete(record);
                    try {
                        keep({ ...record, closed: now(), ...extra, end: how });
                    } catch {
                        counts.writeErrors++;
                    }
                },
            };
        },
        /** At the stop: every record still open as open-at-stop, then a last line with the counts; resolves once written. */
        stop(signal) {
            if (ended) return Promise.resolve();
            for (const record of [...open]) {
                open.delete(record);
                try {
                    keep({ ...record, closed: null, end: "open-at-stop" });
                } catch {
                    counts.writeErrors++;
                }
            }
            put({ k: "end", at: now(), signal: String(signal ?? "none"), ...counts });
            ended = true;
            return new Promise((resolve) => {
                stream.end(() => resolve());
                stream.once("error", () => resolve());
            });
        },
        counts,
    };
}

/** The method, if it's one LOGGED_METHODS names; OTHER otherwise. */
export function loggedMethod(method) {
    const upper = String(method ?? "").toUpperCase();
    return LOGGED_METHODS.has(upper) ? upper : "OTHER";
}

/** An error's code, if it looks like one of Node's (ECONNRESET); OTHER otherwise: never the error's message. */
export function loggedCode(error) {
    const code = error?.code;
    return typeof code === "string" && /^[A-Z][A-Z0-9_]{1,31}$/.test(code) ? code : "OTHER";
}
