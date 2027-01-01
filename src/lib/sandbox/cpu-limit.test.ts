/**
 * Phase 45, TFP-317 Step 3 (TFP-314's CPU fix and its design check): the sandbox container's CPU limit comes from
 * Docker's own count, `min(4, max(2, NCPU - 2), NCPU)`. It is never 0 (Docker reads 0 as no limit), never above
 * Docker's count (Docker refuses it), and today's 2 when Docker reports no count. A value Docker refuses never reads
 * as "start Docker Desktop".
 *
 * ISTQB techniques:
 * - boundary values of Docker's count: 1, 2, 4 and 12, and no count (empty, Docker's "<no value>", 0, not a number);
 * - error guessing: Docker's own refusal text, as Docker 29.4 prints it for a limit above its count.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/cpu-limit.test.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { dockerCpuCount, forgetDockerCpuCount, readinessFromInfo, SANDBOX_CPUS_UNKNOWN, sandboxCpus } from "./cpu-limit.ts";
import { containerWouldNotRun, SANDBOX_CPU_REFUSED, SANDBOX_LIMITS, SANDBOX_UNAVAILABLE, sandboxReadiness, sandboxRunArgs } from "./sandbox.ts";
import { dockerSkipReason } from "../../test-support/docker.ts";

const needsDocker = dockerSkipReason();
const CHOSEN = 4;
// Docker 29.4.0's whole stderr for `docker run --cpus 99` on this machine (2026-12-08).
const REFUSAL_STDERR = "docker: Error response from daemon: range of CPUs is from 0.01 to 12.00, as there are only 12 CPUs available\n\nRun 'docker run --help' for more information\n";

test("TFP-317: the limit is 4, as chosen", () => {
    assert.equal(SANDBOX_LIMITS.cpus, CHOSEN);
});

test("TFP-317: Docker reporting 1, 2, 4 and 12 CPUs gives 1, 2, 2 and 4: never above its count, the app keeps two where it can", () => {
    assert.equal(sandboxCpus("1", CHOSEN), 1, "never above Docker's count, which it would refuse");
    assert.equal(sandboxCpus("2", CHOSEN), 2, "never below today's 2 where Docker has 2");
    assert.equal(sandboxCpus("4", CHOSEN), 2, "two left for the app and the model");
    assert.equal(sandboxCpus("12", CHOSEN), 4, "the chosen 4 on this machine");
    assert.equal(sandboxCpus("12\n", CHOSEN), 4, "Docker's line ending is no count of its own");
});

test("TFP-317: no count from Docker gives today's 2, never 0 (which Docker reads as no limit)", () => {
    assert.equal(SANDBOX_CPUS_UNKNOWN, 2);
    for (const none of ["", "<no value>", "0", "-3", "1.5", "twelve", "12 CPUs"]) {
        assert.equal(sandboxCpus(none, CHOSEN), 2, JSON.stringify(none));
    }
});

test("TFP-317: the container gets exactly the limit it's given", () => {
    for (const limit of [1, 2, 4]) {
        const args = sandboxRunArgs("n", "img", "/specs", "/out", undefined, {}, 20_000, "none", undefined, limit);
        assert.equal(args[args.indexOf("--cpus") + 1], String(limit));
    }
});

test("TFP-317: Docker refusing the limit doesn't read as \"start Docker Desktop\"", () => {
    // Docker 29.4.0's whole stderr for `docker run --cpus 99` on this machine (2026-12-08): its refusal is the first of
    // three lines.
    const result = containerWouldNotRun(125, REFUSAL_STDERR);
    assert.equal(result.status, "unavailable");
    assert.ok(result.status === "unavailable");
    assert.equal(result.reason, SANDBOX_CPU_REFUSED);
    assert.notEqual(result.reason, SANDBOX_UNAVAILABLE);
    assert.doesNotMatch(result.reason, /start Docker Desktop/);
    assert.match(result.detail, /range of CPUs/, "Docker's own words are kept");
    // Any other container that wouldn't run has Docker's own reason (TFP-334).
    const other = containerWouldNotRun(125, "docker: invalid reference format\n");
    assert.equal(other.status === "unavailable" && other.reason, "sandbox unavailable: the container wouldn't run (docker: invalid reference format)");
});

test("TFP-317 code review: a test body's own output can't pose as Docker's refusal", () => {
    forgetDockerCpuCount();
    // An attached `docker run` carries the container's stderr too: a body that prints Docker's words and crashes the
    // runner (exit 139, no report) reaches the same check. Only Docker's own refusal (exit 125, its prefix) counts.
    const posed = containerWouldNotRun(139, REFUSAL_STDERR);
    assert.ok(posed.status === "unavailable");
    assert.equal(posed.reason, "sandbox unavailable: the container wouldn't run (exit 139)", "a crash with Docker's words is not a refusal, and its words aren't beside the tests");
    const unprefixed = containerWouldNotRun(125, "range of CPUs is from 0.01 to 12.00\n");
    assert.ok(unprefixed.status === "unavailable");
    assert.notEqual(unprefixed.reason, SANDBOX_CPU_REFUSED, "without Docker's prefix, it isn't Docker's refusal");
    // The proxy's start is checked the same way, and says it was the proxy.
    const proxy = containerWouldNotRun(125, REFUSAL_STDERR, "the sandbox's proxy wouldn't start");
    assert.ok(proxy.status === "unavailable");
    assert.equal(proxy.reason, SANDBOX_CPU_REFUSED);
    assert.match(proxy.detail, /^the sandbox's proxy wouldn't start \(docker: Error response from daemon: range of CPUs/);
    forgetDockerCpuCount();
    // TFP-334's code review: Docker gives 126 and 127 for what it can't start, with the same kind of line.
    const missing = containerWouldNotRun(127, "docker: Error response from daemon: failed to create task: no such file or directory\n\nRun 'docker run --help' for more information\n");
    assert.equal(missing.status === "unavailable" && missing.reason, "sandbox unavailable: the container wouldn't run (docker: Error response from daemon: failed to create task: no such file or directory)");
});

test("TFP-317 review: Docker's count is read once across two checks, and read again after a refusal", async () => {
    forgetDockerCpuCount();
    let reads = 0;
    const read = async () => {
        reads += 1;
        return "12\n";
    };
    assert.equal(await dockerCpuCount(read), "12\n");
    assert.equal(await dockerCpuCount(read), "12\n");
    assert.equal(reads, 1, "two checks, one read");
    containerWouldNotRun(125, "docker: invalid reference format\n");
    await dockerCpuCount(read);
    assert.equal(reads, 1, "another failure isn't a refusal: the count stands");
    containerWouldNotRun(139, REFUSAL_STDERR);
    await dockerCpuCount(read);
    assert.equal(reads, 1, "a body posing as Docker doesn't clear the count");
    containerWouldNotRun(125, REFUSAL_STDERR);
    await dockerCpuCount(read);
    assert.equal(reads, 2, "after a refusal, the count is read again");
    // A read that failed isn't kept: the next check tries again.
    forgetDockerCpuCount();
    let failed = 0;
    assert.equal(await dockerCpuCount(async () => (failed += 1, null)), "");
    await dockerCpuCount(async () => (failed += 1, null));
    assert.equal(failed, 2);
    // TFP-317's code review: nor is a read that gave no count (Docker still starting): the next check reads again.
    forgetDockerCpuCount();
    let empty = 0;
    for (const none of ["0\n", "", "<no value>"]) assert.equal(await dockerCpuCount(async () => (empty += 1, none)), none);
    assert.equal(empty, 3, "no count is kept");
    forgetDockerCpuCount();
});

test("TFP-317: the readiness check gives the limit from Docker's own count", { skip: needsDocker }, async () => {
    forgetDockerCpuCount();
    const info = spawnSync("docker", ["info", "--format", "{{.NCPU}}"], { encoding: "utf8", timeout: 20_000, windowsHide: true });
    const ncpu = Number(info.stdout.trim());
    assert.ok(Number.isInteger(ncpu) && ncpu > 0, `Docker reports a count: ${info.stdout}`);
    const ready = await sandboxReadiness();
    assert.deepEqual(ready, { cpus: Math.min(CHOSEN, Math.max(2, ncpu - 2), ncpu) });
});

test("TFP-317: with Docker not answering, the readiness check is Decision 5's, with no limit, even with the count read before", { skip: needsDocker }, async () => {
    assert.ok("cpus" in (await sandboxReadiness()), "the count is read while Docker answers");
    const ready = await sandboxReadiness("docker", { ...process.env, DOCKER_HOST: "tcp://127.0.0.1:9", DOCKER_CONTEXT: "" });
    assert.ok("problem" in ready, JSON.stringify(ready));
    assert.match(ready.problem, /Docker isn't answering/);
});

/**
 * TFP-319 (finding 24): an engine without the cgroup controllers (rootless on cgroup v1, no swap accounting) prints
 * "Limitation discarded" and starts the container anyway, with no memory or process limit. A stand-in engine: the real
 * Docker client, talking to a server here that answers Docker's API as such an engine does (its `docker info` flags).
 */
