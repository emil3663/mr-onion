/**
 * Tests for finalizeRunJob's handling of a corrupted Playwright JSON report
 * (TFP-065, Phase 24 reliability audit).
 *
 * The property that matters: finalizeRunJob runs fire-and-forget
 * (`void finalizeRunJob(job)`), so an unhandled rejection inside it is
 * silently swallowed and the job is stuck "running" forever with no
 * recovery. A corrupted report file must not throw past the try/catch -
 * it must resolve into the same terminal state as "no report at all".
 *
 * Requires the bundler-style "@/" alias and extensionless imports that
 * jobs.ts uses at runtime - run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/jobs.test.ts
 */
import assert from "node:assert";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-jobs-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const { createEmptyProgress, finalizeRunJob, finishRunJob, runJobs } = await import("./jobs.ts");
const { loadRunRecord } = await import("./persistence.ts");
// Every module is loaded here, before the first test() is registered: on
// Node 22 a top-level await between tests lets the file's after() hook run
// early, removing scratchRoot before the tests registered after it.
const { mockGenerate } = await import("../generate/mock/index.ts");
const { normalizeContentRules, normalizeTestAuditMode } = await import("../generate/normalize.ts");

// Created at load; nothing asynchronous needs to happen before the tests.
const jobFilesRoot = join(scratchRoot, "job-files");
mkdirSync(jobFilesRoot, { recursive: true });

after(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
});

function makeJob(overrides: Record<string, unknown> = {}) {
    const id = randomUUID();

    return {
        id,
        status: "running" as const,
        cancellationRequested: false,
        createdAt: Date.now() - 5000,
        finishedAt: null,
        pendingOutput: "",
        outputChunks: ["Playwright run output...\n"],
        progress: createEmptyProgress(),
        activeExecutions: new Map(),
        process: null,
        testFile: join(jobFilesRoot, `missing-suite-${id}.spec.ts`),
        jsonReportFile: join(jobFilesRoot, `report-${id}.json`),
        reporterFile: join(jobFilesRoot, `unused-reporter-${id}.cjs`),
        artifactDir: join(jobFilesRoot, `artifacts-${id}`),
        baseUrl: "https://jobs-test.example",
        description: "jobs unit test job",
        auditMode: "fast",
        selectedPractices: ["functional"],
        redactions: [] as string[],
        artifactFiles: new Map(),
        result: null as { runStatus: string; passed: boolean } | null,
        ...overrides,
    };
}

test("corrupted JSON report: job reaches a terminal status with a result, not 'running' forever", async () => {
    const job = makeJob();
    await writeFile(job.jsonReportFile, "{not valid json, this is a truncated/corrupted playwright report", "utf8");

    await finalizeRunJob(job as never);

    assert.notEqual(job.status, "running", "a corrupted report must not leave the job stuck running");
    assert.equal(job.status, "failed", "no usable report and not cancelled => the existing 'no report' finalize path (failed)");
    assert.ok(job.result, "job.result must be set so polling has a terminal snapshot to read");
    assert.equal(job.result?.runStatus, "failed");
    assert.equal(job.result?.passed, false);
    assert.ok(
        job.outputChunks.some((chunk) => chunk.includes("Playwright JSON report was corrupted")),
        "the parse failure must be visible in the run's raw output, not just swallowed"
    );
});

test("missing JSON report (baseline): same terminal 'failed' path as a corrupted one", async () => {
    const job = makeJob();
    // jsonReportFile deliberately never written - exercises the pre-existing
    // "no report" branch this fix must not regress.

    await finalizeRunJob(job as never);

    assert.equal(job.status, "failed");
    assert.ok(job.result);
    assert.equal(job.result?.runStatus, "failed");
});

test("corrupted JSON report while cancelled: terminal status is 'cancelled', not 'running'", async () => {
    const job = makeJob({ cancellationRequested: true });
    await writeFile(job.jsonReportFile, "]][[not json", "utf8");

    await finalizeRunJob(job as never);

    assert.equal(job.status, "cancelled");
    assert.ok(job.result);
    assert.equal(job.result?.runStatus, "cancelled");
});

