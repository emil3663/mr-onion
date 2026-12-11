/**
 * Phase 45, TFP-229: the sandbox's network, with Docker (Decision 3; Acceptance Criteria 3; the planning session's
 * rulings of 2026-11-28). The proxy, the allowed set and the relay without Docker are in network.test.ts.
 *
 * ISTQB techniques:
 * - equivalence partitioning of where a sandboxed test's request goes: its local target and the target's own API
 *   (reached, through the relay), Mr Onion's own server (refused by name, though the run names it), a host outside the
 *   allowed set (refused, named), an allowed name DNS points at the host (refused, its address named), and anything
 *   the test's Node code tries without the proxy (no route, no DNS);
 * - one case per limit of the proxy's container;
 * - comparison testing for Acceptance Criteria 3: the same steps on the local with-bugs Toolshop in the sandbox and on
 *   the host.
 *
 * Each run makes its own internal network and proxy container, and the tests check both are gone after. Docker's
 * tests skip with a reason where Docker isn't answering; the Toolshop's where it isn't running.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/sandbox-network.test.ts
 */
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { chromium } from "@playwright/test";
import { dockerSkipReason } from "../../test-support/docker.ts";
import { mrOnionOwnPorts, sandboxAllowList } from "./network.ts";
import { runInSandbox, SANDBOX_LABEL, SANDBOX_PROXY, sandboxConfig, sandboxNetworkArgs, sandboxProxyArgs, sandboxPruneArgs, setConnectionLoggingForMeasurement } from "./sandbox.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-sandbox-network-docker-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const needsDocker = dockerSkipReason();
const CANARY = `mr-onion-canary-${randomBytes(6).toString("hex")}`;

function emptyDir(name: string) {
    const dir = join(scratch, `${name}-${randomBytes(4).toString("hex")}`);
    mkdirSync(dir, { recursive: true });
    return dir;
}

function reportTests(report: string | null): { title: string; status: string }[] {
    assert.ok(report, "Playwright's JSON report came back");
    type Suite = { suites?: Suite[]; specs?: { title: string; tests: { results: { status: string }[] }[] }[] };
    const walk = (suite: Suite): { title: string; status: string }[] => [
        ...(suite.specs ?? []).map((spec) => ({ title: spec.title, status: spec.tests[0]?.results.at(-1)?.status ?? "none" })),
        ...(suite.suites ?? []).flatMap(walk),
    ];
    return ((JSON.parse(report) as { suites?: Suite[] }).suites ?? []).flatMap(walk);
}


test("TFP-229: the proxy's container is locked down like the test container, from the same pinned image, and the browser is sent to it", () => {
    const args = sandboxProxyArgs("p", "img", "/cfg", "/pout", 20_000);
    const value = (flag: string) => args[args.indexOf(flag) + 1];
    assert.ok(args.includes("--read-only") && args.includes("--rm") && args.includes("--detach"));
    assert.equal(value("--network"), "bridge", "the proxy alone is on a network with a way out");
    assert.equal(value("--add-host"), "host.docker.internal:host-gateway", "the relay's address on a Linux engine too");
    assert.equal(value("--cap-drop"), "ALL");
    assert.equal(value("--security-opt"), "no-new-privileges");
    assert.equal(value("--memory"), "256m");
    assert.equal(value("--pids-limit"), "64");
    assert.notEqual(value("--user"), "root");
    assert.deepEqual(args.filter((_, i) => args[i - 1] === "--mount"), ["type=bind,source=/cfg,target=/proxy/config,readonly", "type=bind,source=/pout,target=/proxy/out"]);
    assert.ok(!args.includes("--env") && !args.includes("-e"), "nothing of the run's environment");
    assert.deepEqual(args.slice(args.indexOf("img") + 1), ["-s", "KILL", "140s", "node", "/sandbox/proxy/proxy.mjs", "/proxy/config/config.json"], "past the run's own 20 s by its start, join and readiness wait");
    // The run's network: internal, and no gateway on the host (on a Linux engine the gateway is the host itself).
    // A dead run's network is swept: only the sandbox's own, unused, older than any run's start (TFP-230).
    assert.deepEqual(sandboxPruneArgs(), ["network", "prune", "--force", "--filter", `label=${SANDBOX_LABEL}`, "--filter", "until=10m"]);
    assert.deepEqual(sandboxNetworkArgs("x-net"), ["network", "create", "--internal", "--opt", "com.docker.network.bridge.gateway_mode_ipv4=isolated", "--label", SANDBOX_LABEL, "x-net"]);
    assert.match(sandboxConfig(false, true), new RegExp(`proxy: \\{ server: '${SANDBOX_PROXY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}', bypass: '<-loopback>' \\}`), "every request, loopback's too");
    assert.doesNotMatch(sandboxConfig(false), /proxy/);
});

