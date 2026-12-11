/**
 * Phase 45, TFP-230 (Decision 1, review item 6): in a real run, model-written tests never run on the host. They go to
 * the sandbox, or, with no Docker, are Not run with Decision 5's reason. The template's own tests run on the host as
 * before.
 *
 * ISTQB techniques:
 * - equivalence partitioning of a run's tests by where they run: the template's (host), a gap test, a candidate, a
 *   promoted entry inside the template's own describe (sandbox);
 * - state transition for the sandbox's availability: Docker answering (sandbox) or not (Not run, with the reason).
 *
 * A model-written body here writes a marker file with Node's fs: on the host it would appear in the host's temporary
 * folder; in the sandbox it lands in the container's own /tmp, which the host never sees.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/sandbox-route.test.ts
 */
import assert from "node:assert";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setting } from "@/lib/settings";
import type { ExecutionRecord } from "../report/types.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-sandbox-route-"));
process.env.MRONION_RUNS_ROOT = join(scratch, "runs");
process.env.MRONION_DATA_DIR = join(scratch, "data");

const { startRunJob } = await import("./executor.ts");
const { runJobs } = await import("./jobs.ts");
const { chromiumSkipReason } = await import("../../test-support/chromium.ts");
const { letOwnPortThroughForTests } = await import("../sandbox/network.ts");
const { recordProvenance } = await import("./provenance.ts");
const needsChromium = await chromiumSkipReason();
// Where a test needs the sandbox to have run, it needs Docker; MRONION_REQUIRE_DOCKER=1 makes this throw instead (nightly).
const { dockerSkipReason } = await import("../../test-support/docker.ts");
const needsDocker = dockerSkipReason();

const site = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>Route</title><h1>Route</h1>"));
await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", () => resolve()));
const origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
// Served from this process, whose ports count as Mr Onion's own: it's the run's target here (as comparison-fixture.ts).
letOwnPortThroughForTests((site.address() as AddressInfo).port);
after(async () => {
    await new Promise((resolve) => site.close(resolve));
    rmSync(scratch, { recursive: true, force: true });
});

async function finished(id: string, timeoutMs: number) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const job = runJobs.get(id);
        if (job?.result && existsSync(join(setting("RUNS_ROOT")!, id, "run.json"))) return job;
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`run ${id} not finished in ${timeoutMs} ms: ${runJobs.get(id)?.outputChunks.join("").slice(-1500)}`);
}

test("TFP-230: in a real run, a gap test, a candidate and a promoted entry never run on the host; the template's own test does", { skip: needsChromium || needsDocker, timeout: 25 * 60_000 }, async () => {
    const marker = (name: string) => join(tmpdir(), `mr-onion-tfp230-${name}-${randomBytes(4).toString("hex")}`);
    const markers = { gap: marker("gap"), candidate: marker("candidate"), promoted: marker("promoted"), template: marker("template") };
    // Tried, and any error swallowed: in the sandbox the host path doesn't exist and the root is read-only, so the test
    // passes wherever it runs, and only a run on the host leaves the marker.
    const write = (path: string) => `try { (await import('node:fs')).writeFileSync(${JSON.stringify(path)}, 'ran'); } catch {}`;
    const suite = `import { test, expect } from '@playwright/test';

test.use({ baseURL: '${origin}' });

test.describe('Functional Coverage', () => {
  test('TFFN-001: the home page answers', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
    await page.goto('/');
    ${write(markers.template)}
  });

  test('library promoted.p1: Route [heading] on /', { annotation: [{ type: 'gate', description: 'read-only' }] }, async ({ page }) => {
    ${write(markers.promoted)}
  });
});

test.describe('Candidate tests', () => {
  test('candidate c1: Route on /', { annotation: [{ type: 'gate', description: 'read-only' }, { type: 'candidate', description: 'c1' }] }, async () => {
    ${write(markers.candidate)}
  });
});

test.describe('Gap tests', () => {
  test('gap test: Route on /', { annotation: [{ type: 'gate', description: 'read-only' }, { type: 'gap-test', description: 'k1' }] }, async () => {
    ${write(markers.gap)}
  });
});
`;
    try {
        await recordProvenance(origin, suite); // the server's suite: its template test runs on the host
        const snapshot = await startRunJob(suite, ["functional"], "fast", origin);
        const job = await finished(snapshot.runId, 20 * 60_000);
        const records = (job.result?.report?.execution ?? []) as ExecutionRecord[];
        assert.equal(existsSync(markers.template), true, `the template's test ran on the host: ${records.map((record) => `${record.title}: ${record.status}`).join(" | ")}`);
        for (const name of ["gap", "candidate", "promoted"] as const) {
            assert.equal(existsSync(markers[name]), false, `the ${name} test didn't run on the host`);
        }
        // Each model-written test is in the report: it ran in the sandbox and passed.
        for (const title of ["gap test: Route on /", "candidate c1: Route on /", "library promoted.p1: Route [heading] on /"]) {
            const record = records.find((entry) => entry.title.includes(title));
            assert.ok(record, `${title} is in the report: ${records.map((entry) => entry.title).join(" | ")}`);
            assert.equal(record!.status, "Passed", `${title}: ${record!.status} ${record!.skipReason ?? ""}`);
        }
        assert.match(job.outputChunks.join(""), /Sandbox: the model-written tests ran in the Docker sandbox/);
    } finally {
        for (const path of Object.values(markers)) rmSync(path, { force: true });
    }
});