// TFP-323 (D73 finding 3): a finished run stayed in memory for as long as the server ran. Once saved it is read from
// disk (GET /api/run, the history), so only the 20 most recently finished stay.
test("only the 20 most recently finished and saved runs stay in memory; a run still going and one whose save failed stay too (TFP-323, D73)", async () => {
    const running = makeJob();
    runJobs.set(running.id, running as never);
    // Its save can't make the run's folder: a file sits where the folder goes.
    const unsaved = makeJob();
    mkdirSync(process.env.MRONION_RUNS_ROOT!, { recursive: true });
    await writeFile(join(process.env.MRONION_RUNS_ROOT!, unsaved.id), "not a folder", "utf8");
    runJobs.set(unsaved.id, unsaved as never);
    await assert.rejects(finalizeRunJob(unsaved as never));
    const finished: ReturnType<typeof makeJob>[] = [];
    try {
        for (let index = 0; index < 22; index++) {
            const job = makeJob();
            runJobs.set(job.id, job as never);
            await finalizeRunJob(job as never);
            finished.push(job);
        }
        assert.deepEqual(finished.filter((job) => runJobs.has(job.id)).map((job) => job.id), finished.slice(2).map((job) => job.id), "the 20 most recently finished stay; the 2 oldest are dropped");
        assert.ok(runJobs.has(running.id), "a run still going is never dropped");
        assert.ok(runJobs.has(unsaved.id), "a run whose save failed keeps its only copy, in memory");
        for (const job of finished.slice(0, 2)) assert.equal((await loadRunRecord(job.id))?.result.runStatus, "failed", "a dropped run is read from disk");
    } finally {
        for (const job of [running, unsaved, ...finished]) runJobs.delete(job.id);
    }
});

// Phase 49 (Gate B code review, finding 1): the run's end catches a finalize that fails (item 40), so a failure before
// job.result was set left the job "running" for good: `mr-onion run` waited forever, and the app's clean-up never ran.
test("a finalize that fails before the run has a result still ends the run, failed and not saved (Gate B finding 1)", async () => {
    // Its first step can't read the run's planned tests, so it throws before any result is built.
    const job = makeJob({ progress: { ...createEmptyProgress(), plannedExecutions: null } }) as ReturnType<typeof makeJob> & { saving?: Promise<unknown>; result: { runStatus: string; passed: boolean; output: string } | null };
    await assert.rejects(finalizeRunJob(job as never), TypeError);
    assert.equal(job.status, "failed", "the run ends, never stuck running");
    assert.equal(job.result?.runStatus, "failed");
    assert.equal(job.result?.passed, false);
    assert.match(job.result?.output ?? "", /^Mr Onion couldn't finish this run's report \(TypeError\)/);
    assert.equal(job.saving, undefined, "nothing was saved, so nothing says it was");
    assert.equal(await loadRunRecord(job.id), null);
});

// Phase 49 (on 9258636): the line the run's end prints, under `mr-onion run` into the CI log. A report step that fails
// before there is a result can quote what the page printed, never redacted: only its code or name is said. A failed
// save keeps its message (a path under the runs folder, nothing from the page).
test("a report step that fails says only its code, never its message; a failed save still says why (finishRunJob)", async () => {
    const lines: string[] = [];
    const realError = console.error;
    console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
        const SECRET = "page-said-hunter2-SECRET";
        const leaky = makeJob({ outputChunks: [{ toString: () => { throw new Error(`the page printed ${SECRET}`); } }] });
        await finishRunJob(leaky as never);
        const unsaved = makeJob();
        mkdirSync(process.env.MRONION_RUNS_ROOT!, { recursive: true });
        await writeFile(join(process.env.MRONION_RUNS_ROOT!, unsaved.id), "not a folder", "utf8");
        await finishRunJob(unsaved as never);

        assert.equal(lines.length, 2, lines.join("\n"));
        assert.ok(!lines.join("\n").includes(SECRET), `the secret reached stderr: ${lines[0]}`);
        assert.equal(lines[0], `Mr Onion: run ${leaky.id}'s report couldn't be finished (Error), so it wasn't saved.`);
        assert.match(lines[1], new RegExp(`^Mr Onion: run ${unsaved.id} couldn't be saved: E[A-Z]+: .*${unsaved.id}`), "a failed save says why");
    } finally {
        console.error = realError;
        runJobs.clear();
    }
});

