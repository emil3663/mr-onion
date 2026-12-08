// TFP-231: the measurement (Decisions 6 and 7), per the Phase 45 record's design check. Run overnight on a quiet
// machine, with a temporary LOCALAPPDATA and PLAYWRIGHT_BROWSERS_PATH set to the real browsers (TFP-290):
//
//   node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types \
//     benchmarks/sandbox-measure/measure.mts --out <folder> [--pairs N [--ignore-load]] [--cpus N] [--image-cost]
//
// --pairs N stops after N kept pairs (a dry run: no verdict); --ignore-load skips its load rule. --cpus N runs the
// ungated series of 5 pairs at that sandbox CPU limit (mid-build ruling 3). --image-cost measures the first-run cost alone.
// Writes <out>/set-up.json, <out>/results.json after every pair, and <out>/verdict.json at the end (outcome.md is
// written from them). A stop writes <out>/stopped.json with its reason.
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { createRunFolder, removeRunFolder } from "@/lib/run/run-folders";
import { siteFolderName } from "@/lib/site-suites/store";
import { dataDir } from "@/lib/storage/data-dir";
import { SANDBOX_BASE_IMAGE, SANDBOX_PLAYWRIGHT_VERSION, sandboxImageTag } from "@/lib/sandbox/image";
import { SANDBOX_LIMITS, SANDBOX_TIMING_FILE, sandboxConfig, sandboxPruneArgs, sandboxReadiness, sandboxReady, sandboxRunArgs } from "@/lib/sandbox/sandbox";
import { sandboxEnv } from "@/lib/sandbox/run-pass";
import { INTERACTIVE_ENV_VAR } from "@/lib/run/interactive";
import { TIMING_FILE_ENV_VAR } from "@/lib/run/timing";
import { underBothNames } from "@/lib/settings";
import { BASELINE_FILE, MORE_PAIRS, PAIRS, REFUSED_HOST_PORT, SPECS_DIR, TOOLSHOP, TOOLSHOP_API } from "./constants.mts";
import {
    baselineMismatch, readBaseline, type Baseline,
    admitSpec, allowedSetMissing, busyPercent, cpuLimitProblem, diagnosticNeedsMorePairs, figures, firstSide, judgeDecision6, loadStop, median, needsMorePairs, windowTooBusy,
    expectedKeys, hostFlakesByPair, pairsWithDifferentResults, runFolderConfigAddsOnlyItsFolder, passOrFail, requestCapCheck, settingsDiffer, ruleSevenBroken, scoreDecision7, sideIncomplete, sidesDiffer, splitFromEvents, versionsDiffer,
    type Decision7Run, type LoadedConfig, type SandboxSplit,
} from "./rules.mts";
import { buildSpecs } from "./make-specs.mts";
import { hostArgs, hostEnv, hostEnvNames, resetToolshop, runHost, runSandboxCheck, runSandboxRun, sampleBusy, seedCrawlRecord, settledAfterWindow, startRefusedHost, timeReadinessAndSweep, watchDockerEvents, type SideResult } from "./sides.mts";

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const out = arg("--out");
if (!out) throw new Error("--out <folder> is required");
const dryPairs = arg("--pairs") ? Number(arg("--pairs")) : null;
if (dryPairs !== null && !(Number.isInteger(dryPairs) && dryPairs > 0)) throw new Error("--pairs takes a whole number above 0");
/** A dry run only (it gives no verdict): skip the quiet wait and the repeat, still recording each pair's load. */
const ignoreLoad = process.argv.includes("--ignore-load");
if (ignoreLoad && dryPairs === null) throw new Error("--ignore-load is for a dry run (--pairs N) only: the measurement keeps the load rule");
/**
 * Mid-build ruling 3: an ungated series of 5 pairs with the sandbox's container at another CPU limit (TFP-317: the
 * product's is 4 within Docker's own count).
 * SANDBOX_LIMITS is read at each call, so the harness sets it here for this process only; the product is unchanged.
 */
