/**
 * Phase 45, TFP-229: the sandbox's network, without Docker (Decision 3; Acceptance Criteria 3; planning session's
 * rulings of 2026-11-28). Docker's own cases, the internal network and the containers, are in sandbox-network.test.ts.
 *
 * ISTQB techniques:
 * - equivalence partitioning of an address the proxy may connect to for a remote host: public IPv4 and IPv6 (allowed);
 *   loopback, private, link-local, shared, documentation, multicast, unspecified, reserved (refused); IPv6 forms that
 *   carry an IPv4 address (mapped, compatible, NAT64, 6to4), judged by what they carry; not an address;
 * - decision table for the allowed set: local or remote target x where an endpoint came from (target, page, request)
 *   x same-site or not x local or remote endpoint x Mr Onion's own port or not x Docker's own name;
 * - boundary values: the edges of 172.16.0.0/12 and 100.64.0.0/10, ports 0, 1, 65535 and 65536 in the log;
 * - error guessing for the log: a host shaped like a script, an extra field, an unknown reason, a log made a link;
 * - state transition for a lookup that answers differently the second time (no second lookup).
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/network.test.ts
 */
import assert from "node:assert";
import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { addressRefusal } from "../../../sandbox/addresses.mjs";
import { HOST_NAME as PROXY_HOST_NAME, startProxy } from "../../../sandbox/proxy.mjs";
import { HOST_NAME as CONNECTIONS_HOST_NAME } from "./connections.ts";
import { describeRefusal, HOST_NAME, mrOnionOwnPorts, parseRefusalLine, readRefusals, REFUSAL_LOG, sandboxAllowList } from "./network.ts";
import { isOwnAddress, startRelays } from "./relay.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-sandbox-network-test-"));
const closers: Array<() => Promise<void> | void> = [];
after(async () => {
    for (const close of closers.reverse()) await close();
    rmSync(scratch, { recursive: true, force: true });
});

function dir() {
    const path = join(scratch, randomBytes(4).toString("hex"));
    mkdirSync(path, { recursive: true });
    return path;
}

// --- Which addresses a remote host may resolve to (the proxy's check; "covers IPv6 and IPv4-mapped addresses").