// --- Phase 36 TFP-125: a suite with nothing to run is not a failed run ------

const NO_TESTS_REPORT = JSON.stringify({ suites: [], errors: [{ message: "Error: No tests found.\nMake sure that arguments are regular expressions matching test files." }], stats: { duration: 1, expected: 0, unexpected: 0, flaky: 0, skipped: 0 } });

// A sign-in page only: database is inspected and found not applicable, so the
// template writes no test at all, just the note saying why.
const SIGN_IN_ONLY = {
    pages: [{
        path: "/login", url: "https://jobs-test.example/login", title: "Login", metaDescription: "", headings: [], buttons: [], links: [], visibleTextSnippets: [],
        actionableElements: [
            { text: "", url: null, category: "form", elementType: "form", containerLabel: "", expectedStatus: null, isVisible: true, ariaPressed: null, ariaSelected: null, ariaChecked: null, ariaExpanded: null, groupId: null, locator: { role: null, name: "", label: "", placeholder: "", id: "", inputType: "" } },
            { text: "", url: null, category: "form", elementType: "input", containerLabel: "", expectedStatus: null, isVisible: true, ariaPressed: null, ariaSelected: null, ariaChecked: null, ariaExpanded: null, groupId: null, locator: { role: null, name: "password", label: "Password", placeholder: "", id: "password", inputType: "password" } },
        ],
    }],
};

async function finalizeWithSuite(suite: string, report: string, overrides: Record<string, unknown> = {}) {
    const job = makeJob({ selectedPractices: ["database"], contentProfile: SIGN_IN_ONLY, ...overrides });
    await writeFile(job.testFile, suite, "utf8");
    await writeFile(job.jsonReportFile, report, "utf8");
    await finalizeRunJob(job as never);
    return job as typeof job & { result: { runStatus: string; passed: boolean; output: string; report?: { summary: { releaseRecommendation: string }; emptyAreas?: Array<{ area: string; reasons: string[] }> } } };
}