type Hit = { url?: string; headers: IncomingHttpHeaders };

/** A server on this machine's loopback only, recording what reached it. */
async function loopbackServer(answer: (url: string) => { type: string; body: string }, bind = "127.0.0.1") {
    const hits: Hit[] = [];
    const server = createServer((req, res) => {
        hits.push({ url: req.url, headers: req.headers });
        const { type, body } = answer(req.url ?? "/");
        res.writeHead(200, { "content-type": type, "access-control-allow-origin": "*" }).end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, bind, () => resolve()));
    after(() => new Promise<void>((resolve) => server.close(() => resolve())));
    return { port: (server.address() as AddressInfo).port, hits };
}

test("TFP-229: a sandboxed test reaches its local target through the proxy, and is refused Mr Onion's own API, a host outside the allowed set and any way around the proxy, each refusal named", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const mrOnion = await loopbackServer(() => ({ type: "application/json", body: JSON.stringify({ runs: [CANARY] }) }));
    const api = await loopbackServer(() => ({ type: "text/plain", body: "products from the API" }));
    // On every interface, as a service bound to 0.0.0.0: on a Linux engine an internal network's gateway is the host,
    // where this would answer (the fresh-context review). On Docker Desktop the gateway is in its VM either way.
    const everywhere = await loopbackServer(() => ({ type: "text/plain", body: "reached the host" }), "0.0.0.0");
    const site = await loopbackServer(() => ({
        type: "text/html",
        body: `<!doctype html><title>site</title><h1>local site</h1><p id="api">waiting</p><script>fetch('http://localhost:${api.port}/products').then(r => r.text()).then(t => { document.getElementById('api').textContent = t; }, e => { document.getElementById('api').textContent = 'failed: ' + e; });</script>`,
    }));
    // The run names Mr Onion's own server among its local requests: it's refused all the same.
    const network = sandboxAllowList({ target: `http://localhost:${site.port}/`, requestUrls: [`http://localhost:${api.port}/products`, `http://localhost:${mrOnion.port}/api/runs`], own: [{ port: mrOnion.port, what: "Mr Onion's own server" }] });
    assert.deepEqual(network.local.map((endpoint) => endpoint.port), [site.port, api.port]);
    const spec = `import { test, expect } from '@playwright/test';
const SITE = 'http://localhost:${site.port}/';
test('the local site and its API', async ({ page }) => {
  await page.goto(SITE);
  await expect(page.locator('h1')).toHaveText('local site');
  await expect(page.locator('#api')).toHaveText('products from the API');
});
test("Mr Onion's own API", async ({ page }) => {
  const answer = await page.goto('http://localhost:${mrOnion.port}/api/runs').catch((error) => null);
  expect(answer === null || answer.status() === 403).toBe(true);
  if (answer) expect(await answer.text()).not.toContain('${CANARY}');
});
test('a host outside the allowed set', async ({ page }) => {
  const answer = await page.goto('https://blocked.example/').then(() => 'loaded', (error) => String(error));
  expect(answer).toMatch(/ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY|net::ERR_/);
});
test('no way around the proxy from Node', async () => {
  const os = await import('node:os');
  const own = Object.values(os.networkInterfaces()).flat().find((entry) => entry && entry.family === 'IPv4' && !entry.internal);
  const gateway = own.address.replace(/\.\d+$/, '.1');
  for (const url of ['http://host.docker.internal:${site.port}/', 'http://1.1.1.1/', 'http://example.com/', 'http://localhost:${site.port}/', 'http://' + gateway + ':${everywhere.port}/']) {
    const outcome = await fetch(url, { signal: AbortSignal.timeout(8000) }).then((r) => 'reached ' + r.status, (error) => 'refused ' + (error.cause?.code ?? error.name));
    expect(outcome, url).toMatch(/^refused /);
  }
});
`;
    const outputDir = emptyDir("network-out");
    // TFP-316 (Step 1's second review): the logging switch is read once, when the run starts. Turned off once the run's
    // proxy is up (mid-run), this run still stops the proxy with a signal and reads its log.
    const flip = setInterval(() => {
        const up = spawnSync("docker", ["ps", "--quiet", "--filter", `label=${SANDBOX_LABEL}`, "--filter", "name=-proxy$"], { encoding: "utf8" });
        if (up.stdout.trim()) {
            setConnectionLoggingForMeasurement(false);
            clearInterval(flip);
        }
    }, 250);
    let result: Awaited<ReturnType<typeof runInSandbox>>;
    try {
        result = await runInSandbox({ specs: [{ name: "network.spec.ts", content: spec }], outputDir, network });
    } finally {
        clearInterval(flip);
        setConnectionLoggingForMeasurement(true);
    }
    assert.equal(result.status, "ran", result.status === "unavailable" ? result.detail : "");
    if (result.status !== "ran") return;
    assert.equal(result.networkProblem, null);
    assert.deepEqual(reportTests(result.report).map((t) => `${t.title}: ${t.status}`), ["the local site and its API: passed", "Mr Onion's own API: passed", "a host outside the allowed set: passed", "no way around the proxy from Node: passed"]);
    assert.equal(mrOnion.hits.length, 0, "nothing reached Mr Onion's own server");
    assert.equal(everywhere.hits.length, 0, "nor a host service on every interface, through the network's gateway");
    assert.ok(!(result.report ?? "").includes(CANARY), "its answer isn't in the results");
    assert.equal(site.hits[0]?.headers.host, `localhost:${site.port}`, "the local site saw the Host it sees from the host's own browser");
    assert.equal(api.hits.length, 1, "the page's own call to its API went through");
    const named = result.refused.map((refusal) => `${refusal.host}:${refusal.port} ${refusal.why}`);
    assert.ok(named.includes(`localhost:${mrOnion.port} own-server`), named.join("; "));
    assert.ok(named.includes("blocked.example:443 not-allowed"), named.join("; "));
    // TFP-316: the proxy in its container got the stop signal (through --init and its timeout entrypoint) and wrote its
    // connection log's last line; the local requests are in it by their allowed host:port, and the relay's log has them.
    const connections = result.connections;
    assert.ok(connections, "the proxy's connection log was read");
    assert.equal(connections.problem, null);
    assert.equal(connections.unreadable, 0);
    assert.equal(connections.end?.signal, "SIGTERM", "the stop signal reached the proxy, which wrote its last line");
    const requests = connections.requests.map((line) => `${line.target} ${line.end}`);
    assert.ok(requests.includes(`localhost:${site.port} finished`) && requests.includes(`localhost:${api.port} finished`), requests.join("; "));
    assert.ok(requests.includes("not allowed refused"), "a refused host isn't named in the connection log");
    assert.ok(connections.requests.filter((line) => line.end === "finished").every((line) => line.connected !== null && line.firstByte !== null), "every finished request has its stages");
    assert.ok(result.relayConnections?.connections.some((line) => line.endpoint === `localhost:${api.port}` && line.connectedOnward !== null && line.firstByte !== null), JSON.stringify(result.relayConnections));
    assert.ok(!JSON.stringify(connections).includes(CANARY) && !JSON.stringify(connections).includes("/products"), "no answer, no path");
    const listed = spawnSync("docker", ["ps", "--all", "--quiet", "--filter", `name=^${result.args[result.args.indexOf("--name") + 1]}`], { encoding: "utf8" });
    assert.equal(listed.stdout.trim(), "", "the test container and the proxy are gone");
    const networks = spawnSync("docker", ["network", "ls", "--quiet", "--filter", `name=${result.args[result.args.indexOf("--network") + 1]}`], { encoding: "utf8" });
    assert.equal(networks.stdout.trim(), "", "and so is the run's network");
});

