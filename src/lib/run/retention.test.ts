/**
 * Phase 49 (TFP-325): the evidence retention rule (src/lib/run/retention.ts).
 *
 * MRONION_RUNS_ROOT points RUNS_ROOT at a fresh temporary folder, emptied before each test: nothing here reads or
 * writes the real runs/. Runs are written straight to disk as the app saves them (src/test-support/saved-runs.ts),
 * so the rule is tested on the same shape it will meet.
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/retention.test.ts
 */
import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import fsPromises, { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { RunSpec, TestSpec } from "../../test-support/saved-runs.ts";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-retention-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const { clearOldEvidence, clearRunEvidence, decideRetention, summarizeRetention } = await import("./retention.ts");
const { readSavedRuns } = await import("./saved-run-reader.ts");
const { RUNS_ROOT, loadRunRecord, setRunPinned } = await import("./persistence.ts");
const { DAY, NOW, decide, emptyRunsRootBeforeEach, evidenceOf, saveRun } = await import("../../test-support/saved-runs.ts");

after(() => rmSync(scratchRoot, { recursive: true, force: true }));
emptyRunsRootBeforeEach();

// ---- Acceptance criteria 1: the rule ----

test("a run 29 days old keeps its evidence; the same run at 31 days loses it", async () => {
    const old = await saveRun({ daysOld: 0, finishedAt: new Date(NOW).toISOString(), tests: [{ title: "save works", status: "Failed", file: "on disk" }] });
    // A newer run of the same suite shows it fixed, so only the age decides.
    const fixed = await saveRun({ finishedAt: new Date(NOW + DAY).toISOString(), tests: [{ title: "save works", status: "Passed" }] });
    assert.equal((await decide([old, fixed], NOW + 29 * DAY)).get(old), "under 30 days");
    assert.equal((await decide([old, fixed], NOW + 31 * DAY)).get(old), "clear");
});

test("three runs over 30 days old show the same unfixed failure: only the newest keeps its evidence", async () => {
    const runs = [];
    for (const daysOld of [60, 50, 40]) runs.push(await saveRun({ daysOld, tests: [{ title: "cart total wrong", status: "Failed", file: "on disk" }] }));
    const decided = await decide(runs);
    assert.deepEqual(runs.map((run) => decided.get(run)), ["clear", "clear", "newest evidence of an unfixed failure"]);
});

test("a run holding the newest evidence of one failure and a repeat of another is kept", async () => {
    const oldest = await saveRun({ daysOld: 60, tests: [{ title: "B", status: "Failed", file: "on disk" }] });
    const both = await saveRun({ daysOld: 50, tests: [{ title: "A", status: "Failed", file: "on disk" }, { title: "B", status: "Failed", file: "on disk" }] });
    const newerB = await saveRun({ daysOld: 40, tests: [{ title: "B", status: "Failed", file: "on disk" }] });
    const decided = await decide([oldest, both, newerB]);
    assert.equal(decided.get(both), "newest evidence of an unfixed failure", "A's newest evidence");
    assert.equal(decided.get(newerB), "newest evidence of an unfixed failure", "B's newest evidence");
    assert.equal(decided.get(oldest), "clear", "an older repeat of B");
});

test("a failure that passed in the newest run protects nothing; absent, Not run, Blocked or Flaky there, it still protects", async () => {
    const cases: Array<[string, TestSpec[], string]> = [
        ["passed", [{ title: "login works", status: "Passed" }], "clear"],
        ["absent", [{ title: "another test", status: "Passed" }], "newest evidence of an unfixed failure"],
        ["Not run", [{ title: "login works", status: "Not run" }], "newest evidence of an unfixed failure"],
        ["Blocked", [{ title: "login works", status: "Blocked" }], "newest evidence of an unfixed failure"],
        ["Flaky", [{ title: "login works", status: "Flaky" }], "newest evidence of an unfixed failure"],
        // Review item 1: a title that both passed and failed in the newest run is not fixed.
        ["passed and failed", [{ title: "login works", status: "Passed" }, { title: "login works", status: "Failed" }], "newest evidence of an unfixed failure"],
    ];
    for (const [name, newestTests, expected] of cases) {
        const site = `https://case-${randomUUID()}.example`;
        const failing = await saveRun({ site, daysOld: 40, tests: [{ title: "login works", status: "Failed", file: "on disk" }] });
        const newest = await saveRun({ site, daysOld: 35, tests: newestTests });
        assert.equal((await decide([failing, newest])).get(failing), expected, name);
    }
});

test("review test 11: a newer failing run with a file list but no files doesn't replace the older run that has them", async () => {
    const withFiles = await saveRun({ daysOld: 50, tests: [{ title: "checkout fails", status: "Failed", file: "on disk" }] });
    // Its record lists a file for the failure, but nothing is on disk (an archived run, a copied-in baseline).
    const listedOnly = await saveRun({ daysOld: 40, tests: [{ title: "checkout fails", status: "Failed", file: "listed" }, { title: "other", status: "Failed", file: "on disk" }] });
    const decided = await decide([withFiles, listedOnly]);
    assert.equal(decided.get(withFiles), "newest evidence of an unfixed failure");
});

test("review test 12: the same title failing on two sites: each site keeps its own", async () => {
    const siteA = await saveRun({ site: "https://a.example", daysOld: 50, tests: [{ title: "usability: on [input] uses non-generic guidance text", status: "Failed", file: "on disk" }] });
    const siteB = await saveRun({ site: "https://b.example", daysOld: 40, tests: [{ title: "usability: on [input] uses non-generic guidance text", status: "Failed", file: "on disk" }] });
    const decided = await decide([siteA, siteB]);
    assert.equal(decided.get(siteA), "newest evidence of an unfixed failure", "site A's only evidence");
    assert.equal(decided.get(siteB), "newest evidence of an unfixed failure");
});

// Moved from persistence.test.ts's sweep decision table (TFP-198, Decision 2): which runs are one suite.
test("one suite: the same site, areas in any order and run type; other areas, or Comprehensive against Standard, are another", async () => {
    const SAME = ["functional", "accessibility"];
    const columns: Array<[string, Partial<RunSpec>, string]> = [
        ["areas in another order", { practices: ["accessibility", "functional"] }, "clear"],
        ["different areas (GitHub issue #2: a link audit never ran the test)", { practices: ["links"] }, "newest evidence of an unfixed failure"],
        ["Comprehensive against Standard", { runMode: { kind: "comprehensive", area: "accessibility", level: null, pageCap: 20 } }, "newest evidence of an unfixed failure"],
    ];
    for (const [name, newer, expected] of columns) {
        const site = `https://suite-${randomUUID()}.example`;
        const failing = await saveRun({ site, practices: SAME, daysOld: 40, tests: [{ title: "save button works", status: "Failed", file: "on disk" }] });
        const passing = await saveRun({ site, practices: SAME, daysOld: 35, ...newer, tests: [{ title: "save button works", status: "Passed" }] });
        assert.equal((await decide([failing, passing])).get(failing), expected, name);
    }
});

test("review item 1: the audit mode, the interactive switch and the login make another suite; the browser another failure", async () => {
    const variants: Array<[string, Partial<RunSpec>]> = [
        ["login", { login: { loginUrl: "https://shop.example/login", usernameEnv: "SHOP_USER" } }],
        ["audit mode", { auditMode: "comprehensive" }],
        ["interactive", { interactive: true }],
    ];
    for (const [name, variant] of variants) {
        const site = `https://variant-${randomUUID()}.example`;
        const failing = await saveRun({ site, daysOld: 40, ...variant, tests: [{ title: "account page loads", status: "Failed", file: "on disk" }] });
        const passingElsewhere = await saveRun({ site, daysOld: 35, tests: [{ title: "account page loads", status: "Passed" }] });
        assert.equal((await decide([failing, passingElsewhere])).get(failing), "newest evidence of an unfixed failure", name);
    }
    const site = `https://browsers-${randomUUID()}.example`;
    const firefox = await saveRun({ site, daysOld: 40, tests: [{ title: "menu opens", status: "Failed", browser: "firefox", file: "on disk" }] });
    const chromiumPasses = await saveRun({ site, daysOld: 35, tests: [{ title: "menu opens", status: "Passed", browser: "chromium" }] });
    assert.equal((await decide([firefox, chromiumPasses])).get(firefox), "newest evidence of an unfixed failure", "browser");
});

test("a pinned run is kept at any age", async () => {
    const pinned = await saveRun({ daysOld: 400, pinned: true, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    const fixed = await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    assert.equal((await decide([pinned, fixed])).get(pinned), "pinned");
});

test("review item 3: a finishedAt that is unreadable or in the future is kept, and never its suite's newest", async () => {
    const unreadable = await saveRun({ finishedAt: "not a date", tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    const future = await saveRun({ finishedAt: new Date(NOW + 365 * DAY).toISOString(), tests: [{ title: "y", status: "Passed" }] });
    const failingY = await saveRun({ daysOld: 40, tests: [{ title: "y", status: "Failed", file: "on disk" }] });
    const decided = await decide([unreadable, future, failingY]);
    assert.equal(decided.get(unreadable), "finished at unreadable or in the future");
    // The future run's pass doesn't count as the newest: y's only evidence stays.
    assert.equal(decided.get(failingY), "newest evidence of an unfixed failure");
});

test("review item 7: a run whose record lists a file still outside evidence/ (a failed move) is kept", async () => {
    const leftBehind = join(scratchRoot, ".playwright-runs", `artifacts-${randomUUID()}`, "trace.zip");
    await mkdir(join(leftBehind, ".."), { recursive: true });
    await writeFile(leftBehind, "trace");
    const run = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }], extraArtifactPaths: [leftBehind] });
    const fixed = await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    assert.equal((await decide([run, fixed])).get(run), "evidence outside its folder");
    assert.equal((await clearRunEvidence(run, NOW)).cleared, false);
    assert.ok(existsSync(leftBehind), "the file outside is never touched");
});

test("after a clean-up, the report, the suite and the record's results are as before; only the clean-up's fields change", async () => {
    const run = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    const before = await loadRunRecord(run);
    const suiteBefore = await readFile(join(RUNS_ROOT, run, "suite.spec.ts"), "utf8");
    const cleared = await clearRunEvidence(run, NOW);
    assert.deepEqual({ cleared: cleared.cleared, bytesFreed: cleared.bytesFreed, bytesLeft: cleared.bytesLeft }, { cleared: true, bytesFreed: 1000, bytesLeft: 0 });
    assert.equal(existsSync(evidenceOf(run)), false);
    const afterRecord = await loadRunRecord(run);
    assert.deepEqual(afterRecord, { ...before, retention: "archived", artifactFiles: {} });
    assert.equal(await readFile(join(RUNS_ROOT, run, "suite.spec.ts"), "utf8"), suiteBefore);
});

test("review item 8: a pin set after the rule decided wins; the run is read again just before its delete", async () => {
    const run = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    const fixed = await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    assert.equal((await decide([run, fixed])).get(run), "clear");
    await setRunPinned(run, true);
    const cleared = await clearRunEvidence(run, NOW);
    assert.equal(cleared.cleared, false);
    assert.equal(cleared.skipped, "pinned");
    assert.ok(existsSync(join(evidenceOf(run), "test-0", "test-failed-1.png")));
});

// Gate B code review, finding 3: the clear read the record, then deleted; a pin answered in between was told "pinned"
// while its evidence went. Pins and the clean-up's record writes also each read, then wrote, so one could undo the other.
test("a pin that answers while a clear is under way is never told it pinned evidence that then goes (Gate B finding 3)", async () => {
    const run = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Passed", file: "on disk" }] });
    const realRm = fsPromises.rm;
    let pin: Promise<unknown> = Promise.resolve();
    let evidenceWhenPinAnswered: boolean | null = null;
    fsPromises.rm = (async (path: Parameters<typeof realRm>[0], ...rest: unknown[]) => {
        if (String(path).endsWith("evidence")) {
            pin = setRunPinned(run, true).then((record) => {
                evidenceWhenPinAnswered = record ? existsSync(evidenceOf(run)) : null;
            });
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return (realRm as (...args: unknown[]) => Promise<void>)(path, ...rest);
    }) as typeof realRm;
    syncBuiltinESMExports();
    try {
        await clearRunEvidence(run, NOW);
    } finally {
        fsPromises.rm = realRm;
        syncBuiltinESMExports();
    }
    await pin;
    assert.ok(evidenceWhenPinAnswered !== null, "the pin was written");
    assert.equal(evidenceWhenPinAnswered, existsSync(evidenceOf(run)), "evidence there when the pin answered is still there");
    const record = await loadRunRecord(run);
    assert.equal(record?.pinned, true, "the pin stays");
    assert.equal(record?.retention, existsSync(evidenceOf(run)) ? "full" : "archived", "the record says what the disk holds");
});

test("clearOldEvidence applies the rule to the folder and says what it cleared; the preview's counts match", async () => {
    const repeat = await saveRun({ daysOld: 60, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    const newest = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    const young = await saveRun({ daysOld: 5, tests: [{ title: "z", status: "Failed", file: "on disk" }] });
    const preview = summarizeRetention(decideRetention(await readSavedRuns(), NOW));
    assert.deepEqual({ clear: preview.clear, keptNewest: preview.keptNewest }, { clear: { runs: 1, bytes: 1000 }, keptNewest: { runs: 1, bytes: 1000 } });
    assert.match(preview.fingerprint, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(preview).includes("shop.example") && !JSON.stringify(preview).includes(repeat), "the summary names no site or run");
    assert.deepEqual(await clearOldEvidence(NOW), { clearedRuns: 1, clearedBytes: 1000, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0, notRead: 0, evidenceUnreadable: 0, marked: 0 });
    assert.equal(existsSync(evidenceOf(repeat)), false);
    assert.ok(existsSync(evidenceOf(newest)) && existsSync(evidenceOf(young)));
});

// ---- Added at TFP-325's verification: the rule (review items 21 to 23) ----

test("review item 21: a record shaped wrong (execution an object, holding null, artifacts a string) is kept; the rest are judged", async (t) => {
    type Shaped = { result: { report: { execution: unknown } } };
    const executionOf = (record: Shaped) => record.result.report.execution as Array<Record<string, unknown> | null>;
    const shapes: Record<string, (record: Shaped) => void> = {
        "execution an object": (record) => { record.result.report.execution = { not: "a list" }; },
        "execution holding null": (record) => { executionOf(record).push(null); },
        "artifacts a string": (record) => { executionOf(record)[0]!.artifacts = "a string"; },
    };
    for (const [shape, reshape] of Object.entries(shapes)) await t.test(shape, async () => {
        await rm(RUNS_ROOT, { recursive: true, force: true });
        await mkdir(RUNS_ROOT, { recursive: true });
        const odd = await saveRun({ daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
        const path = join(RUNS_ROOT, odd, "run.json");
        const record = JSON.parse(await readFile(path, "utf8"));
        reshape(record);
        await writeFile(path, JSON.stringify(record), "utf8");
        const clearable = await saveRun({ site: "https://other.example", daysOld: 40, tests: [{ title: "b", status: "Failed", file: "on disk" }] });
        await saveRun({ site: "https://other.example", daysOld: 35, tests: [{ title: "b", status: "Passed" }] });
        const decided = await decide(await readdir(RUNS_ROOT));
        assert.equal(decided.get(odd), "unreadable");
        assert.equal(decided.get(clearable), "clear");
    });
});

test("review item 22: a newer failing run with only error-context.md doesn't replace an older one with a video", async () => {
    const withVideo = await saveRun({ daysOld: 50, tests: [{ title: "pay", status: "Failed", file: "on disk", kind: "video" }] });
    const contextOnly = await saveRun({ daysOld: 40, tests: [{ title: "pay", status: "Failed", file: "on disk", kind: "error-context" }] });
    const decided = await decide([withVideo, contextOnly]);
    assert.equal(decided.get(withVideo), "newest evidence of an unfixed failure");
    assert.equal(decided.get(contextOnly), "clear");
});

test("review item 23: two newest runs with the same finishedAt, one passed and one failed: not fixed, in either folder order", async (t) => {
    // Subtests: the file's beforeEach empties RUNS_ROOT before each, so each saves its own runs.
    for (const passedFirst of [true, false]) {
        await t.test(passedFirst ? "passed first" : "failed first", async () => {
            const finishedAt = new Date(NOW - 35 * DAY).toISOString();
            const older = await saveRun({ daysOld: 50, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
            const passed = await saveRun({ finishedAt, tests: [{ title: "pay", status: "Passed" }] });
            const failed = await saveRun({ finishedAt, tests: [{ title: "pay", status: "Failed" }] });
            const order = passedFirst ? [older, passed, failed] : [older, failed, passed];
            assert.equal((await decide(order)).get(older), "newest evidence of an unfixed failure");
        });
    }
});
