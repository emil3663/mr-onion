/**
 * TFP-309 (Phase 45, Gate A's D28 review): a proxy URL's password reaches a run's tests (child-env.ts passes
 * HTTP_PROXY and HTTPS_PROXY on, TFP-209), so it is one of the run's secrets: redacted from the report, the console
 * output and the saved run, as a login password is. As for a login, a secret under 4 characters isn't redacted.
 *
 * ISTQB techniques: equivalence partitioning of where a proxy setting can carry a password (HTTPS_PROXY, HTTP_PROXY,
 * either case; percent-encoded or not; none at all); error guessing for a test that prints the setting and fails
 * with it in its message.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/proxy-redaction.test.ts
 */
import assert from "node:assert";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setting } from "@/lib/settings";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-proxy-redaction-"));
process.env.MRONION_RUNS_ROOT = join(scratch, "runs");
process.env.MRONION_DATA_DIR = join(scratch, "data");

// TFP-230: these suites stand in for ones the server generated, so each is recorded as the server's first.
const { startRecordedRun: startRunJob } = await import("../../test-support/recorded-run.ts");
const { runJobs } = await import("./jobs.ts");
const { proxySecrets } = await import("./child-env.ts");

const site = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>Proxy</title><h1>Proxy</h1>"));
await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", () => resolve()));
const origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
after(async () => {
    await new Promise((resolve) => site.close(resolve));
    rmSync(scratch, { recursive: true, force: true });
});

test("TFP-309: the password in a proxy setting is one of the run's secrets, decoded, in any of the names a run passes on", () => {
    assert.deepEqual(proxySecrets({ HTTPS_PROXY: "http://ops:Pr0xy-Secret-1@proxy.corp:8080" }), ["Pr0xy-Secret-1"]);
    assert.deepEqual(proxySecrets({ http_proxy: "http://ops:p%40ss%2Fw0rd-xyz@proxy.corp:3128/" }).sort(), ["p%40ss%2Fw0rd-xyz", "p@ss/w0rd-xyz"].sort(), "as written and decoded");
    assert.deepEqual(proxySecrets({ HTTPS_PROXY: "ops:Secret99@proxy.corp:8080" }), ["Secret99"], "written without a scheme, as curl takes it");
    assert.deepEqual(proxySecrets({ HTTPS_PROXY: "http://tok3n-only@proxy.corp:8080" }), ["tok3n-only"], "a token as the user name, with no password");
    assert.deepEqual(proxySecrets({ HTTP_PROXY: "http://proxy.corp:3128", HTTPS_PROXY: "not a url at all", NO_PROXY: "user:pass@x" }), [], "no credential, not an address, or a name that holds none");
});

/** Every file under `dir`, as text. */
function textUnder(dir: string): string {
    if (!existsSync(dir)) return "";
    return readdirSync(dir).map((entry) => {
        const path = join(dir, entry);
        return statSync(path).isDirectory() ? textUnder(path) : readFileSync(path).toString("utf8");
    }).join("\n");
}

test("TFP-309: a test that fails with the proxy setting in its message leaves the password in neither the run's result nor its saved run", async () => {
    const password = `Pr0xyPass-${Math.random().toString(36).slice(2, 10)}`;
    const saved = { HTTPS_PROXY: process.env.HTTPS_PROXY, NO_PROXY: process.env.NO_PROXY };
    // A proxy nothing listens on, and bypassed for every host: only the setting's text matters here.
    process.env.HTTPS_PROXY = `http://ops:${password}@127.0.0.1:9/`;
    process.env.NO_PROXY = "*";
    try {
        const spec = `import { test } from '@playwright/test';
test('prints the proxy', () => {
  console.log('PROXY=' + process.env.HTTPS_PROXY);
  throw new Error('proxy was ' + process.env.HTTPS_PROXY);
});
`;
        const snapshot = await startRunJob(spec, ["functional"], "fast", origin);
        const deadline = Date.now() + 180_000;
        let job = runJobs.get(snapshot.runId);
        while (!(job?.result && existsSync(join(setting("RUNS_ROOT")!, snapshot.runId, "run.json"))) && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 250));
            job = runJobs.get(snapshot.runId);
        }
        assert.ok(job?.result, "the run finished");
        // The failure's message carries the setting: the result shows it with the password redacted, not dropped.
        const result = JSON.stringify(job!.result);
        assert.match(result, /proxy was http:\/\/ops:\[redacted\]@127\.0\.0\.1:9/, "the test ran, and its message kept the setting with the password redacted");
        // The saved run's text files (a compressed trace's text isn't read here; the scrub reads inside it, redact.ts).
        const kept = [result, textUnder(join(setting("RUNS_ROOT")!, snapshot.runId))].join("\n");
        assert.ok(!kept.includes(password), `the proxy's password is in what the run keeps: ${kept.split("\n").find((line) => line.includes(password))?.slice(0, 200)}`);
    } finally {
        for (const [name, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    }
});