test("TFP-229: only a public unicast address is one the proxy connects to for a remote host, IPv6 forms judged by the IPv4 address they carry", () => {
    const refused: Record<string, RegExp> = {
        "127.0.0.1": /^loopback$/,
        "127.255.255.254": /^loopback$/,
        "10.0.0.1": /^private$/,
        "172.16.0.1": /^private$/,
        "172.31.255.255": /^private$/,
        "192.168.65.254": /^private$/, // Docker Desktop's host.docker.internal
        "172.17.0.1": /^private$/, // a Linux engine's docker0
        "100.64.0.1": /^shared/,
        "100.127.255.255": /^shared/,
        "169.254.169.254": /^link-local$/, // a cloud's metadata service
        "0.0.0.0": /^this network$/,
        "192.0.2.1": /^documentation$/,
        "224.0.0.1": /^multicast$/,
        "255.255.255.255": /^reserved$/,
        "::1": /^loopback$/,
        "[::1]": /^loopback$/,
        "::": /^unspecified$/,
        "fe80::1": /^link-local$/,
        "fe80::1%eth0": /^link-local$/,
        "fd00::1": /^unique local/,
        "fc00::1": /^unique local/,
        "fec0::1": /^site-local$/,
        "ff02::1": /^multicast$/,
        "::ffff:127.0.0.1": /^IPv4-mapped loopback \(127\.0\.0\.1\)$/,
        "::ffff:7f00:1": /^IPv4-mapped loopback \(127\.0\.0\.1\)$/,
        "::FFFF:10.1.2.3": /^IPv4-mapped private \(10\.1\.2\.3\)$/,
        "0:0:0:0:0:ffff:c0a8:4101": /^IPv4-mapped private \(192\.168\.65\.1\)$/,
        "::127.0.0.1": /^IPv4-compatible loopback/,
        "64:ff9b::a00:1": /^NAT64 private \(10\.0\.0\.1\)$/,
        "64:ff9b:1::1": /^NAT64 local-use$/,
        "2002:7f00:1::": /^6to4 loopback \(127\.0\.0\.1\)$/,
        "2001::1": /^Teredo$/,
        "2001:db8::1": /^documentation$/,
        "100::1": /^discard-only$/,
        "4000::1": /^reserved$/,
        "localhost": /^not an IP address$/,
        "example.com": /^not an IP address$/,
    };
    for (const [address, why] of Object.entries(refused)) assert.match(addressRefusal(address) ?? "allowed", why, address);
    for (const address of ["8.8.8.8", "172.15.255.255", "172.32.0.0", "100.63.255.255", "100.128.0.0", "93.184.215.14", "2606:4700::1111", "2a00:1450:4001::200e", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::"]) {
        assert.equal(addressRefusal(address), null, `${address} is public`);
    }
});

// --- The allowed set: exact host:port pairs from the run.

test("TFP-229: a local target's allowed set is its own local ports, never Mr Onion's own server or the local model's", () => {
    const own = [{ port: 3000, what: "Mr Onion's own server" }, { port: 11434, what: "the local model's server (Ollama)" }];
    const set = sandboxAllowList({
        target: "http://localhost:4200/",
        pageUrls: ["http://localhost:4200/product/1"],
        requestUrls: ["http://localhost:8091/products?page=1", "http://localhost:3000/api/runs", "http://localhost:11434/v1/models", "https://fonts.example.net/a.woff", "http://127.0.0.1:9000/"],
        own,
    });
    assert.deepEqual(set.local, [{ host: "localhost", port: 4200 }, { host: "localhost", port: 8091 }]);
    assert.deepEqual(set.remote, [], "a third party isn't the site's own");
    const left = Object.fromEntries(set.left.map((entry) => [`${entry.host}:${entry.port}`, entry.why]));
    assert.match(left["localhost:3000"], /^Mr Onion's own server: never reachable/);
    assert.match(left["localhost:11434"], /^the local model's server/);
    assert.match(left["fonts.example.net:443"], /third party/);
    assert.match(left["127.0.0.1:9000"], /not the site's own host/, "another loopback name isn't the same host");
    // Even as the target itself.
    const named = sandboxAllowList({ target: "http://localhost:3000/", own });
    assert.deepEqual(named.local, []);
    assert.match(named.left[0].why, /^Mr Onion's own server/);
});

test("TFP-229: a remote target's allowed set is the site's own host:port pairs, each port its own; no local address, third party or Docker name", () => {
    const set = sandboxAllowList({
        target: "https://shop.example.co.uk/cart",
        pageUrls: ["https://shop.example.co.uk/", "https://login.example.co.uk/signin", "https://login.microsoftonline.com/common/oauth2"],
        requestUrls: ["https://api.example.co.uk/v1", "http://shop.example.co.uk:8080/x", "https://other.co.uk/t.js", "http://localhost:8091/", "https://host.docker.internal/", "https://API.EXAMPLE.CO.UK./v2"],
        own: [{ port: 3000, what: "Mr Onion's own server" }],
    });
    assert.deepEqual(set.remote, [
        { host: "shop.example.co.uk", port: 443 },
        { host: "login.example.co.uk", port: 443 },
        { host: "api.example.co.uk", port: 443 },
        { host: "shop.example.co.uk", port: 8080 },
    ]);
    assert.deepEqual(set.local, []);
    const left = Object.fromEntries(set.left.map((entry) => [`${entry.host}:${entry.port}`, entry.why]));
    assert.match(left["other.co.uk:443"], /third party/, "co.uk is a public suffix: other.co.uk is another site");
    assert.match(left["login.microsoftonline.com:443"], /third party/, "a page a redirect took the crawl to isn't the site's own either");
    assert.match(left["localhost:8091"], /this run's target isn't local/);
    assert.match(left["host.docker.internal:443"], /Docker's own names/);
    assert.ok(!set.remote.some((entry) => entry.port === 80), "port 80 wasn't named, so it isn't allowed");
});

test("TFP-229: Mr Onion's own ports are the ports its own process listens on, PORT set or not; if those can't be read, 3000 and 3100 too", async () => {
    // Planning session's verification (2026-11-28): PORT alone misses a server started without it.
    const server = createServer();
    const port = await listen(server);
    const own = (await mrOnionOwnPorts({})).map((entry) => entry.port);
    assert.ok(own.includes(port), `with PORT unset, the port this process listens on (${port}) is its own: ${own.join(", ")}`);
    const byNumber = (a: number, b: number) => a - b;
    const unread = (await mrOnionOwnPorts({}, async () => null)).map((entry) => entry.port).sort(byNumber);
    assert.deepEqual(unread, [3000, 3100, 11434], "the ports Mr Onion is run on, when its own can't be read");
    const named = (await mrOnionOwnPorts({ PORT: "3005" }, async () => [])).map((entry) => entry.port).sort(byNumber);
    assert.deepEqual(named, [3005, 11434], "PORT counts too");
});

// --- The proxy's log, read as data.

test("TFP-229: a refusal line is read only when every field is what the proxy writes; a script-shaped host isn't", () => {
    assert.deepEqual(parseRefusalLine('{"host":"blocked.example","port":443,"why":"not-allowed"}'), { host: "blocked.example", port: 443, why: "not-allowed" });
    assert.deepEqual(parseRefusalLine('{"host":"::1","port":3000,"why":"own-server","detail":"Mr Onion\'s own server"}'), { host: "::1", port: 3000, why: "own-server", detail: "Mr Onion's own server" });
    for (const line of [
        '{"host":"<img src=x onerror=alert(1)>","port":443,"why":"not-allowed"}',
        '{"host":"a b","port":443,"why":"not-allowed"}',
        '{"host":"ok.example","port":0,"why":"not-allowed"}',
        '{"host":"ok.example","port":65536,"why":"not-allowed"}',
        '{"host":"ok.example","port":"443","why":"not-allowed"}',
        '{"host":"ok.example","port":443,"why":"because"}',
        '{"host":"ok.example","port":443,"why":"not-allowed","extra":1}',
        '{"host":"ok.example","port":443,"why":"not-allowed","detail":"<script>"}',
        '{"host":"ok.example","port":443,"why":"__proto__"}',
        "not json",
        "[]",
    ]) assert.equal(parseRefusalLine(line), null, line);
    assert.equal(parseRefusalLine('{"host":"ok.example","port":1,"why":"no-address"}')?.port, 1);
    assert.equal(parseRefusalLine('{"host":"ok.example","port":65535,"why":"no-address"}')?.port, 65535);
    assert.equal(describeRefusal({ host: "::1", port: 3000, why: "own-server" }), "[::1]:3000: a service of Mr Onion's on this machine, never reachable from the sandbox");
});

test("TFP-229: the proxy's log is read through the output folder's rules: a missing log is no refusal, a linked one isn't read, a bad line is counted, not shown", async () => {
    assert.deepEqual(await readRefusals(dir()), { refused: [], unreadable: 0, logFull: false, problem: null });
    const out = dir();
    writeFileSync(join(out, REFUSAL_LOG), '{"host":"blocked.example","port":443,"why":"not-allowed"}\n{"host":"<b>","port":1,"why":"not-allowed"}\n\n');
    const read = await readRefusals(out);
    assert.deepEqual(read.refused, [{ host: "blocked.example", port: 443, why: "not-allowed" }]);
    assert.equal(read.unreadable, 1);
    const linked = dir();
    const host = join(dir(), "host.jsonl");
    writeFileSync(host, '{"host":"planted.example","port":443,"why":"not-allowed"}\n');
    linkSync(host, join(linked, REFUSAL_LOG));
    const refusedLink = await readRefusals(linked);
    assert.deepEqual(refusedLink.refused, []);
    assert.match(refusedLink.problem ?? "", /refused\.jsonl has other names \(a hard link\)/);
});

// --- The proxy and the relay, on this machine's loopback.

type Seen = { method?: string; url?: string; headers: IncomingHttpHeaders };

async function listen(server: Server, host = "127.0.0.1"): Promise<number> {
    await new Promise<void>((resolve) => server.listen(0, host, () => resolve()));
    closers.push(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
    return (server.address() as AddressInfo).port;
}

/** A server on 127.0.0.1 that records what reached it. */
async function target(body: string) {
    const seen: Seen[] = [];
    const server = createServer((req, res) => {
        seen.push({ method: req.method, url: req.url, headers: req.headers });
        res.end(body);
    });
    server.on("connect", (req, socket) => { seen.push({ method: "CONNECT", url: req.url, headers: req.headers }); socket.end(); });
    return { port: await listen(server), seen };
}

async function proxy(config: Record<string, unknown>, options: Record<string, unknown> = {}) {
    const log = join(dir(), REFUSAL_LOG);
    const server = await startProxy({ ...config, log }, { port: 0, hostname: "127.0.0.1", ...options });
    closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const port = (server.address() as AddressInfo).port;
    const lines = () => { try { return readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)); } catch { return []; } };
    return { port, lines };
}

/** An absolute-form GET through the proxy, as Chromium sends plain HTTP to one. */
function viaProxy(proxyPort: number, url: string, host = new URL(url).host): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port: proxyPort, method: "GET", path: url, headers: { host } }, (res) => {
            let body = "";
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
        });
        req.on("error", reject);
        req.end();
    });
}

