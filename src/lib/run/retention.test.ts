/**
 * Phase 49 (TFP-325): the evidence retention rule and the delete (src/lib/run/retention.ts).
 *
 * MRONION_RUNS_ROOT points RUNS_ROOT at a fresh temporary folder, emptied before each test: nothing here reads or
 * writes the real runs/. Runs are written straight to disk as the app saves them, so the rule is tested on the same
 * shape it will meet, attacks included (a run.json that names another run, links and junctions, a file held open).
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/retention.test.ts
 */
import assert from "node:assert";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { chmod, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { after, beforeEach, test } from "node:test";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-retention-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const { clearOldEvidence, clearRunEvidence, decideRetention, readSavedRun, readSavedRuns, summarizeRetention } = await import("./retention.ts");
const { RUNS_ROOT, loadRunRecord, setRunPinned, recordRunVerdict, markRunAccessed } = await import("./persistence.ts");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-22T14:00:00Z");
/** Real junctions on Windows (the review asked for them); a directory link elsewhere. */
const LINK_TYPE = process.platform === "win32" ? "junction" : "dir";

after(() => rmSync(scratchRoot, { recursive: true, force: true }));
beforeEach(async () => {
    await rm(RUNS_ROOT, { recursive: true, force: true });
    await mkdir(RUNS_ROOT, { recursive: true });
});

type Status = "Passed" | "Failed" | "Blocked" | "Flaky" | "Not run";
interface TestSpec {
    title: string;
    status: Status;
    browser?: string;
    /** "on disk": listed and written under evidence/; "listed": in the record only; absent: no file. */
    file?: "on disk" | "listed";
}
interface RunSpec {
    folder?: string;
    /** The runId inside run.json; the folder's name unless an attack says otherwise. */
    runId?: string;
    site?: string;
    practices?: string[];
    auditMode?: string;
    interactive?: boolean;
    login?: { loginUrl: string; usernameEnv: string } | null;
    runMode?: unknown;
    daysOld?: number;
    finishedAt?: string;
    pinned?: boolean;
    tests: TestSpec[];
    /** Extra files the record lists, by path, e.g. outside the run's folder. */
    extraArtifactPaths?: string[];
}

/** Writes runs/<folder>/ as persistRunJob leaves it: run.json, suite.spec.ts and evidence/ when there are files. */
async function saveRun(spec: RunSpec): Promise<string> {
    const folder = spec.folder ?? randomUUID();
    const dir = join(RUNS_ROOT, folder);
    await mkdir(dir, { recursive: true });
    const artifactFiles: Record<string, { filePath: string; fileName: string; contentType: string }> = {};
    const execution = [];
    for (const [index, testSpec] of spec.tests.entries()) {
        const artifactId = `artifact-${index}`;
        const artifacts = [];
        if (testSpec.file) {
            const filePath = join(dir, "evidence", `test-${index}`, "test-failed-1.png");
            artifactFiles[artifactId] = { filePath, fileName: "test-failed-1.png", contentType: "image/png" };
            artifacts.push({ artifactId, filePath: join(scratchRoot, ".playwright-runs", "old.png"), fileName: "test-failed-1.png", label: "Screenshot", artifactType: "screenshot", contentType: "image/png" });
            if (testSpec.file === "on disk") {
                await mkdir(join(dir, "evidence", `test-${index}`), { recursive: true });
                await writeFile(filePath, Buffer.alloc(1000, 1));
            }
        }
        execution.push({ id: `t${index}`, title: testSpec.title, browser: testSpec.browser ?? "chromium", status: testSpec.status, artifacts, suite: "s", area: "Functional", description: "", interactionType: null, duration: 1, remarks: "", rawMessage: "", reproductionSteps: [], order: index });
    }
    for (const [index, path] of (spec.extraArtifactPaths ?? []).entries()) {
        artifactFiles[`extra-${index}`] = { filePath: path, fileName: "x", contentType: "text/plain" };
    }
    const finishedAt = spec.finishedAt ?? new Date(NOW - (spec.daysOld ?? 40) * DAY).toISOString();
    const record = {
        runId: spec.runId ?? folder,
        baseUrl: spec.site ?? "https://shop.example",
        description: "",
        selectedPractices: spec.practices ?? ["functional"],
        auditMode: spec.auditMode ?? "fast",
        createdAt: finishedAt,
        finishedAt,
        pinned: spec.pinned ?? false,
        retention: "full",
        lastAccessedAt: null,
        result: { runId: folder, runStatus: "failed", passed: false, output: "", duration: 1, report: { execution } },
        artifactFiles,
        contentProfile: null,
        enableInteractive: spec.interactive ?? false,
        login: spec.login ?? null,
        ...(spec.runMode ? { runMode: spec.runMode } : {}),
    };
    await writeFile(join(dir, "run.json"), JSON.stringify(record, null, 2), "utf8");
    await writeFile(join(dir, "suite.spec.ts"), `// suite of ${folder}\n`, "utf8");
    return folder;
}

/** The rule over the given folders: folder -> "clear" or the reason it's kept. */
async function decide(folders: string[], now = NOW) {
    const runs = (await Promise.all(folders.map((folder) => readSavedRun(folder)))).filter((run) => run !== null);
    return new Map(decideRetention(runs, now).map((decision) => [decision.runId, decision.action === "clear" ? "clear" : decision.reason]));
}

const evidenceOf = (folder: string) => join(RUNS_ROOT, folder, "evidence");
const fileBytes = (path: string) => readFile(path).then((bytes) => bytes.toString("base64"), () => null);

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

test("clearOldEvidence applies the rule to the folder and says what it cleared; the preview's counts match", async () => {
    const repeat = await saveRun({ daysOld: 60, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    const newest = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    const young = await saveRun({ daysOld: 5, tests: [{ title: "z", status: "Failed", file: "on disk" }] });
    const preview = summarizeRetention(decideRetention(await readSavedRuns(), NOW));
    assert.deepEqual({ clear: preview.clear, keptNewest: preview.keptNewest }, { clear: { runs: 1, bytes: 1000 }, keptNewest: { runs: 1, bytes: 1000 } });
    assert.match(preview.fingerprint, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(preview).includes("shop.example") && !JSON.stringify(preview).includes(repeat), "the summary names no site or run");
    assert.deepEqual(await clearOldEvidence(NOW), { clearedRuns: 1, clearedBytes: 1000, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0 });
    assert.equal(existsSync(evidenceOf(repeat)), false);
    assert.ok(existsSync(evidenceOf(newest)) && existsSync(evidenceOf(young)));
});

// ---- The attacks (record: "Invariants and attacks"; review items 4 to 6) ----

test("attack 1: a run.json whose runId names another run: the other run's evidence and run.json are untouched", async () => {
    const victim = await saveRun({ daysOld: 10, tests: [{ title: "v", status: "Failed", file: "on disk" }] });
    const attacker = await saveRun({ runId: victim, daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "a", status: "Passed" }] });
    const victimJson = await fileBytes(join(RUNS_ROOT, victim, "run.json"));

    assert.equal((await decide([attacker])).get(attacker), "not its folder", "not judged");
    const cleared = await clearRunEvidence(attacker, NOW);
    assert.equal(cleared.cleared, false, "not cleared");
    await clearOldEvidence(NOW);
    // Review item 4: no writer writes a record into another run's folder.
    await setRunPinned(attacker, true);
    await markRunAccessed(attacker);
    await recordRunVerdict(attacker, { exitCode: 1, baselineRunId: null, newFailures: null, firstRun: false });

    assert.equal(await fileBytes(join(RUNS_ROOT, victim, "run.json")), victimJson, "the other run's run.json is byte for byte unchanged");
    assert.ok(existsSync(join(evidenceOf(victim), "test-0", "test-failed-1.png")), "the other run's evidence is untouched");
    assert.ok(existsSync(join(evidenceOf(attacker), "test-0", "test-failed-1.png")), "the mismatched run itself isn't cleared");
});

test("attack 1, ignoring case: a runId that is the folder's name in capitals is the same run", async () => {
    const folder = randomUUID();
    await saveRun({ folder, runId: folder.toUpperCase(), daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    const fixed = await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    assert.equal((await decide([folder, fixed])).get(folder), "clear");
});

test("attack 2: a run.json whose artifact paths point outside its folder: nothing at those paths is deleted", async () => {
    const victimFile = join(scratchRoot, `victim-${randomUUID()}.txt`);
    await writeFile(victimFile, "keep me");
    const folder = randomUUID();
    // A path that starts inside the run's evidence/ and climbs out of it, ".." kept as written.
    const name = `victim2-${randomUUID()}.txt`;
    const victim2 = join(scratchRoot, name);
    await writeFile(victim2, "keep me too");
    const traversal = [RUNS_ROOT, folder, "evidence", "..", "..", "..", name].join(sep);
    await saveRun({ folder, daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }], extraArtifactPaths: [victimFile, traversal] });
    await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });

    await clearRunEvidence(folder, NOW);
    await clearOldEvidence(NOW);
    assert.equal(await readFile(victimFile, "utf8"), "keep me");
    assert.equal(await readFile(victim2, "utf8"), "keep me too");
});

