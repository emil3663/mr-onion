/**
 * TFP-334 (D92): when Docker answers but won't start the sandbox, the tester reads Docker's own reason, in the run's
 * output and beside each Not run test. What was kept were the last two lines of its message, a blank one and "Run
 * 'docker run --help' for more information", after "start Docker Desktop", with Docker running.
 *
 * ISTQB techniques:
 * - decision table: Docker answering or not, by what was refused (the sandbox's container, its proxy);
 * - equivalence partitioning of what Docker says: its `docker:` line, another command's error, a crash of the
 *   container's own; and of how a home path is written (Windows, with / or \ or \\, as the engine mounts it, POSIX).
 *
 * The refusals are Docker's own: a sign-in state it can't mount (Windows won't have a colon in a name, and Linux has no
 * such file), whose path is in the home folder on a developer's machine, and a proxy a relay in this test asks for on a network that isn't there.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/docker-refusal.test.ts
 */
import assert from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { type AddressInfo, createConnection, createServer, type Socket } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { dockerSkipReason, engineAddress } from "../../test-support/docker.ts";
import { dockerSaid, withoutPaths } from "./docker-words.ts";
import { runSandboxPass } from "./run-pass.ts";

const needsDocker = dockerSkipReason();
const scratch = mkdtempSync(join(tmpdir(), "mr-onion-docker-refusal-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const CODE = "import { test } from '@playwright/test';\ntest('one', async () => {});\ntest('two', async () => {});\n";

/** A pass over the code: what the run's output says, and the reason beside each test in its report. */
async function pass({ code = CODE, ...options }: Partial<Parameters<typeof runSandboxPass>[0]>) {
    const dir = mkdtempSync(join(scratch, "pass-"));
    const reportFile = join(dir, "report.json");
    const outcome = await runSandboxPass({ code, baseUrl: "", reportFile, artifactDir: join(dir, "artifacts"), redactions: [], timeoutMs: 60_000, ...options });
    const reasons = [...readFileSync(reportFile, "utf8").matchAll(/"type":"skip","description":"((?:\\.|[^"\\])*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string);
    return { said: outcome.notes.join("\n"), reasons };
}

test("a container Docker refuses to start: its reason is in the output and beside each test, with no home path and no secret", { skip: needsDocker, timeout: 3 * 60_000 }, async () => {
    const { said, reasons } = await pass({ storageState: join(scratch, "hunter2:missing"), redactions: ["hunter2"] });
    assert.equal(reasons.length, 2, said);
    for (const text of [said, ...reasons]) {
        assert.match(text, /sandbox unavailable: the container wouldn't run \(docker: Error response from daemon: .+\)/, text);
        assert.doesNotMatch(text, /start Docker Desktop|docker run --help/, text);
        assert.ok(!text.toLowerCase().includes(basename(homedir()).toLowerCase()), `a home path: ${text}`);
        assert.ok(!text.includes("hunter2"), `a secret: ${text}`);
    }
});

/** The engine, through a byte relay that asks for the proxy's container (the one on "bridge") on a network that isn't there. */
async function refusingTheProxy() {
    const sockets: Socket[] = [];
    const server = createServer((client) => {
        const engine = createConnection(engineAddress() as never);
        sockets.push(client, engine);
        client.on("data", (chunk) => engine.write(Buffer.from(chunk.toString("latin1").replace('"NetworkMode":"bridge"', '"NetworkMode":"nobody"'), "latin1")));
        engine.pipe(client);
        const close = () => { client.destroy(); engine.destroy(); };
        for (const socket of [client, engine]) socket.on("error", close).on("close", close);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return { env: { ...process.env, DOCKER_HOST: `tcp://127.0.0.1:${(server.address() as AddressInfo).port}`, DOCKER_CONTEXT: "" }, close: () => { for (const socket of sockets) socket.destroy(); server.close(); } };
}

test("a proxy Docker refuses to start: the same, and it says it was the proxy", { skip: needsDocker, timeout: 3 * 60_000 }, async () => {
    const relay = await refusingTheProxy();
    try {
        const { said, reasons } = await pass({ baseUrl: "https://example.com", dockerEnv: relay.env });
        assert.equal(reasons.length, 2, said);
        for (const text of [said, ...reasons]) {
            assert.match(text, /sandbox unavailable: the sandbox's proxy wouldn't start \(docker: Error response from daemon: .*network nobody not found\)/, text);
            assert.doesNotMatch(text, /start Docker Desktop|docker run --help/, text);
        }
    } finally {
        relay.close();
    }
});

test("a test can't put words in Docker's mouth: what it prints before ending the runner isn't shown as Docker's reason", { skip: needsDocker, timeout: 2 * 60_000 }, async () => {
    // As the code review wrote it: Docker's prefix on stderr, and Docker's exit code. The runner is PID 1's child, so the
    // body ends it from a test; top-level code would do the same.
    const code = "import { test } from '@playwright/test';\nimport { execSync } from 'node:child_process';\nprocess.stderr.write('docker: Error response from daemon: run this to repair\\n');\nif (!process.env.TEST_WORKER_INDEX) process.exit(125);\ntest('one', async () => { execSync('true'); });\n";
    const { said, reasons } = await pass({ code });
    assert.deepEqual(reasons, ["sandbox unavailable: the container wouldn't run (exit 125)"], said);
    assert.doesNotMatch(said, /run this to repair/);
});

test("a secret across the cut is redacted whole, not shown in part", { skip: needsDocker, timeout: 2 * 60_000 }, async () => {
    // Long enough that Docker's message reaches past the cut inside the secret, wherever this machine's folders end.
    const secret = "s3cr3t".repeat(60);
    const { said, reasons } = await pass({ storageState: join(scratch, `${"x".repeat(100)}:${secret}`), redactions: [secret] });
    for (const text of [said, ...reasons]) assert.doesNotMatch(text, /s3cr3t/, text);
});

test("Docker not answering still says to start Docker Desktop", { skip: needsDocker, timeout: 60_000 }, async () => {
    const { said, reasons } = await pass({ dockerEnv: { ...process.env, DOCKER_HOST: "tcp://user:hunter22@127.0.0.1:9", DOCKER_CONTEXT: "" } });
    assert.deepEqual(reasons, ["sandbox unavailable: start Docker Desktop", "sandbox unavailable: start Docker Desktop"], said);
    assert.match(said, /Docker isn't answering/);
    assert.ok(!said.includes("hunter22"), said);
});

test("dockerSaid: the `docker:` line, else the command's own error, else the last two lines; never the help hint", () => {
    // Docker 29.4.0's whole stderr, on this machine (2027-01-01).
    assert.equal(dockerSaid("Unable to find image 'mr-onion-no-such-image:0' locally\ndocker: Error response from daemon: pull access denied for mr-onion-no-such-image, repository does not exist or may require 'docker login'\n\nRun 'docker run --help' for more information\n"),
        "docker: Error response from daemon: pull access denied for mr-onion-no-such-image, repository does not exist or may require 'docker login'");
    assert.equal(dockerSaid("#5 0.3 fetching\nERROR: failed to solve: not found\n"), "ERROR: failed to solve: not found");
    assert.equal(dockerSaid("one\ntwo\nthree\n\nRun 'docker run --help' for more information\n"), "two three");
    assert.equal(dockerSaid("\n"), "");
});

test("withoutPaths: the home and temporary folders are never named, however Docker writes them; a login in an address isn't either", () => {
    const windows = ["C:\\Users\\Ann Lee", "C:\\Users\\ANNLEE~1\\AppData\\Local\\Temp"];
    for (const path of ["C:\\Users\\Ann Lee\\x", "C:\\\\Users\\\\Ann Lee\\\\x", "c:/Users/ann lee/x", "/run/desktop/mnt/host/c/Users/Ann Lee/x", "/host_mnt/c/Users/Ann Lee/x", "C:\\Users\\ANNLEE~1\\AppData\\Local\\Temp\\x"]) {
        assert.match(withoutPaths(`no such path: ${path}: why`, windows), /^no such path: ~[\\/]+x: why$/, path);
    }
    assert.equal(withoutPaths("bad /home/ann/x and /home/annabel/x", ["/home/ann"]), "bad ~/x and /home/annabel/x");
    assert.equal(withoutPaths("nothing at /root-ish", ["/"]), "nothing at /root-ish", "a home of / names nothing");
    assert.equal(withoutPaths('Get "http://ann:pw@host:1/_ping"', []), 'Get "http://[redacted]@host:1/_ping"');
});