const ungatedCpus = arg("--cpus") ? Number(arg("--cpus")) : null;
if (ungatedCpus !== null) {
    (SANDBOX_LIMITS as { cpus: number }).cpus = ungatedCpus;
    // TFP-314: exactly the limit asked for, or no measurement (the product would clamp it at the machine's count).
    // TFP-317: the container gets the chosen limit within Docker's own count, as the product's readiness check gives it.
    const readiness = await sandboxReadiness();
    const cpuProblem = "problem" in readiness ? readiness.problem : cpuLimitProblem(ungatedCpus, sandboxRunArgs("check", "image", "specs", "out", undefined, {}, undefined, undefined, undefined, readiness.cpus));
    if (cpuProblem) throw new Error(cpuProblem);
}
await mkdir(out, { recursive: true });

const stop = async (why: string, extra: Record<string, unknown> = {}) => {
    // Always exits: a stopped.json that can't be written mustn't become another error that calls stop again.
    await writeFile(join(out, "stopped.json"), JSON.stringify({ at: new Date().toISOString(), why, ...extra }, null, 2)).catch(() => undefined);
    console.error(`stopped: ${why}`);
    process.exit(2);
};
// The build review, round 2: any error the code below doesn't catch still leaves stopped.json, and Ctrl+C runs the exit
// handler that stops the refused host's server and the events watcher.
process.on("unhandledRejection", (error) => { void stop(`unexpected error: ${error instanceof Error ? error.message : String(error)}`); });
process.on("uncaughtException", (error) => { void stop(`unexpected error: ${error.message}`); });
process.on("SIGINT", () => process.exit(130));
const docker = (args: string[], timeout = 60_000) => spawnSync("docker", args, { encoding: "utf8", timeout, windowsHide: true });

// Preconditions: nothing touches the real data folder, the browsers are found, the target is local, the specs admitted.
const local = process.env.LOCALAPPDATA ?? "";
const realTmp = realpathSync(tmpdir());
const realLocal = local ? realpathSync(local) : "";
if (!realLocal.startsWith(realTmp + sep) || realLocal === realTmp) await stop(`LOCALAPPDATA (${local || "unset"}) isn't a temporary folder under ${realTmp}`);
if (!process.env.PLAYWRIGHT_BROWSERS_PATH || !existsSync(process.env.PLAYWRIGHT_BROWSERS_PATH)) await stop("PLAYWRIGHT_BROWSERS_PATH isn't set to the real browsers (TFP-290)");
const cap = requestCapCheck(TOOLSHOP);
if (cap.stop) await stop(cap.stop);
const hashes: Record<string, string> = JSON.parse(readFileSync(join(SPECS_DIR, "hashes.json"), "utf8"));
const specs: Record<string, string> = {};
const built = buildSpecs();
for (const name of Object.keys(hashes)) {
    const bytes = readFileSync(join(SPECS_DIR, name));
    const refused = admitSpec(name, bytes, hashes);
    if (refused) await stop(refused);
    // Invariant 1, at run time too: the bytes are what the product's generators build (the build review).
    if (bytes.toString("utf8") !== built[name]) await stop(`${name} isn't what make-specs.mts builds from the product's generators`);
    specs[name] = bytes.toString("utf8");
}

