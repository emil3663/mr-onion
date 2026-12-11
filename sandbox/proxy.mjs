/**
 * Phase 45 (TFP-229, Decision 3): the sandbox's only way out. A forward proxy, in its own container, on the run's
 * internal network (as `proxy`) and on Docker's default bridge. The browser in the test container is told to use it
 * for every request, loopback included (`<-loopback>`), and the test container has no other route.
 *
 * It lets a request through only to an exact host:port pair in the run's allowed set (`allow`, `local`); anything
 * else gets 403 and one line in its refusal log, which Mr Onion reads back to name the host in the results.
 * - A remote host is looked up once, here. If any address it resolves to isn't a public unicast one (addresses.mjs:
 *   private, loopback, link-local, IPv4-mapped and the like), it's refused; otherwise the proxy connects only to
 *   the addresses it checked, each in turn while one can't be reached (TFP-319 finding 14), never looking the name up
 *   again, so a second DNS answer can't steer it.
 * - A local target (`localhost:4200`) goes to Mr Onion's relay on the host (`via`), which connects to that one port on
 *   the host's loopback. The request passes through unchanged, its Host header included.
 * - A local port named in `own` (Mr Onion's own server, the local model) is refused with that reason, whatever else
 *   the run names. A local pair in `unrouted` (no route to this machine with this engine) is refused as such.
 * - A plain HTTP request's Host header is set to the host and port the proxy checked, so a shared front end can't be
 *   asked for another site by a Host the test chose (the fresh-context review). An HTTPS tunnel's TLS name (SNI) is
 *   the test's: the proxy can't see inside it (the record's "Not covered").
 *
 * Plain HTTP comes as an absolute-form request; HTTPS and WebSockets as CONNECT tunnels. It reads no body and keeps
 * nothing: it only decides where a connection may go.
 *
 * Run as `node proxy.mjs <config.json>`. The tests start it in-process with startProxy().
 */
import { appendFileSync, readFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { lookup as dnsLookup } from "node:dns/promises";
import { connect, isIP } from "node:net";
import { pathToFileURL } from "node:url";
import { addressRefusal } from "./addresses.mjs";
import { connectWithRetry } from "./connect-retry.mjs";
import { connectionLog, loggedCode, loggedMethod } from "./connection-log.mjs";

export { CONNECTION_CAPS, MAX_CONNECTION_LINE, LOGGED_METHODS, LATE_MS, endedNormally, connectionLog, loggedMethod, loggedCode } from "./connection-log.mjs";

/** At most this many refusal lines are written, then one line saying the log is full; a test can't fill the disk. */
const MAX_LOG_LINES = 500;
/**
 * A host name (at most 253 characters, RFC 1035; `_` as some names use) or an IP address; anything else is a bad request,
 * never a refusal line. The results' reader (src/lib/sandbox/network.ts HOST_NAME) reads the same shape, and every line
 * is then plain ASCII of a few hundred bytes, so 501 of them stay under the reader's byte limit: a host the URL parser
 * decoded to `"` (two bytes in JSON) could otherwise fill it and lose the refusals before them (TFP-319 finding 4).
 */
export const HOST_NAME = /^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]{0,62})(\.[a-z0-9_]([a-z0-9_-]{0,62}))*$/;
const isHost = (host) => HOST_NAME.test(host) || isIP(host) !== 0;
const HOP_BY_HOP = new Set(["proxy-connection", "proxy-authorization", "proxy-authenticate", "connection", "keep-alive", "te", "trailer", "transfer-encoding", "upgrade"]);
const IDLE_MS = 120_000;

/** localhost, a .localhost name, 127.0.0.0/8 or ::1, as the run's local targets are named. */
export function isLoopbackName(host) {
    return host === "localhost" || host.endsWith(".localhost") || /^127(\.\d{1,3}){3}$/.test(host) || host === "::1";
}