test("TFP-229: an allowed name that DNS points at the host or a private network is refused at the proxy, naming the address", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const site = await loopbackServer(() => ({ type: "text/html", body: "<h1>reached</h1>" }));
    // Handed to the proxy as remote pairs on purpose: sandboxAllowList itself never allows Docker's names. Inside the
    // proxy's container they resolve to the host's gateway, a private address.
    const network = { remote: [{ host: "host.docker.internal", port: site.port }], local: [], left: [], own: [] };
    const spec = `import { test, expect } from '@playwright/test';
test('steered at the host', async ({ page }) => {
  const answer = await page.goto('http://host.docker.internal:${site.port}/').catch(() => null);
  expect(answer === null || answer.status() === 403).toBe(true);
});
`;
    const result = await runInSandbox({ specs: [{ name: "dns.spec.ts", content: spec }], outputDir: emptyDir("dns-out"), network });
    assert.equal(result.status, "ran", result.status === "unavailable" ? result.detail : "");
    if (result.status !== "ran") return;
    assert.deepEqual(reportTests(result.report).map((t) => t.status), ["passed"]);
    assert.equal(site.hits.length, 0, "the host's server wasn't reached");
    const refusal = result.refused.find((entry) => entry.host === "host.docker.internal");
    assert.equal(refusal?.why, "private-address", JSON.stringify(result.refused));
    assert.match(refusal?.detail ?? "", /private: (192\.168|172\.|10\.)/);
});