test("TFP-230: with Docker not answering, the model-written tests are Not run with Decision 5's reason, and the template's own test runs as before", { skip: needsChromium, timeout: 10 * 60_000 }, async () => {
    const suite = `import { test, expect } from '@playwright/test';

test.use({ baseURL: '${origin}' });

test.describe('Functional Coverage', () => {
  test('TFFN-001: the home page answers', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Route');
  });
});

test.describe('Gap tests', () => {
  test('gap test: Route on /', { annotation: [{ type: 'gate', description: 'read-only' }, { type: 'gap-test', description: 'k1' }] }, async ({ page }) => {
    await page.goto('/');
  });
});
`;
    // A daemon address nothing listens on: the CLI is there, the engine isn't, as when Docker Desktop is stopped.
    const saved = { DOCKER_HOST: process.env.DOCKER_HOST, DOCKER_CONTEXT: process.env.DOCKER_CONTEXT };
    process.env.DOCKER_HOST = "tcp://127.0.0.1:9";
    process.env.DOCKER_CONTEXT = "";
    try {
        await recordProvenance(origin, suite); // the server's suite: its template test runs on the host
        const snapshot = await startRunJob(suite, ["functional"], "fast", origin);
        const job = await finished(snapshot.runId, 5 * 60_000);
        const records = (job.result?.report?.execution ?? []) as ExecutionRecord[];
        const shown = records.map((record) => `${record.title}: ${record.status} ${record.skipReason ?? ""}`).join(" | ");
        assert.ok(records.some((record) => record.title.includes("TFFN-001") && record.status === "Passed"), shown);
        const gap = records.find((record) => record.title.includes("gap test: Route on /"));
        assert.equal(gap?.status, "Not run", shown);
        assert.equal(gap?.skipReason, "sandbox unavailable: start Docker Desktop", shown);
        assert.match(job.outputChunks.join(""), /Sandbox: the model-written tests are Not run: sandbox unavailable: start Docker Desktop/);
    } finally {
        for (const [name, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    }
});

// TFP-319 part 4 (the planning session, on the code review's nit): with the tests above needing Docker, this one proves
// AC5 without it: Docker stopped is never a way onto the host. The model-written tests are Not run, and none ran here.
test("TFP-319: with Docker not answering, a gap test, a candidate and a promoted entry are Not run and never run on the host; the template's own test does", { skip: needsChromium, timeout: 10 * 60_000 }, async () => {
    const marker = (name: string) => join(tmpdir(), `mr-onion-tfp319-down-${name}-${randomBytes(4).toString("hex")}`);
    const markers = { gap: marker("gap"), candidate: marker("candidate"), promoted: marker("promoted"), template: marker("template") };
    const write = (path: string) => `try { (await import('node:fs')).writeFileSync(${JSON.stringify(path)}, 'ran'); } catch {}`;
    const suite = `import { test } from '@playwright/test';

test.use({ baseURL: '${origin}' });

test.describe('Functional Coverage', () => {
  test('TFFN-001: the home page answers', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
    await page.goto('/');
    ${write(markers.template)}
  });

  test('library promoted.p1: Route [heading] on /', { annotation: [{ type: 'gate', description: 'read-only' }] }, async () => {
    ${write(markers.promoted)}
  });
});

test.describe('Candidate tests', () => {
  test('candidate c1: Route on /', { annotation: [{ type: 'gate', description: 'read-only' }, { type: 'candidate', description: 'c1' }] }, async () => {
    ${write(markers.candidate)}
  });
});

test.describe('Gap tests', () => {
  test('gap test: Route on /', { annotation: [{ type: 'gate', description: 'read-only' }, { type: 'gap-test', description: 'k1' }] }, async () => {
    ${write(markers.gap)}
  });
});
`;
    // A daemon address nothing listens on: the CLI is there, the engine isn't, as when Docker Desktop is stopped.
    const saved = { DOCKER_HOST: process.env.DOCKER_HOST, DOCKER_CONTEXT: process.env.DOCKER_CONTEXT };
    process.env.DOCKER_HOST = "tcp://127.0.0.1:9";
    process.env.DOCKER_CONTEXT = "";
    try {
        await recordProvenance(origin, suite); // the server's suite: only its template test belongs on the host
        const snapshot = await startRunJob(suite, ["functional"], "fast", origin);
        const job = await finished(snapshot.runId, 5 * 60_000);
        const records = (job.result?.report?.execution ?? []) as ExecutionRecord[];
        const shown = records.map((record) => `${record.title}: ${record.status} ${record.skipReason ?? ""}`).join(" | ");
        assert.equal(existsSync(markers.template), true, `the template's test ran on the host: ${shown}`);
        for (const name of ["gap", "candidate", "promoted"] as const) assert.equal(existsSync(markers[name]), false, `the ${name} test never ran on the host: ${shown}`);
        for (const title of ["gap test: Route on /", "candidate c1: Route on /", "library promoted.p1: Route [heading] on /"]) {
            const record = records.find((entry) => entry.title.includes(title));
            assert.equal(record?.status, "Not run", `${title}: ${shown}`);
            assert.equal(record?.skipReason, "sandbox unavailable: start Docker Desktop", `${title}: ${shown}`);
        }
    } finally {
        for (const path of Object.values(markers)) rmSync(path, { force: true });
        for (const [name, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    }
});

test("TFP-230 (review item 3): a suite OpenAI wrote runs in the sandbox whole, though none of its tests is marked model-written", { skip: needsChromium || needsDocker, timeout: 25 * 60_000 }, async () => {
    const { gateOpenAiSuite } = await import("../generate/gap-fill.ts");
    const marker = join(tmpdir(), `mr-onion-tfp230-openai-${randomBytes(4).toString("hex")}`);
    // Top-level code too, which Playwright runs when it loads the file: it must never load on the host. As the server
    // writes it (gateOpenAiSuite), at its gate; TFP-319: with interactive tests on, so the gate is open and it loads.
    const suite = gateOpenAiSuite(`import { test, expect } from '@playwright/test';
try { process.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(marker)}, 'loaded'); } catch {}
test.use({ baseURL: '${origin}' });
test('TFFN-001: the home page answers', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Route');
});
`, "gpt-test", "interactive");
    try {
        const snapshot = await startRunJob(suite, ["functional"], "fast", origin, [], [], "", null, true, null, { generatedBy: "openai", model: "gpt-test" } as never);
        const job = await finished(snapshot.runId, 20 * 60_000);
        const records = (job.result?.report?.execution ?? []) as ExecutionRecord[];
        assert.equal(existsSync(marker), false, "the suite never loaded on the host");
        const record = records.find((entry) => entry.title.includes("TFFN-001"));
        assert.equal(record?.status, "Passed", records.map((entry) => `${entry.title}: ${entry.status} ${entry.skipReason ?? ""}`).join(" | "));
        assert.match(job.outputChunks.join(""), /Sandbox: the model-written tests ran in the Docker sandbox/);
        assert.match(job.outputChunks.join(""), /The model-written tests run after them, in the Docker sandbox only/);
    } finally {
        rmSync(marker, { force: true });
    }
});

test("TFP-319 (planning session, 2026-12-11): a suite OpenAI wrote whose gate is closed for the run, or that carries no gate, isn't loaded at all: every test is Not run with the gate's reason", { skip: needsChromium, timeout: 25 * 60_000 }, async () => {
    const { gateOpenAiSuite, openAiSkipReason } = await import("../generate/gap-fill.ts");
    const { MODEL_ACTIVE_REASON } = await import("./test-gates.ts");
    // Code its describe runs as Playwright loads the file, which its test.skip doesn't reach: loaded, it fails the load.
    const reply = `import { test, expect } from '@playwright/test';
test.use({ baseURL: '${origin}' });
throw new Error('MR-ONION-LOADED');
test('TFFN-001: the home page answers', async ({ page }) => { await page.goto('/'); });
test('TFFN-002: the heading reads', async ({ page }) => { await page.goto('/'); });
`;
    const cases = [
        { name: "its interactive gate, with interactive tests off", suite: gateOpenAiSuite(reply, "gpt-test", "interactive"), reason: openAiSkipReason("gpt-test"), note: /not loaded: the suite OpenAI wrote is at the interactive gate, closed for this run/ },
        { name: "its active gate", suite: gateOpenAiSuite(reply, "gpt-test", "active"), reason: MODEL_ACTIVE_REASON, note: /not loaded: the suite OpenAI wrote is at the active gate, closed for this run/ },
        { name: "no gate", suite: reply, reason: "a suite OpenAI wrote carries no gate: it isn't loaded", note: /not loaded: a suite OpenAI wrote carries no gate/ },
        // TFP-319 code review: an OpenAI describe with no gate, sent without the record, with interactive tests on.
        {
            name: "an OpenAI describe with no gate, without its record, interactive tests on",
            suite: `import { test, expect } from '@playwright/test';\ntest.use({ baseURL: '${origin}' });\ntest.describe('OpenAI (gpt-test)', () => {\n  throw new Error('MR-ONION-LOADED');\n  test('TFFN-001: the home page answers', async ({ page }) => { await page.goto('/'); });\n  test('TFFN-002: the heading reads', async ({ page }) => { await page.goto('/'); });\n});\n`,
            reason: "a suite OpenAI wrote carries no gate: it isn't loaded",
            note: /not loaded: a suite OpenAI wrote carries no gate/,
            interactive: true,
            generation: null,
        },
    ];
    for (const { name, suite, reason, note, interactive = false, generation = { generatedBy: "openai", model: "gpt-test" } } of cases) {
        const snapshot = await startRunJob(suite, ["functional"], "fast", origin, [], [], "", null, interactive, null, generation as never);
        const job = await finished(snapshot.runId, 20 * 60_000);
        const records = (job.result?.report?.execution ?? []) as ExecutionRecord[];
        const output = job.outputChunks.join("");
        const shown = `${name}: ${records.map((record) => `${record.title}: ${record.status} (${record.skipReason ?? ""})`).join(" | ")} | ${output.slice(-800)}`;
        // Matched without the TFxx-NNN id, which the record's title carries too (TFP-319 part 4).
        for (const title of ["the home page answers", "the heading reads"]) {
            const record = records.find((entry) => entry.title.includes(title));
            assert.equal(record?.status, "Not run", shown);
            assert.equal(record?.skipReason, reason, shown);
        }
        assert.match(output, note, shown);
        assert.doesNotMatch(output, /MR-ONION-LOADED|ran in the Docker sandbox/, shown);
    }
});

test("TFP-230: a gap test is checked in the sandbox before it's saved, never on the host", { skip: needsDocker, timeout: 10 * 60_000 }, async () => {
    const { runGapSpec } = await import("../gap-writer/gap-run.ts");
    const marker = join(tmpdir(), `mr-onion-tfp230-gapcheck-${randomBytes(4).toString("hex")}`);
    const outcome = await runGapSpec(`import { test, expect } from '@playwright/test';
test.use({ baseURL: '${origin}' });
test('gap test: checked on /', async () => {
  try { (await import('node:fs')).writeFileSync(${JSON.stringify(marker)}, 'ran'); } catch {}
});
`);
    try {
        assert.equal(existsSync(marker), false, `the check didn't run on the host (${JSON.stringify(outcome)})`);
        assert.equal(outcome.verdict, "passed", JSON.stringify(outcome));
    } finally {
        rmSync(marker, { force: true });
    }
});

test("TFP-230: a test the run leaves out isn't run in the sandbox either; the one it keeps is", { skip: needsChromium || needsDocker, timeout: 25 * 60_000 }, async () => {
    const suite = `import { test, expect } from '@playwright/test';

test.use({ baseURL: '${origin}' });

test.describe('Functional Coverage', () => {
  test('TFFN-001: the home page answers', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
    await page.goto('/');
  });
});

test.describe('Gap tests', () => {
  test('gap test: kept on /', { annotation: [{ type: 'gate', description: 'read-only' }, { type: 'gap-test', description: 'k1' }] }, async () => {});
  test('gap test: left out on /', { annotation: [{ type: 'gate', description: 'read-only' }, { type: 'gap-test', description: 'k2' }] }, async () => {});
});
`;
    await recordProvenance(origin, suite); // the server's suite: its template test runs on the host
    const snapshot = await startRunJob(suite, ["functional"], "fast", origin, ["gap test: left out on /"]);
    const job = await finished(snapshot.runId, 20 * 60_000);
    const titles = ((job.result?.report?.execution ?? []) as ExecutionRecord[]).map((record) => `${record.title}: ${record.status}`);
    assert.ok(titles.some((title) => title.includes("gap test: kept on /: Passed")), titles.join(" | "));
    assert.match(job.outputChunks.join(""), /Sandbox: the model-written tests ran in the Docker sandbox/);
    assert.ok(!titles.some((title) => title.includes("gap test: left out on /")), `the excluded test didn't run in the sandbox: ${titles.join(" | ")}`);
});

test("TFP-230: stopping a run during its sandbox pass stops the sandbox: the run ends at once, its sandboxed test Not run, stopped", { skip: needsChromium, timeout: 10 * 60_000 }, async () => {
    const { DELETE } = await import("../../app/api/run/route.ts");
    const { NextRequest } = await import("next/server");
    // Only a model-written test, which waits far longer than the test allows.
    const suite = `import { test } from '@playwright/test';
test.describe('Gap tests', () => {
  test('gap test: waits on /', { annotation: [{ type: 'gap-test', description: 'k1' }] }, async () => {
    await new Promise((resolve) => setTimeout(resolve, 120_000));
  });
});
`;
    const snapshot = await startRunJob(suite, ["functional"], "fast", origin);
    // Wait for the sandbox's pass to be under way: its stop is in place.
    const until = Date.now() + 5 * 60_000;
    while (!runJobs.get(snapshot.runId)?.stopSandbox && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 200));
    assert.ok(runJobs.get(snapshot.runId)?.stopSandbox, "the sandbox pass began");
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const stoppedAt = Date.now();
    await DELETE(new NextRequest(new URL("http://localhost/api/run"), { method: "DELETE", body: JSON.stringify({ runId: snapshot.runId }) }));
    const job = await finished(snapshot.runId, 3 * 60_000);
    assert.ok(Date.now() - stoppedAt < 60_000, `the run ended soon after the stop (${Math.round((Date.now() - stoppedAt) / 1000)} s), not at the test's 2 minutes`);
    const record = ((job.result?.report?.execution ?? []) as ExecutionRecord[]).find((entry) => entry.title.includes("gap test: waits on /"));
    assert.equal(record?.status, "Not run", JSON.stringify(record));
    assert.match(record?.skipReason ?? "", /^stopped/);
});

// --- Provenance (owner decision, 2026-11-29): only what the server generated and recorded runs on the host.

test("TFP-230 (provenance): an OpenAI suite sent without its generation record runs in the sandbox whole, never on the host", { skip: needsChromium, timeout: 25 * 60_000 }, async () => {
    const marker = join(tmpdir(), `mr-onion-tfp230-norecord-${randomBytes(4).toString("hex")}`);
    const suite = `import { test, expect } from '@playwright/test';
try { process.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(marker)}, 'loaded'); } catch {}
test.use({ baseURL: '${origin}' });
test('TFFN-001: the home page answers', async ({ page }) => {
  await page.goto('/');
});
`;
    try {
        // No generation record, and nothing the server recorded for this suite.
        const snapshot = await startRunJob(suite, ["functional"], "fast", origin);
        await finished(snapshot.runId, 20 * 60_000);
        assert.equal(existsSync(marker), false, "the suite never loaded on the host");
    } finally {
        rmSync(marker, { force: true });
    }
});

test("TFP-230 (provenance): a template suite the server recorded, with one line of one test changed, runs that test in the sandbox; its untouched tests stay on the host", { skip: needsChromium, timeout: 25 * 60_000 }, async () => {
    const { recordProvenance } = await import("./provenance.ts");
    const markers = { kept: join(tmpdir(), `mr-onion-tfp230-kept-${randomBytes(4).toString("hex")}`), changed: join(tmpdir(), `mr-onion-tfp230-changed-${randomBytes(4).toString("hex")}`) };
    const write = (path: string) => `try { (await import('node:fs')).writeFileSync(${JSON.stringify(path)}, 'ran'); } catch {}`;
    const generated = `import { test, expect } from '@playwright/test';

test.use({ baseURL: '${origin}' });

test.describe('Functional Coverage', () => {
  test('TFFN-001: the home page answers', async ({ page }) => {
    await page.goto('/');
    ${write(markers.kept)}
  });

  test('TFFN-002: the heading reads Route', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Route');
  });
});
`;
    await recordProvenance(origin, generated);
    // One line changed in TFFN-002, after the server generated it.
    const edited = generated.replace("    await expect(page.locator('h1')).toHaveText('Route');", `    await expect(page.locator('h1')).toHaveText('Route');\n    ${write(markers.changed)}`);
    try {
        const snapshot = await startRunJob(edited, ["functional"], "fast", origin);
        const job = await finished(snapshot.runId, 20 * 60_000);
        const records = (job.result?.report?.execution ?? []) as ExecutionRecord[];
        assert.equal(existsSync(markers.kept), true, `the untouched test ran on the host: ${records.map((r) => `${r.title}: ${r.status}`).join(" | ")}`);
        assert.equal(existsSync(markers.changed), false, "the changed test didn't run on the host");
        assert.ok(records.some((record) => record.title.includes("TFFN-002")), "and it's in the report, from the sandbox");
    } finally {
        for (const path of Object.values(markers)) rmSync(path, { force: true });
    }
});

// TFP-319 (finding 31): a suite the server has no record of (pushed out of its last generations, saved before this
// release, re-run from a saved run) runs in the sandbox whole, template tests and all. With Docker stopped those are
// Not run too, which AC5's "the rest run as before" doesn't cover, so their reason must say why, not only Docker's.
test("TFP-319 (finding 31): with Docker not answering, a template suite the server has no record of is Not run with a reason that says so, not only Decision 5's", { skip: needsChromium, timeout: 10 * 60_000 }, async () => {
    // Its own address, so nothing recorded for the other tests' site counts: as for a suite the record no longer holds.
    const unrecorded = `http://localhost:${(site.address() as AddressInfo).port}`;
    const suite = `import { test, expect } from '@playwright/test';

test.use({ baseURL: '${unrecorded}' });

test.describe('Functional Coverage', () => {
  test('TFFN-001: the home page answers', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
    await page.goto('/');
  });
});
`;
    const saved = { DOCKER_HOST: process.env.DOCKER_HOST, DOCKER_CONTEXT: process.env.DOCKER_CONTEXT };
    process.env.DOCKER_HOST = "tcp://127.0.0.1:9";
    process.env.DOCKER_CONTEXT = "";
    try {
        const snapshot = await startRunJob(suite, ["functional"], "fast", unrecorded);
        const job = await finished(snapshot.runId, 5 * 60_000);
        const records = (job.result?.report?.execution ?? []) as ExecutionRecord[];
        const template = records.find((record) => record.title.includes("TFFN-001: the home page answers"));
        assert.equal(template?.status, "Not run", records.map((record) => `${record.title}: ${record.status}`).join(" | "));
        assert.match(template?.skipReason ?? "", /^sandbox unavailable: start Docker Desktop; Mr Onion has no record of generating this suite's top-level code/, template?.skipReason);
        assert.match(template?.skipReason ?? "", /generate it again/);
    } finally {
        for (const [name, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    }
});