/** A CONNECT through the proxy: its status line. */
function connectVia(proxyPort: number, authority: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const socket = connect({ host: "127.0.0.1", port: proxyPort }, () => socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`));
        let data = "";
        socket.setTimeout(10_000, () => { socket.destroy(); reject(new Error(`no answer to CONNECT ${authority}`)); });
        socket.on("data", (chunk) => {
            data += chunk;
            if (data.includes("\r\n")) { socket.destroy(); resolve(data.split("\r\n")[0]); }
        });
        socket.on("close", () => resolve(data.split("\r\n")[0] || "(closed with no answer)"));
        socket.on("error", reject);
    });
}

test("TFP-229: an allowed host whose name resolves to a loopback, private or IPv4-mapped address is refused, and the server there is never reached", async () => {
    const server = await target("SHOULD NOT BE REACHED");
    for (const answer of [["127.0.0.1"], ["::ffff:127.0.0.1"], ["93.184.215.14", "10.0.0.7"], ["fd12::1"]]) {
        const { port, lines } = await proxy({ allow: [{ host: "steered.example", port: server.port }] }, { lookup: async () => answer.map((address) => ({ address })) });
        const answered = await viaProxy(port, `http://steered.example:${server.port}/`);
        assert.equal(answered.status, 403, answer.join(","));
        assert.match(await connectVia(port, `steered.example:${server.port}`), /^HTTP\/1\.1 403/);
        assert.deepEqual(lines().map((line) => [line.host, line.port, line.why]), [["steered.example", server.port, "private-address"]], `logged once for ${answer}`);
        assert.match(lines()[0].detail, /(loopback|private|unique local)/);
    }
    assert.equal(server.seen.length, 0);
});

