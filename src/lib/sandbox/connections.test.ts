/**
 * Phase 45, TFP-316: the sandbox's connection logs, without Docker (owner decision, 2026-12-08: permanent, capped, kept
 * with the run's evidence; the design check's invariants and attacks 1 to 8). Docker's own case, the stop signal
 * reaching the proxy in its container, is in sandbox-network.test.ts.
 *
 * ISTQB techniques:
 * - error guessing, one case per attack: a token in the path or query, the host, the method; a flood of requests and
 *   one of requests the client aborts; a forged or malformed line; a write that fails; forwarding with logging on;
 *   a burst that fills the connection log before a refusal;
 * - boundary values at the caps (lines, bytes, the abnormal lines' own cap) and the read cap at their sum;
 * - state transition for a request's stages (arrived, asked, connected, first byte, closed) and its end, open-at-stop
 *   included, for the proxy and the relay.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/connections.test.ts
 */
import assert from "node:assert";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { connect, createServer as createTcpServer, type AddressInfo } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { CONNECTION_CAPS as PROXY_CAPS, connectionLog, endedNormally, startProxy } from "../../../sandbox/proxy.mjs";
import { CONNECTION_CAPS, CONNECTION_LOG, CONNECTION_LOG_MAX_BYTES, parseConnectionLine, readProxyConnections, relayConnectionLog } from "./connections.ts";
import { readRefusals, REFUSAL_LOG } from "./network.ts";
import { startRelays } from "./relay.ts";
import { CONNECTION_LOG_FILES, storeConnectionLogs } from "./run-pass.ts";
import { SANDBOX_PROXY_OUT, sandboxProxyConfig, sandboxProxyStopArgs, setConnectionLoggingForMeasurement } from "./sandbox.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-connections-test-"));
const closers: Array<() => Promise<void> | void> = [];
after(async () => {
    for (const close of closers.reverse()) await close();
    rmSync(scratch, { recursive: true, force: true });
});
const TOKEN = `tok${randomBytes(8).toString("hex")}`;

function dir() {
    const path = join(scratch, randomBytes(4).toString("hex"));
    mkdirSync(path, { recursive: true });
    return path;
}

async function listen(server: Server | ReturnType<typeof createTcpServer>, host = "127.0.0.1"): Promise<number> {
    await new Promise<void>((resolve) => server.listen(0, host, () => resolve()));
    closers.push(() => new Promise<void>((resolve) => { if ("closeAllConnections" in server) server.closeAllConnections(); server.close(() => resolve()); }));
    return (server.address() as AddressInfo).port;
}

/** A server on 127.0.0.1 that records the raw bytes of each request it gets and answers `body`. */
async function target(body = "ok") {
    const seen: string[] = [];
    const server = createServer((req, res) => {
        seen.push(`${req.method} ${req.url} ${JSON.stringify(req.rawHeaders)}`);
        req.resume();
        req.on("end", () => res.end(body));
    });
    return { port: await listen(server), seen };
}

/** The proxy with the product's two log files (sandboxProxyConfig), mapped from /proxy/out to a folder here. */
async function proxy(config: Record<string, unknown> = {}, caps?: Record<string, number>) {
    const out = dir();
    const product = sandboxProxyConfig({ remote: [], local: [], left: [], own: [] }, [], []);
    const at = (path: string) => join(out, path.slice(SANDBOX_PROXY_OUT.length + 1));
    const server = await startProxy({ ...config, log: at(product.log), connectionLog: at(product.connectionLog as string), ...(caps ? { connectionCaps: caps } : {}) }, { port: 0, hostname: "127.0.0.1" });
    closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const file = at(product.connectionLog as string);
    const lines = () => { try { return readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)); } catch { return []; } };
    return { port: (server.address() as AddressInfo).port, out, file, lines, stop: (signal = "SIGTERM") => server.stopConnectionLog(signal) as Promise<void> };
}

function viaProxy(proxyPort: number, url: string, method = "GET", body?: string): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port: proxyPort, method, path: url, headers: { host: new URL(url).host } }, (res) => {
            let text = "";
            res.on("data", (chunk) => (text += chunk));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
        });
        req.on("error", reject);
        req.end(body);
    });
}

