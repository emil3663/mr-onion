import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { firstLookEnv, firstLookRunsFolder, seedSamples, SITES } from "./evidence-cleanup.mts";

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