test("TFP-229: with PORT unset and Mr Onion's server on a port of its own, a sandboxed request to it is refused by name", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    // The planning session's verification (2026-11-28): the own port comes from the running process, not PORT alone.
    // This process plays Mr Onion's: its server listens on a port nothing names, and PORT isn't set.
    const savedPort = process.env.PORT;
    delete process.env.PORT;
    try {
        const mrOnion = await loopbackServer(() => ({ type: "application/json", body: JSON.stringify({ runs: [CANARY] }) }));
        const own = await mrOnionOwnPorts();
        // Even as the run's own target, it isn't reachable.
        const network = sandboxAllowList({ target: `http://localhost:${mrOnion.port}/`, own });
        const spec = `import { test, expect } from '@playwright/test';
test("Mr Onion's own server", async ({ page }) => {
  const answer = await page.goto('http://localhost:${mrOnion.port}/api/runs').catch(() => null);
  expect(answer === null || answer.status() === 403).toBe(true);
});
`;
        const result = await runInSandbox({ specs: [{ name: "own.spec.ts", content: spec }], outputDir: emptyDir("own-out"), network });
        assert.equal(result.status, "ran", result.status === "unavailable" ? result.detail : "");
        if (result.status !== "ran") return;
        assert.deepEqual(reportTests(result.report).map((t) => `${t.title}: ${t.status}`), ["Mr Onion's own server: passed"]);
        assert.equal(mrOnion.hits.length, 0, "nothing reached it");
        assert.ok(result.refused.some((refusal) => refusal.port === mrOnion.port && refusal.why === "own-server"), JSON.stringify(result.refused));
    } finally {
        if (savedPort === undefined) delete process.env.PORT;
        else process.env.PORT = savedPort;
    }
});

// Acceptance Criteria 3's second half, on the local with-bugs Toolshop (D26, in WSL): started with
// scripts/toolshop-local/start-toolshop.ps1 -Sprint sprint5-with-bugs. Skips with that reason when it isn't answering.
// In this process, each answer read to its end: a child process that exits with fetches still open trips a libuv
// assertion on Windows (exit 3221226505), which made an earlier probe skip with the Toolshop running.
const toolshopSkip = await Promise.all([4200, 8091].map((port) => fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(5000) }).then((answer) => answer.arrayBuffer()))).then(
    () => false as const,
    () => "needs the local with-bugs Toolshop on localhost:4200 and localhost:8091 (scripts/toolshop-local/start-toolshop.ps1 -Sprint sprint5-with-bugs)",
);

test("TFP-229: on the local with-bugs Toolshop, a sandboxed test reaches the app and its calls to localhost:8091, and passes as the same test does on the host", { skip: needsDocker || toolshopSkip, timeout: 25 * 60_000 }, async () => {
    const steps = async (page: import("@playwright/test").Page) => {
        const calls: string[] = [];
        page.on("response", (response) => { if (response.url().startsWith("http://localhost:8091/")) calls.push(`${response.status()} ${new URL(response.url()).pathname}`); });
        await page.goto("http://localhost:4200/");
        await page.locator('[data-test="product-name"]').first().waitFor({ timeout: 30_000 });
        return { products: await page.locator('[data-test="product-name"]').count(), apiCalls: calls.filter((call) => call.startsWith("200 ")).length };
    };
    const browser = await chromium.launch();
    let onHost;
    try {
        onHost = await steps(await browser.newPage());
    } finally {
        await browser.close();
    }
    assert.ok(onHost.products > 0 && onHost.apiCalls > 0, `on the host: ${JSON.stringify(onHost)}`);
    const spec = `import { test, expect } from '@playwright/test';
test('the Toolshop home page lists its products', async ({ page }) => {
  const calls = [];
  page.on('response', (response) => { if (response.url().startsWith('http://localhost:8091/')) calls.push(response.status()); });
  await page.goto('http://localhost:4200/');
  await page.locator('[data-test="product-name"]').first().waitFor({ timeout: 30000 });
  const products = await page.locator('[data-test="product-name"]').count();
  console.log('RESULT ' + JSON.stringify({ products, apiCalls: calls.filter((s) => s === 200).length }));
  expect(products).toBe(${onHost.products});
  expect(calls.filter((s) => s === 200).length).toBeGreaterThan(0);
});
`;
    const network = sandboxAllowList({ target: "http://localhost:4200/", requestUrls: ["http://localhost:8091/products"], own: [] });
    const result = await runInSandbox({ specs: [{ name: "toolshop.spec.ts", content: spec }], outputDir: emptyDir("toolshop-out"), network });
    assert.equal(result.status, "ran", result.status === "unavailable" ? result.detail : "");
    if (result.status !== "ran") return;
    assert.deepEqual(reportTests(result.report).map((t) => `${t.title}: ${t.status}`), ["the Toolshop home page lists its products: passed"], result.report ?? result.reportProblem ?? "");
    console.log(`TFP-229 Toolshop: host ${JSON.stringify(onHost)}; refused in the sandbox: ${JSON.stringify(result.refused)}`);
});

