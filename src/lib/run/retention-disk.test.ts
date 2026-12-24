/**
 * Phase 49 (TFP-325): reading runs/ and the delete: the attacks, read errors and a file held open (src/lib/run/retention.ts).
 *
 * MRONION_RUNS_ROOT points RUNS_ROOT at a fresh temporary folder, emptied before each test: nothing here reads or
 * writes the real runs/. Runs are written straight to disk as the app saves them (src/test-support/saved-runs.ts),
 * so the rule is tested on the same shape it will meet. Attacks: a run.json that
 * names another run, links and junctions (real ones on Windows), a file held open, unreadable files.
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/retention-disk.test.ts
 */
import assert from "node:assert";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import fsPromises, { chmod, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { after, test } from "node:test";

const scratchRoot = mkdtempSync(join(tmpdir(), "mr-onion-retention-test-"));
process.env.MRONION_RUNS_ROOT = join(scratchRoot, "runs");

const { clearOldEvidence, clearRunEvidence, decideRetention, summarizeRetention } = await import("./retention.ts");
const { readSavedRuns } = await import("./saved-run-reader.ts");
const { RUNS_ROOT, loadRunRecord, setRunPinned, recordRunVerdict, markRunAccessed } = await import("./persistence.ts");
const { NOW, LINK_TYPE, decide, emptyRunsRootBeforeEach, evidenceOf, fileBytes, saveRun } = await import("../../test-support/saved-runs.ts");

after(() => rmSync(scratchRoot, { recursive: true, force: true }));
emptyRunsRootBeforeEach();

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

// ---- Added at TFP-325's verification (review items 19 to 23) ----

/** Makes a file or folder unreadable for this user: a deny ACL on Windows, mode 000 elsewhere. Returns the undo. */
function denyReads(path: string, what: "folder" | "file"): () => void {
    if (process.platform === "win32") {
        const user = execFileSync("whoami", { encoding: "utf8" }).trim();
        execFileSync("icacls", [path, "/deny", `${user}:${what === "folder" ? "(OI)(CI)(RD,RA,REA,X)" : "(R)"}`], { stdio: "ignore" });
        return () => execFileSync("icacls", [path, "/remove:d", user, ...(what === "folder" ? ["/t"] : [])], { stdio: "ignore" });
    }
    execFileSync("chmod", ["000", path]);
    return () => execFileSync("chmod", [what === "folder" ? "755" : "644", path]);
}
const asRoot = process.platform !== "win32" && process.getuid?.() === 0;

test("review item 19: an evidence file that can't be read (not missing) keeps its run; it is never judged clear", { skip: asRoot && "root reads any file" }, async () => {
    const run = await saveRun({ daysOld: 40, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    const undo = denyReads(join(evidenceOf(run), "test-0"), "folder");
    try {
        assert.equal((await decide([run])).get(run), "evidence unreadable");
        assert.equal((await clearOldEvidence(NOW)).clearedRuns, 0);
    } finally {
        undo();
    }
    assert.ok(existsSync(join(evidenceOf(run), "test-0", "test-failed-1.png")), "the only evidence of an open failure stays");
});

test("review item 19: a run.json that can't be read (not missing or corrupt) stops the clean-up, which says so", { skip: asRoot && "root reads any file" }, async () => {
    const clearable = await saveRun({ daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "a", status: "Passed" }] });
    const locked = await saveRun({ site: "https://other.example", daysOld: 2, tests: [{ title: "b", status: "Passed" }] });
    const folderAsRecord = await saveRun({ site: "https://third.example", daysOld: 2, tests: [{ title: "c", status: "Passed" }] });
    await rm(join(RUNS_ROOT, folderAsRecord, "run.json"));
    await mkdir(join(RUNS_ROOT, folderAsRecord, "run.json"));
    const undo = denyReads(join(RUNS_ROOT, locked, "run.json"), "file");
    try {
        const decided = await decide(await readdir(RUNS_ROOT));
        assert.equal(decided.get(clearable), "another run couldn't be read");
        const result = await clearOldEvidence(NOW);
        assert.equal(result.clearedRuns, 0, "nothing is removed this time");
        assert.equal(result.notRead, 2, "and it says why");
        assert.equal(summarizeRetention(decideRetention(await readSavedRuns(), NOW)).notRead, 2);
    } finally {
        undo();
    }
    assert.ok(existsSync(evidenceOf(clearable)));
});

test("review item 19: a run.json that is missing, or corrupt, doesn't stop the clean-up (attack 6)", async () => {
    const clearable = await saveRun({ daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "a", status: "Passed" }] });
    const missing = await saveRun({ site: "https://other.example", daysOld: 40, tests: [{ title: "b", status: "Failed", file: "on disk" }] });
    await rm(join(RUNS_ROOT, missing, "run.json"));
    const decided = await decide(await readdir(RUNS_ROOT));
    assert.equal(decided.get(missing), "unreadable");
    assert.equal(decided.get(clearable), "clear");
});