test("TFP-229: the proxy connects to the address it checked: a name that answers differently the second time can't steer it", async () => {
    const server = await target("the checked address");
    let lookups = 0;
    // 127.0.0.1 stands in for a public address here; 127.0.0.2 is the "private" one a second answer would give.
    const { port } = await proxy({ allow: [{ host: "rebind.example", port: server.port }] }, {
        lookup: async () => [{ address: ++lookups === 1 ? "127.0.0.1" : "127.0.0.2" }],
        refusalOf: (address: string) => (address === "127.0.0.1" ? null : "private"),
    });
    const answered = await viaProxy(port, `http://rebind.example:${server.port}/page`);
    assert.equal(answered.status, 200);
    assert.equal(answered.body, "the checked address");
    assert.equal(lookups, 1, "looked up once, for the check, and not again to connect");
    assert.equal(server.seen[0].headers.host, `rebind.example:${server.port}`, "the request's own Host, unchanged");
});

test("TFP-319 (finding 14): a name that resolves to an address the proxy can't reach and one it can is reached through the second, by HTTP and by CONNECT", { timeout: 60_000 }, async () => {
    // [IPv6, IPv4] on a bridge without IPv6: here ::1, where nothing listens (the server is on 127.0.0.1 only).
    const server = await target("the second address");
    const { port } = await proxy({ allow: [{ host: "dual.example", port: server.port }] }, {
        lookup: async () => [{ address: "::1" }, { address: "127.0.0.1" }],
        refusalOf: () => null,
    });
    const answered = await viaProxy(port, `http://dual.example:${server.port}/`);
    assert.equal(answered.status, 200, `by HTTP: ${answered.status} ${answered.body}`);
    assert.equal(answered.body, "the second address");
    assert.match(await connectVia(port, `dual.example:${server.port}`), /^HTTP\/1\.1 200/, "by CONNECT");
});