test("attack 3: an evidence folder that is a junction to another folder: the target's files are untouched", async () => {
    const target = join(scratchRoot, `target-${randomUUID()}`);
    await mkdir(target, { recursive: true });
    await writeFile(join(target, "precious.txt"), "keep");
    const folder = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "listed" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    await symlink(target, evidenceOf(folder), LINK_TYPE);

    assert.equal((await decide([folder])).get(folder), "linked");
    assert.equal((await clearRunEvidence(folder, NOW)).cleared, false);
    await clearOldEvidence(NOW);
    assert.equal(await readFile(join(target, "precious.txt"), "utf8"), "keep");
});

test("review finding (code review, Medium): a newest run whose evidence/ is a junction still counts as its suite's newest", async () => {
    // Its evidence/ is skipped (attack 3), but its run.json is real and its results still say the failure is open.
    const oldest = await saveRun({ daysOld: 40, tests: [{ title: "f", status: "Failed", file: "on disk" }] });
    const passed = await saveRun({ daysOld: 35, tests: [{ title: "f", status: "Passed" }] });
    const newest = await saveRun({ daysOld: 2, tests: [{ title: "f", status: "Failed" }] });
    const target = join(scratchRoot, `newest-target-${randomUUID()}`);
    await mkdir(target, { recursive: true });
    await symlink(target, evidenceOf(newest), LINK_TYPE);

    const decided = await decide([oldest, passed, newest]);
    assert.equal(decided.get(newest), "linked");
    assert.equal(decided.get(oldest), "newest evidence of an unfixed failure");
});

