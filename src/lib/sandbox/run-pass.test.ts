/**
 * Phase 45, TFP-230: what comes back from a sandbox run, without Docker (Gate A's conditions 1 and 3; Decision 5).
 * Docker's own cases are in sandbox-network.test.ts and src/lib/run/sandbox-route.test.ts.
 *
 * ISTQB techniques:
 * - equivalence partitioning of an attachment's path in the sandbox's report: in the output folder (copied), a host
 *   path, a relative path, a path out of the folder with `..`, a link the container left (each dropped, never read);
 * - error guessing for the environment: a credential's name, a URL setting, an unknown name;
 * - state transition for Decision 5: no Docker gives a report of the unit's tests, Not run, never loading their code.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/run-pass.test.ts
 */
import assert from "node:assert";
import { randomBytes } from "node:crypto";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { JsonReport } from "../report/types.ts";
import { INTERACTIVE_ENV_VAR, OLD_INTERACTIVE_ENV_VAR } from "../run/interactive.ts";
import { bringAttachments, finishedBeforeStop, namespaceSandboxIds, notRunReport, runSandboxPass, runSandboxPassOrNotRun, sandboxEnv, sandboxPassOutcome, SANDBOX_ENV_ALLOWED } from "./run-pass.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-run-pass-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const dir = (name: string) => {
    const path = join(scratch, `${name}-${randomBytes(4).toString("hex")}`);
    mkdirSync(path, { recursive: true });
    return path;
};

const reportWith = (attachments: Array<{ name: string; path: string; contentType: string }>): JsonReport => ({
    suites: [{ title: "sandbox.spec.ts", specs: [{ title: "t", id: "1", tests: [{ projectName: "chromium", status: "unexpected", results: [{ status: "failed", duration: 1, retry: 0, errors: [], attachments }] }] }] }],
    errors: [],
    stats: { duration: 1, expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
});

test("TFP-230 (Gate A's condition 1): an attachment is kept only from the output folder, read there as a plain file and copied into the run's artifacts; any other path is dropped and never read", async () => {
    const out = dir("out");
    const artifacts = dir("artifacts");
    const host = dir("host");
    const hostFile = join(host, "secret.txt");
    writeFileSync(hostFile, "HOST-SECRET");
    mkdirSync(join(out, "artifacts", "t1"), { recursive: true });
    writeFileSync(join(out, "artifacts", "t1", "shot.png"), "PNG");
    linkSync(hostFile, join(out, "artifacts", "t1", "linked.txt"));
    const report = reportWith([
        { name: "screenshot", path: "/sandbox/out/artifacts/t1/shot.png", contentType: "image/png" },
        { name: "host", path: hostFile, contentType: "text/plain" },
        { name: "relative", path: "artifacts/t1/shot.png", contentType: "image/png" },
        { name: "escape", path: "/sandbox/out/../../etc/passwd", contentType: "text/plain" },
        { name: "linked", path: "/sandbox/out/artifacts/t1/linked.txt", contentType: "text/plain" },
    ]);
    const notes: string[] = [];
    const dropped = await bringAttachments(report, out, artifacts, notes);
    const kept = report.suites[0].specs[0].tests[0].results[0].attachments ?? [];
    assert.deepEqual(kept.map((attachment) => attachment.name), ["screenshot"], notes.join(" | "));
    assert.equal(kept[0].path, join(artifacts, "sandbox", "artifacts", "t1", "shot.png"));
    assert.equal(readFileSync(kept[0].path!, "utf8"), "PNG");
    assert.equal(dropped, 4);
    assert.ok(!existsSync(join(artifacts, "sandbox", "artifacts", "t1", "linked.txt")), "a linked file isn't copied");
    assert.equal(readFileSync(hostFile, "utf8"), "HOST-SECRET", "the host's file is as it was");
    assert.ok(notes.every((note) => !note.includes("HOST-SECRET")), "and its content is in no note");
});

test("TFP-319 (finding 19): what's copied out of the sandbox is capped in total, not only per file: past the cap an attachment is dropped with a note, and one that still fits is kept", async () => {
    const out = dir("out");
    const artifacts = dir("artifacts");
    for (const name of ["a.webm", "b.webm", "c.webm"]) writeFileSync(join(out, name), Buffer.alloc(1000, 1));
    writeFileSync(join(out, "small.png"), Buffer.alloc(100, 2));
    const report = reportWith(["a.webm", "b.webm", "c.webm", "small.png"].map((name) => ({ name, path: `/sandbox/out/${name}`, contentType: "video/webm" })));
    const notes: string[] = [];
    // A total of 2,500 bytes stands in for the real one (SANDBOX_COPY_MAX_BYTES), which the test can't fill.
    const dropped = await bringAttachments(report, out, artifacts, notes, 2_500);
    const kept = (report.suites[0].specs[0].tests[0].results[0].attachments ?? []).map((attachment) => attachment.name);
    assert.deepEqual(kept, ["a.webm", "b.webm", "small.png"], notes.join(" | "));
    assert.equal(dropped, 1);
    assert.ok(!existsSync(join(artifacts, "sandbox", "c.webm")), "the one past the cap isn't copied");
    assert.match(notes.join(" | "), /c\.webm is 1000 bytes, over the 500-byte limit/);
});

test("TFP-316: an attachment never replaces a file Mr Onion stores in the run's sandbox folder: the connection logs and the progress lines", async () => {
    const out = dir("out");
    const artifacts = dir("artifacts");
    mkdirSync(join(artifacts, "sandbox"), { recursive: true });
    const reserved = ["connections.json", "relay-connections.json", "progress-lines.json", "Connections.JSON"];
    for (const name of reserved) {
        writeFileSync(join(out, name), "FROM THE TEST");
        if (name === name.toLowerCase()) writeFileSync(join(artifacts, "sandbox", name), "MR ONION'S");
    }
    writeFileSync(join(out, "shot.png"), "PNG");
    const report = reportWith([...reserved.map((name) => ({ name, path: `/sandbox/out/${name}`, contentType: "application/json" })), { name: "shot", path: "/sandbox/out/shot.png", contentType: "image/png" }]);
    const notes: string[] = [];
    const dropped = await bringAttachments(report, out, artifacts, notes);
    for (const name of reserved.filter((n) => n === n.toLowerCase())) assert.equal(readFileSync(join(artifacts, "sandbox", name), "utf8"), "MR ONION'S", name);
    assert.deepEqual((report.suites[0].specs[0].tests[0].results[0].attachments ?? []).map((a) => a.name), ["shot"]);
    assert.equal(dropped, 4);
    assert.ok(notes.some((note) => /a name Mr Onion keeps for its own/.test(note)), notes.join(" | "));
});

test("TFP-230 (Gate A's condition 3): the sandbox's environment takes only the allowed names: no credential, key, URL setting or anything else a caller holds", () => {
    // The interactive switch under both its names (Phase 48 Decision 8).
    assert.deepEqual(sandboxEnv({ [INTERACTIVE_ENV_VAR]: "0", [OLD_INTERACTIVE_ENV_VAR]: "0" }), { [INTERACTIVE_ENV_VAR]: "0", [OLD_INTERACTIVE_ENV_VAR]: "0" });
    for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "MRONION_LOGIN_PASS", "OPENAI_API_KEY", "MRONION_DATA_DIR", "PATH", "NODE_OPTIONS", "MRONION_REQUEST_CAP_TOKEN"]) {
        assert.throws(() => sandboxEnv({ [name]: "x" }), /isn't one of the settings a sandbox run is given/, name);
    }
    assert.ok(SANDBOX_ENV_ALLOWED.every((name) => !/TOKEN|KEY|PASS|SECRET|LOGIN|PROXY_URL/.test(name)), "no allowed name is a credential's");
});

