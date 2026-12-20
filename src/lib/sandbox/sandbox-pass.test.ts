/**
 * Phase 45, TFP-319 part 2: what a sandbox pass makes of its report and progress lines, with Docker. The pass's other
 * tests are in sandbox-network.test.ts; these are here because that file is at the line limit.
 *
 * ISTQB techniques:
 * - error guessing: a run secret that also appears outside the report's strings (`true`);
 * - equivalence partitioning of a test's title as Playwright sends it: with an id (`TFFU-001: ...`) and without;
 * - boundary values: a begin event listing more tests than the unit has distinct titles (60 tests, 2 titles).
 * - error guessing: a model-written test that downloads a file (finding 8: refused, as on the host).
 *
 * Docker's tests skip with a reason where Docker isn't answering.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/sandbox-pass.test.ts
 */
import assert from "node:assert";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { dockerSkipReason } from "../../test-support/docker.ts";
import { sandboxResults } from "../../test-support/sandbox-report.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-sandbox-pass-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const needsDocker = dockerSkipReason();

function emptyDir(name: string) {
    const dir = join(scratch, `${name}-${randomBytes(4).toString("hex")}`);
    mkdirSync(dir, { recursive: true });
    return dir;
}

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
        // dafec50 (TFP-319 part 4): the entries kept after a stop carry the id, as Playwright reports a finished run's.
        "TFFU-001: first completes before stop: passed (progress-lines)",
        "TFFU-002: second is interrupted by stop: skipped (skip)",
    ]);
});

test("TFP-319 (finding 22): a suite whose tests repeat a few titles (one per page) keeps its live progress: the begin event lists every test", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPass } = await import("./run-pass.ts");
    // 30 pages, the same 2 checks on each: 60 tests, 2 distinct titles.
    const pages = Array.from({ length: 30 }, (_, page) => `test.describe('Page /p${page}', () => {\n  test('loads', async () => { expect(1).toBe(1); });\n  test('has a heading', async () => { expect(1).toBe(1); });\n});`);
    const code = `import { test, expect } from '@playwright/test';\n${pages.join("\n")}\n`;
    const seen: string[] = [];
    const reportFile = join(emptyDir("progress-repeats-report"), "report.json");
    const outcome = await runSandboxPass({
        code, baseUrl: "", reportFile, artifactDir: emptyDir("progress-repeats-artifacts"), redactions: [], timeoutMs: 10 * 60_000,
        onProgress: (event) => { seen.push(event.type === "begin" ? `begin ${event.total}` : event.type); },
    });
    assert.equal(seen[0], "begin 60", `the begin event is kept: ${outcome.notes.join(" | ")}`);
    assert.equal(seen.filter((type) => type === "test-end").length, 60, "every test's end is kept");
});

// TFP-319 (finding 8): the host's runs have downloads off (playwright.config.ts, TFP-292); a model-written test in the
// sandbox runs under the sandbox's own config, which must turn them off too.
test("TFP-319 (finding 8): a model-written test in the sandbox can't download a file: the download is refused, as on the host", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPassOrNotRun } = await import("./run-pass.ts");
    const code = `import { test, expect } from '@playwright/test';
test('downloads a file', async ({ page }) => {
  await page.setContent('<a id="get" download="file.txt" href="data:text/plain,downloaded">get</a>');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#get')]);
  // Refused, not saved: Playwright names the reason ("Pass { acceptDownloads: true } ..."); a saved download has none.
  expect(await download.failure()).toContain('acceptDownloads');
});
`;
    const reportFile = join(emptyDir("downloads-report"), "report.json");
    const outcome = await runSandboxPassOrNotRun({ code, baseUrl: "", reportFile, artifactDir: emptyDir("downloads-artifacts"), redactions: [], timeoutMs: 10 * 60_000 });
    const messages = readFileSync(reportFile, "utf8").match(/"message": ?"(\\.|[^"\\])*"/g)?.join(" | ").slice(0, 600) ?? "";
    assert.deepEqual(sandboxResults(reportFile).map((entry) => `${entry.title}: ${entry.status}`), ["downloads a file: passed"], `${outcome.notes.join(" | ")} ${messages}`);
});

test("TFP-322 (D79): a pass whose tests fill the output folder past its cap comes back Not run, with a reason that names the cap", { skip: needsDocker, timeout: 25 * 60_000 }, async () => {
    const { runSandboxPassOrNotRun } = await import("./run-pass.ts");
    // 8 MiB every 100 ms, up to 1 GiB; the cap here is 64 MiB (the product's is SANDBOX_OUTPUT_CAP, 2 GiB).
    const code = `import { test, expect } from '@playwright/test';
import * as fs from 'node:fs';
test('passes first', async () => { expect(1).toBe(1); });
test('fills its output folder', async () => {
    const chunk = Buffer.alloc(8 * 1024 * 1024, 120);
    for (let i = 0; i < 128; i++) {
        fs.writeFileSync('/sandbox/out/fill-' + i + '.bin', chunk);
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
});
`;
    const reportFile = join(emptyDir("output-cap-report"), "report.json");
    const outcome = await runSandboxPassOrNotRun({ code, baseUrl: "", reportFile, artifactDir: emptyDir("output-cap-artifacts"), redactions: [], timeoutMs: 10 * 60_000, outputCap: { bytes: 64 * 1024 * 1024, entries: 100_000 } });
    const results = sandboxResults(reportFile).map((entry) => `${entry.title}: ${entry.status}`);
    assert.deepEqual(results, ["passes first: skipped", "fills its output folder: skipped"], `every test Not run: ${outcome.notes.join(" | ")}`);
    assert.match(outcome.notes.join(" | "), /Not run: sandbox stopped: its output folder passed its cap \(64 MiB or 100,000 files and folders\)/, "the reason names the cap");
});
