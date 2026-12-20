/**
 * TFP-322 follow-up (Gate B review finding 26, D77): a stop that lands after the set-up but before `docker run` has
 * made the container. The stop's `docker rm --force` then finds no container, and "no such container" was taken as
 * removed, once and for good: the container was made a moment later and ran to its own limit (seen in TFP-319 part 4
 * and in TFP-322's unit run, sandbox-route.test.ts:326).
 *
 * The gap is forced, not waited for: the Docker CLI talks to the engine through a relay in this test, which stops the
 * run the moment `docker run` asks the engine to create its container, and holds that request for a few seconds
 * before passing it on. Every other request (the stop's own `docker rm`) goes straight through.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/stop-race.test.ts
 */
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createConnection, createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { dockerSkipReason } from "../../test-support/docker.ts";
import { runInSandbox } from "./sandbox.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-stop-race-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const needsDocker = dockerSkipReason();

/** Where this machine's engine listens, as net.connect takes it (a named pipe, a Unix socket or host and port). */
function engineAddress(): { path: string } | { host: string; port: number } {
    const host = spawnSync("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], { encoding: "utf8" }).stdout.trim();
    if (host.startsWith("npipe://")) return { path: host.slice("npipe://".length).replace(/\//g, "\\") };
    if (host.startsWith("unix://")) return { path: host.slice("unix://".length) };
    const url = new URL(host.replace(/^tcp:/, "http:"));
    return { host: url.hostname, port: Number(url.port) };
}

/** A byte relay to the engine that calls `onCreate` at a container's create request and holds it for `holdMs`. */
async function delayingRelay(onCreate: () => void, holdMs: number) {
    const engine = engineAddress();
    const sockets = new Set<Socket>();
    const server = createServer((client) => {
        const upstream = createConnection(engine as never);
        sockets.add(client).add(upstream);
        let queue = Promise.resolve();
        client.on("data", (chunk) => {
            client.pause();
            const creates = /^POST \/v[\d.]+\/containers\/create/m.test(chunk.toString("latin1"));
            queue = queue.then(async () => {
                if (creates) {
                    onCreate();
                    await new Promise((resolve) => setTimeout(resolve, holdMs));
                }
                upstream.write(chunk);
                client.resume();
            });
        });
        upstream.pipe(client);
        const close = () => { client.destroy(); upstream.destroy(); };
        client.on("error", close).on("close", close);
        upstream.on("error", close).on("close", close);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return {
        host: `tcp://127.0.0.1:${(server.address() as AddressInfo).port}`,
        close: () => { for (const socket of sockets) socket.destroy(); server.close(); },
    };
}

test("TFP-322 follow-up (D77 finding 26): a stop that lands before `docker run` has made the container still stops it", { skip: needsDocker, timeout: 5 * 60_000 }, async () => {
    const stop = new AbortController();
    let stoppedAt = 0;
    const relay = await delayingRelay(() => {
        if (stoppedAt) return;
        stoppedAt = Date.now();
        stop.abort();
    }, 3000);
    try {
        const spec = "import { test } from '@playwright/test';\ntest('waits', async () => { await new Promise((resolve) => setTimeout(resolve, 40_000)); });\n";
        const result = await runInSandbox({
            specs: [{ name: "waits.spec.ts", content: spec }],
            outputDir: mkdtempSync(join(scratch, "out-")),
            signal: stop.signal,
            timeoutMs: 120_000,
            dockerEnv: { ...process.env, DOCKER_HOST: relay.host, DOCKER_CONTEXT: "" },
        });
        const took = Math.round((Date.now() - stoppedAt) / 1000);
        assert.ok(stoppedAt, "the stop landed at the container's create request");
        const report = result.status === "ran" ? result.report : null;
        assert.equal(report, null, `the container ran on after the stop and its test reported (${took} s after the stop)`);
        // Made after the hold, then removed by the stop: Docker's kill exit, not a container that failed on its own.
        assert.equal(result.status === "ran" ? result.exitCode : result.status, 137, JSON.stringify(result).slice(0, 400));
        assert.ok(took < 20, `the run ended soon after the stop (${took} s), not at the test's 40 s`);
    } finally {
        relay.close();
    }
});