const image = sandboxImageTag();
if (process.argv.includes("--image-cost")) {
    // Attack 3: the first-run cost, alone and ungated: what a new install does (sandboxReady builds it, pulling the base).
    // Cold (owner, 2026-12-04, from the build review): the build cache pruned, every sandbox image and the base (by its
    // digest) removed, and each confirmed gone before timing; otherwise the rebuild would hit the cache.
    const sandboxImages = (docker(["image", "ls", "--format", "{{.Repository}}:{{.Tag}}", "mr-onion-sandbox"]).stdout ?? "").split(/\r?\n/).filter(Boolean);
    // The base by its image ID, so every tag that shares it goes and its layers with it (the build review).
    const baseId = (docker(["image", "inspect", "--format", "{{.Id}}", SANDBOX_BASE_IMAGE]).stdout ?? "").trim();
    // One step at a time, each checked before the next, and the build cache last: a removal Docker refuses (an image
    // built on the base) stops it before the cache is pruned for nothing (the build review).
    const removed: string[] = [];
    for (const args of [...sandboxImages.map((tag) => ["image", "rm", tag]), ...(baseId ? [["image", "rm", "--force", baseId]] : []), ["builder", "prune", "--all", "--force"]]) {
        const r = docker(args, 600_000);
        removed.push(`docker ${args.join(" ")}: exit ${r.status}: ${(r.stdout + r.stderr).trim().split("\n").slice(-2).join(" ")}`);
        if (r.status !== 0 && !/no such image/i.test(r.stderr ?? "")) await stop(`the cold start couldn't be prepared: ${removed.at(-1)}`, { removed });
    }
    for (const ref of [image, SANDBOX_BASE_IMAGE, ...(baseId ? [baseId] : [])]) {
        if (docker(["image", "inspect", ref]).status === 0) await stop(`${ref} is still present, so the first-run cost would be warm`, { removed });
    }
    const started = performance.now();
    const problem = await sandboxReady();
    const ms = performance.now() - started;
    await writeFile(join(out, "image-cost.json"), JSON.stringify({ at: new Date().toISOString(), image, base: SANDBOX_BASE_IMAGE, removedFirst: removed, firstRunMs: ms, problem }, null, 2));
    console.log(`image's first-run cost: ${(ms / 1000).toFixed(1)} s${problem ? ` (${problem})` : ""}`);
    process.exit(problem ? 1 : 0);
}

// Attack 3: no cold start counted as overhead.
if (docker(["image", "inspect", image]).status !== 0) await stop(`the sandbox image ${image} isn't present: build it (or run --image-cost) before timing`);
for (const url of [TOOLSHOP, `${TOOLSHOP_API}/products`]) {
    const answer = await fetch(url, { signal: AbortSignal.timeout(10_000) }).then((r) => r.status, () => 0);
    if (answer !== 200) await stop(`${url} doesn't answer (${answer}): start the local Toolshop (sprint5)`);
}

