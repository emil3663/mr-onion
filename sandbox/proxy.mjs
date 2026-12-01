/**
 * Phase 45 (TFP-229, Decision 3): the sandbox's only way out. A forward proxy, in its own container, on the run's
 * internal network (as `proxy`) and on Docker's default bridge. The browser in the test container is told to use it
 * for every request, loopback included (`<-loopback>`), and the test container has no other route.
 *
 * It lets a request through only to an exact host:port pair in the run's allowed set (`allow`, `local`); anything
 * else gets 403 and one line in its refusal log, which Mr Onion reads back to name the host in the results.
 * - A remote host is looked up once, here. If any address it resolves to isn't a public unicast one (addresses.mjs:
 *   private, loopback, link-local, IPv4-mapped and the like), it's refused; otherwise the proxy connects to the
 *   address it checked, never looking the name up again, so a second DNS answer can't steer it.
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

/** At most this many refusal lines are written, then one line saying the log is full; a test can't fill the disk. */
const MAX_LOG_LINES = 500;
/** No host name is longer (RFC 1035); a longer one is a bad request, not a refusal line. */
const MAX_HOST = 253;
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
    return port >= 1 && port <= 65535 ? { host: normalHost(match[1] ?? match[2]), port } : null;
}

/**
 * Starts the proxy. `lookup` and `refusalOf` are replaced only by the tests, which run it on this machine's loopback:
 * a lookup that answers twice differently, and a check that lets one loopback address count as public, show that the
 * proxy connects to the address it checked.
 */
export function startProxy(config, { lookup = (host) => dnsLookup(host, { all: true, verbatim: true }), refusalOf = addressRefusal, port = config.listen ?? 3128, hostname = "0.0.0.0" } = {}) {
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

    /** Where to connect for host:port, or why not: { address, port } or { refused, detail }. */
    async function route(host, port) {
        if (isLoopbackName(host)) {
            if (own.has(port)) return { refused: "own-server", detail: own.get(port) };
            if (unrouted.has(pairKey(host, port))) return { refused: "no-local-route" };
            const via = local.get(pairKey(host, port));
            return via ? { address: via.host, port: via.port } : { refused: "not-allowed" };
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
        return { address: addresses[0], port };
    }

    const server = createServer(async (req, res) => {
        let url;
        try {
            url = new URL(req.url);
        } catch {
            res.writeHead(400, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy takes absolute-form requests only.\n");
            return;
        }
        if (url.protocol !== "http:") {
            res.writeHead(400, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy: only http: here; https goes through CONNECT.\n");
            return;
        }
        const host = normalHost(url.hostname);
        const port = Number(url.port || 80);
        if (host.length > MAX_HOST) {
            res.writeHead(400, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy: that isn't a host name.\n");
            req.resume();
            return;
        }
        const target = await route(host, port);
        if (target.refused) {
            refuse(host, port, target.refused, target.detail);
            res.writeHead(403, { "content-type": "text/plain" }).end(`Refused by Mr Onion's sandbox: ${host}:${port} isn't in this run's allowed set (${target.refused}).\n`);
            req.resume();
            return;
        }
        const headers = {};
        for (const [name, value] of Object.entries(req.headers)) if (!HOP_BY_HOP.has(name)) headers[name] = value;
        // The host the proxy checked, not one the test put in the header: a local pair's is localhost:<port> either way.
        headers.host = url.host;
        const release = await takeConnection(host, port);
        if (res.destroyed) {
            release();
            return;
        }
        const upstream = httpRequest({ host: target.address, port: target.port, method: req.method, path: `${url.pathname}${url.search}`, headers, agent: false, timeout: IDLE_MS }, (answer) => {
            const out = {};
            for (const [name, value] of Object.entries(answer.headers)) if (!HOP_BY_HOP.has(name)) out[name] = value;
            res.writeHead(answer.statusCode ?? 502, out);
            // Sent at once: an answer that is headers only and stays open (a request cap's slot) must reach the client
            // before any body does, or it never would.
            res.flushHeaders();
            answer.pipe(res);
        });
        upstream.on("close", release);
        upstream.on("timeout", () => upstream.destroy(new Error("timed out")));
        upstream.on("error", () => {
            if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" }).end("Mr Onion's sandbox proxy couldn't reach the host.\n");
            else res.destroy();
        });
        // TFP-230: a client that goes closes the connection to the target too, so whatever that connection held (a request
        // cap's slot) is handed back, rather than waiting out the idle time.
        res.on("close", () => {
            if (!res.writableFinished) upstream.destroy();
        });
        req.pipe(upstream);
    });

    server.on("connect", async (req, socket, head) => {
        socket.on("error", () => socket.destroy());
        const authority = parseAuthority(req.url);
        if (!authority) {
            socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
            return;
        }
        const target = await route(authority.host, authority.port);
        // The client may have gone while the name was looked up: nothing to connect for.
        if (socket.destroyed) return;
        if (target.refused) {
            refuse(authority.host, authority.port, target.refused, target.detail);
            socket.end(`HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nRefused by Mr Onion's sandbox: ${authority.host}:${authority.port} isn't in this run's allowed set (${target.refused}).\n`);
            return;
        }
        const release = await takeConnection(authority.host, authority.port);
        if (socket.destroyed) {
            release();
            return;
        }
        const upstream = connect({ host: target.address, port: target.port });
        upstream.on("close", release);
        upstream.setTimeout(IDLE_MS, () => upstream.destroy());
        socket.setTimeout(IDLE_MS, () => socket.destroy());
        let connected = false;
        upstream.on("connect", () => {
            connected = true;
            socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
            if (head?.length) upstream.write(head);
            upstream.pipe(socket);
            socket.pipe(upstream);
        });
        upstream.on("error", () => {
            if (!connected && socket.writable) socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
            else socket.destroy();
        });
        socket.on("close", () => upstream.destroy());
    });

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
}