async function standInEngine(info: Record<string, unknown>) {
    const { createServer } = await import("node:http");
    const server = createServer((req, res) => {
        const path = (req.url ?? "").replace(/^\/v[\d.]+/, "").split("?")[0];
        res.setHeader("Api-Version", "1.47");
        res.setHeader("Content-Type", "application/json");
        if (path === "/_ping") return res.end("OK");
        if (path === "/version") return res.end(JSON.stringify({ Version: "29.4.0", ApiVersion: "1.47", MinAPIVersion: "1.24", Os: "linux", Arch: "amd64" }));
        if (path === "/info" && info.failInfo) return (res.statusCode = 500, res.end(JSON.stringify({ message: "info unavailable" })));
        if (path === "/info") return res.end(JSON.stringify({ NCPU: 12, MemoryLimit: true, SwapLimit: true, PidsLimit: true, ...info }));
        if (/^\/images\/.+\/json$/.test(path)) return res.end(JSON.stringify({ Id: "sha256:0" }));
        res.statusCode = 404;
        res.end(JSON.stringify({ message: `not here: ${path}` }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as import("node:net").AddressInfo).port;
    return { env: { ...process.env, DOCKER_HOST: `tcp://127.0.0.1:${port}`, DOCKER_CONTEXT: "" }, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

test("TFP-319 (finding 24): an engine that can't enforce the memory, swap or process limit makes the sandbox unavailable, saying which; one that can is ready", { skip: needsDocker }, async () => {
    for (const [flags, named] of [[{ MemoryLimit: false }, /memory/], [{ SwapLimit: false }, /swap/], [{ PidsLimit: false }, /process/]] as const) {
        forgetDockerCpuCount();
        const engine = await standInEngine(flags);
        try {
            const ready = await sandboxReadiness("docker", engine.env);
            assert.ok("problem" in ready, `${JSON.stringify(flags)}: ${JSON.stringify(ready)}`);
            assert.match(ready.problem, named);
            assert.match(ready.problem, /can't enforce/);
            // Ponytail on part 4: Docker is answering, so each test's reason says what's wrong, not "start Docker Desktop".
            forgetDockerCpuCount();
            const { mkdtempSync, rmSync } = await import("node:fs");
            const { tmpdir } = await import("node:os");
            const { join } = await import("node:path");
            const { runInSandbox } = await import("./sandbox.ts");
            const outputDir = mkdtempSync(join(tmpdir(), "mr-onion-limits-"));
            const result = await runInSandbox({ specs: [{ name: "a.spec.ts", content: "" }], outputDir, docker: "docker", dockerEnv: engine.env });
            rmSync(outputDir, { recursive: true, force: true });
            assert.equal(result.status, "unavailable");
            assert.match(result.status === "unavailable" ? `${result.reason} | ${result.detail}` : "", /^sandbox refused: this Docker engine can't enforce the sandbox's limits \| .*can't enforce/);
        } finally {
            await engine.close();
        }
    }
    forgetDockerCpuCount();
    const able = await standInEngine({});
    try {
        assert.deepEqual(await sandboxReadiness("docker", able.env), { cpus: 4 });
    } finally {
        await able.close();
        forgetDockerCpuCount();
    }
});

test("TFP-319 (finding 24, code review): limits that can't be read are refused, never taken as enforced", () => {
    // `docker info` failing (no read: ""), or a CLI or engine without the fields (the Podman shim's template error):
    // finding 24's engine could be behind either, so neither counts as ready.
    for (const info of ["", "12", "12\n", "12 true true", "0 false false false\n"]) {
        const ready = readinessFromInfo(info, 4);
        assert.ok("problem" in ready, `${JSON.stringify(info)}: ${JSON.stringify(ready)}`);
        assert.match(ready.problem, /couldn't read whether/);
    }
    assert.deepEqual(readinessFromInfo("12 true true true\n", 4), { cpus: 4 });
});

test("TFP-319 (finding 24, code review): a refusal for the limits isn't kept: the next check reads the engine again", async () => {
    forgetDockerCpuCount();
    let reads = 0;
    const refused = async () => (reads += 1, "12 false true true\n");
    await dockerCpuCount(refused);
    await dockerCpuCount(refused);
    assert.equal(reads, 2, "an engine fixed between runs is seen at once");
    forgetDockerCpuCount();
    let fine = 0;
    const able = async () => (fine += 1, "12 true true true\n");
    await dockerCpuCount(able);
    await dockerCpuCount(able);
    assert.equal(fine, 1, "an engine that enforces them is read once, as its count is");
    forgetDockerCpuCount();
});

test("TFP-319 (finding 24, the planning session): limits docker info can't report are refused under their own reason, not \"start Docker Desktop\"", { skip: needsDocker }, async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { runInSandbox } = await import("./sandbox.ts");
    forgetDockerCpuCount();
    // `docker version` answers; `docker info` fails, so whether the engine enforces the limits can't be read.
    const engine = await standInEngine({ failInfo: true });
    const outputDir = mkdtempSync(join(tmpdir(), "mr-onion-limits-"));
    try {
        const result = await runInSandbox({ specs: [{ name: "a.spec.ts", content: "" }], outputDir, docker: "docker", dockerEnv: engine.env });
        assert.equal(result.status, "unavailable");
        assert.match(result.status === "unavailable" ? `${result.reason} | ${result.detail}` : "", /^sandbox refused: this Docker engine can't enforce the sandbox's limits \| Mr Onion couldn't read whether/);
    } finally {
        await engine.close();
        rmSync(outputDir, { recursive: true, force: true });
        forgetDockerCpuCount();
    }
});
