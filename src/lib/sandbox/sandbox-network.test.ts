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
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { chromium } from "@playwright/test";
import { dockerSkipReason } from "../../test-support/docker.ts";
import { mrOnionOwnPorts, sandboxAllowList } from "./network.ts";
import { runInSandbox, SANDBOX_LABEL, SANDBOX_PROXY, sandboxConfig, sandboxNetworkArgs, sandboxProxyArgs } from "./sandbox.ts";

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
    const result = await runInSandbox({ specs: [{ name: "network.spec.ts", content: spec }], outputDir, network });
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
