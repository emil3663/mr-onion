import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { firstLookEnv, firstLookRunsFolder, guide, removeFolder, seedSamples, SITES } from "./evidence-cleanup.mts";

// Phase 49 (TFP-327, item 30): the owner's first look runs on a temporary runs folder, never the repo's runs/.

const repoRoot = process.cwd();

test("the first look's runs folder is its temporary data folder's, inside the temporary folder", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "mr-onion-first-look-test-"));
    try {
        assert.equal(firstLookRunsFolder(dataDir, repoRoot), join(dataDir, "runs"));
    } finally {
        rmSync(dataDir, { recursive: true, force: true });
    }
});

test("a data folder in the repo, or the repo itself, is refused: the repo's runs/ can't be the one", () => {
    assert.throws(() => firstLookRunsFolder(repoRoot, repoRoot, repoRoot + "-parent-that-isnt"), /refused/);
    // With the temporary folder taken to be the repo's parent, the repo and a folder in it are still refused.
    const parent = join(repoRoot, "..");
    assert.throws(() => firstLookRunsFolder(repoRoot, repoRoot, parent), /inside the repo|refused/);
    assert.throws(() => firstLookRunsFolder(join(repoRoot, "runs"), repoRoot, parent), /inside the repo/);
});

test("a data folder outside the temporary folder is refused, even one whose name starts the same", () => {
    const temp = tmpdir();
    assert.throws(() => firstLookRunsFolder(`${temp}-not-it${"/mr-onion-first-look-x"}`, repoRoot, temp), /isn't inside the temporary folder/);
    assert.throws(() => firstLookRunsFolder(temp, repoRoot, temp), /isn't inside the temporary folder/);
});

test("the app gets this folder for its data and runs, and the old names can't stand in", () => {
    const env = firstLookEnv("D:/tmp/x", "D:/tmp/x/runs", { MRONION_RUNS_ROOT: "C:/real/runs", TESTFORGE_RUNS_ROOT: "C:/real/runs", TESTFORGE_DATA_DIR: "C:/real", PATH: "p" });
    assert.equal(env.MRONION_RUNS_ROOT, "D:/tmp/x/runs");
    assert.equal(env.MRONION_DATA_DIR, "D:/tmp/x");
    assert.equal(env.TESTFORGE_RUNS_ROOT, undefined);
    assert.equal(env.TESTFORGE_DATA_DIR, undefined);
    assert.equal(env.PATH, "p");
});

test("each state's samples are written into the folder given, and only there", async () => {
    for (const state of ["waiting", "unread", "stopped", "nothing"] as const) {
        const dataDir = mkdtempSync(join(tmpdir(), "mr-onion-first-look-test-"));
        try {
            const runsRoot = firstLookRunsFolder(dataDir, repoRoot);
            await seedSamples(runsRoot, state);
            assert.ok(readdirSync(runsRoot).length > 0, state);
            assert.deepEqual(readdirSync(dataDir), ["runs"], `${state}: nothing beside the runs folder`);
        } finally {
            rmSync(dataDir, { recursive: true, force: true });
        }
    }
    assert.ok(SITES.shop.startsWith("https://"));
});

// Item 32: on Ctrl+C the folder goes, tried again while Windows still holds a file, and the first look says so if it
// can't. A real held file and a real Ctrl+C are the owner's terminal's; here, the removal itself.
test("item 32: the folder is removed, and the first look says so", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "mr-onion-first-look-test-"));
    writeFileSync(join(dataDir, "file.png"), "x");
    assert.equal(await removeFolder(dataDir), `Removed ${dataDir}.`);
    assert.equal(existsSync(dataDir), false);
});

// A real held file: Node 24's rmSync takes maxRetries and gives up at once (EPERM after 0.0 s, measured 2026-12-23),
// so only a file another process holds shows the removal tries again.
test("item 32: a file Windows still holds is tried again until it is let go", { skip: process.platform !== "win32" && "Windows only: elsewhere an open file doesn't stop its folder's removal" }, async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "mr-onion-first-look-test-"));
    const file = join(dataDir, "test-failed-1.png");
    writeFileSync(file, "x");
    const holder = spawn("powershell", ["-NoProfile", "-Command", `$f = [IO.File]::Open('${file}', 'Open', 'Read', 'None'); Write-Output held; Start-Sleep -Seconds 2; $f.Close()`], { stdio: ["ignore", "pipe", "ignore"] });
    try {
        await new Promise<void>((done) => holder.stdout!.on("data", (chunk) => String(chunk).includes("held") && done()));
        assert.equal(await removeFolder(dataDir), `Removed ${dataDir}.`);
        assert.equal(existsSync(dataDir), false);
    } finally {
        holder.kill();
        rmSync(dataDir, { recursive: true, force: true });
    }
});

test("item 32: a folder it can't remove is said, with its path, and nothing is thrown", async () => {
    const held = Object.assign(new Error("EPERM: operation not permitted, rm"), { code: "EPERM" });
    const said = await removeFolder("D:/tmp/mr-onion-first-look-x", async () => { throw held; });
    assert.match(said, /^Couldn't remove D:\/tmp\/mr-onion-first-look-x \(EPERM\)/);
    assert.match(said, /delete the folder/);
});

// fs.promises.rm waits as long as a file is held (60 s for a 60 s hold, measured 2026-12-23): the first look gives up
// after its own wait, and says so, rather than seeming to hang after Ctrl+C.
test("item 32: a folder still held after the wait is given up on, and said", { timeout: 5_000 }, async () => {
    const said = await removeFolder("D:/tmp/mr-onion-first-look-x", () => new Promise<void>(() => {}), 50);
    assert.match(said, /^Couldn't remove D:\/tmp\/mr-onion-first-look-x within 0\.05 s: a file in it is still in use\./);
});

// Item 33 (the owner's first look): the printed guide walks the new layout, not the old places.
test("item 33: the guide sends the owner to Site lookup's line, 'Review' and the card at the bottom, not the Run page", () => {
    const text = guide("waiting", "D:/tmp/mr-onion-first-look-x/runs");
    assert.doesNotMatch(text, /notice|Review clean-up|the run page: /i);
    assert.match(text, /Old evidence from all sites can be cleaned up\./);
    assert.match(text, /"Review"/);
    assert.match(text, /at the bottom/);
    assert.match(text, /"Turn off automatic clean-up"/);
    assert.match(text, /Saved evidence for this site/);
});