test("review item 20: 1,500 runs with a 60 KB run.json and 3 evidence files each are all read with 256 files open at most", { skip: process.platform === "win32" && "a limit on open files (ulimit -n) is set on Linux and macOS only" }, async () => {
    const padding = "x".repeat(60_000);
    for (let batch = 0; batch < 150; batch++) {
        await Promise.all(Array.from({ length: 10 }, async () => {
            const folder = await saveRun({ daysOld: 40, tests: ["a", "b", "c"].map((title) => ({ title, status: "Failed" as const, file: "on disk" as const })) });
            const path = join(RUNS_ROOT, folder, "run.json");
            await writeFile(path, JSON.stringify({ ...JSON.parse(await readFile(path, "utf8")), padding }), "utf8");
        }));
    }
    const resolver = pathToFileURL(join(import.meta.dirname, "../../../scripts/register-node-test-ts-resolver.mjs")).href;
    const reader = pathToFileURL(join(import.meta.dirname, "saved-run-reader.ts")).href;
    const code = `const { readSavedRuns } = await import(${JSON.stringify(reader)}); const runs = await readSavedRuns();`
        + `console.log(JSON.stringify({ read: runs.length, unreadable: runs.filter((run) => !run.record).length, withAllFiles: runs.filter((run) => run.evidence?.onDisk.size === 3).length }));`;
    const child = spawnSync("sh", ["-c", `ulimit -n 256 && exec "$0" --import "$1" --experimental-strip-types --input-type=module -e "$2"`, process.execPath, resolver, code], { encoding: "utf8", env: { ...process.env } });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout.trim().split("\n").at(-1)!), { read: 1500, unreadable: 0, withAllFiles: 1500 });
});

