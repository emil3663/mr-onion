// TFP-315: why tests are slower in the sandbox, and why some stall (the Phase 45 record, TFP-315, owner rulings of
// 2026-12-05). Benchmark code only; its results are diagnostic and count toward no decision. Run with a temporary
// LOCALAPPDATA and PLAYWRIGHT_BROWSERS_PATH set to the real browsers (TFP-290), as its own process (investigate.ps1):
//
//   node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types \
//     benchmarks/sandbox-measure/investigate.mts --mode repro|pairs --out <folder> --keep <folder outside the repo>
//     [--runs N] [--pairs N [--ignore-load]] --cpus N [--proxy-cpus 0.5|1]
//
// --mode repro (Part 1): the stand-in specs on the run route, sandbox and host in the same loop, N runs (100); a failed
//   side's whole folder (its trace, video and report) is copied to --keep before the harness removes it.
// --mode pairs (Part 2): the traced copies on the run route, N pairs (6) under TFP-231's load rules, every side's folder
//   copied to --keep; each pair compared by the rule. --proxy-cpus 1 is variant (b), with `docker stats` sampled.
// Traces and kept folders stay out of the repo: --keep must be outside it.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { siteFolderName } from "@/lib/site-suites/store";
import { dataDir } from "@/lib/storage/data-dir";
import { sandboxImageTag } from "@/lib/sandbox/image";
import { SANDBOX_LIMITS, SANDBOX_PROXY_LIMITS, sandboxProxyArgs, sandboxReadiness, sandboxRunArgs, setConnectionLoggingForMeasurement } from "@/lib/sandbox/sandbox";
import { clearanceCounts, readRun, stepTwoOutcome, type ProxyLog, type RelayLog, type RunReading } from "./connection-reading.mts";
import { shownTarget } from "@/lib/sandbox/connections";
import { SPECS_DIR, TOOLSHOP, TOOLSHOP_API } from "./constants.mts";
import { admitSpec, busyPercent, costPairProblem, cpuLimitProblem, expectedKeys, firstSide, loadStop, median, requestCapCheck, sideIncomplete, sidesDiffer, splitFromEvents, windowTooBusy, type SandboxSplit, type Status } from "./rules.mts";
import { buildSpecs, buildTracedSpecs } from "./make-specs.mts";
import { resetToolshop, runHost, runSandboxCheck, runSandboxRun, sampleBusy, seedCrawlRecord, settledAfterWindow, watchDockerEvents, type KeepTo, type SideResult } from "./sides.mts";
import { comparePair, dockerStatsLine, proxyCpuProblem, ruleAnswer, stallReading, stallTally, testRuns, type PairComparison, type TestRun } from "./requests.mts";

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const mode = arg("--mode");
const out = arg("--out");
const keep = arg("--keep");
if (mode !== "repro" && mode !== "pairs" && mode !== "cost") throw new Error("--mode repro|pairs|cost is required");
if (!out || !keep) throw new Error("--out <folder> and --keep <folder> are required");
const repoRoot = process.cwd();
if (!relative(repoRoot, resolve(keep)).startsWith("..")) throw new Error(`--keep (${keep}) must be outside the repo: traces stay out of it`);
const count = Number(arg(mode === "repro" ? "--runs" : "--pairs") ?? (mode === "repro" ? 100 : 6));
if (!Number.isInteger(count) || count < 1) throw new Error("--runs / --pairs take a whole number above 0");
const ignoreLoad = process.argv.includes("--ignore-load");
if (ignoreLoad && (mode === "repro" || count === 6)) throw new Error("--ignore-load is for a dry pairs or cost run (--pairs N other than 6) only");
const sandboxCpus = Number(arg("--cpus"));
const proxyCpus = Number(arg("--proxy-cpus") ?? 0.5);
if (proxyCpus !== 0.5 && proxyCpus !== 1) throw new Error("--proxy-cpus is 0.5 (the product's) or 1 (variant (b)) only");
(SANDBOX_LIMITS as { cpus: number }).cpus = sandboxCpus;
(SANDBOX_PROXY_LIMITS as { cpus: number }).cpus = proxyCpus;
// Ruling 5: exactly the limits asked for, read from the product's own arguments, or no measurement.
// TFP-317: the container gets the chosen limit within Docker's own count, as the product's readiness check gives it.
const readiness = await sandboxReadiness();
const limitProblem = ("problem" in readiness ? readiness.problem : cpuLimitProblem(sandboxCpus, sandboxRunArgs("check", "image", "specs", "out", undefined, {}, undefined, undefined, undefined, readiness.cpus))) ?? proxyCpuProblem(proxyCpus, sandboxProxyArgs("p", "image", "config", "out"));
if (limitProblem) throw new Error(limitProblem);
await mkdir(out, { recursive: true });
await mkdir(keep, { recursive: true });