test("attack 3: a run folder that is itself a junction: the target's evidence is untouched", async () => {
    const target = join(scratchRoot, `run-target-${randomUUID()}`);
    const real = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    // The real run moves out of runs/, and a junction with another run id points at it.
    await rm(target, { recursive: true, force: true });
    const { rename } = await import("node:fs/promises");
    await rename(join(RUNS_ROOT, real), target);
    const linkFolder = real;
    await symlink(target, join(RUNS_ROOT, linkFolder), LINK_TYPE);

    assert.equal((await decide([linkFolder])).get(linkFolder), "linked");
    assert.equal((await clearRunEvidence(linkFolder, NOW)).cleared, false);
    await clearOldEvidence(NOW);
    assert.ok(existsSync(join(target, "evidence", "test-0", "test-failed-1.png")), "the junction's target keeps its evidence");
});

test("attack 3: a junction inside evidence/: the run is cleared, the junction's target is untouched", async () => {
    const target = join(scratchRoot, `inner-target-${randomUUID()}`);
    await mkdir(target, { recursive: true });
    await writeFile(join(target, "precious.txt"), "keep");
    const folder = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    await symlink(target, join(evidenceOf(folder), "inner"), LINK_TYPE);

    assert.equal((await clearRunEvidence(folder, NOW)).cleared, true);
    assert.equal(await readFile(join(target, "precious.txt"), "utf8"), "keep");
});