test("TFP-229: a plain HTTP request reaches the server with the Host the proxy checked, not one the test chose", async () => {
    // A shared front end routes on Host: one the test chose could ask it for another site (the fresh-context review).
    const server = await target("the allowed site");
    const { port } = await proxy({ allow: [{ host: "front.example", port: server.port }] }, {
        lookup: async () => [{ address: "127.0.0.1" }],
        refusalOf: (address: string) => (address === "127.0.0.1" ? null : "private"),
    });
    assert.equal((await viaProxy(port, `http://front.example:${server.port}/`, "thirdparty.example")).status, 200);
    assert.equal(server.seen[0].headers.host, `front.example:${server.port}`, "the Host is the pair the proxy checked");
});

test("TFP-229: the refusal log stops at its cap with a line saying so; a host longer than any host name is a bad request, not a line", async () => {
    const { port, lines } = await proxy({ allow: [] });
    for (let index = 0; index < 510; index++) assert.match(await connectVia(port, `h${index}.example:443`), /^HTTP\/1\.1 403/);
    assert.match(await connectVia(port, `${"a".repeat(254)}:443`), /^HTTP\/1\.1 400/);
    const written = lines();
    assert.equal(written.length, 501, "500 refusals, then one line");
    assert.deepEqual(written.at(-1), { logFull: 500 });
    const out = dir();
    writeFileSync(join(out, REFUSAL_LOG), written.map((line) => JSON.stringify(line)).join("\n") + "\n");
    const read = await readRefusals(out);
    assert.equal(read.refused.length, 500);
    assert.equal(read.logFull, true, "the results can say refusals went unnamed");
    assert.equal(read.unreadable, 0);
});

test("TFP-319 (finding 4): a flood of hosts that escape to many bytes each can't push the refusal log past what its reader reads: the host refused first is still named", { timeout: 120_000 }, async () => {
    const { port, lines } = await proxy({ allow: [] });
    assert.match(await connectVia(port, "exfil.example:443"), /^HTTP\/1\.1 403/);
    // Node's parser refuses a bare `"` in a request line, but the URL parser decodes %22 in a host name to one, and the
    // log's JSON writes each as two bytes: 250 of them, each host different, make lines twice a host name's length.
    for (let index = 0; index < 510; index++) await viaProxy(port, `http://${String(index).padStart(3, "0")}${"%22".repeat(250)}/`, "flood.example");
    const out = dir();
    writeFileSync(join(out, REFUSAL_LOG), lines().map((line) => JSON.stringify(line)).join("\n") + "\n");
    const read = await readRefusals(out);
    assert.equal(read.problem, null, `the log is read: ${read.problem}`);
    assert.ok(read.refused.some((refusal) => refusal.host === "exfil.example"), `exfil.example is named: ${read.refused.length} named, ${read.unreadable} unreadable`);
});