const stop = async (why: string, extra: Record<string, unknown> = {}) => {
    await writeFile(join(out, "stopped.json"), JSON.stringify({ at: new Date().toISOString(), why, ...extra }, null, 2)).catch(() => undefined);
    console.error(`stopped: ${why}`);
    process.exit(2);
};
process.on("unhandledRejection", (error) => { void stop(`unexpected error: ${error instanceof Error ? error.message : String(error)}`); });
process.on("uncaughtException", (error) => { void stop(`unexpected error: ${error.message}`); });
process.on("SIGINT", () => process.exit(130));

// Preconditions, as TFP-231's harness: nothing touches the real data folder, the browsers are found, the target is local.
const local = process.env.LOCALAPPDATA ?? "";
const realTmp = realpathSync(tmpdir());
if (!local || !realpathSync(local).startsWith(realTmp + sep)) await stop(`LOCALAPPDATA (${local || "unset"}) isn't a temporary folder under ${realTmp}`);
if (!process.env.PLAYWRIGHT_BROWSERS_PATH || !existsSync(process.env.PLAYWRIGHT_BROWSERS_PATH)) await stop("PLAYWRIGHT_BROWSERS_PATH isn't set to the real browsers (TFP-290)");
const cap = requestCapCheck(TOOLSHOP);
if (cap.stop) await stop(cap.stop);
const image = sandboxImageTag();
if (spawnSync("docker", ["image", "inspect", image], { windowsHide: true }).status !== 0) await stop(`the sandbox image ${image} isn't present`);
for (const url of [TOOLSHOP, `${TOOLSHOP_API}/products`]) {
    const answer = await fetch(url, { signal: AbortSignal.timeout(10_000) }).then((r) => r.status, () => 0);
    if (answer !== 200) await stop(`${url} doesn't answer (${answer}): start the local Toolshop (sprint5)`);
}

// The spec: the stand-in (Part 1) or its traced copy (Part 2), admitted by its own hash list and equal to what
// make-specs builds from the product's generators.
const [name, hashFile, built] = mode !== "pairs" ? ["run-pass.spec.ts", "hashes.json", buildSpecs()] as const : ["run-pass.traced.spec.ts", "traced-hashes.json", buildTracedSpecs()] as const;
const bytes = readFileSync(join(SPECS_DIR, name));
const refused = admitSpec(name, bytes, JSON.parse(readFileSync(join(SPECS_DIR, hashFile), "utf8")));
if (refused) await stop(refused);
if (bytes.toString("utf8") !== built[name as keyof typeof built]) await stop(`${name} isn't what make-specs.mts builds`);
const text = bytes.toString("utf8");
const expected = expectedKeys(name, text);

