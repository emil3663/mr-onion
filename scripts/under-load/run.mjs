// TFP-318: the full unit suite on a busy machine, as the Phase 45 record defines it: a load generator keeps half of
// this machine's logical CPUs busy, started here, and recorded with each run.
//
//   node scripts/under-load/run.mjs --out <folder> [--runs N] [--quiet] [--label <text>] [--test <file> [--name <pattern>]]
//
// --runs N runs the suite N times in a row (default 1); --quiet runs it with no load (the proof's quiet run).
// --test runs one test file instead of the suite (--name: node --test's --test-name-pattern), for a limit's 20 timed
// runs under load. Each run's environment has UNDER_LOAD_RUN (its number), for a test's own measurement to say which.
// Each run's record lists every top-level test with its time, from the spec output.
// PLAYWRIGHT_BROWSERS_PATH must name the real browsers (TFP-290); each run gets its own temporary LOCALAPPDATA.
// Writes <out>/run-<n>.log (the suite's own output), <out>/run-<n>.json after each run, and <out>/summary.json.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { readSuite } from "./read-suite.mjs";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
/** A run still going after this is stopped and recorded as timed out: the quiet suite takes about 22 min on 12 CPUs, longer pinned to 2. */
const RUN_LIMIT_MS = 240 * 60_000;
const SAMPLE_MS = 5_000;
/** The six tests TFP-318 is about, by file, and the watched one: marked in the summary, never treated differently. */
const WATCHED_FILES = [
    "src/lib/generate/active-guard.test.ts",
    "src/lib/run/cap-arrivals.test.ts",
    "src/lib/introspect/routes.test.ts",
    "src/lib/generate/mock/performance-bands.test.ts",
    "src/lib/run/timing.test.ts",
    "src/app/api/generate/route.inspect.test.ts",
    "src/lib/storage/data-dir.test.ts",
];

const arg = (name) => {
    const at = process.argv.indexOf(name);
    return at === -1 ? null : process.argv[at + 1] ?? null;
};
const out = arg("--out");
if (!out) throw new Error("--out <folder> is required");
const runs = Number(arg("--runs") ?? 1);
if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs takes a whole number above 0");
const quiet = process.argv.includes("--quiet");
const label = arg("--label") ?? (quiet ? "quiet" : "under load");
const testFile = arg("--test");
const namePattern = arg("--name");
if (namePattern && !testFile) throw new Error("--name needs --test");

const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH;
if (!browsers || !existsSync(browsers)) throw new Error("PLAYWRIGHT_BROWSERS_PATH must name the real browsers (TFP-290)");
const docker = spawnSync("docker", ["info", "--format", "{{.ServerVersion}} {{.NCPU}}"], { encoding: "utf8", timeout: 60_000, windowsHide: true });
if (docker.status !== 0) throw new Error(`Docker isn't answering, so the sandbox tests would fail or skip: ${(docker.stderr ?? "").trim()}`);
mkdirSync(out, { recursive: true });

const git = (...args) => (spawnSync("git", args, { cwd: ROOT, encoding: "utf8", windowsHide: true }).stdout ?? "").trim();
/** The CPUs this process may run on: all of them, unless it is pinned (TFP-318's WSL runs, `taskset -c 0-1`). */
function allowedCpus() {
    const all = cpus().map((_, index) => index);
    if (process.platform !== "linux") return all;
    const list = /^Cpus_allowed_list:\s*(.+)$/m.exec(readFileSync("/proc/self/status", "utf8"))?.[1] ?? "";
    const allowed = list.split(",").flatMap((part) => {
        const [from, to = from] = part.split("-").map(Number);
        return Array.from({ length: to - from + 1 }, (_, offset) => from + offset);
    });
    return allowed.length === availableParallelism() ? allowed : all;
}
const allowed = allowedCpus();
const logicalCpus = allowed.length;
const loadWorkers = quiet ? 0 : Math.floor(logicalCpus / 2);

/** Busy loops, one per worker thread, at normal priority: they compete with the suite as a busy machine would. */
function startLoad(count) {
    const workers = Array.from({ length: count }, () => new Worker("for (;;) {}", { eval: true }));
    return () => Promise.all(workers.map((worker) => worker.terminate()));
}

/** CPU use of the CPUs this process may run on (the whole machine unless pinned), every 5 s, from the OS's own counters. */
function startSampling() {
    const samples = [];
    const total = (list) => list.reduce((sum, cpu) => {
        const times = Object.values(cpu.times);
        return { all: sum.all + times.reduce((a, b) => a + b, 0), idle: sum.idle + cpu.times.idle };
    }, { all: 0, idle: 0 });
    const mine = () => cpus().filter((_, index) => allowed.includes(index));
    let last = total(mine());
    const timer = setInterval(() => {
        const now = total(mine());
        const all = now.all - last.all;
        if (all > 0) samples.push(Math.round((1 - (now.idle - last.idle) / all) * 1000) / 10);
        last = now;
    }, SAMPLE_MS);
    return () => {
        clearInterval(timer);
        return samples;
    };
}

const spread = (values) => {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    return { samples: values.length, median, min: sorted[0], max: sorted.at(-1) };
};

