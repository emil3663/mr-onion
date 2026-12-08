/**
 * Phase 45, TFP-316 Step 3, A: the proxy retries the connect phase only (the Phase 45 record, TFP-316, "A's design
 * check"; owner rulings of 2026-12-08). Attacks 1 to 7 and the lookup mutation's test.
 *
 * A connect that hangs can't be produced on loopback (it completes in the kernel), so each test gives the proxy a
 * connector that holds or delays an attempt: a real socket left "connecting", connected late or never. What a held
 * attempt would deliver if written to is real: a socket connected late sends what was queued on it. The retry, the
 * writes and the closing are the proxy's own code. The Docker test (sandbox-network.test.ts) runs the real path.
 *
 * ISTQB techniques: error guessing (the double send, the second lookup, the leaked slot), boundary values (the last
 * attempt, the 1 s timeout), state transition (connecting, connected, destroyed).
 */

import assert from "node:assert";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { connect, createServer as createTcpServer, Socket, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { CONNECT_ATTEMPTS, CONNECT_TIMEOUTS_MS } from "../../../sandbox/connect-retry.mjs";
import { endedNormally, startProxy } from "../../../sandbox/proxy.mjs";
import { CONNECTION_LOG, parseConnectionLine } from "./connections.ts";

/** The first attempt's timeout, and the time every attempt takes to run out. */
const FIRST_MS = CONNECT_TIMEOUTS_MS[0];
const ALL_MS = CONNECT_TIMEOUTS_MS.reduce((sum, ms) => sum + ms, 0);

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-connect-retry-test-"));
const closers: Array<() => Promise<void> | void> = [];
after(async () => {
    for (const close of closers.reverse()) await close();
    rmSync(scratch, { recursive: true, force: true });
});

async function listen(server: Server | ReturnType<typeof createTcpServer>): Promise<number> {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    closers.push(() => new Promise<void>((resolve) => { if ("closeAllConnections" in server) server.closeAllConnections(); server.close(() => resolve()); }));
    return (server.address() as AddressInfo).port;
}

/** An HTTP server that records each request's method and whole body, and counts the connections made to it. */
async function target() {
    const seen: Array<{ method: string; body: string }> = [];
    let connections = 0;
    const server = createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
            seen.push({ method: req.method ?? "", body });
            res.end("answered");
        });
    });
    server.on("connection", () => connections++);
    return { port: await listen(server), seen, connections: () => connections };
}

/** A TCP server that records the bytes each connection sends. */
async function tcpTarget() {
    const got: string[] = [];
    const server = createTcpServer((socket) => {
        const at = got.push("") - 1;
        socket.on("data", (chunk) => (got[at] += chunk));
        socket.on("error", () => undefined);
    });
    return { port: await listen(server), got };
}

type Connect = (options: { host: string; port: number }) => Socket;
const setConnecting = (socket: Socket, value: boolean) => ((socket as unknown as { connecting: boolean }).connecting = value);
/** An attempt that never completes: a socket left "connecting". */
const held: Connect = () => {
    const socket = new Socket();
    setConnecting(socket, true);
    closers.push(() => void socket.destroy());
    return socket;
};
/** An attempt that completes `ms` later, unless it was destroyed first; what was queued on it is then sent. */
const late = (ms: number): Connect => (options) => {
    const socket = new Socket();
    setConnecting(socket, true);
    setTimeout(() => {
        if (socket.destroyed) return;
        setConnecting(socket, false);
        socket.connect(options.port, options.host);
    }, ms);
    closers.push(() => void socket.destroy());
    return socket;
};
const real: Connect = (options) => connect(options);
/** A route that is dark for `ms` from its first attempt: an attempt started in that time never completes; later ones do. */
function dark(ms: number) {
    let from: number | null = null;
    const fn: Connect = (options) => {
        from ??= Date.now();
        return Date.now() - from < ms ? held(options) : real(options);
    };
    return fn;
}
/** A connector that uses `makers` in order (the last for any attempt after), and records what it was asked. */
function attempts(...makers: Connect[]) {
    const asked: Array<{ host: string; port: number; socket: Socket }> = [];
    const fn: Connect = (options) => {
        const socket = (makers[asked.length] ?? makers[makers.length - 1])(options);
        asked.push({ ...options, socket });
        return socket;
    };
    return { connect: fn, asked };
}