const crawl = await seedCrawlRecord(dataDir(), siteFolderName(new URL(TOOLSHOP).origin));
const watch = watchDockerEvents();
// Variant (b) only: `docker stats` for the sandbox's containers, sampled as Docker streams it (ruling 5, Low 4).
const stats: Array<{ at: string; name: string; cpu: string; memory: string }> = [];
const statsChild = proxyCpus === 1 ? spawn("docker", ["stats", "--format", "{{json .}}"], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }) : null;
let statsBuffer = "";
statsChild?.stdout?.setEncoding("utf8");
statsChild?.stdout?.on("data", (chunk: string) => {
    statsBuffer += chunk;
    const lines = statsBuffer.split("\n");
    statsBuffer = lines.pop() ?? "";
    for (const line of lines) {
        const sample = dockerStatsLine(line);
        if (sample) stats.push({ at: new Date().toISOString(), ...sample });
    }
});
process.on("exit", () => { watch.stop(); statsChild?.kill(); });

interface SideRecord {
    resetMs: number; wallMs: number; hash: string | null; ran: boolean; statuses: Record<string, Status>; refused: SideResult["refused"]; notes: string[];
    /** Playwright's own stats.duration, and every test's duration and status (ruling 3, first rulings' 7). */
    playwrightDurationMs: number | null; tests: Array<Omit<TestRun, "requests"> & { requests: number | null }>;
    /** The sandbox's split from Docker's events: testsMs is the test container's lifetime. */
    split?: SandboxSplit | string; kept: string | null; incomplete: string | null;
    /** TFP-316: the sandbox run's connection logs read by the fixed rule (connection-reading.mts). */
    connectionReading?: RunReading | null;
}

/** TFP-316: a sandbox run's reading, or null when its proxy log wasn't stored or couldn't be read (listed, not counted). */
function readingOf(r: SideResult): RunReading | null {
    const proxy = r.connections?.proxy as ProxyLog | null | undefined;
    if (!proxy || proxy.problem) return null;
    const relayed = new Set((r.proxyConfig?.local ?? []).map((pair) => shownTarget(pair)));
    return readRun(proxy, (r.connections?.relay as RelayLog | null) ?? null, relayed);
}

const failedSide = (r: SideResult) => !r.ran || sideIncomplete("", expected, r.statuses, r.ran) !== null || Object.values(r.statuses).some((s) => s !== "passed" && s !== "skipped");

async function runSide(side: "host" | "sandbox", label: string, keepAlways: boolean): Promise<{ record: SideRecord; runs: TestRun[] }> {
    const resetMs = await resetToolshop();
    const before = watch.events.length;
    let kept: string | null = null;
    const keepTo: KeepTo = (r) => (keepAlways || failedSide(r) ? (kept = join(keep as string, `${label}-${side}`)) : null);
    const r = side === "host" ? await runHost(name, text, "run", keepTo) : await runSandboxRun(name, text, keepTo);
    let split: SandboxSplit | string | undefined;
    if (side === "sandbox") {
        const returnedAt = watch.events.length - before;
        await new Promise((done) => setTimeout(done, 1500));
        split = splitFromEvents(watch.events.slice(before), r.wallMs, returnedAt);
    }
    const runs = testRuns(r.report, name);
    const report = r.report as { stats?: { duration?: number } };
    return {
        runs,
        record: {
            resetMs, wallMs: r.wallMs, hash: r.hash, ran: r.ran, statuses: r.statuses, refused: r.refused, notes: r.notes,
            playwrightDurationMs: report.stats?.duration ?? null, tests: runs.map((t) => ({ ...t, requests: t.requests?.length ?? null })),
            split, kept, incomplete: sideIncomplete(side, expected, r.statuses, r.ran),
            ...(side === "sandbox" ? { connectionReading: readingOf(r) } : {}),
        },
    };
}

const setUp = { mode, spec: name, sandboxCpus, proxyCpus, image, crawlRecord: crawl, cpus: `${cpus().length} × ${cpus()[0]?.model}`, keptOutsideTheRepo: true, startedAt: new Date().toISOString() };