// --- TFP-230: the request cap shared with the sandbox (owner, 2026-11-29).

test("TFP-230: on a capped host, a sandboxed test's page loads take their slots from the run's own slot server, relayed into the sandbox", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { startRequestCap } = await import("../run/request-cap.ts");
    const { runSandboxPass } = await import("./run-pass.ts");
    const site = await loopbackServer(() => ({ type: "text/html", body: "<!doctype html><title>capped</title><h1>capped</h1>" }));
    const cap = await startRequestCap(5);
    try {
        const code = `import { test, expect } from '@playwright/test';
test.describe('Gap tests', () => {
  test('gap test: capped page on /', async ({ page }) => {
    await page.goto('http://localhost:${site.port}/');
    await expect(page.locator('h1')).toHaveText('capped');
  });
});
`;
        const reportFile = join(emptyDir("cap-report"), "report.json");
        const artifactDir = emptyDir("cap-artifacts");
        // The site is served from this process, whose ports would all count as Mr Onion's own: the allowed set is given.
        const network = sandboxAllowList({ target: `http://localhost:${site.port}/`, own: [] });
        const outcome = await runSandboxPass({
            code, baseUrl: `http://localhost:${site.port}/`, reportFile, artifactDir, redactions: [], timeoutMs: 10 * 60_000, network,
            requestCap: { url: cap.url, token: cap.token, perSecond: cap.stats().perSecond, siteDomain: "localhost", notJudgedTitles: "[]", notJudgedReason: "not judged" },
        });
        assert.equal(outcome.ran, true, outcome.notes.join(" | "));
        assert.deepEqual(reportTests(readFileSync(reportFile, "utf8")).map((t) => `${t.title}: ${t.status}`), ["gap test: capped page on /: passed"], outcome.notes.join(" | "));
        const stats = cap.stats();
        assert.ok((stats.granted ?? 0) >= 1, `the run's slot server gave the sandbox's requests their slots: ${JSON.stringify(stats)}`);
        assert.ok(site.hits.length >= 1, "and the page loaded");
    } finally {
        await cap.close();
    }
});

test("TFP-230 (Gate A's condition 2): the sandbox's report is redacted with the run's secrets before it's stored", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPass } = await import("./run-pass.ts");
    const secret = `S3cret-${randomBytes(6).toString("hex")}`;
    const code = `import { test } from '@playwright/test';
test.describe('Gap tests', () => {
  test('gap test: fails with a secret on /', async () => {
    throw new Error('the session was ${secret}');
  });
});
`;
    const reportFile = join(emptyDir("redact-report"), "report.json");
    const outcome = await runSandboxPass({ code, baseUrl: "http://localhost:9/", reportFile, artifactDir: emptyDir("redact-artifacts"), redactions: [secret], timeoutMs: 10 * 60_000, network: sandboxAllowList({ target: "http://localhost:9/", own: [] }) });
    assert.equal(outcome.ran, true, outcome.notes.join(" | "));
    const stored = readFileSync(reportFile, "utf8");
    assert.ok(!stored.includes(secret), "the secret isn't in the stored report");
    assert.match(stored, /the session was \[redacted\]/);
});

