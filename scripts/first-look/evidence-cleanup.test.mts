import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { firstLookEnv, firstLookRunsFolder, guide, removeFolder, seedSamples, SITES, slowRules, STATES } from "./evidence-cleanup.mts";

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
    for (const state of STATES) {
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

// TFP-329 (item 59): two states for the screens' messages, through a pass-through that holds the app's replies.
test("TFP-329: 'slow' holds every count, and each delete's status and new numbers, for 12 seconds; nothing else", () => {
    const slow = slowRules("slow")!;
    for (const path of ["/api/evidence-cleanup?counts=waiting", "/api/evidence-cleanup", "/api/evidence-cleanup/site?baseUrl=x", "/api/site-suites?baseUrl=x"]) {
        assert.deepEqual(slow("GET", path), { head: 12_000 }, path);
    }
    assert.deepEqual(slow("POST", "/api/evidence-cleanup/site"), { head: 12_000, body: 12_000 });
    assert.deepEqual(slow("POST", "/api/evidence-cleanup"), { head: 12_000, body: 12_000 });
    for (const [method, path] of [["GET", "/sites"], ["GET", "/api/site-ownership?baseUrl=x"], ["GET", "/api/site-settings?baseUrl=x"], ["POST", "/api/site-settings"], ["GET", "/_next/static/chunks/a.js"]]) {
        assert.equal(slow(method, path), null, `${method} ${path}`);
    }
});

test("TFP-329: 'count-fails' fails every other count, the first included, so 'Try again' then works; nothing else", () => {
    const slow = slowRules("count-fails")!;
    const counts = [1, 2, 3, 4].map(() => slow("GET", "/api/evidence-cleanup?counts=waiting"));
    assert.deepEqual(counts.map((held) => held?.fail === true), [true, false, true, false]);
    for (const held of counts) assert.equal(held?.head, 1_500);
    assert.equal(slow("GET", "/api/evidence-cleanup/site?baseUrl=x"), null);
    assert.equal(slow("POST", "/api/evidence-cleanup"), null);
    for (const state of ["waiting", "unread", "stopped", "nothing"] as const) assert.equal(slowRules(state), null, state);
});

test("TFP-329: the guide says what each new state shows", () => {
    assert.match(guide("slow", "D:/tmp/x/runs"), /about 12 s/);
    assert.match(guide("slow", "D:/tmp/x/runs"), /Counting old evidence\.\.\./);
    assert.match(guide("slow", "D:/tmp/x/runs"), /Updating the numbers\.\.\./);
    assert.match(guide("count-fails", "D:/tmp/x/runs"), /Old evidence couldn't be counted\." with "Try again"/);
    assert.match(guide("waiting", "D:/tmp/x/runs"), /slow \| count-fails/);
});

// TFP-329's fresh-context review: a slowed first look whose port is taken stops before starting the app, and removes
// its folder, rather than leaving a server on 3012 holding files in it.
test("TFP-329 review: 'slow' with port 3002 taken starts no app, removes its folder and says why", { timeout: 60_000, skip: process.platform !== "win32" && "Windows only: it asks PowerShell what listens on 3012" }, async () => {
    const listening3012 = () => {
        try {
            return execFileSync("powershell", ["-NoProfile", "-Command", "(Get-NetTCPConnection -LocalPort 3012 -State Listen -ErrorAction SilentlyContinue).OwningProcess"], { encoding: "utf8" }).trim();
        } catch {
            return "";
        }
    };
    assert.equal(listening3012(), "", "nothing on 3012 before");
    const taken = createServer(() => undefined);
    await new Promise<void>((resolve) => taken.listen(3002, "127.0.0.1", resolve));
    const before = new Set(readdirSync(tmpdir()).filter((name) => name.startsWith("mr-onion-first-look-")));
    try {
        const run = spawn(process.execPath, ["--import", "./scripts/register-node-test-ts-resolver.mjs", "--experimental-strip-types", "scripts/first-look/evidence-cleanup.mts", "slow"], { stdio: ["ignore", "pipe", "pipe"] });
        let said = "";
        run.stdout!.on("data", (chunk) => (said += chunk));
        run.stderr!.on("data", (chunk) => (said += chunk));
        const code = await new Promise<number | null>((resolve) => run.on("exit", resolve));
        // Give a leaked `next start` a moment to bind.
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        const leaked = listening3012();
        if (leaked) for (const pid of leaked.split(/\s+/)) execFileSync("taskkill", ["/PID", pid, "/T", "/F"]);
        assert.equal(leaked, "", "no app left running on 3012");
        assert.notEqual(code, 0);
        assert.match(said, /3002 is in use/);
        const left = readdirSync(tmpdir()).filter((name) => name.startsWith("mr-onion-first-look-") && !before.has(name));
        assert.deepEqual(left, [], "its folder is removed");
    } finally {
        await new Promise<void>((resolve) => taken.close(() => resolve()));
    }
});