if (mode === "repro") {
    // Part 1: N runs, host and sandbox in the same loop, the side that goes first alternating; no load gate (the busy
    // share during each run is recorded). A failed side's folder is kept.
    const runs: Array<{ index: number; first: "host" | "sandbox"; busyPercent: number; host: SideRecord; sandbox: SideRecord }> = [];
    // TFP-316: Step 2's outcome, from the failing sandbox runs' readings (connection-reading.mts).
    const stepTwo = () => stepTwoOutcome(runs.filter((r) => !r.sandbox.ran || Object.values(r.sandbox.statuses).some((v) => v !== "passed" && v !== "skipped")).map((r) => r.sandbox.connectionReading ?? null));
    // TFP-316 A's clearance (owner ruling, 2026-12-08): every sandbox run's drops, retried and no-connect requests.
    const clearance = () => clearanceCounts(runs.map((r) => ({ run: r.index, reading: r.sandbox.connectionReading ?? null })));
    const save = () => writeFile(join(out, "results.json"), JSON.stringify({ setUp, runs, tally: tallyWithReading(), stepTwo: stepTwo(), clearance: clearance() }, null, 2));
    const tallyWithReading = () => Object.fromEntries(Object.entries(stallTally(runs.map((r) => ({ host: r.host.statuses, sandbox: r.sandbox.statuses })))).map(([key, t]) => [key, { ...t, reading: stallReading(t) }]));
    let notRunInARow = 0;
    try {
        for (let index = 0; index < count; index++) {
            const first = firstSide(index);
            const before = cpus();
            const sides = {} as Record<"host" | "sandbox", SideRecord>;
            for (const side of first === "host" ? (["host", "sandbox"] as const) : (["sandbox", "host"] as const)) sides[side] = (await runSide(side, `run-${String(index + 1).padStart(3, "0")}`, false)).record;
            if (sides.host.hash && sides.sandbox.hash) {
                const differ = sidesDiffer(sides.host.hash, sides.sandbox.hash);
                if (differ) await stop(differ);
            }
            runs.push({ index: index + 1, first, busyPercent: busyPercent(before, cpus()), ...sides });
            await save();
            const failed = (s: SideRecord) => Object.entries(s.statuses).filter(([, v]) => v !== "passed" && v !== "skipped").map(([k, v]) => `${k.split(" › ").at(-1)}: ${v}`);
            const reading = sides.sandbox.connectionReading;
            const counted = reading ? `drops ${reading.drops}, retried ${reading.retried}, no-connect ${reading.noConnect}` : "no readable log";
            console.log(`run ${index + 1}: sandbox ${(sides.sandbox.wallMs / 1000).toFixed(1)} s (${counted})${failed(sides.sandbox).length ? ` FAILED ${failed(sides.sandbox).join("; ")}` : ""}${sides.sandbox.incomplete ? ` (${sides.sandbox.incomplete})` : ""}; host ${(sides.host.wallMs / 1000).toFixed(1)} s${failed(sides.host).length ? ` FAILED ${failed(sides.host).join("; ")}` : ""}`);
            notRunInARow = sides.sandbox.ran ? 0 : notRunInARow + 1;
            if (notRunInARow >= 5) await stop("the sandbox didn't run its tests 5 times in a row");
        }
    } catch (error) {
        await save();
        await stop(`unexpected error: ${error instanceof Error ? error.message : String(error)}`);
    }
    await save();
    console.log(JSON.stringify({ tally: tallyWithReading(), stepTwo: stepTwo(), clearance: clearance().total }, null, 2));
    process.exit(0);
}