// Attack 2: each side's set-up, recorded; Decision 7 stops if Playwright differs.
const browserOn = (command: string, args: string[]) => (spawnSync(command, args, { encoding: "utf8", timeout: 120_000, windowsHide: true }).stdout ?? "").trim();
const launch = (module: string) => `require(${JSON.stringify(module)}).chromium.launch().then(async (b) => { console.log(b.version()); await b.close(); })`;
const setUp = {
    // TFP-317: the CPU limit the sandbox's containers get (the chosen limit within Docker's own count), or why not.
    sandboxCpus: await sandboxReadiness().then((ready) => ("cpus" in ready ? ready.cpus : ready.problem)),
    host: {
        // The package the host's command runs (node_modules/playwright/cli.js).
        playwright: JSON.parse(readFileSync(join(process.cwd(), "node_modules", "playwright", "package.json"), "utf8")).version as string,
        // With the host side's own environment, so the browser found is the one its tests use (the build review).
        chromium: (spawnSync(process.execPath, ["-e", launch("playwright")], { encoding: "utf8", timeout: 120_000, windowsHide: true, env: hostEnv("report.json") }).stdout ?? "").trim(),
        // The run folder's config (createRunFolder: the root config with testDir '.') and the root config it imports.
        runFolderConfig: await (async () => {
            const folder = await createRunFolder(join(process.cwd(), ".playwright-runs"), `tfp-231-config-${Date.now()}`);
            const text = readFileSync(folder.config, "utf8");
            await removeRunFolder(folder.dir);
            return text;
        })(),
        config: readFileSync(join(process.cwd(), "playwright.config.ts"), "utf8"),
        commands: { run: hostArgs({ cli: "<cli.js>", config: "<run folder config>", dir: "<run folder>" }, "run"), check: hostArgs({ cli: "<cli.js>", config: "<run folder config>", dir: "<run folder>" }, "check") },
        envNames: hostEnvNames(),
        requestCap: cap.recorded,
    },
    sandbox: {
        playwright: browserOn("docker", ["run", "--rm", "--network", "none", "--entrypoint", "/sandbox/node_modules/.bin/playwright", image, "--version"]).replace(/^Version /, ""),
        pinned: SANDBOX_PLAYWRIGHT_VERSION,
        chromium: browserOn("docker", ["run", "--rm", "--network", "none", "--shm-size", "1g", "--entrypoint", "node", image, "-e", launch("/sandbox/node_modules/playwright")]),
        // Each route's config as runInSandbox writes it: runSandboxPass with a network, the timing and progress reporters;
        // runGapSpec with a network and no reporters but JSON.
        configs: { run: sandboxConfig(false, true, true, true), check: sandboxConfig(false, true, false, false) },
        envNames: { run: Object.keys(sandboxEnv({ ...underBothNames({ [INTERACTIVE_ENV_VAR]: "0" }), [TIMING_FILE_ENV_VAR]: SANDBOX_TIMING_FILE })).sort(), check: Object.keys(sandboxEnv(underBothNames({ [INTERACTIVE_ENV_VAR]: "0" }))).sort() },
        requestCap: `${cap.recorded}; runSandboxPass is given no requestCap`,
    },
    image,
    cpus: `${cpus().length} × ${cpus()[0]?.model}`,
};
// A probe that answered nothing is a failed set-up, not a version difference (the build review).
for (const [what, value] of Object.entries({ "the host's Chromium": setUp.host.chromium, "the sandbox's Playwright": setUp.sandbox.playwright, "the sandbox's Chromium": setUp.sandbox.chromium })) {
    if (!value) await stop(`${what} couldn't be read at set-up`);
}
const playwrightDiffers = versionsDiffer(setUp.host.playwright, setUp.sandbox.playwright);
await writeFile(join(out, "set-up.json"), JSON.stringify(setUp, null, 2));
// TFP-317: Decision 6's per-check gate is judged against this machine's recorded baseline, read before any pair runs.
let baseline: Baseline;
try {
    baseline = readBaseline(readFileSync(BASELINE_FILE, "utf8"));
} catch (error) {
    await stop(`the baseline (${BASELINE_FILE}) couldn't be read: ${error instanceof Error ? error.message : String(error)}`);
    throw error;
}
// Ruling 7, checked on what each side runs with, not only recorded.
const ruleSeven = ruleSevenBroken(setUp.host.commands.run, setUp.sandbox.configs) ?? ruleSevenBroken(setUp.host.commands.check, {}) ?? (/retries: (?!0\b)/.test(setUp.host.config) ? "the host's config sets retries" : null);
if (ruleSeven) await stop(`ruling 7: ${ruleSeven}`);
const runFolder = runFolderConfigAddsOnlyItsFolder(setUp.host.runFolderConfig);
if (runFolder) await stop(runFolder);
// Invariant 2: the settings the tests really run with match, from the loaded configs (the build review).
const loadConfig = async (text: string) => (await import(`data:text/javascript,${encodeURIComponent(text)}`)).default as LoadedConfig;
const hostConfig = (await import(pathToFileURL(join(process.cwd(), "playwright.config.ts")).href)).default as LoadedConfig;
for (const [route, text] of Object.entries(setUp.sandbox.configs)) {
    const differs = settingsDiffer(hostConfig, await loadConfig(text));
    if (differs) await stop(`the ${route} route's sandbox config and the host's: ${differs}`);
}

const crawl = await seedCrawlRecord(dataDir(), siteFolderName(new URL(TOOLSHOP).origin));
const stopRefusedHost = await startRefusedHost();
const watch = watchDockerEvents();
process.on("exit", () => { watch.stop(); stopRefusedHost(); });

const SPEC_ROUTE = { "run-pass.spec.ts": "run", "gap-check.spec.ts": "check", "refused-host.spec.ts": "run" } as const;
const EXPECTED = Object.fromEntries(Object.keys(SPEC_ROUTE).map((name) => [name, expectedKeys(name, specs[name])]));
const GAP_KEY = EXPECTED["gap-check.spec.ts"][0];
const REFUSED_KEY = EXPECTED["refused-host.spec.ts"][0];
const TARGETS = [TOOLSHOP, TOOLSHOP_API].map((url) => ({ host: "localhost", port: Number(new URL(url).port) }));

interface SideRecord extends SideResult { resetMs: number; split?: SandboxSplit | string }
interface PairRecord { index: number; first: "host" | "sandbox"; busyPercent: number; windowBefore?: number; windowAfter?: number; readinessMs?: number | null; sweepMs?: number | null; overheadProblem?: string | null; specs: Record<string, { host: SideRecord; sandbox: SideRecord; diffMs: number }> }

