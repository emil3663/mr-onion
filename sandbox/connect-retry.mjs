// Mr Onion's sandbox proxy: the connect phase, retried (TFP-316 Step 3, A; the Phase 45 record, TFP-316).
//
// Only the connect is retried, never a request that reached the target: the caller writes nothing until this hands it
// a socket that completed. Each attempt goes to an address the caller already checked (no second lookup, TFP-229): the
// next one in turn, so a name that resolves to one address this network can't reach and one it can (IPv6 and IPv4 on a
// bridge without IPv6) is reached through the second (TFP-319, finding 14).
// An attempt with no connect within its timeout (CONNECT_TIMEOUTS_MS, backing off) is destroyed with nothing written,
// so an abandoned attempt is never held, and never written to; one that ends in a connect error is followed by the
// next too. Every attempt is recorded, so the fault stays visible in the connection log.

import { connect as netConnect } from "node:net";

/**
 * Each attempt's connect timeout, in order (an answered connect takes milliseconds). Round 2's backoff (owner decision,
 * 2026-12-08): 1, 2, 4 and 4 s ride out up to ~11 s of a dark route, still inside a test's 30 s.
 */
export const CONNECT_TIMEOUTS_MS = Object.freeze([1000, 2000, 4000, 4000]);
export const CONNECT_ATTEMPTS = CONNECT_TIMEOUTS_MS.length;

/**
 * Connects to `port` on `addresses`, one attempt per entry of `timeouts`, each to the next address in turn. Resolves `{ socket, attempts }`: `socket` is the attempt
 * that completed (its listeners are the caller's from here), or null when every attempt failed or `gone()` said the
 * client left. `attempts` holds one `{ at, result, code? }` per attempt: "connected", "timeout" or "failed".
 * `onConnected` runs when the winning attempt completes (the log's "connected" stage); `onAttempt` runs with the
 * attempts so far as each one ends, so a log stopped mid-retry still holds them. `connect` is replaced only by
 * the tests, which stand in for a route that holds or delays an attempt.
 */
export function connectWithRetry({ addresses, port, now, codeOf, gone = () => false, onConnected = () => undefined, onAttempt = () => undefined, connect = netConnect, timeouts = CONNECT_TIMEOUTS_MS }) {
    const tried = [];
    return new Promise((resolve) => {
        const next = () => {
            if (gone() || tried.length >= timeouts.length) {
                resolve({ socket: null, attempts: tried });
                return;
            }
            const at = now();
            const timeoutMs = timeouts[tried.length];
            const address = addresses[tried.length % addresses.length];
            let socket;
            try {
                socket = connect({ host: address, port });
            } catch (error) {
                tried.push({ at, result: "failed", code: codeOf(error) });
                onAttempt(tried);
                next();
                return;
            }
            let settled = false;
            const settle = (entry, won) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                socket.removeListener("connect", onConnect);
                socket.removeListener("error", onError);
                tried.push(entry);
                onAttempt(tried);
                if (won) {
                    onConnected();
                    resolve({ socket, attempts: tried });
                    return;
                }
                // Destroyed with nothing written: a late completion can't be used, or written to.
                socket.on("error", () => undefined);
                socket.destroy();
                next();
            };
            const onConnect = () => settle({ at, result: "connected" }, true);
            const onError = (error) => settle({ at, result: "failed", code: codeOf(error) }, false);
            const timer = setTimeout(() => settle({ at, result: "timeout" }, false), timeoutMs);
            socket.once("connect", onConnect);
            socket.once("error", onError);
        };
        next();
    });
}