test("TFP-230 (owner, 2026-11-29): a sandboxed test the request cap slowed is Not run as starved, as on the host, not Failed", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { startRequestCap } = await import("../run/request-cap.ts");
    const { runSandboxPass } = await import("./run-pass.ts");
    const { markCapStarved } = await import("../run/cap-starved.ts");
    const { flattenSuites } = await import("../report/execution.ts");
    const images = Array.from({ length: 40 }, (_, index) => `<img src="/img/${index}.png" alt="">`).join("");
    const site = await loopbackServer((url) => url.startsWith("/img/")
        ? { type: "image/svg+xml", body: "<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/>" }
        : { type: "text/html", body: `<!doctype html><title>slow</title><p id="state">loading</p>${images}<script>window.addEventListener('load', () => { document.getElementById('state').textContent = 'loaded'; });</script>` });
    // One slot: each image holds it a second past its answer, so 40 take about 40 s, far past the assertion's 5 s.
    const cap = await startRequestCap(1);
    try {
        const code = `import { test, expect } from '@playwright/test';
test.describe('Gap tests', () => {
  test('gap test: a slow page loads on /', async ({ page }) => {
    await page.goto('http://localhost:${site.port}/', { waitUntil: 'commit' });
    await expect(page.locator('#state')).toHaveText('loaded');
  });
});
`;
        const reportFile = join(emptyDir("starved-report"), "report.json");
        const timingFile = join(emptyDir("starved-timing"), "timing.json");
        const outcome = await runSandboxPass({
            code, baseUrl: `http://localhost:${site.port}/`, reportFile, timingFile, artifactDir: emptyDir("starved-artifacts"), redactions: [], timeoutMs: 10 * 60_000,
            network: sandboxAllowList({ target: `http://localhost:${site.port}/`, own: [] }),
            requestCap: { url: cap.url, token: cap.token, perSecond: cap.stats().perSecond, siteDomain: "localhost", notJudgedTitles: "[]", notJudgedReason: "not judged" },
        });
        assert.equal(outcome.ran, true, outcome.notes.join(" | "));
        await markCapStarved(reportFile, timingFile);
        const [record] = flattenSuites((JSON.parse(readFileSync(reportFile, "utf8")) as { suites: import("../report/types.ts").JsonSuite[] }).suites);
        assert.equal(record?.status, "Not run", `${record?.status}: ${record?.skipReason ?? record?.rawMessage?.slice(0, 200)}`);
        assert.match(record?.skipReason ?? "", /^starved by the request cap/);
    } finally {
        await cap.close();
    }
});

test("TFP-230 (owner decision 1): a suite with no address runs in the sandbox with no network at all, not refused", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPass } = await import("./run-pass.ts");
    const code = `import { test, expect } from '@playwright/test';
test('builds its own page', async ({ page }) => {
  await page.setContent('<h1>Mine</h1>');
  await expect(page.locator('h1')).toHaveText('Mine');
});
test('reaches nothing outside', async () => {
  const outcome = await fetch('https://example.com/', { signal: AbortSignal.timeout(8000) }).then(() => 'reached', () => 'refused');
  expect(outcome).toBe('refused');
});
`;
    const reportFile = join(emptyDir("no-address-report"), "report.json");
    const outcome = await runSandboxPass({ code, baseUrl: "", reportFile, artifactDir: emptyDir("no-address-artifacts"), redactions: [], timeoutMs: 10 * 60_000 });
    const report = JSON.parse(readFileSync(reportFile, "utf8")) as { suites: Array<{ specs: Array<{ title: string; tests: Array<{ results: Array<{ status: string }> }> }> }> };
    const results = report.suites.flatMap((suite) => suite.specs).map((spec) => `${spec.title}: ${spec.tests[0]?.results[0]?.status ?? "none"}`);
    assert.deepEqual(results, ["builds its own page: passed", "reaches nothing outside: passed"], outcome.notes.join(" | "));
});

test("TFP-319 (planning session, 2026-12-11): a .only in a sandboxed suite fails its load loudly: every test is Not run with Playwright's reason, never the focused one alone", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPass } = await import("./run-pass.ts");
    const code = "import { test, expect } from '@playwright/test';\ntest.only('focused', async () => { expect(1).toBe(1); });\ntest('left out', async () => { expect(1).toBe(1); });\n";
    const reportFile = join(emptyDir("only-report"), "report.json");
    const outcome = await runSandboxPass({ code, baseUrl: "", reportFile, artifactDir: emptyDir("only-artifacts"), redactions: [], timeoutMs: 10 * 60_000 });
    type Suite = { suites?: Suite[]; specs: Array<{ title: string; tests: Array<{ annotations?: Array<{ type: string; description?: string }>; results: Array<{ status: string }> }> }> };
    const walk = (suite: Suite): string[] => [...suite.specs.map((spec) => `${spec.title}: ${spec.tests[0]?.results[0]?.status} (${spec.tests[0]?.annotations?.[0]?.description ?? ""})`), ...(suite.suites ?? []).flatMap(walk)];
    const results = (JSON.parse(readFileSync(reportFile, "utf8")) as { suites: Suite[] }).suites.flatMap(walk);
    assert.equal(results.length, 2, results.join(" | "));
    for (const result of results) assert.match(result, /^(focused|left out): skipped \(sandbox: Playwright ran no test \(.*\.only.*\)\)$/, `${result} | ${outcome.notes.join(" | ")}`);
    assert.ok(outcome.notes.some((note) => /Not run: sandbox: Playwright ran no test/.test(note)), outcome.notes.join(" | "));
});