async function runSide(spec: string, side: "host" | "sandbox"): Promise<SideRecord> {
    const resetMs = await resetToolshop();
    const before = watch.events.length;
    let result: SideResult;
    const route = SPEC_ROUTE[spec as keyof typeof SPEC_ROUTE];
    if (side === "host") {
        result = await runHost(spec, specs[spec], route);
        // runGapSpec reports only pass or not, so the host's gap check is compared the same way (the build review).
        if (route === "check") result.statuses = Object.fromEntries(Object.entries(result.statuses).map(([key, status]) => [key, passOrFail(status)]));
    }
    else if (route === "check") result = await runSandboxCheck(spec, specs[spec], GAP_KEY);
    else result = await runSandboxRun(spec, specs[spec]);
    if (side === "host") return { ...result, resetMs };
    const returnedAt = watch.events.length - before;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { ...result, resetMs, split: splitFromEvents(watch.events.slice(before), result.wallMs, returnedAt) };
}

async function runPair(index: number): Promise<PairRecord> {
    const first = firstSide(index);
    const order = first === "host" ? (["host", "sandbox"] as const) : (["sandbox", "host"] as const);
    const record: PairRecord = { index, first, busyPercent: 0, specs: {} };
    for (const spec of Object.keys(SPEC_ROUTE)) {
        const sides = {} as Record<"host" | "sandbox", SideRecord>;
        for (const side of order) sides[side] = await runSide(spec, side);
        // Attack 2: the bytes each side received (the sandbox's as its route wrote them for the container).
        if (!sides.host.hash || !sides.sandbox.hash) await stop(`${spec}: the spec the ${sides.host.hash ? "sandbox" : "host"} received wasn't seen`);
        const differ = sidesDiffer(sides.host.hash as string, sides.sandbox.hash as string);
        if (differ) await stop(`${spec}: ${differ}`);
        // The build review: a side that didn't run, or whose report isn't the spec's tests, isn't a result.
        for (const side of ["host", "sandbox"] as const) {
            const incomplete = sideIncomplete(side, EXPECTED[spec], sides[side].statuses, sides[side].ran);
            if (incomplete) await stop(`${spec}: ${incomplete}`, { notes: sides[side].notes });
        }
        // Ruling 7 on the config this call really ran with, as its route wrote it for the container.
        const route = SPEC_ROUTE[spec as keyof typeof SPEC_ROUTE];
        if (!sides.sandbox.sandboxConfig) await stop(`${spec}: the sandbox's Playwright config wasn't seen`);
        const seven = ruleSevenBroken(sides.host.args, { [route]: sides.sandbox.sandboxConfig as string });
        if (seven) await stop(`${spec}: ruling 7: ${seven}`);
        const shared = settingsDiffer(hostConfig, await loadConfig(sides.sandbox.sandboxConfig as string));
        if (shared) await stop(`${spec}: ${shared}`);
        const split = sides.sandbox.split;
        if (typeof split === "string") await stop(`${spec}: ${split}`);
        const missing = allowedSetMissing(sides.sandbox.proxyConfig, TARGETS);
        if (missing) await stop(`${spec}: ${missing}`);
        record.specs[spec] = { ...sides, diffMs: sides.sandbox.wallMs - sides.host.wallMs };
    }
    return record;
}