export function normalHost(host) {
    return String(host).toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

const pairKey = (host, port) => `${normalHost(host)}|${Number(port)}`;

/** host:port from a CONNECT target ("example.com:443", "[::1]:8091"), or null. */
export function parseAuthority(text) {
    const match = /^(?:\[([0-9a-fA-F:.]{2,45})\]|([^\s:/[\]@]{1,253})):(\d{1,5})$/.exec(String(text));
    if (!match) return null;
    const port = Number(match[3]);
    const host = normalHost(match[1] ?? match[2]);
    return port >= 1 && port <= 65535 && isHost(host) ? { host, port } : null;
}

/**
 * Starts the proxy. `lookup` and `refusalOf` are replaced only by the tests, which run it on this machine's loopback:
 * a lookup that answers twice differently, and a check that lets one loopback address count as public, show that the
 * proxy connects to the address it checked. `connect` stands in for a route that holds or delays an attempt (TFP-316 A).
 */
export function startProxy(config, { lookup = (host) => dnsLookup(host, { all: true, verbatim: true }), refusalOf = addressRefusal, connect: connectAttempt = connect, port = config.listen ?? 3128, hostname = "0.0.0.0" } = {}) {
    const allow = new Set((config.allow ?? []).map((entry) => pairKey(entry.host, entry.port)));
    const local = new Map((config.local ?? []).map((entry) => [pairKey(entry.host, entry.port), entry.via]));
    const own = new Map((config.own ?? []).map((entry) => [Number(entry.port), String(entry.what)]));
    const unrouted = new Set((config.unrouted ?? []).map((entry) => pairKey(entry.host, entry.port)));
    // TFP-230 (owner, 2026-11-29): a capped host gets at most `limit` connections at once, so a test that ignores the
    // request cap's fixture is still bounded. The rest wait their turn rather than fail. For HTTPS this bounds
    // connections, not the requests sent over each one.
    // Pairs in one pool share it (owner, 2026-11-29): a capped run's pairs are one pool, as its request cap's slots are
    // one pool for the run. A pair with no pool has its own.
    const pools = new Map();
    const limits = new Map((config.connectionLimits ?? []).map((entry) => {
        const poolKey = entry.pool ? `pool|${entry.pool}` : pairKey(entry.host, entry.port);
        if (!pools.has(poolKey)) pools.set(poolKey, { limit: Math.max(1, Number(entry.limit)), active: 0, waiting: [] });
        return [pairKey(entry.host, entry.port), pools.get(poolKey)];
    }));
    /** Resolves with a release function once the pair has a free connection; at once for a pair with no limit. */
    function takeConnection(host, port) {
        const entry = limits.get(pairKey(host, port));
        if (!entry) return Promise.resolve(() => undefined);
        return new Promise((resolve) => {
            const give = () => {
                entry.active++;
                let released = false;
                resolve(() => {
                    if (released) return;
                    released = true;
                    entry.active--;
                    entry.waiting.shift()?.();
                });
            };
            if (entry.active < entry.limit) give();
            else entry.waiting.push(give);
        });
    }
    const logged = new Set();
    let lines = 0;
    // TFP-316: the connection log, a file of its own beside the refusal log, with caps of its own.
    const connections = connectionLog(config.connectionLog, config.connectionCaps);
    /** A target as the connection log shows it: by name only if it's in the run's allowed set. */
    const shown = (host, port) => (allow.has(pairKey(host, port)) || local.has(pairKey(host, port)) ? `${host.includes(":") ? `[${host}]` : host}:${port}` : "not allowed");
    let nextId = 0;
    const clientOf = new WeakMap();

    function write(entry) {
        try {
            appendFileSync(config.log, `${JSON.stringify(entry)}\n`);
        } catch { /* the log is best effort; the request is refused either way */ }
    }

    function refuse(host, port, why, detail) {
        const key = `${host}|${port}|${why}`;
        if (logged.has(key) || lines > MAX_LOG_LINES || !config.log) return;
        logged.add(key);
        lines++;
        // Past the cap, one last line says so, so the results can't be emptied of the refusal that mattered unnoticed.
        if (lines > MAX_LOG_LINES) write({ logFull: MAX_LOG_LINES });
        else write({ host, port, why, ...(detail ? { detail } : {}) });
    }

    /** Where to connect for host:port, or why not: { addresses, port } (every one checked) or { refused, detail }. */
    async function route(host, port) {
        if (isLoopbackName(host)) {
            if (own.has(port)) return { refused: "own-server", detail: own.get(port) };
            if (unrouted.has(pairKey(host, port))) return { refused: "no-local-route" };
            const via = local.get(pairKey(host, port));
            return via ? { addresses: [via.host], port: via.port } : { refused: "not-allowed" };
        }
        if (!allow.has(pairKey(host, port))) return { refused: "not-allowed" };
        let addresses;
        if (isIP(host)) addresses = [host];
        else {
            try {
                addresses = (await lookup(host)).map((entry) => entry.address);
            } catch (error) {
                return { refused: "no-address", detail: String(error?.code ?? "lookup failed").slice(0, 40) };
            }
        }
        if (addresses.length === 0) return { refused: "no-address", detail: "no address" };
        for (const address of addresses) {
            const refusal = refusalOf(address);
            if (refusal) return { refused: "private-address", detail: `${refusal}: ${address}`.slice(0, 120) };
        }
        // All of them, each checked above: the connect tries the next when one can't be reached (finding 14).
        return { addresses, port };
    }

    /** The log's record for one request or tunnel; logging never stops a request, so a failure here is swallowed. */
    function requestRecord(req, type, target, method) {
        try {
            return connections.start({ k: "req", id: ++nextId, cid: clientOf.get(req.socket) ?? null, type, target, method: loggedMethod(method), arrived: connections.now(), asked: null, connected: null, firstByte: null });
        } catch {
            return { record: {}, mark() {}, end() {} };
        }
    }

    const server = createServer(async (req, res) => {
        const log = requestRecord(req, "http", "not allowed", req.method);
        let url;
        try {
            url = new URL(req.url);
        } catch {
            res.writeHead(400, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy takes absolute-form requests only.\n");
            log.end("bad-request");
            return;
        }
        if (url.protocol !== "http:") {
            res.writeHead(400, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy: only http: here; https goes through CONNECT.\n");
            log.end("bad-request");
            return;
        }
        const host = normalHost(url.hostname);
        const port = Number(url.port || 80);
        if (!isHost(host)) {
            res.writeHead(400, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy: that isn't a host name.\n");
            req.resume();
            log.end("bad-request");
            return;
        }
        log.record.target = shown(host, port);
        const target = await route(host, port);
        if (target.refused) {
            refuse(host, port, target.refused, target.detail);
            res.writeHead(403, { "content-type": "text/plain" }).end(`Refused by Mr Onion's sandbox: ${host}:${port} isn't in this run's allowed set (${target.refused}).\n`);
            req.resume();
            log.end("refused");
            return;
        }
        const headers = {};
        for (const [name, value] of Object.entries(req.headers)) if (!HOP_BY_HOP.has(name)) headers[name] = value;
        // The host the proxy checked, not one the test put in the header: a local pair's is localhost:<port> either way.
        headers.host = url.host;
        const release = await takeConnection(host, port);
        if (res.destroyed) {
            release();
            log.end("client-gone");
            return;
        }
        log.mark("asked");
        const tried = await connectWithRetry({ addresses: target.addresses, port: target.port, now: connections.now, codeOf: loggedCode, connect: connectAttempt, gone: () => res.destroyed, onConnected: () => log.mark("connected"), onAttempt: (made) => (log.record.attempts = made) });
        if (!tried.socket || res.destroyed) {
            tried.socket?.destroy();
            release();
            req.resume();
            if (res.destroyed) log.end("client-gone");
            else {
                res.writeHead(502, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy couldn't reach the host.\n");
                log.end("no-connect", tried.attempts.at(-1)?.code ? { code: tried.attempts.at(-1).code } : {});
            }
            return;
        }
        let failed = null;
        const upstreamSocket = tried.socket;
        // TFP-316 A: the request is written to the attempt that completed, and to no other.
        const upstream = httpRequest({ createConnection: () => upstreamSocket, host: upstreamSocket.remoteAddress ?? target.addresses[0], port: target.port, method: req.method, path: `${url.pathname}${url.search}`, headers, timeout: IDLE_MS }, (answer) => {
            log.mark("firstByte");
            const out = {};
            for (const [name, value] of Object.entries(answer.headers)) if (!HOP_BY_HOP.has(name)) out[name] = value;
            res.writeHead(answer.statusCode ?? 502, out);
            // Sent at once: an answer that is headers only and stays open (a request cap's slot) must reach the client
            // before any body does, or it never would.
            res.flushHeaders();
            answer.pipe(res);
        });
        upstream.on("close", release);
        upstream.on("timeout", () => {
            failed ??= "timeout";
            upstream.destroy(new Error("timed out"));
        });
        upstream.on("error", (error) => {
            failed ??= loggedCode(error);
            if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy couldn't reach the host.\n");
            else res.destroy();
        });
        // TFP-230: a client that goes closes the connection to the target too, so whatever that connection held (a request
        // cap's slot) is handed back, rather than waiting out the idle time.
        res.on("close", () => {
            // The slot is given back once when the request ends, whatever its connection did (TFP-316 A).
            release();
            const finished = res.writableFinished;
            if (!finished) upstream.destroy();
            const bytes = { up: upstreamSocket?.bytesWritten ?? 0, down: upstreamSocket?.bytesRead ?? 0 };
            if (failed === "timeout") log.end("timeout", bytes);
            else if (failed) log.end("upstream-error", { ...bytes, code: failed });
            else log.end(finished ? "finished" : "client-gone", bytes);
        });
        req.pipe(upstream);
    });

    server.on("connection", (socket) => {
        try {
            const cid = ++nextId;
            clientOf.set(socket, cid);
            const log = connections.start({ k: "client", cid, opened: connections.now() });
            let failed = null;
            socket.on("error", (error) => { failed ??= loggedCode(error); });
            socket.on("close", () => (failed ? log.end("error", { code: failed }) : log.end("closed")));
        } catch { /* logging never stops a connection */ }
    });

    server.on("connect", async (req, socket, head) => {
        socket.on("error", () => socket.destroy());
        const log = requestRecord(req, "connect", "not allowed", "CONNECT");
        const authority = parseAuthority(req.url);
        if (!authority) {
            socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
            log.end("bad-request");
            return;
        }
        log.record.target = shown(authority.host, authority.port);
        const target = await route(authority.host, authority.port);
        // The client may have gone while the name was looked up: nothing to connect for.
        if (socket.destroyed) {
            log.end("client-gone");
            return;
        }
        if (target.refused) {
            refuse(authority.host, authority.port, target.refused, target.detail);
            socket.end(`HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nRefused by Mr Onion's sandbox: ${authority.host}:${authority.port} isn't in this run's allowed set (${target.refused}).\n`);
            log.end("refused");
            return;
        }
        const release = await takeConnection(authority.host, authority.port);
        if (socket.destroyed) {
            release();
            log.end("client-gone");
            return;
        }
        log.mark("asked");
        const tried = await connectWithRetry({ addresses: target.addresses, port: target.port, now: connections.now, codeOf: loggedCode, connect: connectAttempt, gone: () => socket.destroyed, onConnected: () => log.mark("connected"), onAttempt: (made) => (log.record.attempts = made) });
        if (!tried.socket || socket.destroyed) {
            tried.socket?.destroy();
            release();
            if (socket.destroyed) log.end("client-gone");
            else {
                socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
                log.end("no-connect", tried.attempts.at(-1)?.code ? { code: tried.attempts.at(-1).code } : {});
            }
            return;
        }
        const upstream = tried.socket;
        let failed = null;
        let upstreamClosed = false;
        upstream.on("close", () => {
            upstreamClosed = true;
            release();
        });
        upstream.setTimeout(IDLE_MS, () => {
            failed ??= "timeout";
            upstream.destroy();
        });
        socket.setTimeout(IDLE_MS, () => {
            failed ??= "timeout";
            socket.destroy();
        });
        upstream.on("error", (error) => {
            failed ??= loggedCode(error);
            socket.destroy();
        });
        // TFP-316 A: the 200, then the tunnel's first bytes, go to the attempt that completed, and to no other.
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head?.length) upstream.write(head);
        upstream.pipe(socket);
        socket.pipe(upstream);
        // After the pipe, so this listener never starts the flow early.
        upstream.once("data", () => log.mark("firstByte"));
        socket.on("close", () => {
            upstream.destroy();
            const bytes = { up: upstream.bytesWritten ?? 0, down: upstream.bytesRead ?? 0 };
            if (failed === "timeout") log.end("timeout", bytes);
            else if (failed) log.end("upstream-error", { ...bytes, code: failed });
            // A tunnel the client closes once the target has answered is an ordinary ending (a browser closing its own
            // HTTPS or WebSocket tunnel), not a client that went before an answer.
            else log.end(upstreamClosed ? "finished" : log.record.firstByte !== null && log.record.firstByte !== undefined ? "closed" : "client-gone", bytes);
        });
    });
    /** TFP-316: writes every open record as open-at-stop, and the log's last line; resolves once it's on disk. */
    server.stopConnectionLog = (signal) => connections.stop(signal);

    // A WebSocket comes through CONNECT; an absolute-form upgrade isn't followed.
    server.on("upgrade", (req, socket) => socket.end("HTTP/1.1 501 Not Implemented\r\nConnection: close\r\n\r\n"));
    server.on("clientError", (error, socket) => {
        if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        else socket.destroy();
    });

    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, hostname, () => resolve(server));
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const config = JSON.parse(readFileSync(process.argv[2], "utf8"));
    const server = await startProxy(config);
    console.log(`mr-onion-proxy listening on ${server.address().port}`);
    // TFP-316: Mr Onion stops the proxy with a signal and a short wait before removing it, so a request still open (a
    // stalled one) is written as open-at-stop rather than lost.
    for (const signal of ["SIGTERM", "SIGINT"]) {
        process.once(signal, () => {
            server.stopConnectionLog(signal).finally(() => process.exit(0));
        });
    }
}
