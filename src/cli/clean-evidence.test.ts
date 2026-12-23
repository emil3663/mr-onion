/**
 * Phase 49 (TFP-328): `mr-onion run --clean-evidence` (`cleanEvidence` in the config file). Acceptance criterion 5,
 * review items 10 and 37 to 39, and attack 9 through the command itself: a data folder with the app's approval on,
 * run without the option, loses nothing, and the approval file is the same bytes after a run with it or without.
 *
 * Its own file, with the runs and data folders set to a temporary folder before anything is imported: nothing here
 * reads or writes the real runs/, and no approval is written anywhere else.
 *
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/cli/clean-evidence.test.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import fsPromises, { readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-clean-evidence-test-"));
const dataDir = join(scratch, "data");
process.env.MRONION_DATA_DIR = dataDir;
process.env.MRONION_RUNS_ROOT = join(dataDir, "runs");
after(() => rmSync(scratch, { recursive: true, force: true }));

const { buildConfig, ConfigError, parseFlags, readConfigFile, USAGE } = await import("./config.ts");
const { EXIT, runTarget } = await import("./run.ts");
const { emptyRunsRootBeforeEach } = await import("../test-support/saved-runs.ts");
const { RUNS_ROOT } = await import("../lib/run/persistence.ts");
const { APPROVAL, clearable, hasEvidence, writeApproval } = await import("../test-support/evidence-cleanup.ts");
const { chromiumSkipReason } = await import("../test-support/chromium.ts");
const needsChromium = await chromiumSkipReason();

emptyRunsRootBeforeEach();

const DAY = 24 * 60 * 60 * 1000;
const config = (flags: Record<string, unknown> = {}) => buildConfig({}, { url: "http://127.0.0.1:4200", ...flags }, scratch);
const cleanupLines = (lines: string[]) => lines.filter((line) => line.startsWith("Evidence clean-up"));
/** The app's approval, on and a day due: what the app's own clean-up would act on (attack 9). */
async function approvalOn() {
    await writeApproval(Date.now() - 3 * DAY, Date.now() - 2 * DAY);
    return readFile(APPROVAL());
}

// ---- The option ----

test("the option: off by default; --clean-evidence or cleanEvidence: true turns it on; anything else is exit 3 naming it", async () => {
    assert.equal(config().cleanEvidence, false, "off by default");
    assert.equal(buildConfig({}, parseFlags(["--url", "http://127.0.0.1:4200", "--clean-evidence"]).raw, scratch).cleanEvidence, true, "the flag");
    const file = join(scratch, "config.json");
    await writeFile(file, JSON.stringify({ url: "http://127.0.0.1:4200", cleanEvidence: true }), "utf8");
    assert.equal(buildConfig(await readConfigFile(file), {}, scratch).cleanEvidence, true, "the config file");
    assert.equal(buildConfig({ cleanEvidence: false }, { url: "http://127.0.0.1:4200" }, scratch).cleanEvidence, false);
    assert.throws(() => config({ cleanEvidence: "yes" }), (error: unknown) => error instanceof ConfigError && error.field === "cleanEvidence");
    assert.match(USAGE, /--clean-evidence\s+.*30 days/);
});

// ---- What it prints, and when it runs (items 37 to 39) ----

const RESULT = { clearedRuns: 0, clearedBytes: 0, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0, notRead: 0, evidenceUnreadable: 0, marked: 0 };

test("item 39: one line for each that applies, counts and sizes only; '0 runs' is said too", async () => {
    const { cleanupLines: linesOf } = await import("./clean-evidence.ts");
    assert.deepEqual(linesOf(RESULT), ["Evidence clean-up: 0 runs, 0 B removed."]);
    assert.deepEqual(linesOf({ ...RESULT, clearedRuns: 3, clearedBytes: 6_000_000, notCleared: { runs: 1, bytes: 1_500_000 }, notRead: 2, evidenceUnreadable: 1 }), [
        "Evidence clean-up: 3 runs, 6.0 MB removed.",
        "Evidence clean-up: 1 run, 1.5 MB couldn't be removed; the next run tries again.",
        "Evidence clean-up: 2 saved runs couldn't be read, so nothing was cleared.",
        "Evidence clean-up: 1 run kept because its evidence couldn't be read.",
    ]);
});

test("item 38: a clean-up that fails is one line, and exits 0 and 1 stay as they were", async () => {
    const { cleanEvidenceAfter } = await import("./clean-evidence.ts");
    for (const code of [EXIT.passed, EXIT.failed]) {
        const lines: string[] = [];
        const failing = async () => {
            throw Object.assign(new Error(`EPERM: operation not permitted, rmdir '${join(scratch, "runs", "6f1c-run", "evidence")}'`), { code: "EPERM" });
        };
        assert.equal(await cleanEvidenceAfter(config({ cleanEvidence: true }), code, true, (line) => lines.push(line), failing), code);
        assert.deepEqual(lines, ["Evidence clean-up couldn't finish (EPERM); the next run tries again."], "one line, naming no folder or run");
    }
});