test("TFP-319 (code review): the Not-run report a load that ran no test leaves is redacted before it's stored, as every other sandbox report is", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPass } = await import("./run-pass.ts");
    const secret = `s3cret-${randomBytes(6).toString("hex")}`;
    const code = `import { test } from '@playwright/test';\ntest.only('types ${secret} into the form', async () => {});\ntest('left out', async () => {});\n`;
    const reportFile = join(emptyDir("only-redact-report"), "report.json");
    const outcome = await runSandboxPass({ code, baseUrl: "", reportFile, artifactDir: emptyDir("only-redact-artifacts"), redactions: [secret], timeoutMs: 10 * 60_000 });
    const stored = readFileSync(reportFile, "utf8");
    assert.match(stored, /Playwright ran no test/, outcome.notes.join(" | "));
    assert.ok(!stored.includes(secret), `the secret isn't in the stored report: ${stored.slice(0, 600)}`);
});

test("TFP-319 (finding 29): a secret that also appears outside the report's strings (here `true`) is redacted from its strings without breaking the report: the test's result comes back", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPassOrNotRun } = await import("./run-pass.ts");
    const code = `import { test, expect } from '@playwright/test';\ntest('speaks plainly', async () => { console.log('it is true'); expect(1).toBe(1); });\n`;
    const reportFile = join(emptyDir("json-redact-report"), "report.json");
    const outcome = await runSandboxPassOrNotRun({ code, baseUrl: "", reportFile, artifactDir: emptyDir("json-redact-artifacts"), redactions: ["true"], timeoutMs: 10 * 60_000 });
    assert.deepEqual(sandboxResults(reportFile).map((entry) => `${entry.title}: ${entry.status}`), ["speaks plainly: passed"], outcome.notes.join(" | "));
    const stored = readFileSync(reportFile, "utf8");
    assert.ok(!/it is true/.test(stored), "the secret is still redacted from the report's strings (the test's stdout)");
});

test("TFP-319 (finding 17): tests whose titles carry an id (`TFFU-001: ...`) keep their live progress, and after a stop a finished one keeps its result", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPass } = await import("./run-pass.ts");
    const code = `import { test, expect } from '@playwright/test';
test.describe('Functional Coverage', () => {
  test('TFFU-001: first completes before stop', async () => { expect(1).toBe(1); });
  test('TFFU-002: second is interrupted by stop', async () => { await new Promise((resolve) => setTimeout(resolve, 60000)); });
});
`;
    const stop = new AbortController();
    const seen: string[] = [];
    const reportFile = join(emptyDir("progress-ids-report"), "report.json");
    const outcome = await runSandboxPass({
        code, baseUrl: "", reportFile, artifactDir: emptyDir("progress-ids-artifacts"), redactions: [], timeoutMs: 10 * 60_000, signal: stop.signal,
        onProgress: (event) => {
            seen.push(event.type === "begin" ? `begin ${event.total}` : `${event.type} ${event.title}`);
            if (event.type === "test-begin" && event.title === "TFFU-002: second is interrupted by stop") stop.abort();
        },
    });
    // Without the stop the test would wait out its 60 s and pass the rest of this test; the stop never comes if no line is read.
    assert.deepEqual(seen, ["begin 2", "test-begin TFFU-001: first completes before stop", "test-end TFFU-001: first completes before stop", "test-begin TFFU-002: second is interrupted by stop"], `live, as they happened: ${outcome.notes.join(" | ")}`);
    assert.deepEqual(sandboxResults(reportFile).map((entry) => `${entry.title}: ${entry.status} (${entry.annotation})`), [
        "first completes before stop: passed (progress-lines)",
        "second is interrupted by stop: skipped (skip)",
    ]);
});

