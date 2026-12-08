// TFP-316 round 2: the connection logging's cost on the proxy alone, without Docker's route (owner ruling, 2026-12-08).
// The sandbox's proxy (sandbox/proxy.mjs, its own code) runs in this process against a local test server, with its
// connection log on (a file, as in the container) or off (no file: nothing recorded). Each side sends 300 requests in
// bursts of 50 and stops its log, timed from the first request to the stop; 10 repetitions per side, alternating which
// side goes first. The rule (rules.mts, fixed before measuring): the logging stays if it adds no more than 0.2 s per
// 300 requests. The proxy here runs on the host's CPU, not the container's 0.5 CPU, and its lookup and address check
// are the tests' stand-ins (one allowed name looked up to 127.0.0.1), so no request leaves the machine.
//
// node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types \
//   benchmarks/sandbox-measure/proxy-cost.mts --out <folder>

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { startProxy } from "../../sandbox/proxy.mjs";
import { CONNECTION_LOG } from "../../src/lib/sandbox/connections.ts";
import { proxyCostAnswer } from "./rules.mts";

const REQUESTS = 300;
const BURST = 50;
const REPETITIONS = 10;
const NAME = "proxy-cost.example";

const { values } = parseArgs({ options: { out: { type: "string" } } });
if (!values.out) throw new Error("--out <folder> is required");
mkdirSync(values.out, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), "mr-onion-proxy-cost-"));

const listen = (server: Server) => new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
const close = (server: Server) => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });

const site = createServer((req, res) => {
    req.resume();
    req.on("end", () => res.end("answered"));
});
const sitePort = await listen(site);

function get(proxyPort: number): Promise<number> {
    return new Promise((resolve) => {
        const req = request({ host: "127.0.0.1", port: proxyPort, path: `http://${NAME}:${sitePort}/`, headers: { host: `${NAME}:${sitePort}` }, agent: false }, (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode ?? 0));
        });
        req.on("error", () => resolve(0));
        req.end();
    });
}

/** One side: a fresh proxy, 300 requests in bursts of 50, then its log stopped. Resolves the time and the statuses. */
async function side(logging: boolean, index: number) {
    const folder = join(scratch, `${index}-${logging ? "on" : "off"}`);
    mkdirSync(folder, { recursive: true });
    const config: Record<string, unknown> = { allow: [{ host: NAME, port: sitePort }], log: join(folder, "refused.jsonl") };
    if (logging) config.connectionLog = join(folder, CONNECTION_LOG);
    // The tests' hooks (network.test.ts): untyped at this edge.
    const hooks: Record<string, unknown> = { port: 0, hostname: "127.0.0.1", lookup: async () => [{ address: "127.0.0.1" }], refusalOf: () => null };
    const proxy = await startProxy(config, hooks);
    const proxyPort = (proxy.address() as AddressInfo).port;
    const statuses: Record<string, number> = {};
    const started = performance.now();
    for (let sent = 0; sent < REQUESTS; sent += BURST) {
        for (const status of await Promise.all(Array.from({ length: Math.min(BURST, REQUESTS - sent) }, () => get(proxyPort)))) statuses[status] = (statuses[status] ?? 0) + 1;
    }
    await proxy.stopConnectionLog("SIGTERM");
    const ms = performance.now() - started;
    await close(proxy);
    return { ms, statuses };
}

const repetitions: Array<{ index: number; first: "on" | "off"; onMs: number; offMs: number; on: Record<string, number>; off: Record<string, number> }> = [];
try {
    // One unmeasured warm-up per side, so neither side pays the first run's compile and connect costs.
    await side(true, 0);
    await side(false, 0);
    for (let index = 1; index <= REPETITIONS; index++) {
        const first = index % 2 ? "on" : "off";
        const results = first === "on" ? [await side(true, index), await side(false, index)] : [await side(false, index), await side(true, index)].reverse();
        const [on, off] = results;
        repetitions.push({ index, first, onMs: Math.round(on.ms), offMs: Math.round(off.ms), on: on.statuses, off: off.statuses });
        console.log(`repetition ${index} (${first} first): on ${Math.round(on.ms)} ms ${JSON.stringify(on.statuses)}, off ${Math.round(off.ms)} ms ${JSON.stringify(off.statuses)}`);
    }
    const allAnswered = repetitions.every((r) => r.on["200"] === REQUESTS && r.off["200"] === REQUESTS);
    const answer = { ...proxyCostAnswer(repetitions.map((r) => r.onMs), repetitions.map((r) => r.offMs)), requests: REQUESTS, burst: BURST, allAnswered };
    writeFileSync(join(values.out, "results.json"), JSON.stringify({ node: process.version, cpu: "host (in-process, not the container's 0.5 CPU)", repetitions }, null, 2));
    writeFileSync(join(values.out, "answer.json"), JSON.stringify(answer, null, 2));
    console.log(JSON.stringify(answer));
    if (!allAnswered) process.exitCode = 1;
} finally {
    await close(site);
    rmSync(scratch, { recursive: true, force: true });
}