/** Waits until `check` holds, or 5 s. */
async function until(check: () => boolean) {
    const end = Date.now() + 5000;
    while (!check() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
}

test("TFP-316: the proxy's write caps and Mr Onion's are the same, and Mr Onion reads at least both together", () => {
    assert.deepEqual(PROXY_CAPS, CONNECTION_CAPS);
    assert.ok(CONNECTION_LOG_MAX_BYTES >= CONNECTION_CAPS.bytes + CONNECTION_CAPS.abnormalBytes, "a full log is read, not refused whole");
    assert.equal(CONNECTION_CAPS.abnormalLines, 2_000, "the abnormal lines' own cap (owner ruling, 2026-12-08)");
    assert.deepEqual(sandboxProxyStopArgs("p"), ["stop", "--time", "2", "p"], "a signal, then 2 s, before removal");
});

test("TFP-316: a request through the proxy and the relay is logged at each stage, by its allowed host:port, with no path, query or header", async () => {
    const site = await target("the page");
    const relays = await startRelays([{ host: "localhost", port: site.port }], { bind: "127.0.0.1", dial: "127.0.0.1", engine: "docker-desktop" });
    closers.push(relays.close);
    const { port, lines, stop } = await proxy({ local: relays.routes });
    // Attack 1: a token in the path and the query, and in a header.
    const answered = await viaProxy(port, `http://localhost:${site.port}/account/${TOKEN}?session=${TOKEN}`);
    assert.equal(answered.body, "the page");
    await stop();
    const written = lines();
    const req = written.find((line) => line.k === "req");
    assert.ok(req, JSON.stringify(written));
    assert.equal(req.target, `localhost:${site.port}`);
    assert.equal(req.method, "GET");
    assert.equal(req.end, "finished");
    for (const stage of ["arrived", "asked", "connected", "firstByte", "closed"]) assert.equal(typeof req[stage], "number", stage);
    assert.ok(req.arrived <= req.asked && req.asked <= req.connected && req.connected <= req.firstByte && req.firstByte <= req.closed, JSON.stringify(req));
    assert.ok(req.down > 0 && req.up > 0);
    assert.ok(written.some((line) => line.k === "client" && line.cid === req.cid), "its client connection, by id");
    assert.deepEqual(written.at(-1)?.k, "end");
    assert.equal(written.at(-1)?.signal, "SIGTERM");
    const text = JSON.stringify(written);
    assert.ok(!text.includes(TOKEN), "attack 1: the token is in no connection-log line");
    assert.ok(!text.includes("/account"), "nor the path");
    await relays.close();
    const relay = relays.log();
    assert.ok(relay);
    assert.equal(relay.connections.length, 1);
    const line = relay.connections[0];
    assert.equal(line.endpoint, `localhost:${site.port}`);
    assert.equal(line.end, "finished");
    assert.ok(line.connectedOnward !== null && line.firstByte !== null && line.closed !== null);
    assert.ok(line.attempts.some((attempt) => attempt.result === "connected" && (attempt.family === 4 || attempt.family === 6)), JSON.stringify(line.attempts));
    // The site listens on 127.0.0.1 only, so where localhost resolves to ::1 too, that attempt fails and must be logged
    // (rule 4's hung IPv6 attempt). A timeout can't be produced on loopback: a refused ::1 stands in for it.
    if ((await dnsLookup("localhost", { all: true })).some((entry) => entry.family === 6)) {
        assert.ok(line.attempts.some((attempt) => attempt.family === 6 && attempt.result === "failed" && attempt.code), `the failed IPv6 attempt is logged: ${JSON.stringify(line.attempts)}`);
    }
    assert.ok(!JSON.stringify(relay).includes(TOKEN));
});

test("TFP-316 (attacks 6 and 7): a token in the target host or the method is in no connection-log line", async () => {
    const site = await target();
    const { port, lines, stop } = await proxy({ local: [{ host: "localhost", port: site.port, via: { host: "127.0.0.1", port: site.port } }] });
    assert.equal((await viaProxy(port, `http://${TOKEN}.example:80/`)).status, 403);
    const tunnel = connect({ host: "127.0.0.1", port });
    await new Promise<void>((resolve) => tunnel.on("connect", () => { tunnel.write(`CONNECT ${TOKEN}.example:443 HTTP/1.1\r\nHost: x\r\n\r\n`); resolve(); }));
    await new Promise((resolve) => tunnel.once("data", resolve));
    tunnel.destroy();
    // A method Node's parser doesn't know never reaches the proxy's handler (400 from the parser, no line); one it does
    // know but the log doesn't name is logged as OTHER.
    assert.equal((await viaProxy(port, `http://localhost:${site.port}/`, `M${TOKEN.toUpperCase()}`)).status, 400);
    assert.equal((await viaProxy(port, `http://localhost:${site.port}/`, "PROPFIND")).status, 200);
    await stop();
    const written = lines();
    const text = JSON.stringify(written);
    assert.ok(!text.toLowerCase().includes(TOKEN.toLowerCase()), `attacks 6 and 7: no token in ${text}`);
    const requests = written.filter((line) => line.k === "req");
    assert.deepEqual(requests.map((line) => `${line.target} ${line.method} ${line.end}`), ["not allowed GET refused", "not allowed CONNECT refused", `localhost:${site.port} OTHER finished`]);
    // The refusal log keeps the refused host by design (TFP-229): the invariant is the connection log's.
});

test("TFP-316 (attack 2): a flood of requests, and one of requests the client aborts, stop at the caps while they're written, the drops counted", async () => {
    const site = await target();
    const slow = createServer(() => { /* never answers: each request is aborted by its client */ });
    const slowPort = await listen(slow);
    const caps = { lines: 30, bytes: 1_000_000, abnormalLines: 20, abnormalBytes: 1_000_000 };
    const local = [{ host: "localhost", port: site.port, via: { host: "127.0.0.1", port: site.port } }, { host: "localhost", port: slowPort, via: { host: "127.0.0.1", port: slowPort } }];
    const { port, file, lines, stop } = await proxy({ local }, caps);
    let largest = 0;
    const measure = () => { try { largest = Math.max(largest, statSync(file).size); } catch { /* not written yet */ } };
    for (let index = 0; index < 120; index++) {
        await viaProxy(port, `http://localhost:${site.port}/${index}`);
        measure();
    }
    for (let index = 0; index < 60; index++) {
        const req = request({ host: "127.0.0.1", port, method: "GET", path: `http://localhost:${slowPort}/`, headers: { host: `localhost:${slowPort}` } });
        req.on("error", () => {});
        req.end();
        await new Promise((resolve) => setTimeout(resolve, 15));
        req.destroy();
        measure();
    }
    await until(() => lines().filter((line) => line.end === "client-gone").length >= caps.abnormalLines);
    await stop();
    measure();
    const written = lines();
    const normal = written.filter((line) => ["finished", "closed", "refused"].includes(line.end));
    const abnormal = written.filter((line) => line.end && !["finished", "closed", "refused"].includes(line.end));
    assert.equal(normal.length, caps.lines, "normal endings stop at their cap");
    assert.equal(abnormal.length, caps.abnormalLines, "the abnormal lines stop at their own cap, aborted requests included");
    assert.equal(written.filter((line) => line.k === "full").length, 1);
    assert.equal(written.filter((line) => line.k === "abnormalFull").length, 1);
    const end = written.at(-1);
    assert.equal(end.k, "end");
    assert.ok(end.droppedNormal > 0 && end.droppedAbnormal > 0, JSON.stringify(end));
    const bound = (caps.lines + caps.abnormalLines + 3) * 1024;
    assert.ok(largest <= bound, `the file on disk stayed under ${bound} bytes while written (largest ${largest})`);
    // A config can lower the caps, never raise them.
    const raised = await proxy({ local }, { lines: 10_000_000 });
    for (let index = 0; index < 3; index++) await viaProxy(raised.port, `http://localhost:${site.port}/`);
    await raised.stop();
    assert.ok(raised.lines().filter((line) => line.k === "req").length === 3);
});

test("TFP-316 (attack 3): a forged or malformed connection-log line is dropped and counted, never shown", async () => {
    const good = { k: "req", id: 3, cid: 1, type: "http", target: "localhost:4200", method: "GET", arrived: 1, asked: 2, connected: 3, firstByte: 4, closed: 5, up: 10, down: 20, end: "finished" };
    assert.ok(parseConnectionLine(JSON.stringify(good)));
    const forged = [
        { ...good, target: "localhost:4200/account?session=x" },
        { ...good, target: "<script>:80" },
        { ...good, method: "GETX" },
        { ...good, end: "made-up" },
        { ...good, path: "/x" },
        { ...good, code: "connect ECONNREFUSED 127.0.0.1" },
        { ...good, arrived: -1 },
        { k: "client", cid: 1, opened: 0, closed: 1, end: "closed", header: "x" },
        { k: "end", at: 1, signal: "SIGKILL", droppedNormal: 0, droppedAbnormal: 0, writeErrors: 0, tooLong: 0 },
    ];
    for (const line of forged) assert.equal(parseConnectionLine(JSON.stringify(line)), null, JSON.stringify(line));
    assert.equal(parseConnectionLine(`{"k":"req",${" ".repeat(1100)}}`), null, "longer than any line the proxy writes");
    const out = dir();
    writeFileSync(join(out, CONNECTION_LOG), [JSON.stringify(good), ...forged.map((line) => JSON.stringify(line)), "not json", '{"k":"end","at":9,"signal":"SIGTERM","droppedNormal":0,"droppedAbnormal":0,"writeErrors":0,"tooLong":0}'].join("\n") + "\n");
    const read = await readProxyConnections(out);
    assert.equal(read.requests.length, 1);
    assert.equal(read.unreadable, forged.length + 1);
    assert.equal(read.end?.signal, "SIGTERM");
    assert.ok(!JSON.stringify(read).includes("session=x") && !JSON.stringify(read).includes("<script>"));
    assert.match((await readProxyConnections(dir())).problem ?? "", /wasn't written/);
});

test("TFP-316 (attack 4): a connection log that can't be written never stops a request", async () => {
    const site = await target("still answered");
    const server = await startProxy({ local: [{ host: "localhost", port: site.port, via: { host: "127.0.0.1", port: site.port } }], connectionLog: join(scratch, "no-such-folder", "deeper", CONNECTION_LOG) }, { port: 0, hostname: "127.0.0.1" });
    closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const port = (server.address() as AddressInfo).port;
    await new Promise((resolve) => setTimeout(resolve, 100));
    for (let index = 0; index < 5; index++) assert.equal((await viaProxy(port, `http://localhost:${site.port}/`)).body, "still answered");
    await server.stopConnectionLog("SIGTERM");
});

test("TFP-316 (Step 1's second review): a line lost on a failed write is counted, even one queued before the error was known", async () => {
    const log = connectionLog(join(scratch, "no-such-folder-2", "deeper", CONNECTION_LOG));
    for (let cid = 1; cid <= 5; cid++) log.start({ k: "client", cid, opened: 0 }).end("closed");
    await log.stop("SIGTERM");
    assert.ok(log.counts.writeErrors >= 5, `each lost line counted: ${JSON.stringify(log.counts)}`);
});

test("TFP-316 (attack 5): forwarding is unchanged with logging on: the target gets the same bytes, the client the same answer", async () => {
    const site = await target("same answer");
    const local = [{ host: "localhost", port: site.port, via: { host: "127.0.0.1", port: site.port } }];
    const on = await proxy({ local });
    const off = await startProxy({ local }, { port: 0, hostname: "127.0.0.1" });
    closers.push(() => new Promise<void>((resolve) => off.close(() => resolve())));
    const offPort = (off.address() as AddressInfo).port;
    const a = await viaProxy(on.port, `http://localhost:${site.port}/form?x=1`, "POST", "field=value&other=2");
    const b = await viaProxy(offPort, `http://localhost:${site.port}/form?x=1`, "POST", "field=value&other=2");
    assert.deepEqual(a, b);
    assert.equal(site.seen.length, 2);
    assert.equal(site.seen[0], site.seen[1], "the target saw the same request, headers and all");
    await on.stop();
});

test("TFP-316 (attack 8): a burst that fills the connection log, then a refusal: the refusal is still named, from a log of its own", async () => {
    const site = await target();
    const { port, out, stop } = await proxy({ local: [{ host: "localhost", port: site.port, via: { host: "127.0.0.1", port: site.port } }] });
    for (let batch = 0; batch < 15; batch++) await Promise.all(Array.from({ length: 100 }, (_, index) => viaProxy(port, `http://localhost:${site.port}/${batch}-${index}`)));
    assert.equal((await viaProxy(port, "http://refused-after.example:80/")).status, 403);
    await stop();
    const refusals = await readRefusals(out);
    assert.equal(refusals.problem, null);
    assert.equal(refusals.unreadable, 0, "nothing but refusals in the refusal log");
    assert.deepEqual(refusals.refused.map((refusal) => `${refusal.host}:${refusal.port} ${refusal.why}`), ["refused-after.example:80 not-allowed"]);
    assert.equal((await readProxyConnections(out)).requests.length, 1501);
});

test("TFP-316: a request still open when the proxy is stopped is written as open-at-stop, with the stages it reached", async () => {
    const held = createServer(() => { /* holds every request */ });
    const heldPort = await listen(held);
    const { port, lines, stop } = await proxy({ local: [{ host: "localhost", port: heldPort, via: { host: "127.0.0.1", port: heldPort } }] });
    const req = request({ host: "127.0.0.1", port, method: "GET", path: `http://localhost:${heldPort}/`, headers: { host: `localhost:${heldPort}` } });
    req.on("error", () => {});
    req.end();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await stop();
    req.destroy();
    const open = lines().filter((line) => line.end === "open-at-stop");
    const stalled = open.find((line) => line.k === "req");
    assert.ok(stalled, JSON.stringify(lines()));
    assert.equal(typeof stalled.connected, "number", "it got as far as connected");
    assert.equal(stalled.firstByte, null, "and no further");
    assert.equal(stalled.closed, null);
    assert.ok(open.some((line) => line.k === "client"), "its client connection too");
});

test("TFP-316: the relay logs a refused onward connect with its family and code, and one still open at close as open-at-stop", async () => {
    const closedPort = await (async () => { const probe = createTcpServer(); const p = await new Promise<number>((resolve) => probe.listen(0, "127.0.0.1", () => resolve((probe.address() as AddressInfo).port))); await new Promise((resolve) => probe.close(resolve)); return p; })();
    const held = createTcpServer(() => { /* accepts, never answers */ });
    const heldPort = await listen(held);
    const relays = await startRelays([{ host: "127.0.0.1", port: closedPort }, { host: "localhost", port: heldPort }], { bind: "127.0.0.1", dial: "127.0.0.1", engine: "docker-desktop" });
    const [refusedRoute, heldRoute] = relays.routes;
    const a = connect({ host: "127.0.0.1", port: refusedRoute.via.port });
    a.on("error", () => {});
    const b = connect({ host: "127.0.0.1", port: heldRoute.via.port });
    b.on("error", () => {});
    await until(() => (relays.log()?.connections.length ?? 0) >= 1);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await relays.close();
    const log = relays.log()?.connections ?? [];
    const refused = log.find((line) => line.endpoint === `127.0.0.1:${closedPort}`);
    assert.equal(refused?.end, "error");
    assert.equal(refused?.code, "ECONNREFUSED");
    assert.deepEqual(refused?.attempts.map((attempt) => `${attempt.family} ${attempt.result} ${attempt.code ?? ""}`.trim()), ["4 failed ECONNREFUSED"]);
    const open = log.find((line) => line.endpoint === `localhost:${heldPort}`);
    assert.equal(open?.end, "open-at-stop");
    assert.ok(open?.connectedOnward !== null && open?.firstByte === null);
    a.destroy();
    b.destroy();
});

test("TFP-316: the relay's log keeps normal endings up to its cap, then only counts them; the rest up to their own cap", () => {
    const log = relayConnectionLog({ lines: 2, bytes: 1_000_000, abnormalLines: 1, abnormalBytes: 1_000_000 });
    for (let index = 0; index < 4; index++) {
        const connection = log.start("localhost:1");
        connection.line.firstByte = connection.line.accepted;
        connection.end("finished", { up: 1, down: 1 });
    }
    for (let index = 0; index < 3; index++) log.start("localhost:1").end("error", { up: 0, down: 0, code: "ECONNRESET" });
    const read = log.read();
    assert.equal(read.connections.filter((line) => line.end === "finished").length, 2);
    assert.equal(read.connections.filter((line) => line.end === "error").length, 1);
    assert.deepEqual([read.droppedNormal, read.droppedAbnormal, read.full, read.abnormalFull], [2, 2, true, true]);
});

test("TFP-316: the logs are stored with the run's evidence as sandbox/connections.json and sandbox/relay-connections.json, redacted", async () => {
    const artifacts = dir();
    const notes: string[] = [];
    const connections = { requests: [], clients: [], unreadable: 2, full: false, abnormalFull: false, end: null, problem: null };
    const relayConnections = { connections: [{ id: 1, endpoint: "localhost:4200", accepted: 0, attempts: [], connectedOnward: 1, firstByte: 2, closed: 3, up: 1, down: 1, end: "finished" as const }], droppedNormal: 0, droppedAbnormal: 0, full: false, abnormalFull: false };
    await storeConnectionLogs({ connections, relayConnections }, artifacts, (text) => text.replaceAll("4200", "[redacted]"), notes);
    assert.deepEqual(JSON.parse(readFileSync(join(artifacts, "sandbox", CONNECTION_LOG_FILES.proxy), "utf8")), connections);
    assert.match(readFileSync(join(artifacts, "sandbox", CONNECTION_LOG_FILES.relay), "utf8"), /"endpoint": "localhost:4200"/, "an allowed host:port is a fixed field, never redacted (Step 1's second review)");
    assert.deepEqual(notes, ["Sandbox: 2 line(s) of the proxy's connection log weren't what it writes, and were dropped, never shown."]);
    const none = dir();
    await storeConnectionLogs({ connections: null, relayConnections: null }, none, (text) => text, []);
    assert.throws(() => statSync(join(none, "sandbox")), "nothing stored for a run with no network");
});

test("TFP-316: the logs are off only through the cost measurement's switch: no connection log in the proxy's config, nothing recorded by the relay", async () => {
    const site = await target();
    const empty = { remote: [], local: [], left: [], own: [] };
    assert.equal(sandboxProxyConfig(empty, [], []).connectionLog, `${SANDBOX_PROXY_OUT}/${CONNECTION_LOG}`, "on by default: permanent");
    setConnectionLoggingForMeasurement(false);
    try {
        assert.equal(sandboxProxyConfig(empty, [], []).connectionLog, undefined);
        assert.equal(sandboxProxyConfig(empty, [], []).log, `${SANDBOX_PROXY_OUT}/${REFUSAL_LOG}`, "the refusal log stays");
    } finally {
        setConnectionLoggingForMeasurement(true);
    }
    const relays = await startRelays([{ host: "localhost", port: site.port }], { bind: "127.0.0.1", dial: "127.0.0.1", engine: "docker-desktop" }, false);
    closers.push(relays.close);
    const { port } = await proxy({ local: relays.routes });
    assert.equal((await viaProxy(port, `http://localhost:${site.port}/`)).body, "ok", "forwarding as before");
    await relays.close();
    assert.equal(relays.log(), null);
});

// --- The code reviews (2026-12-08).

test("TFP-316 (code review): a relayed connection the far side closes before its first byte is a stall, kept past the normal cap", async () => {
    const held = createTcpServer((socket) => { socket.on("error", () => {}); });
    const heldPort = await listen(held);
    const relays = await startRelays([{ host: "localhost", port: heldPort }], { bind: "127.0.0.1", dial: "127.0.0.1", engine: "docker-desktop" });
    closers.push(relays.close);
    const client = connect({ host: "127.0.0.1", port: relays.routes[0].via.port });
    client.on("error", () => {});
    await new Promise((resolve) => setTimeout(resolve, 300));
    client.destroy();
    await until(() => (relays.log()?.connections.length ?? 0) >= 1);
    assert.equal(relays.log()?.connections[0]?.end, "no-first-byte", "not finished: it never got a first byte");
    const capped = relayConnectionLog({ lines: 0, bytes: 0, abnormalLines: 5, abnormalBytes: 1_000_000 });
    capped.start("localhost:1").end("no-first-byte", { up: 0, down: 0 });
    const late = capped.start("localhost:1");
    late.line.firstByte = late.line.accepted + 6000;
    late.end("finished", { up: 1, down: 1 });
    assert.deepEqual(capped.read().connections.map((line) => line.end), ["no-first-byte", "finished"], "a stall and a late first byte are kept with the normal cap at 0");
});

test("TFP-316 (code review): a proxy request with no first byte within 5 s is kept as abnormal however it ended; a tunnel the client closes after its answer is a normal ending", async () => {
    const base = { k: "req", id: 1, cid: 1, type: "http", target: "localhost:1", method: "GET", arrived: 0, asked: 1, connected: 2, closed: 9000 };
    assert.equal(endedNormally({ ...base, firstByte: 50, end: "finished" }), true);
    assert.equal(endedNormally({ ...base, firstByte: 6000, end: "finished" }), false, "a late first byte");
    assert.equal(endedNormally({ ...base, firstByte: null, end: "closed" }), false, "no first byte");
    assert.equal(endedNormally({ ...base, asked: null, connected: null, firstByte: null, end: "refused" }), true, "a refusal is never asked upstream");
    const tls = createTcpServer((socket) => { socket.on("error", () => {}); socket.once("data", () => socket.write("hello")); });
    const tlsPort = await listen(tls);
    const { port, lines, stop } = await proxy({ local: [{ host: "localhost", port: tlsPort, via: { host: "127.0.0.1", port: tlsPort } }] });
    const tunnel = connect({ host: "127.0.0.1", port });
    tunnel.on("error", () => {});
    await new Promise<void>((resolve) => tunnel.on("connect", () => { tunnel.write(`CONNECT localhost:${tlsPort} HTTP/1.1\r\nHost: x\r\n\r\n`); resolve(); }));
    await new Promise((resolve) => tunnel.once("data", resolve));
    tunnel.write("hi");
    await new Promise((resolve) => setTimeout(resolve, 200));
    tunnel.destroy();
    await until(() => lines().some((line) => line.k === "req" && line.type === "connect"));
    await stop();
    assert.equal(lines().find((line) => line.k === "req" && line.type === "connect")?.end, "closed");
});

test("TFP-316 (code review): once a class is full, every later line of it is only counted, so its full line marks where writing stopped", async () => {
    const file = join(dir(), CONNECTION_LOG);
    const log = connectionLog(file, { lines: 100, bytes: 400, abnormalLines: 100, abnormalBytes: 1_000_000 });
    const big = { k: "client", cid: 1, opened: 0, pad: "x".repeat(250) };
    log.start(big).end("closed");
    log.start(big).end("closed");
    log.start({ k: "client", cid: 3, opened: 0 }).end("closed");
    await log.stop("SIGTERM");
    const written = readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
    assert.deepEqual(written.map((line) => line.k), ["client", "full", "end"], "the short line after full isn't written");
    assert.equal(written.at(-1).droppedNormal, 2);
});

test("TFP-316 (code review): a well-formed line naming a target outside the run's allowed set is unreadable, never stored", async () => {
    const line = (target: string) => JSON.stringify({ k: "req", id: 1, cid: 1, type: "connect", target, method: "CONNECT", arrived: 1, asked: 2, connected: 3, firstByte: 4, closed: 5, end: "closed" });
    const out = dir();
    writeFileSync(join(out, CONNECTION_LOG), [line("localhost:4200"), line(`sess-${TOKEN}.example:443`), line("not allowed")].join("\n") + "\n");
    const read = await readProxyConnections(out, new Set(["localhost:4200"]));
    assert.deepEqual(read.requests.map((request) => request.target), ["localhost:4200", "not allowed"]);
    assert.equal(read.unreadable, 1);
    assert.ok(!JSON.stringify(read).includes(TOKEN));
});

test("TFP-316 (code review): storing the logs never stops the run, and redaction keeps the stored files valid JSON", async () => {
    const connections = { requests: [{ k: "req" as const, id: 4200, cid: 1, type: "http" as const, target: "localhost:4200", method: "GET", arrived: 4200, asked: 1, connected: 2, firstByte: 3, closed: 4, end: "upstream-error", code: "E4200", attempts: [{ at: 1, result: "failed" as const, code: "E4200" }] }], clients: [], unreadable: 0, full: false, abnormalFull: false, end: null, problem: null };
    const artifacts = dir();
    const notes: string[] = [];
    await storeConnectionLogs({ connections, relayConnections: null }, artifacts, (text) => text.replaceAll("4200", "[redacted]"), notes);
    const stored = JSON.parse(readFileSync(join(artifacts, "sandbox", CONNECTION_LOG_FILES.proxy), "utf8"));
    assert.equal(stored.requests[0].target, "localhost:4200", "the schema's fixed fields are left alone (an allowed host:port)");
    assert.deepEqual([stored.requests[0].code, stored.requests[0].attempts[0].code], ["E[redacted]", "E[redacted]"], "free text, an error code, is redacted");
    assert.equal(stored.requests[0].arrived, 4200, "numbers are never redacted into broken JSON");
    const blocked = join(dir(), "a-file");
    writeFileSync(blocked, "not a folder");
    const failed: string[] = [];
    await storeConnectionLogs({ connections, relayConnections: null }, blocked, (text) => text, failed);
    assert.equal(failed.length, 1);
    assert.match(failed[0], /^Sandbox: the connection logs weren't stored \(/);
});