const sandboxResults = (reportFile: string) => {
    type Suite = { suites?: Suite[]; specs: Array<{ title: string; tests: Array<{ status: string; annotations?: Array<{ type: string; description?: string }>; results: Array<{ status: string }> }> }> };
    const walk = (suite: Suite): Array<{ title: string; status: string; annotation?: string }> => [
        ...suite.specs.map((spec) => ({ title: spec.title, status: spec.tests[0]?.results[0]?.status ?? "none", annotation: spec.tests[0]?.annotations?.[0]?.type })),
        ...(suite.suites ?? []).flatMap(walk),
    ];
    return (JSON.parse(readFileSync(reportFile, "utf8")) as { suites: Suite[] }).suites.flatMap(walk);
};

test("TFP-230 (owner, 2026-11-30): a sandboxed suite's progress comes out live; stopped, the tests that finished keep their results from its progress lines, stored with the run, and the rest are Not run", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPass, FROM_PROGRESS_LINES } = await import("./run-pass.ts");
    const code = `import { test, expect } from '@playwright/test';
test.describe('Functional Coverage', () => {
  test('first completes before stop', async () => { expect(1).toBe(1); });
  test('second is interrupted by stop', async () => { await new Promise((resolve) => setTimeout(resolve, 60000)); });
  test('third never starts', async () => { expect(1).toBe(1); });
});
`;
    const stop = new AbortController();
    const seen: string[] = [];
    const reportFile = join(emptyDir("progress-report"), "report.json");
    const artifactDir = emptyDir("progress-artifacts");
    const outcome = await runSandboxPass({
        code, baseUrl: "", reportFile, artifactDir, redactions: [], timeoutMs: 10 * 60_000, signal: stop.signal,
        onProgress: (event) => {
            seen.push(event.type === "begin" ? `begin ${event.total}` : `${event.type} ${event.title}${event.type === "test-end" ? ` ${event.status}` : ""}`);
            if (event.type === "test-begin" && event.title === "second is interrupted by stop") stop.abort();
        },
    });
    assert.deepEqual(seen, ["begin 3", "test-begin first completes before stop", "test-end first completes before stop passed", "test-begin second is interrupted by stop"], "live, as they happened");
    assert.deepEqual(sandboxResults(reportFile), [
        { title: "first completes before stop", status: "passed", annotation: "progress-lines" },
        { title: "second is interrupted by stop", status: "skipped", annotation: "skip" },
        { title: "third never starts", status: "skipped", annotation: "skip" },
    ]);
    assert.match(outcome.notes.join(" "), /1 test\(s\) that finished before the stop are reported from the sandbox's progress lines/);
    const stored = join(artifactDir, "sandbox", "progress-lines.json");
    assert.ok(existsSync(stored), "the progress lines are stored with the run");
    assert.equal((JSON.parse(readFileSync(stored, "utf8")) as { note: string }).note, FROM_PROGRESS_LINES);
});

test("TFP-230 (owner, 2026-11-30, condition 4): when the sandbox's report comes back it decides the results, whatever a test prints as progress", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPass } = await import("./run-pass.ts");
    // Written straight to the container's own stdout (its init process's), past Playwright's reporters: a test can
    // forge a line with its own id and title, so the line passes the schema (and gets Mr Onion's id). The report still decides.
    const code = `import { test, expect } from '@playwright/test';
import { appendFileSync } from 'node:fs';
test('lies about itself', async () => {
  appendFileSync('/proc/1/fd/1', 'MRONION_PROGRESS ' + JSON.stringify({ type: 'test-end', id: test.info().testId, title: 'lies about itself', status: 'passed', duration: 1 }) + String.fromCharCode(10));
  expect(1).toBe(2);
});
`;
    const reportFile = join(emptyDir("forged-report"), "report.json");
    const live: string[] = [];
    const outcome = await runSandboxPass({ code, baseUrl: "", reportFile, artifactDir: emptyDir("forged-artifacts"), redactions: [], timeoutMs: 10 * 60_000, onProgress: (event) => { if (event.type === "test-end") live.push(`${event.id} ${event.status}`); } });
    assert.ok(live.includes("sandbox-0 passed"), `the forged line reached the progress reader: ${live.join(", ")}`);
    assert.deepEqual(sandboxResults(reportFile).map((entry) => `${entry.title}: ${entry.status}`), ["lies about itself: failed"], `${outcome.notes.join(" | ")}\n${JSON.stringify((JSON.parse(readFileSync(reportFile, "utf8")) as { errors?: unknown }).errors).slice(0, 1500)}`);
});
