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
 * Gate A's second attempt (Phase 49, 2026-12-22) found the second moment: a stop whose removal lands between Docker's
 * create and start. The container is removed before it starts, so `docker run` exits 125 ("Error response from daemon:
 * No such container: <id>"), not 137, and the sandbox answers "wouldn't run". Either is a run stopped as it should
 * be; what matters is that the container is gone, nothing reported, and the run ends soon after the stop. Both moments
 * are forced here, and a run stopped at the second still reads as stopped, never as "start Docker Desktop".
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/stop-race.test.ts
 */
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createConnection, createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { dockerSkipReason } from "../../test-support/docker.ts";
import { runSandboxPass } from "./run-pass.ts";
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

const CREATE = /^POST \/v[\d.]+\/containers\/create/m;
const START = /^POST \/v[\d.]+\/containers\/[^/\s]+\/start/m;

/** A byte relay to the engine that calls `onHeld` at the first request matching `held`, and holds it for `holdMs`. */
async function delayingRelay(held: RegExp, onHeld: () => void, holdMs: number) {
    const engine = engineAddress();
    const sockets = new Set<Socket>();
    const names: string[] = [];
    const server = createServer((client) => {
        const upstream = createConnection(engine as never);
        sockets.add(client).add(upstream);
        let queue = Promise.resolve();
        client.on("data", (chunk) => {
            client.pause();
            const text = chunk.toString("latin1");
            const named = CREATE.test(text) && /^POST [^ ]*[?&]name=([\w.-]+)/m.exec(text);
            if (named) names.push(named[1]);
            const hit = held.test(text);
            queue = queue.then(async () => {
                if (hit) {
                    onHeld();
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
        /** The containers `docker run` asked to create, by name. */
        names,
        close: () => { for (const socket of sockets) socket.destroy(); server.close(); },
    };
}

const WAITS = "import { test } from '@playwright/test';\ntest('waits', async () => { await new Promise((resolve) => setTimeout(resolve, 40_000)); });\n";

/** Whether a container by this exact name is still there, running or not. */
const stillThere = (name: string) => spawnSync("docker", ["ps", "-a", "--filter", `name=^/${name}$`, "--format", "{{.Names}}"], { encoding: "utf8" }).stdout.trim() !== "";

/**
 * Runs a sandbox whose stop lands at the first Docker request matching `moment`, held 3 s, and checks it stopped as
 * it should: killed once made (137), or removed before it could start (Docker's 125: "wouldn't run"); in each case
 * no report, the container gone, and the run ended soon after the stop, not at the test's 40 s.
 */
async function stoppedAt(moment: RegExp) {
    const stop = new AbortController();
    let stoppedAt = 0;
    const relay = await delayingRelay(moment, () => {
        if (stoppedAt) return;
        stoppedAt = Date.now();
        stop.abort();
    }, 3000);
    try {
        const result = await runInSandbox({
            specs: [{ name: "waits.spec.ts", content: WAITS }],
            outputDir: mkdtempSync(join(scratch, "out-")),
            signal: stop.signal,
            timeoutMs: 120_000,
            dockerEnv: { ...process.env, DOCKER_HOST: relay.host, DOCKER_CONTEXT: "" },
        });
        const took = Math.round((Date.now() - stoppedAt) / 1000);
        assert.ok(stoppedAt, "the stop landed at the request held");
        const shown = JSON.stringify(result).slice(0, 400);
        const killed = result.status === "ran" && result.exitCode === 137;
        const neverStarted = result.status === "unavailable" && /the container wouldn't run/.test(result.detail);
        assert.ok(killed || neverStarted, `stopped: killed (137) or removed before it started (wouldn't run): ${shown}`);
        assert.equal(result.status === "ran" ? result.report : null, null, `the container ran on after the stop and its test reported (${took} s after the stop)`);
        assert.equal(relay.names.length, 1, `one container asked for: ${relay.names.join(", ")}`);
        assert.equal(stillThere(relay.names[0]), false, `${relay.names[0]} is gone`);
        assert.ok(took < 20, `the run ended soon after the stop (${took} s), not at the test's 40 s`);
        return result;
    } finally {
        relay.close();
    }
}

test("TFP-322 follow-up (D77 finding 26): a stop that lands before `docker run` has made the container still stops it", { skip: needsDocker, timeout: 5 * 60_000 }, async () => {
    await stoppedAt(CREATE);
});

test("Gate A, second attempt (2026-12-22): a stop that lands between Docker's create and start still stops it", { skip: needsDocker, timeout: 5 * 60_000 }, async () => {
    await stoppedAt(START);
});

test("Gate A, second attempt: a sandbox pass stopped between Docker's create and start reads as stopped, never \"start Docker Desktop\"", { skip: needsDocker, timeout: 5 * 60_000 }, async () => {
    const stop = new AbortController();
    const relay = await delayingRelay(START, () => stop.abort(), 3000);
    const dir = mkdtempSync(join(scratch, "pass-"));
    const reportFile = join(dir, "report.json");
    try {
        const outcome = await runSandboxPass({
            code: WAITS, baseUrl: "", reportFile, artifactDir: join(dir, "artifacts"), redactions: [], timeoutMs: 120_000, signal: stop.signal,
            dockerEnv: { ...process.env, DOCKER_HOST: relay.host, DOCKER_CONTEXT: "" },
        });
        assert.ok(stop.signal.aborted, "the stop landed at the container's start request");
        const said = `${outcome.notes.join(" ")} ${readFileSync(reportFile, "utf8")}`;
        assert.match(said, /stopped: the run was stopped before the sandbox's tests began/);
        assert.doesNotMatch(said, /start Docker Desktop/);
    } finally {
        relay.close();
    }
});