/** The stale-network sweep, as each sandbox call runs it (sandboxPruneArgs), with the same 30 s limit. */
const dockerSweep = () => new Promise<boolean>((resolve) => {
    execFile("docker", sandboxPruneArgs(), { timeout: 30_000 }, (error) => resolve(!error));
});
/** TFP-314's Step 1: the medians of the readiness and sweep times over the kept pairs, and any that failed. */
const overheadFigures = (pairs: PairRecord[]) => {
    const times = (key: "readinessMs" | "sweepMs") => pairs.map((p) => p[key]).filter((ms): ms is number => typeof ms === "number");
    return {
        timedOncePerPairByTheHarness: true,
        readiness: times("readinessMs").length ? { medianMs: median(times("readinessMs")), minMs: Math.min(...times("readinessMs")), maxMs: Math.max(...times("readinessMs")), timed: times("readinessMs").length } : null,
        sweep: times("sweepMs").length ? { medianMs: median(times("sweepMs")), minMs: Math.min(...times("sweepMs")), maxMs: Math.max(...times("sweepMs")), timed: times("sweepMs").length } : null,
        problems: pairs.filter((p) => p.overheadProblem).map((p) => ({ pair: p.index, problem: p.overheadProblem })),
    };
};
const kept: PairRecord[] = [];
const repeated: Array<{ index: number; busyPercent: number; windowAfter: number }> = [];
const waits: Array<{ waitedMs: number; lastBusyPercent: number }> = [];
let target = dryPairs ?? PAIRS;
let repeatsInARow = 0;
const save = () => writeFile(join(out, "results.json"), JSON.stringify({ setUp: { image, sandboxCpus: setUp.sandboxCpus, chosenCpus: SANDBOX_LIMITS.cpus, ungated: ungatedCpus !== null, playwrightDiffers, crawlRecord: crawl, refusedHostPort: REFUSED_HOST_PORT }, kept, repeated, waits }, null, 2));

try {
while (kept.length < target) {
    // Attack 4 (amended 2026-12-04, mid-build ruling 1): background load is judged in the 10 s windows just before and
    // just after each pair, both under 15%; the pair's own CPU is recorded, ungated. A pair starts only after a quiet
    // window, and the harness stops after 30 minutes without one; a pair whose window after it was busy is repeated, and
    // the harness stops after 3 in a row.
    const waitStarted = performance.now();
    let busy = await sampleBusy();
    while (!ignoreLoad && windowTooBusy(busy)) {
        const why = loadStop(performance.now() - waitStarted, repeatsInARow);
        if (why) { await save(); await stop(why, { lastBusyPercent: busy }); }
        busy = await sampleBusy();
    }
    waits.push({ waitedMs: performance.now() - waitStarted, lastBusyPercent: busy });
    const before = cpus();
    const pair = await runPair(kept.length);
    pair.busyPercent = busyPercent(before, cpus());
    pair.windowBefore = busy;
    // TFP-314's Step 1: the readiness check and the stale-network sweep, timed once per pair, before the settle.
    const overhead = await timeReadinessAndSweep({ ready: () => sandboxReady(), sweep: () => dockerSweep() });
    pair.readinessMs = overhead.readinessMs;
    pair.sweepMs = overhead.sweepMs;
    pair.overheadProblem = overhead.problem;
    // TFP-314: the window after a pair starts after a 20 s settle, so its own teardown isn't judged as background load.
    pair.windowAfter = await settledAfterWindow((ms) => new Promise((resolve) => setTimeout(resolve, ms)), () => sampleBusy());
    if (!ignoreLoad && windowTooBusy(pair.windowAfter)) {
        repeated.push({ index: pair.index, busyPercent: pair.busyPercent, windowAfter: pair.windowAfter });
        repeatsInARow += 1;
        const why = loadStop(0, repeatsInARow);
        if (why) { await save(); await stop(why); }
        continue;
    }
    repeatsInARow = 0;
    kept.push(pair);
    await save();
    console.log(`pair ${kept.length}: run ${(pair.specs["run-pass.spec.ts"].diffMs / 1000).toFixed(1)} s, check ${(pair.specs["gap-check.spec.ts"].diffMs / 1000).toFixed(1)} s, CPU before ${busy.toFixed(1)}%, during ${pair.busyPercent.toFixed(1)}% (ungated), after ${pair.windowAfter.toFixed(1)}%`);
    if (dryPairs === null && ungatedCpus === null && kept.length === PAIRS) {
        const first = figures(kept.map((p) => p.specs["run-pass.spec.ts"].diffMs), kept.map((p) => p.specs["gap-check.spec.ts"].diffMs));
        if (needsMorePairs(first)) target = PAIRS + MORE_PAIRS;
    }
    // TFP-314's Step 1: a CPU-limit variant gets 5 more pairs when its per-check median × 15 is within 54-66 s.
    if (dryPairs === null && ungatedCpus !== null && kept.length === PAIRS) {
        const first = figures(kept.map((p) => p.specs["run-pass.spec.ts"].diffMs), kept.map((p) => p.specs["gap-check.spec.ts"].diffMs));
        if (diagnosticNeedsMorePairs(first)) target = PAIRS + MORE_PAIRS;
    }
}
} catch (error) {
    // The build review: an unexpected error (a failed reset, Docker gone) still leaves stopped.json, with the pairs kept.
    await save();
    await stop(`unexpected error: ${error instanceof Error ? error.message : String(error)}`);
}