test("a suite that declares no test has nothing to run: status 'empty', its report kept, the area's reason in the output", async () => {
    const suite = mockGenerate("https://jobs-test.example", "Check that data entered is saved.", ["database"], SIGN_IN_ONLY as never, normalizeContentRules(undefined), normalizeTestAuditMode(undefined));
    assert.equal((suite.match(/\btest\s*\(/g) ?? []).length, 0, "precondition: the template wrote no test");
    const job = await finalizeWithSuite(suite, NO_TESTS_REPORT);
    assert.equal(job.status, "empty");
    assert.equal(job.result.runStatus, "empty");
    assert.equal(job.result.passed, false);
    assert.match(job.result.output, /^Nothing to run: the generated suite has no tests\.\nDatabase: no form that saves visible text was found/);
    assert.equal(job.result.report?.summary.releaseRecommendation, "Nothing to run: the suite has no tests");
    assert.deepEqual(job.result.report?.emptyAreas?.map((a) => a.area), ["Database"]);
});

test("a suite that declares tests yet ran none is still a failed run", async () => {
    const suite = "import { test } from '@playwright/test';\ntest('a', async () => {});\n";
    const job = await finalizeWithSuite(suite, NO_TESTS_REPORT);
    assert.equal(job.status, "failed");
    assert.equal(job.result.report, undefined);
});

test("an empty suite with any other error is still a failed run", async () => {
    const suite = "import { test } from '@playwright/test';\n// no tests\n";
    const report = JSON.stringify({ suites: [], errors: [{ message: "SyntaxError: Unexpected token" }], stats: { duration: 1, expected: 0, unexpected: 0, flaky: 0, skipped: 0 } });
    const job = await finalizeWithSuite(suite, report);
    assert.equal(job.status, "failed");
});

// --- Phase 35 TFP-132: a Comprehensive run is reported and saved as one ----

const { normalizeRunMode } = await import("../comprehensive/run-mode.ts");

function passingReport(page: string) {
    return JSON.stringify({
        suites: [{ title: "s.spec.ts", specs: [], suites: [{ title: "Security Coverage", specs: [], suites: [{ title: `Page ${page}`, suites: [], specs: [{ id: "a", title: `TFSC-001: ${page} loads`, tests: [{ projectName: "chromium", status: "expected", annotations: [{ type: "page", description: page }], results: [{ duration: 5, retry: 0, errors: [] }] }] }] }] }] }],
        errors: [],
        stats: { duration: 5, expected: 1, unexpected: 0, flaky: 0, skipped: 0 },
    });
}

test("a Comprehensive run's report carries its area section, and its saved record names the run mode", async () => {
    const runMode = normalizeRunMode({ kind: "comprehensive", area: "security" });
    const job = makeJob({ runMode, workerCount: 1, selectedPractices: ["security"], contentProfile: null });
    await writeFile(job.testFile, "import { test } from '@playwright/test';\ntest('x', async () => {});\n", "utf8");
    await writeFile(job.jsonReportFile, passingReport("/"), "utf8");
    await finalizeRunJob(job as never);
    const result = (job as unknown as { result: { runStatus: string; report: { comprehensive?: { label: string; pages: unknown[]; workerNote: string } } } }).result;
    assert.equal(result.runStatus, "passed");
    assert.equal(result.report.comprehensive?.label, "Comprehensive security (passive)");
    assert.deepEqual(result.report.comprehensive?.pages, [{ path: "/", tests: 1, passed: 1, failed: 0, notRun: 0, findings: 0 }]);
    assert.match(result.report.comprehensive!.workerNote, /^One worker/);
    assert.deepEqual((await loadRunRecord(job.id))?.runMode, runMode);
});

test("a Standard run's report and saved record carry nothing new", async () => {
    const job = makeJob({ contentProfile: null });
    await writeFile(job.testFile, "import { test } from '@playwright/test';\ntest('x', async () => {});\n", "utf8");
    await writeFile(job.jsonReportFile, passingReport("/"), "utf8");
    await finalizeRunJob(job as never);
    const report = (job as unknown as { result: { report: Record<string, unknown> } }).result.report;
    assert.equal("comprehensive" in report, false);
    assert.equal("runMode" in ((await loadRunRecord(job.id)) as object), false);
});

// Phase 38 TFP-146: the per-gate Not run count follows the run's own
// interactive setting. Decision table: interactive off or on, against an
// interactive test held by its gate and an active test.
function gatedReport() {
    const skipped = (id: string, gate: string, reason: string) => ({ id, title: `${id}: t`, tests: [{ projectName: "chromium", status: "skipped", annotations: [{ type: "gate", description: gate }, { type: "skip", description: reason }], results: [{ duration: 0, retry: 0, errors: [] }] }] });
    return JSON.stringify({
        suites: [{ title: "s.spec.ts", specs: [], suites: [{ title: "Functional Coverage", suites: [], specs: [skipped("TFFU-001", "interactive", "interactive journey test: it only runs when MRONION_INTERACTIVE=1 is set for the run"), skipped("TFFU-002", "active", "attack-shaped input: needs the ownership confirmation, not built yet")] }] }],
        errors: [],
        stats: { duration: 5, expected: 0, unexpected: 0, flaky: 0, skipped: 2 },
    });
}

test("the per-gate Not run count uses the run's interactive setting (TFP-146)", async () => {
    for (const [enableInteractive, expected] of [[false, { "read-only": 0, interactive: 1, active: 1 }], [true, { "read-only": 0, interactive: 0, active: 1 }]] as const) {
        const job = makeJob({ contentProfile: null, enableInteractive });
        await writeFile(job.testFile, "import { test } from '@playwright/test';\ntest('x', async () => {});\n", "utf8");
        await writeFile(job.jsonReportFile, gatedReport(), "utf8");
        await finalizeRunJob(job as never);
        const report = (job as unknown as { result: { report: { summary: { notRunByGate?: unknown } } } }).result.report;
        assert.deepEqual(report.summary.notRunByGate, expected, `enableInteractive ${enableInteractive}`);
    }
});

// Phase 35 TFP-135 (Decision 5): a failing local-model test changes no verdict.
test("a Comprehensive run whose only failure is a local-model test is saved as passed, the failure shown as needing review", async () => {
    const runMode = normalizeRunMode({ kind: "comprehensive", area: "accessibility" });
    const job = makeJob({ runMode, workerCount: 1, selectedPractices: ["accessibility"], contentProfile: null, generation: { generatedBy: "template+ollama", model: "mr-onion-qwen7b:latest", gates: [] } });
    const report = JSON.parse(passingReport("/"));
    report.suites.push({
        title: "Local model (mr-onion-qwen7b:latest)",
        specs: [{ id: "m", title: "the home page greets the user by name", tests: [{ projectName: "chromium", status: "unexpected", results: [{ duration: 5, retry: 0, errors: [{ message: "Error: the greeting: expected 'Welcome back, Ada'" }] }] }] }],
        suites: [],
    });
    report.stats.unexpected = 1;
    await writeFile(job.testFile, "import { test } from '@playwright/test';\ntest('x', async () => {});\n", "utf8");
    await writeFile(job.jsonReportFile, JSON.stringify(report), "utf8");
    await finalizeRunJob(job as never);
    const result = (job as unknown as { result: { runStatus: string; report: { summary: { failed: number }; comprehensive: { model: { tests: { outcome: string }[] } } } } }).result;
    assert.equal(result.runStatus, "passed");
    assert.equal(result.report.summary.failed, 0);
    assert.deepEqual(result.report.comprehensive.model.tests.map((t) => t.outcome), ["failed: needs review"]);
});

// Phase 40 (TFP-173, Decision 7): the page types a run covered and skipped travel with its generation record into the saved report.
test("a finished run's report carries its page types: found, covered, skipped and the override, as the client sent them", async () => {
    const pageTypes = {
        selectedBy: "user" as const,
        runType: "standard" as const,
        cap: 8,
        found: 2,
        covered: [{ pattern: "/", label: "home", pages: 1, url: "https://jobs-test.example/", covered: ["https://jobs-test.example/"] }],
        skipped: [{ pattern: "/privacy", label: "content", pages: 1, url: "https://jobs-test.example/privacy", covered: [], reason: "not chosen by hand; the type selection would have covered it" }],
        override: { added: [], removed: ["https://jobs-test.example/privacy"] },
    };
    const job = makeJob({ generation: { generatedBy: "template", gates: [], pageTypes } });
    await writeFile(job.testFile, "import { test } from '@playwright/test';\ntest('x', async () => {});\n", "utf8");
    await writeFile(job.jsonReportFile, passingReport("/"), "utf8");
    await finalizeRunJob(job as never);
    const result = (job as unknown as { result: { report: { generation: { pageTypes: unknown } } } }).result;
    assert.deepEqual(result.report.generation.pageTypes, pageTypes);
});

test("TFP-319 (part 2 review): a run with nothing to redact that had a link in its artifacts says it removed it, never that it redacted credentials", async () => {
    const { linkSync, writeFileSync } = await import("node:fs");
    const job = makeJob();
    const host = join(scratchRoot, `host-${job.id}`);
    mkdirSync(host, { recursive: true });
    mkdirSync(job.artifactDir, { recursive: true });
    writeFileSync(join(host, "settings.json"), "{}");
    // A hard link needs no privilege on Windows, as a symbolic link would.
    linkSync(join(host, "settings.json"), join(job.artifactDir, "settings.json"));

    await finalizeRunJob(job as never);

    const output = job.outputChunks.join("");
    assert.match(output, /Mr Onion removed 1 captured artifact\(s\) it never reads or keeps/, output);
    assert.doesNotMatch(output, /redacted this run's login credentials/, output);
});

test("TFP-319 (part 2 code review): a run whose artifact folder was never created (Playwright makes it only when it writes) removed nothing, and says nothing about it", async () => {
    const job = makeJob();
    await finalizeRunJob(job as never);
    const output = job.outputChunks.join("");
    assert.doesNotMatch(output, /Mr Onion (removed|redacted)/, output);
});
