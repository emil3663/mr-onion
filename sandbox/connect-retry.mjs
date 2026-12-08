// Mr Onion's sandbox proxy: the connect phase, retried (TFP-316 Step 3, A; the Phase 45 record, TFP-316).
//
// Only the connect is retried, never a request that reached the target: the caller writes nothing until this hands it
// a socket that completed. Each attempt goes to the address the caller already checked (no second lookup, TFP-229).
// An attempt with no connect within CONNECT_TIMEOUT_MS is destroyed with nothing written, so an abandoned attempt is
// never held, and never written to; one that ends in a connect error is followed by the next too. Every attempt is
// recorded, so the fault stays visible in the connection log.

import { connect as netConnect } from "node:net";

/** Attempts in all, and the connect timeout of each (an answered connect takes milliseconds). */
export const CONNECT_ATTEMPTS = 3;
export const CONNECT_TIMEOUT_MS = 1000;

/**
 * Connects to `address:port`, up to CONNECT_ATTEMPTS attempts. Resolves `{ socket, attempts }`: `socket` is the attempt
 * that completed (its listeners are the caller's from here), or null when every attempt failed or `gone()` said the
 * client left. `attempts` holds one `{ at, result, code? }` per attempt: "connected", "timeout" or "failed".
 * `onConnected` runs when the winning attempt completes (the log's "connected" stage); `onAttempt` runs with the
 * attempts so far as each one ends, so a log stopped mid-retry still holds them. `connect` is replaced only by
 * the tests, which stand in for a route that holds or delays an attempt.
 */
export function connectWithRetry({ address, port, now, codeOf, gone = () => false, onConnected = () => undefined, onAttempt = () => undefined, connect = netConnect, attempts = CONNECT_ATTEMPTS, timeoutMs = CONNECT_TIMEOUT_MS }) {
    const tried = [];
    return new Promise((resolve) => {
        const next = () => {
            if (gone() || tried.length >= attempts) {
                resolve({ socket: null, attempts: tried });
                return;
            }
            const at = now();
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