test("attack 6: a corrupt run.json: that run is kept, the others are still judged", async () => {
    const corrupt = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    await writeFile(join(RUNS_ROOT, corrupt, "run.json"), "{ not json", "utf8");
    const repeat = await saveRun({ daysOld: 60, tests: [{ title: "y", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 40, tests: [{ title: "y", status: "Failed", file: "on disk" }] });
    const decided = await decide((await readdir(RUNS_ROOT)));
    assert.equal(decided.get(corrupt), "unreadable");
    assert.equal(decided.get(repeat), "clear");
    await clearOldEvidence(NOW);
    assert.ok(existsSync(evidenceOf(corrupt)), "the corrupt run's evidence stays");
    assert.equal(existsSync(evidenceOf(repeat)), false);
});

test("review finding (Ponytail 2): a record that can't be written after its delete is reported, and the clean-up goes on", { skip: process.platform !== "win32" && "a read-only run.json blocks replacing it on Windows only" }, async () => {
    const stuck = await saveRun({ daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "a", status: "Passed" }] });
    const other = await saveRun({ site: "https://other.example", daysOld: 40, tests: [{ title: "b", status: "Failed", file: "on disk" }] });
    await saveRun({ site: "https://other.example", daysOld: 35, tests: [{ title: "b", status: "Passed" }] });
    const stuckJson = join(RUNS_ROOT, stuck, "run.json");
    await chmod(stuckJson, 0o444);
    try {
        const result = await clearOldEvidence(NOW);
        assert.equal(result.clearedRuns, 2, "both runs' evidence is gone");
        assert.equal(result.recordsNotMarked, 1, "the run whose record wasn't written is counted");
        assert.equal((await loadRunRecord(other))?.retention, "archived", "the clean-up went on to the next run");
    } finally {
        await chmod(stuckJson, 0o666);
    }
});

/** Holds a file open with no sharing, as an open video player can on Windows. Resolves once it's held. */
function holdOpen(path: string) {
    const holder = spawn("powershell", ["-NoProfile", "-Command", `$f = [IO.File]::Open('${path}', 'Open', 'Read', 'None'); Write-Output held; Start-Sleep -Seconds 120`], { stdio: ["ignore", "pipe", "ignore"] });
    return new Promise<() => Promise<void>>((resolve, reject) => {
        holder.stdout.on("data", (chunk) => {
            if (String(chunk).includes("held")) resolve(() => new Promise((done) => { holder.once("exit", () => done()); holder.kill(); }));
        });
        holder.once("error", reject);
    });
}

test("attack 8: an evidence file held open: the run isn't reported as cleared, and the next clean-up clears it", { skip: process.platform !== "win32" && "a file held open blocks its delete on Windows only; elsewhere it is removed" }, async () => {
    const run = await saveRun({ daysOld: 40, tests: [{ title: "x", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "x", status: "Passed" }] });
    const release = await holdOpen(join(evidenceOf(run), "test-0", "test-failed-1.png"));
    try {
        const first = await clearRunEvidence(run, NOW, { maxRetries: 1 });
        assert.equal(first.cleared, false, "not reported as cleared");
        assert.ok(first.bytesLeft > 0, "what remains is counted");
        assert.equal((await loadRunRecord(run))?.retention, "full", "the run stays full");
        assert.ok(Object.keys((await loadRunRecord(run))?.artifactFiles ?? {}).length > 0, "its file list stays");
        const sweep = await clearOldEvidence(NOW, { maxRetries: 1 });
        assert.deepEqual(sweep.notCleared.runs, 1, "the clean-up's result counts it as not cleared");
    } finally {
        await release();
    }
    const second = await clearRunEvidence(run, NOW);
    assert.equal(second.cleared, true, "the next clean-up clears it");
    assert.equal((await loadRunRecord(run))?.retention, "archived");
});