const final = figures(kept.map((p) => p.specs["run-pass.spec.ts"].diffMs), kept.map((p) => p.specs["gap-check.spec.ts"].diffMs));
const runs: Decision7Run[] = kept.map((pair) => ({
    host: Object.assign({}, ...Object.values(pair.specs).map((s) => s.host.statuses)),
    sandbox: Object.assign({}, ...Object.values(pair.specs).map((s) => s.sandbox.statuses)),
    refused: Object.values(pair.specs).flatMap((s) => s.sandbox.refused),
}));
// Ruling 1 (2026-12-04): a host-side flake keeps its pair in Decision 6 and is recorded against it.
const hostFlakes = hostFlakesByPair(runs, REFUSED_KEY);
if (ungatedCpus !== null) {
    // Mid-build ruling 3: the extra series at another CPU limit decides nothing; its figures are recorded, ungated.
    await writeFile(join(out, "verdict.json"), JSON.stringify({ ungated: true, sandboxCpus: ungatedCpus, figures: final, hostFlakes, pairsWithDifferentResults: pairsWithDifferentResults(runs, REFUSED_KEY), readinessAndSweep: overheadFigures(kept) }, null, 2));
    console.log(JSON.stringify({ ungated: true, sandboxCpus: ungatedCpus, figures: final, readinessAndSweep: overheadFigures(kept) }, null, 2));
    process.exit(0);
}
const decision7 = playwrightDiffers ? null : scoreDecision7(runs, REFUSED_KEY, { host: "localhost", port: REFUSED_HOST_PORT });
// The build review: Decision 6 is judged only when every kept pair, extra pairs included, gave the same results on
// both sides (the expected difference apart), so a sandbox that failed fast can't pass either limit. It doesn't wait
// on Decision 7 itself, which is scored on the first 5 pairs and stops when Playwright differs.
const differing = pairsWithDifferentResults(runs, REFUSED_KEY);
const judged = judgeDecision6(final, baseline);
// Another machine, or another CPU limit, is recorded as its own baseline: its per-check figure isn't compared.
const mismatch = baselineMismatch(baseline, { cpus: setUp.cpus, sandboxCpus: typeof setUp.sandboxCpus === "number" ? setUp.sandboxCpus : Number.NaN });
const decision6 = differing.length > 0
    ? { ...judged, perRunPasses: null, perCheck: { ...judged.perCheck, passes: null }, notJudged: `pair(s) ${differing.join(", ")} gave different results on the two sides, so their times may come from a sandbox that didn't do the same work` }
    : mismatch ? { ...judged, perCheck: { ...judged.perCheck, passes: null }, notJudged: `per check: ${mismatch}` } : judged;
if (dryPairs !== null) {
    // A dry run gives no verdict (the build review): the figures only.
    await writeFile(join(out, "verdict.json"), JSON.stringify({ dryRun: true, noVerdict: "a dry run (--pairs) skips the band's extra pairs and may skip the load rule", figures: final, pairsWithDifferentResults: differing, hostFlakes, readinessAndSweep: overheadFigures(kept) }, null, 2));
    console.log(JSON.stringify({ dryRun: true, figures: final, pairsWithDifferentResults: differing }, null, 2));
    process.exit(0);
}
await writeFile(join(out, "verdict.json"), JSON.stringify({ figures: final, decision6, hostFlakes, decision7, decision7Stopped: playwrightDiffers }, null, 2));
console.log(JSON.stringify({ figures: final, decision6, decision7: decision7 && { passes: decision7.passes, differences: decision7.differences, flaky: decision7.flaky, expected: decision7.expected } }, null, 2));
process.exit(0);