/** The proxy, allowing one remote name that "looks up" to 127.0.0.1, with its connection log in a folder here. */
async function proxy(name: string, port: number, connectAttempt: Connect, options: Record<string, unknown> = {}, config: Record<string, unknown> = {}) {
    const out = join(scratch, randomBytes(4).toString("hex"));
    mkdirSync(out, { recursive: true });
    // The hooks are the tests' own (lookup, refusalOf, connect), as network.test.ts passes them: untyped at this edge.
    const hooks: Record<string, unknown> = {
        port: 0,
        hostname: "127.0.0.1",
        lookup: async () => [{ address: "127.0.0.1" }],
        refusalOf: () => null,
        connect: connectAttempt,
        ...options,
    };
    const server = await startProxy({ allow: [{ host: name, port }], log: join(out, "refused.jsonl"), connectionLog: join(out, CONNECTION_LOG), ...config }, hooks);
    closers.push(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
    const requests = async () => {
        await server.stopConnectionLog("SIGTERM");
        return readFileSync(join(out, CONNECTION_LOG), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((line) => line.k === "req");
    };
    return { port: (server.address() as AddressInfo).port, requests, raw: () => readFileSync(join(out, CONNECTION_LOG), "utf8") };
}

function viaProxy(proxyPort: number, url: string, method = "GET", body?: string, giveUpMs = 30_000): Promise<{ status: number; body: string; ms: number }> {
    const started = Date.now();
    return new Promise((resolve, reject) => {
        // A request still waiting is ended, not left holding the test's process open.
        const giveUp = setTimeout(() => { req.destroy(); resolve({ status: 0, body: "no answer", ms: Date.now() - started }); }, giveUpMs);
        const req = request({ host: "127.0.0.1", port: proxyPort, method, path: url, headers: { host: new URL(url).host } }, (res) => {
            let text = "";
            res.on("data", (chunk) => (text += chunk));
            res.on("end", () => { clearTimeout(giveUp); resolve({ status: res.statusCode ?? 0, body: text, ms: Date.now() - started }); });
        });
        req.on("error", (error) => { clearTimeout(giveUp); reject(error); });
        req.end(body);
    });
}

/** A CONNECT with its first bytes sent in the same packet as the request (the proxy's `head`). */
function tunnelWithHead(proxyPort: number, authority: string, first: string, giveUpMs = 10_000): Promise<string> {
    return new Promise((resolve, reject) => {
        const socket = connect({ host: "127.0.0.1", port: proxyPort }, () => socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n${first}`));
        let data = "";
        // A CONNECT still waiting is ended, not left holding the test's process open.
        socket.setTimeout(giveUpMs, () => { socket.destroy(); resolve("no answer"); });
        socket.on("data", (chunk) => {
            data += chunk;
            if (data.includes("\r\n")) { setTimeout(() => socket.destroy(), 1500); resolve(data.split("\r\n")[0]); }
        });
        socket.on("error", reject);
    });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("TFP-316 A (attack 1): a connect that never completes is retried, and the request is answered; both attempts are logged, and the request is kept as abnormal", async () => {
    const site = await target();
    const tries = attempts(held, real);
    const { port, requests } = await proxy("retry.example", site.port, tries.connect);
    const answered = await viaProxy(port, `http://retry.example:${site.port}/`);
    assert.deepEqual([answered.status, answered.body], [200, "answered"]);
    assert.equal(tries.asked.length, 2, "a second attempt after the first one's 1 s");
    const [line] = await requests();
    assert.deepEqual(line.attempts.map((attempt: { result: string }) => attempt.result), ["timeout", "connected"]);
    assert.equal(line.end, "finished");
    assert.notEqual(line.connected, null, "the connected stage, marked by the winning attempt");
    assert.equal(endedNormally(line), false, "a retried request is kept as abnormal, never only counted");
    assert.ok(parseConnectionLine(JSON.stringify(line), new Set([`retry.example:${site.port}`])), "Mr Onion's schema reads it");
});

// Every attempt timing out (a 502 once all have run out, logged no-connect) is round 2's "dark for 12 s" test, below.
test("TFP-316 A (attack 2): when every attempt is refused, the client gets a 502 at once, logged no-connect with each attempt's code", async () => {
    const closed = await new Promise<number>((resolve) => {
        const probe = createTcpServer();
        probe.listen(0, "127.0.0.1", () => {
            const free = (probe.address() as AddressInfo).port;
            probe.close(() => resolve(free));
        });
    });
    const refusing = await proxy("refusing.example", closed, real);
    const refused = await viaProxy(refusing.port, `http://refusing.example:${closed}/`);
    assert.ok(refused.status === 502 && refused.ms < FIRST_MS, `${refused.status} in ${refused.ms} ms`);
    const [refusedLine] = await refusing.requests();
    assert.deepEqual([refusedLine.end, refusedLine.code, refusedLine.attempts.map((attempt: { result: string; code?: string }) => `${attempt.result} ${attempt.code}`)], ["no-connect", "ECONNREFUSED", Array(CONNECT_ATTEMPTS).fill("failed ECONNREFUSED")]);
});

test("TFP-316 A (attack 3): a POST whose first attempt completes late, after the second has started, arrives exactly once with its whole body", async () => {
    const site = await target();
    const body = `${"x".repeat(64 * 1024)}-the-end`;
    const { port } = await proxy("post.example", site.port, attempts(late(FIRST_MS + 500), real).connect);
    const answered = await viaProxy(port, `http://post.example:${site.port}/save`, "POST", body);
    assert.equal(answered.status, 200);
    await wait(1500);
    assert.deepEqual(site.seen.map((seen) => [seen.method, seen.body.length]), [["POST", body.length]], "once, whole, even after the late attempt's time");
    assert.equal(site.seen[0].body, body);
});

test("TFP-316 A (attack 4): a CONNECT tunnel whose first attempt completes late carries its first bytes exactly once", async () => {
    const site = await tcpTarget();
    const { port } = await proxy("tunnel.example", site.port, attempts(late(FIRST_MS + 500), real).connect);
    assert.match(await tunnelWithHead(port, `tunnel.example:${site.port}`, "FIRST-BYTES"), /^HTTP\/1\.1 200/);
    await wait(1500);
    assert.equal(site.got.join("|").split("FIRST-BYTES").length - 1, 1, `once: ${JSON.stringify(site.got)}`);
});

test("TFP-316 A (attack 5): a timed-out attempt is destroyed with nothing written; it never reaches the target", async () => {
    const site = await target();
    const tries = attempts(late(FIRST_MS + 500), real);
    const { port } = await proxy("abandon.example", site.port, tries.connect);
    assert.equal((await viaProxy(port, `http://abandon.example:${site.port}/`)).status, 200);
    assert.equal(tries.asked[0].socket.destroyed, true, "the timed-out attempt is destroyed");
    assert.equal(tries.asked[0].socket.bytesWritten, 0, "with nothing written");
    await wait(1500);
    assert.equal(site.connections(), 1, "only the winning attempt connected");
});

test("TFP-316 A (attack 6, the lookup mutation): the name is looked up once; every attempt goes to the address checked first", async () => {
    const site = await target();
    let lookups = 0;
    const tries = attempts(held, real);
    // 127.0.0.1 stands in for a public address; 127.0.0.2 is the "private" one a second answer would give.
    const { port } = await proxy("rebind.example", site.port, tries.connect, {
        lookup: async () => [{ address: ++lookups === 1 ? "127.0.0.1" : "127.0.0.2" }],
        refusalOf: (address: string) => (address === "127.0.0.1" ? null : "private"),
    });
    assert.equal((await viaProxy(port, `http://rebind.example:${site.port}/`)).status, 200);
    assert.equal(lookups, 1, "looked up once, for the check, and not again on a retry");
    assert.deepEqual(tries.asked.map((asked) => asked.host), ["127.0.0.1", "127.0.0.1"]);
});

test("TFP-316 A (attack 7): the connection-limit slot is given back when every attempt fails, so the next request still gets through", async () => {
    const site = await target();
    let first = true;
    const connectAttempt: Connect = (options) => (first ? held(options) : real(options));
    const { port } = await proxy("capped.example", site.port, connectAttempt, {}, { connectionLimits: [{ host: "capped.example", port: site.port, limit: 1 }] });
    assert.equal((await viaProxy(port, `http://capped.example:${site.port}/`)).status, 502);
    first = false;
    const next = await viaProxy(port, `http://capped.example:${site.port}/`, "GET", undefined, 5000);
    assert.deepEqual([next.status, next.body], [200, "answered"]);
});

test("TFP-316 A (attack 7, the tunnel): a CONNECT whose every attempt fails gets a 502 and gives its slot back, so the next CONNECT still gets through", async () => {
    const site = await tcpTarget();
    const { port } = await proxy("capped-tunnel.example", site.port, attempts(...Array<Connect>(CONNECT_ATTEMPTS).fill(held), real).connect, {}, { connectionLimits: [{ host: "capped-tunnel.example", port: site.port, limit: 1 }] });
    assert.match(await tunnelWithHead(port, `capped-tunnel.example:${site.port}`, "A", ALL_MS + 5000), /^HTTP\/1\.1 502/);
    assert.match(await tunnelWithHead(port, `capped-tunnel.example:${site.port}`, "B", 5000), /^HTTP\/1\.1 200/, "the slot was given back");
});

test("TFP-316 A, round 2 (backoff): a route dark for 5 s is ridden out; the 4th attempt, after timeouts of 1, 2 and 4 s, is answered", async () => {
    const site = await target();
    const { port, requests } = await proxy("dark5.example", site.port, dark(5000));
    const answered = await viaProxy(port, `http://dark5.example:${site.port}/`);
    assert.deepEqual([answered.status, answered.body], [200, "answered"]);
    assert.ok(answered.ms >= 7000 - 100 && answered.ms < 7000 + 1000, `answered at ${answered.ms} ms, after 1 + 2 + 4 s`);
    const [line] = await requests();
    assert.deepEqual([line.end, line.attempts.map((attempt: { result: string }) => attempt.result)], ["finished", ["timeout", "timeout", "timeout", "connected"]]);
    assert.ok(parseConnectionLine(JSON.stringify(line), new Set([`dark5.example:${site.port}`])), "Mr Onion's schema reads 4 attempts");
});

test("TFP-316 A, round 2 (backoff): a route dark for 12 s gets a 502 once the 4 attempts (1, 2, 4 and 4 s) run out, logged no-connect", async () => {
    const site = await target();
    const { port, requests } = await proxy("dark12.example", site.port, dark(12_000));
    const answered = await viaProxy(port, `http://dark12.example:${site.port}/`);
    assert.equal(answered.status, 502);
    assert.ok(answered.ms >= 11_000 - 100 && answered.ms < 11_000 + 1000, `a 502 at ${answered.ms} ms, after 1 + 2 + 4 + 4 s`);
    const [line] = await requests();
    assert.deepEqual([line.end, line.attempts.map((attempt: { result: string }) => attempt.result)], ["no-connect", ["timeout", "timeout", "timeout", "timeout"]]);
    const gaps = line.attempts.slice(1).map((attempt: { at: number }, i: number) => Math.round((attempt.at - line.attempts[i].at) / 1000));
    assert.deepEqual(gaps, [1, 2, 4], "each attempt waited its own timeout");
    assert.ok(parseConnectionLine(JSON.stringify(line), new Set([`dark12.example:${site.port}`])), "Mr Onion's schema reads 4 attempts");
    assert.equal(site.seen.length, 0, "nothing reached the target");
});

test("TFP-316 A, round 2 (review): a line with as many attempts as the proxy makes is read by Mr Onion's schema", () => {
    const line = { k: "req", id: 1, cid: 1, type: "http", target: "every.example:80", method: "GET", arrived: 0, asked: 0, connected: null, firstByte: null, closed: 1, end: "no-connect", attempts: Array.from({ length: CONNECT_ATTEMPTS }, (_, at) => ({ at, result: "timeout" })) };
    assert.ok(parseConnectionLine(JSON.stringify(line), new Set(["every.example:80"])), `${CONNECT_ATTEMPTS} attempts, read`);
});

test("TFP-316 A (invariant 4): a request stopped mid-retry is written open-at-stop with the attempts it had made", async () => {
    const site = await target();
    const { port, requests } = await proxy("stopped.example", site.port, attempts(held).connect);
    const pending = viaProxy(port, `http://stopped.example:${site.port}/`, "GET", undefined, FIRST_MS + 800);
    await wait(FIRST_MS + 300);
    const [line] = await requests();
    assert.equal(line.end, "open-at-stop");
    assert.deepEqual(line.attempts?.map((attempt: { result: string }) => attempt.result), ["timeout"], "the first attempt's timeout, logged");
    assert.ok(parseConnectionLine(JSON.stringify(line), new Set([`stopped.example:${site.port}`])), "Mr Onion's schema reads it");
    await pending;
});
