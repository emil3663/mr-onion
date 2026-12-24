/**
 * TFP-332 (Phase 49, items 55 and 56): `npm run app` builds Mr Onion and starts that build, on this machine only, in a
 * build folder of its own, so it never starts an old build and a regression suite's build (`.next`) can't change it
 * under it. The steps are run through a stand-in, so nothing is built or started here.
 *
 * Run: node --test scripts/app/app.test.mjs
 */
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { APP_BUILD_FOLDER, HOST, PORT, runApp } from "./app.mjs";

const repoRoot = join(import.meta.dirname, "..", "..");
const free = async () => false;

/** Records each step it is given and answers the next exit code. */
function stepsWith(codes) {
    const seen = [];
    return { seen, run: async (args, env) => { seen.push({ args, appBuild: env.MRONION_APP_BUILD }); return codes.shift() ?? 0; } };
}

test("TFP-332: npm run app builds first, then starts that build on 127.0.0.1:3000, both in the app's own build folder", async () => {
    const steps = stepsWith([0, 0]);
    assert.equal(await runApp({ run: steps.run, env: {}, portInUse: free }), 0);
    assert.deepEqual(steps.seen.map((step) => step.args.slice(1)), [["build"], ["start", "--hostname", "127.0.0.1", "--port", "3000"]]);
    assert.equal(HOST, "127.0.0.1", "RUN-43: listens on this machine only");
    assert.equal(PORT, "3000");
    assert.deepEqual(steps.seen.map((step) => step.appBuild), ["1", "1"], "the build and the start use the same, separate folder");
});

test("TFP-332: a failed build starts nothing, so an old build is never served", async () => {
    const steps = stepsWith([1]);
    assert.equal(await runApp({ run: steps.run, env: {}, portInUse: free }), 1);
    assert.deepEqual(steps.seen.map((step) => step.args.slice(1)), [["build"]]);
});

test("TFP-332: a MRONION_APP_BUILD already set by the tester doesn't move the app's build elsewhere", async () => {
    const steps = stepsWith([0, 0]);
    await runApp({ run: steps.run, env: { MRONION_APP_BUILD: "0" }, portInUse: free });
    assert.deepEqual(steps.seen.map((step) => step.appBuild), ["1", "1"]);
});

test("TFP-332: with Mr Onion (or anything) already on 127.0.0.1:3000, nothing is built, so the running app's build stays whole", async () => {
    const steps = stepsWith([0, 0]);
    const lines = [];
    const code = await runApp({ run: steps.run, env: {}, portInUse: async () => true, say: (line) => lines.push(line) });
    assert.equal(code, 1);
    assert.deepEqual(steps.seen, [], "no build into .next-app under the running app");
    assert.match(lines.join("\n"), /already answering on http:\/\/127\.0\.0\.1:3000/);
});

test("TFP-332: the port check finds a real listener, and a free port", async () => {
    const { createServer } = await import("node:net");
    const { portAnswers } = await import("./app.mjs");
    const server = createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address();
    try {
        assert.equal(await portAnswers(HOST, port), true);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
    assert.equal(await portAnswers(HOST, port), false);
});

/** next.config.ts's build folder and tsconfig, read in a child process with the given environment (read once, at load). */
function buildWith(env) {
    const probe = `import("./next.config.ts").then((m) => process.stdout.write(JSON.stringify([m.default.distDir ?? ".next", m.default.typescript?.tsconfigPath ?? "tsconfig.json"])));`;
    return JSON.parse(execFileSync(process.execPath, ["--import", "./scripts/register-node-test-ts-resolver.mjs", "--experimental-strip-types", "-e", probe], {
        cwd: repoRoot,
        env: { ...process.env, ...env },
        encoding: "utf8",
    }));
}

/** The generated-types folders a tsconfig makes TypeScript read. */
const typesFoldersOf = (file) => JSON.parse(readFileSync(join(repoRoot, file), "utf8")).include.filter((glob) => glob.startsWith(".next"));

test("TFP-332: the app's build goes to its own folder; every other build stays in .next", () => {
    assert.deepEqual(buildWith({ MRONION_APP_BUILD: "1" }), [APP_BUILD_FOLDER, "tsconfig.app.json"]);
    assert.equal(APP_BUILD_FOLDER, ".next-app");
    assert.deepEqual(buildWith({ MRONION_APP_BUILD: "" }), [".next", "tsconfig.json"], "npm run dev, build:self-test and the image keep .next");
    assert.deepEqual(buildWith({ MRONION_APP_BUILD: "0" }), [".next", "tsconfig.json"]);
});

test("TFP-332: each build type-checks only its own folder's generated types", () => {
    // Both in one tsconfig, a route removed since the other build failed this one's type check: TS2307 from the
    // other folder's validator.ts.
    assert.deepEqual(typesFoldersOf("tsconfig.json"), [".next/types/**/*.ts", ".next/dev/types/**/*.ts"]);
    assert.deepEqual(typesFoldersOf("tsconfig.app.json"), [".next-app/types/**/*.ts", ".next-app/dev/types/**/*.ts"]);
});