test("code review (TFP-325 items 19-23): an evidence/ that can't be looked at between the re-read and the delete doesn't stop the clean-up", async () => {
    // Only the timing makes this happen (an antivirus scan, an ACL change), so lstat is made to fail with EPERM on the
    // delete's own look at one run's evidence/. TFP-330: the re-read just before it is synchronous now, so this is the
    // first look through fs/promises (it was the second).
    const flaky = await saveRun({ daysOld: 40, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    await saveRun({ daysOld: 35, tests: [{ title: "a", status: "Passed" }] });
    const other = await saveRun({ site: "https://other.example", daysOld: 40, tests: [{ title: "b", status: "Failed", file: "on disk" }] });
    await saveRun({ site: "https://other.example", daysOld: 35, tests: [{ title: "b", status: "Passed" }] });
    const realLstat = fsPromises.lstat;
    let looks = 0;
    fsPromises.lstat = (async (path: Parameters<typeof realLstat>[0], ...rest: unknown[]) => {
        if (String(path) === evidenceOf(flaky) && ++looks === 1) throw Object.assign(new Error("EPERM: operation not permitted, lstat"), { code: "EPERM" });
        return (realLstat as (...args: unknown[]) => unknown)(path, ...rest);
    }) as typeof realLstat;
    syncBuiltinESMExports();
    try {
        await clearRunEvidence(flaky, NOW);
        const result = await clearOldEvidence(NOW);
        assert.ok(result.clearedRuns >= 1, "the clean-up went on");
        assert.equal((await loadRunRecord(other))?.retention, "archived");
    } finally {
        fsPromises.lstat = realLstat;
        syncBuiltinESMExports();
    }
});

// ---- TFP-326: what it inherits from TFP-325 (review item 25) ----

test("review item 25: a run whose evidence is gone but whose run.json wasn't marked is marked by the next clean-up", async () => {
    // "listed": the record names files under its own evidence/, and there is no evidence/ (a delete whose record write
    // failed, recordNotMarked). Age and the rule don't matter: the evidence is gone, so the record is made to say so.
    const gone = await saveRun({ daysOld: 40, tests: [{ title: "a", status: "Failed", file: "listed" }] });
    const young = await saveRun({ daysOld: 2, tests: [{ title: "b", status: "Failed", file: "listed" }] });
    const outsideFile = join(RUNS_ROOT, "..", `left-by-a-failed-move-${randomUUID()}.png`);
    await writeFile(outsideFile, "x");
    const movedOut = await saveRun({ daysOld: 40, tests: [], extraArtifactPaths: [outsideFile] });
    const otherFolder = randomUUID();
    const notItsFolder = await saveRun({ runId: otherFolder, daysOld: 40, tests: [{ title: "c", status: "Failed", file: "listed" }] });

    const result = await clearOldEvidence(NOW);
    assert.equal(result.marked, 2, "the two runs whose evidence is gone");
    for (const run of [gone, young]) {
        const record = await loadRunRecord(run);
        assert.equal(record?.retention, "archived", run === gone ? "gone" : "young");
        assert.deepEqual(record?.artifactFiles, {});
    }
    assert.equal((await loadRunRecord(movedOut))?.retention, "full", "evidence still outside evidence/ isn't gone");
    assert.equal(JSON.parse(await readFile(join(RUNS_ROOT, notItsFolder, "run.json"), "utf8")).retention, "full", "a record naming another run is never written");
});

// Gate B code review, finding 2: a run.json whose runId isn't text, with its evidence gone, threw in the "mark" check
// (run.record.runId.toLowerCase), so one such file stopped every clean-up and the card's preview.
test("a run whose record's runId isn't text and whose evidence is gone is left alone; the rest are cleared (Gate B finding 2)", async () => {
    const odd = await saveRun({ daysOld: 40, tests: [{ title: "a", status: "Failed", file: "listed" }] });
    const path = join(RUNS_ROOT, odd, "run.json");
    const record = JSON.parse(await readFile(path, "utf8"));
    record.runId = 5;
    record.result.runId = 5;
    await writeFile(path, JSON.stringify(record), "utf8");
    const clearable = await saveRun({ daysOld: 40, tests: [{ title: "b", status: "Passed", file: "on disk" }] });

    const result = await clearOldEvidence(NOW);
    assert.equal(result.clearedRuns, 1);
    assert.equal(existsSync(evidenceOf(clearable)), false);
    assert.equal(result.marked, 0, "a record that names no run is never written");
    assert.equal(JSON.parse(await readFile(path, "utf8")).runId, 5);
});

test("review item 25: the preview and the result count runs that couldn't be read and evidence that couldn't be read", { skip: asRoot && "root reads any file" }, async () => {
    const run = await saveRun({ daysOld: 40, tests: [{ title: "pay", status: "Failed", file: "on disk" }] });
    const undo = denyReads(join(evidenceOf(run), "test-0"), "folder");
    try {
        const summary = summarizeRetention(decideRetention(await readSavedRuns(), NOW));
        assert.equal(summary.evidenceUnreadable, 1, "the preview says so");
        assert.equal(summary.notRead, 0);
        const result = await clearOldEvidence(NOW);
        assert.equal(result.evidenceUnreadable, 1, "and so does the result");
        assert.equal(result.notRead, 0);
    } finally {
        undo();
    }
});

test("review item 25: clearing one site sets aside only the 30 days and the unfixed-failure rule; every other reason holds", async () => {
    const SITE = "https://clear-me.example";
    const young = await saveRun({ site: SITE, daysOld: 2, tests: [{ title: "a", status: "Failed", file: "on disk" }] });
    const newestUnfixed = await saveRun({ site: SITE, daysOld: 40, tests: [{ title: "b", status: "Failed", file: "on disk" }] });
    const pinned = await saveRun({ site: SITE, daysOld: 40, pinned: true, tests: [{ title: "c", status: "Failed", file: "on disk" }] });
    const notItsFolder = await saveRun({ site: SITE, runId: randomUUID(), daysOld: 40, tests: [{ title: "d", status: "Failed", file: "on disk" }] });
    const outsideFile = join(RUNS_ROOT, "..", `outside-${randomUUID()}.png`);
    await writeFile(outsideFile, "x");
    const outside = await saveRun({ site: SITE, daysOld: 40, tests: [{ title: "e", status: "Failed", file: "on disk" }], extraArtifactPaths: [outsideFile] });
    const linked = await saveRun({ site: SITE, daysOld: 40, tests: [{ title: "f", status: "Failed" }] });
    const target = join(RUNS_ROOT, "..", `linked-target-${randomUUID()}`);
    await mkdir(target, { recursive: true });
    await symlink(target, evidenceOf(linked), LINK_TYPE);
    const otherSite = await saveRun({ site: "https://keep-me.example", daysOld: 2, tests: [{ title: "a", status: "Failed", file: "on disk" }] });

    const decided = new Map(decideRetention(await readSavedRuns(), NOW, { site: SITE }).map((decision) => [decision.runId, decision.action === "keep" ? decision.reason : decision.action]));
    assert.equal(decided.get(young), "clear", "any age");
    assert.equal(decided.get(newestUnfixed), "clear", "unfixed failures included");
    assert.equal(decided.get(pinned), "pinned");
    assert.equal(decided.get(notItsFolder), "not its folder");
    assert.equal(decided.get(outside), "evidence outside its folder");
    assert.equal(decided.get(linked), "linked");
    assert.equal(decided.has(otherSite), false, "another site's runs aren't part of it");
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