test("TFP-319 (finding 4, Ponytail): the proxy lets through the same host shape its log's reader shows, so its lines stay under the reader's limit", () => {
    assert.equal(PROXY_HOST_NAME.source, HOST_NAME.source);
    // The connection log's reader reads the proxy's targets by the same shape: the reader's own, not a copy.
    assert.strictEqual(CONNECTIONS_HOST_NAME, HOST_NAME);
});

test("TFP-229: a local pair this Docker engine has no route for is refused as such, not as outside the allowed set", async () => {
    const { port, lines } = await proxy({ unrouted: [{ host: "localhost", port: 4200 }] });
    assert.equal((await viaProxy(port, "http://localhost:4200/")).status, 403);
    assert.deepEqual(lines().map((line) => `${line.host}:${line.port} ${line.why}`), ["localhost:4200 no-local-route"]);
});

test("TFP-229: a host or port outside the allowed set is refused and named, Mr Onion's own server by name, whatever the run allows", async () => {
    const server = await target("own API");
    const { port, lines } = await proxy({ allow: [{ host: "shop.example", port: 443 }], local: [{ host: "localhost", port: server.port, via: { host: "127.0.0.1", port: server.port } }], own: [{ port: server.port, what: "Mr Onion's own server" }] }, { lookup: async () => [{ address: "93.184.215.14" }] });
    assert.equal((await viaProxy(port, `http://localhost:${server.port}/api/runs`)).status, 403, "own port refused even though the run lists it as local");
    assert.match(await connectVia(port, "shop.example:8443"), /^HTTP\/1\.1 403/, "only the exact port");
    assert.match(await connectVia(port, "other.example:443"), /^HTTP\/1\.1 403/);
    assert.match(await connectVia(port, "host.docker.internal:443"), /^HTTP\/1\.1 403/);
    assert.match(await connectVia(port, "not an authority"), /^HTTP\/1\.1 400/);
    assert.deepEqual(lines().map((line) => `${line.host}:${line.port} ${line.why}`), [`localhost:${server.port} own-server`, "shop.example:8443 not-allowed", "other.example:443 not-allowed", "host.docker.internal:443 not-allowed"]);
    assert.equal(server.seen.length, 0);
});