test("TFP-230 (Decision 5): with no sandbox, the unit's tests are reported Not run with the reason, from their parsed titles, without loading the code", () => {
    const code = `import { test } from '@playwright/test';
throw new Error('loaded');
test.describe('Gap tests', () => {
  test('gap test: one on /', async () => {});
  test.describe('inner', () => {
    test('gap test: two on /', async () => {});
  });
});
`;
    const report = notRunReport(code, "sandbox unavailable: start Docker Desktop");
    const rows: string[] = [];
    const walk = (suites: JsonReport["suites"], path: string[]) => {
        for (const suite of suites) {
            for (const spec of suite.specs) for (const t of spec.tests) rows.push(`${[...path, suite.title, spec.title].join(" > ")}: ${t.status} ${t.annotations?.[0]?.description}`);
            walk(suite.suites ?? [], [...path, suite.title]);
        }
    };
    walk(report.suites, []);
    assert.deepEqual(rows, [
        "sandbox.spec.ts > Gap tests > gap test: one on /: skipped sandbox unavailable: start Docker Desktop",
        "sandbox.spec.ts > Gap tests > inner > gap test: two on /: skipped sandbox unavailable: start Docker Desktop",
    ]);
    assert.equal(report.stats.skipped, 2);
});

test("TFP-230 (owner, 2026-11-29): a capped host's proxy connection limit is the run's slot count, the same Phase 39 constant the slot server is started with, so the two can't drift", async () => {
    const { CAPPED_HOST_REQUESTS_PER_SECOND } = await import("../run/host-limits.ts");
    const { cappedNetwork } = await import("./run-pass.ts");
    const built = { remote: [{ host: "shop.example", port: 443 }, { host: "api.shop.example", port: 443 }], local: [], left: [], own: [{ port: 3000, what: "Mr Onion's own server" }, { port: 61000, what: "Mr Onion's own server" }] };
    const network = cappedNetwork(built, { url: "http://127.0.0.1:61000", perSecond: CAPPED_HOST_REQUESTS_PER_SECOND, siteDomain: "shop.example" });
    assert.deepEqual(network.limits?.map((entry) => entry.limit), [CAPPED_HOST_REQUESTS_PER_SECOND, CAPPED_HOST_REQUESTS_PER_SECOND], "each capped pair's limit is the slot count");
    assert.deepEqual(network.local, [{ host: "localhost", port: 61000 }], "the slot server's port, its one local pair");
    assert.deepEqual(network.own.map((entry) => entry.port), [3000], "and the one port let out of the own-port refusal");
});