if (mode === "cost") {
    // TFP-316: the logging's cost (owner ruling, 2026-12-08): N pairs (6), both sides in the sandbox, one with the
    // connection logs on (the product) and one with them off (as before TFP-316), the side that goes first alternating,
    // under TFP-231's load rules. The limit is per check (the code review): each side runs the gap check through
    // runGapSpec (judged) and then the stand-in run pass through runSandboxPass (recorded beside it). More than
    // COST_LIMIT_MS per check means revisiting.
    const COST_LIMIT_MS = 200;
    const gapName = "gap-check.spec.ts";
    const gapBytes = readFileSync(join(SPECS_DIR, gapName));
    const gapRefused = admitSpec(gapName, gapBytes, JSON.parse(readFileSync(join(SPECS_DIR, "hashes.json"), "utf8")));
    if (gapRefused) await stop(gapRefused);
    if (gapBytes.toString("utf8") !== buildSpecs()[gapName as keyof ReturnType<typeof buildSpecs>]) await stop(`${gapName} isn't what make-specs.mts builds`);
    const gapText = gapBytes.toString("utf8");
    const gapKey = expectedKeys(gapName, gapText)[0];
    interface CostSide { check: { wallMs: number; statuses: Record<string, Status>; logged: boolean; notes: string[] }; run: SideRecord }
    interface CostPair { index: number; first: "on" | "off"; busyPercent: number; windowBefore: number; windowAfter: number; on: CostSide; off: CostSide; checkCostMs: number; runCostMs: number }
    const pairs: CostPair[] = [];
    const repeatedCost: Array<{ index: number; windowAfter: number }> = [];
    // A pair whose gap check didn't pass is no sample (Step 1's second review): repeated, and 3 in a row stop the step.
    const notSamples: Array<{ index: number; why: string }> = [];
    let notSamplesInARow = 0;
    const answer = () => (pairs.length === 0 ? null : {
        pairs: pairs.length,
        perPairCheckCostMs: pairs.map((p) => Math.round(p.checkCostMs)),
        medianCheckCostMs: Math.round(median(pairs.map((p) => p.checkCostMs))),
        limitMs: COST_LIMIT_MS,
        revisit: median(pairs.map((p) => p.checkCostMs)) > COST_LIMIT_MS,
        recordedBeside: { perPairRunCostMs: pairs.map((p) => Math.round(p.runCostMs)), medianRunCostMs: Math.round(median(pairs.map((p) => p.runCostMs))) },
    });
    const saveCost = () => Promise.all([writeFile(join(out, "results.json"), JSON.stringify({ setUp, pairs, repeated: repeatedCost, notSamples }, null, 2)), writeFile(join(out, "answer.json"), JSON.stringify(answer(), null, 2))]);
    let repeats = 0;
    try {
        while (pairs.length < count) {
            const waitStarted = performance.now();
            let busy = await sampleBusy();
            while (!ignoreLoad && windowTooBusy(busy)) {
                const why = loadStop(performance.now() - waitStarted, repeats);
                if (why) { await saveCost(); await stop(why, { lastBusyPercent: busy }); }
                busy = await sampleBusy();
            }
            const index = pairs.length + repeatedCost.length + notSamples.length + 1;
            const first = firstSide(pairs.length) === "host" ? "on" : "off";
            const before = cpus();
            const sides = {} as Record<"on" | "off", CostSide>;
            for (const side of first === "on" ? (["on", "off"] as const) : (["off", "on"] as const)) {
                setConnectionLoggingForMeasurement(side === "on");
                try {
                    await resetToolshop();
                    const check = await runSandboxCheck(gapName, gapText, gapKey);
                    const logged = Boolean(check.proxyConfig && "connectionLog" in (check.proxyConfig as Record<string, unknown>));
                    if (!check.ran) await stop(`the ${side} side's gap check didn't run`, { notes: check.notes });
                    const run = (await runSide("sandbox", `cost-${index}-${side}`, false)).record;
                    sides[side] = { check: { wallMs: check.wallMs, statuses: check.statuses, logged, notes: check.notes }, run };
                } finally {
                    setConnectionLoggingForMeasurement(true);
                }
            }
            const pairBusy = busyPercent(before, cpus());
            for (const side of ["on", "off"] as const) if (sides[side].run.incomplete) await stop(sides[side].run.incomplete as string, { notes: sides[side].run.notes });
            if (sides.on.run.hash && sides.off.run.hash && sides.on.run.hash !== sides.off.run.hash) await stop("the two sides received different specs");
            if (!sides.on.check.logged || sides.off.check.logged) await stop("the gap check's proxy config doesn't match its side (logs on, logs off)");
            if (!sides.on.run.connectionReading) await stop("the logging-on side stored no connection log");
            if (sides.off.run.connectionReading) await stop("the logging-off side stored a connection log");
            const notSample = costPairProblem(sides.on.check.statuses, sides.off.check.statuses);
            if (notSample) {
                notSamples.push({ index, why: notSample });
                console.log(`cost pair ${index}: not a sample: ${notSample}`);
                await saveCost();
                if (++notSamplesInARow >= 3) await stop(`3 pairs in a row weren't samples: ${notSample}`);
                continue;
            }
            notSamplesInARow = 0;
            const windowAfter = await settledAfterWindow((ms) => new Promise((done) => setTimeout(done, ms)), () => sampleBusy());
            if (!ignoreLoad && windowTooBusy(windowAfter)) {
                repeatedCost.push({ index, windowAfter });
                repeats += 1;
                const why = loadStop(0, repeats);
                if (why) { await saveCost(); await stop(why); }
                continue;
            }
            repeats = 0;
            pairs.push({ index, first, busyPercent: pairBusy, windowBefore: busy, windowAfter, on: sides.on, off: sides.off, checkCostMs: sides.on.check.wallMs - sides.off.check.wallMs, runCostMs: sides.on.run.wallMs - sides.off.run.wallMs });
            await saveCost();
            console.log(`cost pair ${pairs.length}: check on ${(sides.on.check.wallMs / 1000).toFixed(2)} s, off ${(sides.off.check.wallMs / 1000).toFixed(2)} s, cost ${((sides.on.check.wallMs - sides.off.check.wallMs) / 1000).toFixed(2)} s; run pass cost ${((sides.on.run.wallMs - sides.off.run.wallMs) / 1000).toFixed(2)} s; CPU before ${busy.toFixed(1)}%, during ${pairBusy.toFixed(1)}%, after ${windowAfter.toFixed(1)}%`);
        }
    } catch (error) {
        await saveCost();
        await stop(`unexpected error: ${error instanceof Error ? error.message : String(error)}`);
    }
    await saveCost();
    console.log(JSON.stringify(answer(), null, 2));
    process.exit(0);
}

