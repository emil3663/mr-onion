/**
 * TFP-323 (D84): the server the regression and self-test suites start must write its run records outside the repo, in its
 * temporary data folder, not into the repo's own runs/ (the data folder alone doesn't move runs). Each config is loaded in a
 * child process with the four folder variables removed, so the defaults are what is checked.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/test-support/suite-isolation.test.ts
 */
import assert from "node:assert";
import { rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

const CHILD = `
const mod = await import(process.argv[1]);
const env = mod.default.webServer.env;
console.log(JSON.stringify({ serverRunsRoot: env.MRONION_RUNS_ROOT ?? null, processRunsRoot: process.env.MRONION_RUNS_ROOT ?? null, dataDir: process.env.MRONION_DATA_DIR ?? null }));
`;

function loadConfig(file: string): { serverRunsRoot: string | null; processRunsRoot: string | null; dataDir: string | null } {
    const env = { ...process.env };
    for (const name of ["MRONION_DATA_DIR", "MRONION_RUNS_ROOT", "TESTFORGE_DATA_DIR", "TESTFORGE_RUNS_ROOT"]) delete env[name];
    const child = spawnSync(
        process.execPath,
        ["--import", "./scripts/register-node-test-ts-resolver.mjs", "--experimental-strip-types", "--input-type=module", "-e", CHILD, pathToFileURL(join(REPO, file)).href],
        { cwd: REPO, env, encoding: "utf8" },
    );
    assert.strictEqual(child.status, 0, `loading ${file} failed: ${child.stderr}`);
    const lines = child.stdout.trim().split("\n");
    return JSON.parse(lines[lines.length - 1]);
}

for (const file of ["playwright.regression.config.ts", "playwright.self-test.config.ts"]) {
    test(`${file}: the server's runs folder is outside the repo and set for the workers too (TFP-323, D84)`, () => {
        const loaded = loadConfig(file);
        try {
            const root = loaded.serverRunsRoot;
            assert.ok(root, "webServer.env.MRONION_RUNS_ROOT is set");
            assert.ok(isAbsolute(root), `absolute: ${root}`);
            const fromRepo = relative(REPO, root);
            assert.ok(fromRepo.startsWith("..") || isAbsolute(fromRepo), `outside the repo: ${root}`);
            assert.strictEqual(loaded.processRunsRoot, root, "process.env.MRONION_RUNS_ROOT is the same value, so workers inherit it");
        } finally {
            if (loaded.dataDir) rmSync(loaded.dataDir, { recursive: true, force: true });
        }
    });
}