test("item 37: exits 2 and 3 clean nothing, and without the option nothing is asked", async () => {
    const { cleanEvidenceAfter } = await import("./clean-evidence.ts");
    let asked = 0;
    const clear = async () => {
        asked += 1;
        return RESULT;
    };
    for (const code of [EXIT.couldNotRun, EXIT.invalidConfig]) assert.equal(await cleanEvidenceAfter(config({ cleanEvidence: true }), code, true, () => { }, clear), code);
    for (const code of [EXIT.passed, EXIT.failed]) assert.equal(await cleanEvidenceAfter(config(), code, true, () => { }, clear), code);
    assert.equal(asked, 0);
    assert.equal(await cleanEvidenceAfter(config({ cleanEvidence: true }), EXIT.failed, true, () => { }, clear), EXIT.failed);
    assert.equal(asked, 1, "with the option, after a run that ran");
    const lines: string[] = [];
    assert.equal(await cleanEvidenceAfter(config({ cleanEvidence: true }), EXIT.passed, false, (line) => lines.push(line), clear), EXIT.passed);
    assert.equal(asked, 1, "item 40: a run that couldn't be saved asks for nothing");
    assert.deepEqual(lines, ["Evidence clean-up skipped: this run couldn't be saved."]);
});

// ---- Through the command itself ----

async function closedPort(): Promise<number> {
    const server = createNetServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise((resolve) => server.close(resolve));
    return port;
}

test("item 37: through the command, a run that couldn't run (exit 2) or a configuration error (exit 3) cleans nothing", async () => {
    const before = await approvalOn();
    const old = await clearable("https://shop.example", 60);
    const lines: string[] = [];
    const port = await closedPort();
    assert.equal(await runTarget(config({ url: `http://127.0.0.1:${port}`, cleanEvidence: true, pages: ["/"] }), (line) => lines.push(line)), EXIT.couldNotRun);
    assert.equal(await runTarget(config({ cleanEvidence: true, baseline: join(scratch, "no-such-run.json") }), (line) => lines.push(line)), EXIT.invalidConfig);
    assert.ok(hasEvidence(old), lines.join("\n"));
    assert.deepEqual(cleanupLines(lines), []);
    assert.deepEqual(await readFile(APPROVAL()), before, "the app's approval: the same bytes");
});

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Notes</title><meta name="description" content="A page of notes."></head><body><main><h1>Notes</h1><p>Plain notes.</p></main></body></html>`;

test("attack 9 and criterion 5, through the command: without the option a run removes nothing although the app's approval is on and due; with it, the rule clears and says so; the approval is the same bytes after both", { skip: needsChromium, timeout: 600_000 }, async () => {
    const server: Server = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(html));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
        const before = await approvalOn();
        const old = await clearable("https://shop.example", 60);
        const run = async (label: string, cleanEvidence: boolean) => {
            const lines: string[] = [];
            const code = await runTarget(config({ url, practices: ["seo/content"], pages: ["/"], out: join(scratch, `out-${label}`), dataDir, cleanEvidence }), (line) => lines.push(line));
            assert.ok(code === EXIT.passed || code === EXIT.failed, `${label} ran: ${lines.join("\n")}`);
            return { code, lines };
        };

        const without = await run("without", false);
        assert.ok(hasEvidence(old), "attack 9: nothing removed without the option");
        assert.deepEqual(cleanupLines(without.lines), []);
        assert.deepEqual(await readFile(APPROVAL()), before, "the app's approval: the same bytes");

        const withIt = await run("with", true);
        assert.equal(hasEvidence(old), false, "with the option, the rule clears it");
        assert.deepEqual(cleanupLines(withIt.lines), ["Evidence clean-up: 1 run, 1.0 KB removed."]);
        assert.equal(withIt.code, without.code, "item 38: the verdict is the tests'");
        assert.deepEqual(await readFile(APPROVAL()), before, "item 37: the command neither reads nor writes the app's approval");
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});

/**
 * The save made to fail: mkdir, faked through node:fs/promises (which persistence.ts imports), refuses a new folder
 * directly under RUNS_ROOT, which only the run's save makes. Put back after.
 */
async function withRunSaveFailing<T>(work: () => Promise<T>): Promise<T> {
    const realMkdir = fsPromises.mkdir;
    fsPromises.mkdir = (async (path: Parameters<typeof realMkdir>[0], ...rest: unknown[]) => {
        if (dirname(resolve(String(path))) === resolve(RUNS_ROOT) && !existsSync(String(path))) {
            throw Object.assign(new Error(`EACCES: permission denied, mkdir '${String(path)}'`), { code: "EACCES" });
        }
        return (realMkdir as (...args: unknown[]) => Promise<unknown>)(path, ...rest);
    }) as typeof realMkdir;
    syncBuiltinESMExports();
    try {
        return await work();
    } finally {
        fsPromises.mkdir = realMkdir;
        syncBuiltinESMExports();
    }
}

test("item 40: a run that couldn't be saved cleans nothing, says so in one line, and keeps the tests' exit code", { skip: needsChromium, timeout: 600_000 }, async () => {
    const server: Server = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(html));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
        const before = await approvalOn();
        const old = await clearable("https://shop.example", 60);
        const lines: string[] = [];
        const code = await withRunSaveFailing(() => runTarget(config({ url, practices: ["seo/content"], pages: ["/"], out: join(scratch, "out-unsaved"), dataDir, cleanEvidence: true }), (line) => lines.push(line)));
        await new Promise((resolve) => setTimeout(resolve, 500));
        assert.ok(code === EXIT.passed || code === EXIT.failed, `the tests' exit code: ${code}\n${lines.join("\n")}`);
        assert.ok(hasEvidence(old), "nothing removed without the newest result");
        assert.deepEqual(cleanupLines(lines), ["Evidence clean-up skipped: this run couldn't be saved."]);
        assert.deepEqual(unhandled, [], "the failed save is handled, so the command's crash handler can't turn the exit into 2");
        assert.deepEqual(await readFile(APPROVAL()), before);
    } finally {
        process.off("unhandledRejection", onUnhandled);
        await new Promise((resolve) => server.close(resolve));
    }
});