function runSuite(log, env) {
    return new Promise((resolveRun) => {
        // Outside Windows, the run is its own process group, so the limit can stop all of it: killing only the shell
        // or npm left node --test holding the log's pipes, and the harness waited on them for good (TFP-318 review).
        const options = { cwd: ROOT, env, windowsHide: true, detached: process.platform !== "win32" };
        const child = testFile
            ? spawn(process.execPath, ["--import", "./scripts/register-node-test-ts-resolver.mjs", "--experimental-strip-types", "--test", ...(namePattern ? [`--test-name-pattern=${namePattern}`] : []), testFile], options)
            : spawn("npm run test:unit", { ...options, shell: true });
        const stream = createWriteStream(log);
        child.stdout.pipe(stream, { end: false });
        child.stderr.pipe(stream, { end: false });
        let timedOut = false;
        const limit = setTimeout(() => {
            timedOut = true;
            // The whole tree: npm, node --test and every browser or server a test started.
            if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
            else process.kill(-child.pid, "SIGKILL");
        }, RUN_LIMIT_MS);
        child.on("close", (code) => {
            clearTimeout(limit);
            stream.end(() => resolveRun({ code, timedOut }));
        });
    });
}

const commit = { head: git("rev-parse", "HEAD"), changed: git("status", "--porcelain").split("\n").filter(Boolean) };
const records = [];
for (let n = 1; n <= runs; n++) {
    const localAppData = mkdtempSync(join(tmpdir(), "tfp318-lad-"));
    const env = { ...process.env, LOCALAPPDATA: localAppData, PLAYWRIGHT_BROWSERS_PATH: browsers, UNDER_LOAD_RUN: String(n) };
    const log = join(out, `run-${n}.log`);
    const stopLoad = startLoad(loadWorkers);
    const stopSampling = startSampling();
    const startedAt = new Date();
    console.log(`${startedAt.toISOString()} run ${n} of ${runs} started (${label}, ${loadWorkers} busy thread(s) of ${logicalCpus})`);
    const { code, timedOut } = await runSuite(log, env);
    const endedAt = new Date();
    const samples = stopSampling();
    await stopLoad();
    // A file something the run left behind still holds (Windows: EBUSY, EPERM) is a note, not the end of the harness.
    let cleanup = "removed";
    try {
        rmSync(localAppData, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
        cleanup = `not removed: ${error.code ?? error.message}; left at ${localAppData}`;
        console.log(`${new Date().toISOString()} run ${n}: the temporary LOCALAPPDATA ${cleanup}`);
    }
    const text = readFileSync(log, "utf8");
    const suite = readSuite(text);
    // Top-level tests only: node --test indents subtests and prints the failing ones again at the end.
    const tests = [...text.split(/^✖ failing tests:\r?$/mu)[0].matchAll(/^(✔|✖) (.+) \(([\d.]+)ms\)\r?$/gmu)].map(([, mark, title, ms]) => ({ title, ms: Number(ms), passed: mark === "✔" }));
    const record = {
        run: n, of: runs, label, startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), durationMs: endedAt.getTime() - startedAt.getTime(),
        exitCode: code, timedOut,
        load: { generator: quiet ? "none (the quiet run)" : "busy loops in worker threads, normal priority, started by this harness", busyThreads: loadWorkers, logicalCpus, machineCpuPercent: spread(samples), sampleMs: SAMPLE_MS },
        ...suite,
        test: testFile ? { file: testFile, name: namePattern } : "the full unit suite (npm run test:unit)",
        tests,
        failures: suite.failures.map((failure) => ({ ...failure, watchedFile: WATCHED_FILES.some((file) => failure.at.startsWith(file)) })),
        env: { localAppData: `a new temporary folder, ${cleanup} after the run`, browsers, docker: (docker.stdout ?? "").trim() },
        commit, node: process.version,
    };
    records.push(record);
    writeFileSync(join(out, `run-${n}.json`), JSON.stringify(record, null, 2));
    console.log(`${endedAt.toISOString()} run ${n}: exit ${code}${timedOut ? " (timed out)" : ""}, ${JSON.stringify(suite.counts)}, ${suite.failures.length} failure(s), CPU median ${record.load.machineCpuPercent?.median ?? "-"}%`);
}

const byTest = new Map();
for (const record of records) {
    for (const failure of record.failures) {
        const key = `${failure.at} ${failure.title}`;
        const entry = byTest.get(key) ?? { at: failure.at, title: failure.title, watchedFile: failure.watchedFile, failedInRuns: [] };
        entry.failedInRuns.push(record.run);
        byTest.set(key, entry);
    }
}
writeFileSync(join(out, "summary.json"), JSON.stringify({
    label, runs, busyThreads: loadWorkers, logicalCpus, commit,
    perRun: records.map((record) => ({ run: record.run, exitCode: record.exitCode, timedOut: record.timedOut, durationMs: record.durationMs, counts: record.counts, failures: record.failures.length, machineCpuPercent: record.load.machineCpuPercent })),
    failingTests: [...byTest.values()],
}, null, 2));
console.log(`done: ${records.length} run(s), ${byTest.size} distinct failing test(s)`);