// Part 2: N pairs under TFP-231's load rules (a quiet window before, a settled one after, a busy pair repeated), every
// side's folder kept, each pair compared by the rule.
interface PairRecord { index: number; first: "host" | "sandbox"; busyPercent: number; windowBefore: number; windowAfter: number; host: SideRecord; sandbox: SideRecord; comparison: PairComparison }
const kept: PairRecord[] = [];
const repeated: Array<{ index: number; windowAfter: number }> = [];
const summary = () => {
    if (kept.length === 0) return null;
    const m = (values: Array<number | null | undefined>) => { const v = values.filter((x): x is number => typeof x === "number"); return v.length ? median(v) : null; };
    const life = (s: SideRecord) => (typeof s.split === "object" ? s.split.testsMs : null);
    const answer = ruleAnswer(kept.map((p) => p.comparison.ratio));
    const extra = m(kept.map((p) => p.comparison.extraInFlightMs));
    const durationDiff = m(kept.map((p) => p.comparison.durationDiffMs));
    return {
        diagnostic: "TFP-315: ungated; it explains, it doesn't decide, and counts toward no decision",
        pairs: kept.length,
        rule: { ...answer, perPair: kept.map((p) => p.comparison.ratio) },
        medians: {
            extraInFlightMs: extra,
            standInDurationDiffMs: durationDiff,
            allTestsDurationDiffMs: m(kept.map((p) => p.comparison.allTests.sandboxSumMs - p.comparison.allTests.hostSumMs)),
            playwrightDurationDiffMs: m(kept.map((p) => (p.sandbox.playwrightDurationMs ?? NaN) - (p.host.playwrightDurationMs ?? NaN))),
            wallDiffMs: m(kept.map((p) => p.sandbox.wallMs - p.host.wallMs)),
            sandboxContainerLifeMs: m(kept.map((p) => life(p.sandbox))),
            hostPlaywrightDurationMs: m(kept.map((p) => p.host.playwrightDurationMs)),
        },
        // Ruling 3: the ticket's ~1.75 s is the container's lifetime on the check route less the host's (TFP-314, 4 CPUs).
        ticketGapMs: 1750,
        shareOfTicketGap: { extraInFlight: extra === null ? null : extra / 1750, standInDurationDiff: durationDiff === null ? null : durationDiff / 1750 },
        statuses: kept.map((p) => ({ pair: p.index, host: p.host.statuses, sandbox: p.sandbox.statuses })),
    };
};
const save = () => Promise.all([
    writeFile(join(out, "results.json"), JSON.stringify({ setUp, kept, repeated }, null, 2)),
    writeFile(join(out, "answer.json"), JSON.stringify(summary(), null, 2)),
    ...(statsChild ? [writeFile(join(out, "docker-stats.json"), JSON.stringify({ note: "supports comparing variant (b) with (a) only; it can't show whether the proxy was held back at 0.5", samples: stats }, null, 2))] : []),
]);
let repeatsInARow = 0;
try {
    while (kept.length < count) {
        const waitStarted = performance.now();
        let busy = await sampleBusy();
        while (!ignoreLoad && windowTooBusy(busy)) {
            const why = loadStop(performance.now() - waitStarted, repeatsInARow);
            if (why) { await save(); await stop(why, { lastBusyPercent: busy }); }
            busy = await sampleBusy();
        }
        const index = kept.length + repeated.length + 1;
        const first = firstSide(kept.length);
        const before = cpus();
        const sides = {} as Record<"host" | "sandbox", { record: SideRecord; runs: TestRun[] }>;
        for (const side of first === "host" ? (["host", "sandbox"] as const) : (["sandbox", "host"] as const)) sides[side] = await runSide(side, `pair-${index}${proxyCpus === 1 ? "-proxy-1" : ""}`, true);
        const pairBusy = busyPercent(before, cpus());
        if (!sides.host.record.hash || !sides.sandbox.record.hash) await stop(`the spec the ${sides.host.record.hash ? "sandbox" : "host"} received wasn't seen`);
        const differ = sidesDiffer(sides.host.record.hash as string, sides.sandbox.record.hash as string);
        if (differ) await stop(differ);
        for (const side of ["host", "sandbox"] as const) if (sides[side].record.incomplete) await stop(sides[side].record.incomplete as string, { notes: sides[side].record.notes });
        if (typeof sides.sandbox.record.split === "string") await stop(sides.sandbox.record.split);
        const windowAfter = await settledAfterWindow((ms) => new Promise((done) => setTimeout(done, ms)), () => sampleBusy());
        if (!ignoreLoad && windowTooBusy(windowAfter)) {
            repeated.push({ index, windowAfter });
            repeatsInARow += 1;
            const why = loadStop(0, repeatsInARow);
            if (why) { await save(); await stop(why); }
            continue;
        }
        repeatsInARow = 0;
        const comparison = comparePair(sides.host.runs, sides.sandbox.runs);
        kept.push({ index, first, busyPercent: pairBusy, windowBefore: busy, windowAfter, host: sides.host.record, sandbox: sides.sandbox.record, comparison });
        await save();
        console.log(`pair ${kept.length}: extra in flight ${(comparison.extraInFlightMs / 1000).toFixed(2)} s, stand-ins' extra duration ${(comparison.durationDiffMs / 1000).toFixed(2)} s, ratio ${comparison.ratio === null ? "n/a" : comparison.ratio.toFixed(2)}; CPU before ${busy.toFixed(1)}%, during ${pairBusy.toFixed(1)}%, after ${windowAfter.toFixed(1)}%`);
    }
} catch (error) {
    await save();
    await stop(`unexpected error: ${error instanceof Error ? error.message : String(error)}`);
}
await save();
console.log(JSON.stringify(summary(), null, 2));
process.exit(0);