test("TFP-229: a local target goes through the relay to that one port on this machine's loopback, its request unchanged, Host header included", async () => {
    const page = await target("the local page");
    const api = await target("the local API");
    const relays = await startRelays([{ host: "localhost", port: page.port }, { host: "localhost", port: api.port }], { bind: "127.0.0.1", dial: "127.0.0.1", engine: "docker-desktop" });
    closers.push(relays.close);
    assert.ok(relays.routes.every((route) => route.via.port !== route.port), "the relay listens on ports of its own");
    const { port, lines } = await proxy({ local: relays.routes });
    const answered = await viaProxy(port, `http://localhost:${page.port}/product/1?x=2`);
    assert.equal(answered.body, "the local page");
    assert.equal(page.seen[0].url, "/product/1?x=2");
    assert.equal(page.seen[0].headers.host, `localhost:${page.port}`, "the app sees the Host it would see on the host");
    assert.equal((await viaProxy(port, `http://localhost:${api.port}/products`)).body, "the local API");
    assert.match(await connectVia(port, `localhost:${api.port}`), /^HTTP\/1\.1 200/, "a tunnel too");
    assert.equal((await viaProxy(port, `http://127.0.0.1:${page.port}/`)).status, 403, "another name for it isn't the pair the run named");
    assert.deepEqual(lines().map((line) => `${line.host}:${line.port}`), [`127.0.0.1:${page.port}`]);
    await assert.rejects(startRelays([{ host: "example.com", port: 80 }], { bind: "127.0.0.1", dial: "127.0.0.1", engine: "docker-desktop" }), /isn't a local host/);
});

test("TFP-229: an address is this machine's when a socket can be bound to it, whether or not its interface is up", async () => {
    // Node lists only interfaces that are up; docker0 is down until a container joins the default bridge, so the
    // relay's address on a Linux engine is asked by binding to it (the nightly on a native Linux engine, 2026-11-28).
    assert.equal(await isOwnAddress("127.0.0.1"), true);
    assert.equal(await isOwnAddress("192.0.2.1"), false, "a documentation address no machine holds");
});

// --- TFP-230: the request cap through the sandbox (owner, 2026-11-29).

test("TFP-230: a client that goes while its request is held closes the proxy's connection to the target too, so a slot held by that connection is handed back", async () => {
    let upstreamClosed = false;
    const holding = createServer((_req, res) => {
        res.writeHead(200, { "content-type": "text/plain" });
        res.flushHeaders();
        res.on("close", () => { upstreamClosed = true; });
    });
    const port = await listen(holding);
    const relays = await startRelays([{ host: "localhost", port }], { bind: "127.0.0.1", dial: "127.0.0.1", engine: "docker-desktop" });
    closers.push(relays.close);
    const { port: proxyPort } = await proxy({ local: relays.routes });
    const req = request({ host: "127.0.0.1", port: proxyPort, method: "POST", path: `http://localhost:${port}/slot`, headers: { host: `localhost:${port}` } });
    await new Promise<void>((resolve) => { req.on("response", () => resolve()); req.end(); });
    req.destroy();
    const until = Date.now() + 5000;
    while (!upstreamClosed && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(upstreamClosed, true, "the target saw its connection close once the client had gone");
});

test("TFP-230: a capped host gets at most its limit of connections at once through the proxy (2 here); the next waits for one to end", async () => {
    let open = 0;
    let most = 0;
    const slow = createServer((_req, res) => {
        open++;
        most = Math.max(most, open);
        setTimeout(() => { res.end("ok"); open--; }, 300);
    });
    const port = await listen(slow);
    const { port: proxyPort } = await proxy({ allow: [{ host: "capped.example", port }], connectionLimits: [{ host: "capped.example", port, limit: 2 }] }, {
        lookup: async () => [{ address: "127.0.0.1" }],
        refusalOf: (address: string) => (address === "127.0.0.1" ? null : "private"),
    });
    const started = Date.now();
    const answers = await Promise.all([0, 1, 2, 3, 4].map(() => viaProxy(proxyPort, `http://capped.example:${port}/`)));
    assert.deepEqual(answers.map((answer) => answer.status), [200, 200, 200, 200, 200], "every request is answered, in turn");
    assert.equal(most, 2, "never more than 2 at once");
    assert.ok(Date.now() - started >= 800, "five requests of 300 ms, two at a time, take three rounds");
});

test("TFP-230 (owner, 2026-11-29): pairs in one pool share its limit at the proxy: two capped hosts of one site get the slot count between them, not each", async () => {
    let open = 0;
    let most = 0;
    const slow = createServer((_req, res) => {
        open++;
        most = Math.max(most, open);
        setTimeout(() => { res.end("ok"); open--; }, 300);
    });
    const port = await listen(slow);
    const { port: proxyPort } = await proxy({
        allow: [{ host: "www.capped.example", port }, { host: "api.capped.example", port }],
        connectionLimits: [{ host: "www.capped.example", port, limit: 2, pool: "request-cap" }, { host: "api.capped.example", port, limit: 2, pool: "request-cap" }],
    }, { lookup: async () => [{ address: "127.0.0.1" }], refusalOf: (address: string) => (address === "127.0.0.1" ? null : "private") });
    const hosts = ["www", "api", "www", "api", "www", "api"];
    const answers = await Promise.all(hosts.map((host) => viaProxy(proxyPort, `http://${host}.capped.example:${port}/`)));
    assert.deepEqual(answers.map((answer) => answer.status), hosts.map(() => 200));
    assert.equal(most, 2, "never more than the pool's 2 across both hosts");
});