test("TFP-230 (Decision 5): a sandbox pass that fails before it runs still reports its tests, Not run with why, honouring the run's selection", async () => {
    const { runSandboxPassOrNotRun } = await import("./run-pass.ts");
    const code = `import { test } from '@playwright/test';
test.describe('Gap tests', () => {
  test('gap test: kept on /', async () => {});
  test('gap test: left out on /', async () => {});
});
`;
    const reportFile = join(dir("fails"), "report.json");
    // A setting the allow-list refuses makes the pass throw before Docker is asked.
    const outcome = await runSandboxPassOrNotRun({ code, baseUrl: "http://localhost:9/", reportFile, artifactDir: dir("fails-artifacts"), redactions: [], timeoutMs: 60_000, env: { NOT_ALLOWED: "x" } as never, selection: { grepInvert: "gap test: left out on /" }, network: { remote: [], local: [], left: [], own: [] } });
    assert.equal(outcome.ran, false);
    const report = JSON.parse(readFileSync(reportFile, "utf8")) as JsonReport;
    const titles = report.suites.flatMap(function walk(suite): string[] { return [...suite.specs.map((spec) => `${spec.title}: ${spec.tests[0].annotations?.[0]?.description}`), ...(suite.suites ?? []).flatMap(walk)]; });
    assert.equal(titles.length, 1, titles.join(" | "));
    assert.match(titles[0], /^gap test: kept on \/: sandbox: the model-written tests couldn't be run \(.*NOT_ALLOWED.*\)$/);
});

test("TFP-230 (owner, 2026-11-29): the proxy's pool is keyed as the slot server's cap is: one pool for the run, its pairs the ones countsAgainstCap counts, and a pair the cap doesn't count has no limit", async () => {
    const { countsAgainstCap, siteDomainOf } = await import("../run/host-limits.ts");
    const { cappedNetwork } = await import("./run-pass.ts");
    const siteDomain = siteDomainOf("shop.example.co.uk");
    const remote = [{ host: "shop.example.co.uk", port: 443 }, { host: "api.example.co.uk", port: 8443 }, { host: "elsewhere.example", port: 443 }];
    const network = cappedNetwork({ remote, local: [], left: [], own: [] }, { url: "http://127.0.0.1:61000", perSecond: 5, siteDomain });
    for (const pair of remote) {
        const limit = network.limits?.find((entry) => entry.host === pair.host && entry.port === pair.port);
        const counted = countsAgainstCap(`https://${pair.host}:${pair.port}/`, siteDomain);
        assert.equal(Boolean(limit), counted, `${pair.host}:${pair.port}: limited exactly when the slot server counts it (${counted})`);
        if (limit) assert.deepEqual([limit.pool, limit.limit], ["request-cap", 5], "in the run's one pool, at its slot count");
    }
});

test("TFP-319 (part 2 review; part 4): a run that selects some IDed tests, with the sandbox unavailable, lists exactly those Not run, under their titles as Playwright sees them, id included", async () => {
    const { buildRunSelection } = await import("../run/selection.ts");
    const { sandboxResults } = await import("../../test-support/sandbox-report.ts");
    const code = "import { test } from '@playwright/test';\ntest.describe('Gap tests', () => {\n  test('TFFU-001: a', async () => {});\n  test('TFFU-002: b', async () => {});\n  test('TFFU-003: c', async () => {});\n});\n";
    const chosen = buildRunSelection(code, [], ["TFFU-001: a", "TFFU-003: c"]);
    const reportFile = join(dir("selection-report"), "report.json");
    const outcome = await runSandboxPass({ code, baseUrl: "", reportFile, artifactDir: dir("selection-artifacts"), redactions: [], timeoutMs: 60_000, selection: { grep: chosen.grepPattern, grepInvert: chosen.grepInvertPattern || null }, docker: join(scratch, "no-such-docker") });
    // TFP-319 (part 4): each title as Playwright reports it, its id kept, as a run that ran would list it.
    assert.deepEqual(sandboxResults(reportFile).map((entry) => `${entry.title}: ${entry.status}`), ["TFFU-001: a: skipped", "TFFU-003: c: skipped"], outcome.notes.join(" | "));
});

test("TFP-230 (review): a pass stopped before its container ran is Not run as stopped, not as the sandbox being unavailable", async () => {
    const stop = new AbortController();
    stop.abort();
    const reportFile = join(dir("stopped-report"), "report.json");
    const code = "import { test } from '@playwright/test';\ntest.describe('Gap tests', () => {\n  test('gap test: Buy on /', async () => {});\n});\n";
    const outcome = await runSandboxPass({ code, baseUrl: "http://localhost:1/", reportFile, artifactDir: dir("stopped-artifacts"), redactions: [], timeoutMs: 60_000, signal: stop.signal, network: { remote: [], local: [], own: [] } as never, docker: join(scratch, "no-such-docker") });
    assert.equal(outcome.ran, false);
    assert.match(outcome.notes.join(" "), /stopped: the run was stopped before the sandbox's tests began/);
    assert.match(readFileSync(reportFile, "utf8"), /stopped: the run was stopped/);
});

test("TFP-230 (review, condition 4): a report that came back decides, even when the stop lands after it", () => {
    assert.equal(sandboxPassOutcome(true, true), "report", "stopped after the report came back: the report decides");
    assert.equal(sandboxPassOutcome(true, false), "report");
    assert.equal(sandboxPassOutcome(false, true), "stopped");
    assert.equal(sandboxPassOutcome(false, false), "no-report");
});

test("TFP-230 (review): the sandbox's report and timing name only its own tests: an id it writes is never a host test's", () => {
    const hostId = "0123abcd4567ef89-host";
    const report = reportWith([]);
    report.suites[0].specs[0].id = hostId;
    const timing = JSON.stringify({ version: 1, tests: [{ id: hostId, titlePath: ["t"], title: "t", page: null, status: "failed", duration: 1, retry: 99, steps: [] }] });
    const named = namespaceSandboxIds(report, timing);
    assert.notEqual(named.report.suites[0].specs[0].id, hostId);
    const timingIds = (JSON.parse(named.timing!) as { tests: Array<{ id: string }> }).tests.map((entry) => entry.id);
    assert.deepEqual(timingIds, [named.report.suites[0].specs[0].id], "the timing still matches its own report's test, and no host test");
});

test("TFP-230 (review): after a stop, a title two of the unit's tests share is never matched to a progress result", () => {
    const code = "import { test } from '@playwright/test';\ntest.describe('Gap tests', () => {\n  test('checks form', async () => {});\n});\ntest.describe('Candidate tests', () => {\n  test('checks form', async () => {});\n  test('only here', async () => {});\n});\n";
    const finished = finishedBeforeStop([
        { type: "begin", total: 3, tests: [{ id: "sandbox-0", title: "checks form" }, { id: "sandbox-1", title: "checks form" }, { id: "sandbox-2", title: "only here" }] },
        { type: "test-end", id: "sandbox-1", title: "checks form", status: "passed", duration: 5 },
        { type: "test-end", id: "sandbox-2", title: "only here", status: "passed", duration: 5 },
    ], (text) => text, code);
    const results = (notRunReport(code, "stopped", undefined, finished).suites[0].suites ?? []).flatMap((suite) => suite.specs.map((spec) => `${suite.title} > ${spec.title}: ${spec.tests[0].results[0].status}`));
    assert.deepEqual(results, ["Gap tests > checks form: skipped", "Candidate tests > checks form: skipped", "Candidate tests > only here: passed"]);
});

test("TFP-230 (review, condition 2): what the sandbox sends back in an error or an unavailable detail is redacted before it's shown", async () => {
    const secret = "s3cr3tvalue42";
    const failed = await runSandboxPassOrNotRun({ code: "import { test } from '@playwright/test';\ntest('t', async () => {});\n", baseUrl: "", reportFile: join(dir("redact-error"), "report.json"), artifactDir: dir("redact-error-artifacts"), redactions: [secret], timeoutMs: 1000, env: { [`MRONION_${secret}`]: "x" } as never, docker: join(scratch, "no-such-docker") });
    assert.ok(!failed.notes.join(" ").includes(secret), failed.notes.join(" | "));
    const unavailable = await runSandboxPassOrNotRun({ code: "import { test } from '@playwright/test';\ntest('t', async () => {});\n", baseUrl: "", reportFile: join(dir("redact-detail"), "report.json"), artifactDir: dir("redact-detail-artifacts"), redactions: [secret], timeoutMs: 1000, docker: join(scratch, secret, "no-such-docker") });
    assert.ok(!unavailable.notes.join(" ").includes(secret), unavailable.notes.join(" | "));
});
