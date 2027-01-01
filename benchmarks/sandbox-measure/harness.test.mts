// TFP-231: the measurement harness's rules and guards (the design check's attacks), each seen failing first.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { MR_ONION_USUAL_PORTS } from "@/lib/sandbox/network";
import { createRunFolder } from "@/lib/run/run-folders";
import { gapOutcomeOf } from "@/lib/gap-writer/gap-run";
import { pathToFileURL } from "node:url";
import { BASELINE_FILE, REFUSED_HOST_PORT, SETTLE_MS, SPECS_DIR, TOOLSHOP } from "./constants.mts";
import { buildSpecs } from "./make-specs.mts";
import { SANDBOX_CPU_REFUSED, SANDBOX_UNAVAILABLE, sandboxConfig } from "@/lib/sandbox/sandbox";
import {
    admitSpec, allowedSetMissing, busyPercent, cpuLimitProblem, diagnosticNeedsMorePairs, expectedKeys, figures, firstSide, gapCheckStatus, judgeDecision6, loadStop, needsMorePairs, passOrFail,
    hostFlakesByPair, pairsWithDifferentResults, requestCapCheck, ruleSevenBroken, runFolderConfigAddsOnlyItsFolder, settingsDiffer, scoreDecision7, sha256, sideIncomplete, sidesDiffer, splitFromEvents, statusesOf,
    versionsDiffer, windowTooBusy, costPairProblem, proxyCostAnswer, baselineMismatch, readBaseline, type Baseline, type Decision7Run, type DockerEvent,
} from "./rules.mts";
import { capturing, hostArgs, keepFolder, settledAfterWindow, timeReadinessAndSweep, type SideResult } from "./sides.mts";
import { REQUEST_LISTENER, buildTracedSpecs } from "./make-specs.mts";
import { comparePair, dockerStatsLine, inFlightMs, interval, matchRequests, proxyCpuProblem, ruleAnswer, stallReading, stallTally, testRuns, type RequestRecord, type TestRun } from "./requests.mts";
import { SANDBOX_PROXY_LIMITS, sandboxProxyArgs } from "@/lib/sandbox/sandbox";
import { clearanceCounts, DROP_MS, HOP_SHARE, readRun, stepTwoOutcome, UNCLASSIFIED_LIMIT, type ProxyLog, type RelayLog, type RunReading } from "./connection-reading.mts";

const ROOT = join(SPECS_DIR, "..", "..", "..");
const HASHES: Record<string, string> = JSON.parse(readFileSync(join(SPECS_DIR, "hashes.json"), "utf8"));

// Attack 1: the harness runs only what it should.

test("a model-marked spec is refused even when its hash is on the list", () => {
    const marked = buildSpecs()["gap-check.spec.ts"].replace("stand-in check: ", "gap test: ");
    const reason = admitSpec("marked.spec.ts", marked, { "marked.spec.ts": sha256(marked) });
    assert.match(reason ?? "", /model-written/);
});

test("a spec off the list, or with other bytes, is refused", () => {
    const text = buildSpecs()["run-pass.spec.ts"];
    assert.match(admitSpec("other.spec.ts", text, HASHES) ?? "", /isn't one of/);
    assert.match(admitSpec("run-pass.spec.ts", `${text}\n`, HASHES) ?? "", /don't match/);
});

test("the committed stand-ins are what make-specs builds, match their hashes and carry no model marker", () => {
    const built = buildSpecs();
    assert.deepEqual(Object.keys(HASHES).sort(), Object.keys(built).sort());
    for (const [name, text] of Object.entries(built)) {
        const committed = readFileSync(join(SPECS_DIR, name));
        assert.equal(committed.toString("utf8"), text, `${name} differs from what make-specs builds: run make-specs.mts again and commit the new specs and hashes (README)`);
        assert.equal(admitSpec(name, committed, HASHES), null);
    }
    assert.match(built["gap-check.spec.ts"], /test\.use\(\{ baseURL: 'http:\/\/localhost:4200' \}\)/, "built with gapSpec: the base-URL line runGapSpec reads");
    assert.match(built["gap-check.spec.ts"], /tfReadOnlyGuarded\(page/, "inside the product's read-only guard");
});

test("the refused host's port is none of the Toolshop's or Mr Onion's own", () => {
    assert.ok(![4200, 8091, ...MR_ONION_USUAL_PORTS].includes(REFUSED_HOST_PORT));
});

function filesUnder(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
        const path = join(dir, entry);
        return statSync(path).isDirectory() ? filesUnder(path) : [path];
    });
}

test("nothing in src/ imports the harness", () => {
    const importers = filesUnder(join(ROOT, "src")).filter((file) => /\.(ts|tsx|mts|mjs|js)$/.test(file) && /sandbox-measure/.test(readFileSync(file, "utf8")));
    assert.deepEqual(importers.map((file) => relative(ROOT, file)), []);
});

/** .dockerignore's rule: the last pattern that matches a path decides it. */
function inImage(path: string, dockerignore: string): boolean {
    let included = true;
    for (const raw of dockerignore.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith("#")) continue;
        const negated = line.startsWith("!");
        const pattern = (negated ? line.slice(1) : line).replace(/\/$/, "");
        const regex = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*")}(/.*)?$`);
        if (regex.test(path)) included = negated;
    }
    return included;
}

test("the release image leaves the harness out (.dockerignore)", () => {
    const dockerignore = readFileSync(join(ROOT, ".dockerignore"), "utf8");
    assert.equal(inImage("src/lib/run/split.ts", dockerignore), true, "the reading of .dockerignore lets the app in");
    // Ruling 3 (2026-12-04): the image is what ships, so the whole of benchmarks/ stays out, not only this harness.
    assert.equal(inImage("benchmarks/2026-12-05-tfp-231/results.json", dockerignore), false, "benchmarks/ would be in the image");
    for (const file of filesUnder(join(ROOT, "benchmarks", "sandbox-measure"))) {
        assert.equal(inImage(relative(ROOT, file).replace(/\\/g, "/"), dockerignore), false, `${file} would be in the image`);
    }
});

// Attack 2: the same bytes and set-up on both sides.

test("different bytes on the two sides stop the pair", () => {
    assert.equal(sidesDiffer("a".repeat(64), "a".repeat(64)), null);
    assert.match(sidesDiffer("a".repeat(64), "b".repeat(64)) ?? "", /different bytes/);
});

test("different Playwright versions stop Decision 7", () => {
    assert.equal(versionsDiffer("1.62.1", "1.62.1"), null);
    assert.match(versionsDiffer("1.62.1", "1.61.0") ?? "", /differs/);
});

test("the request cap comes from the product's own check, and a base URL that isn't local stops the harness", () => {
    assert.equal(requestCapCheck(TOOLSHOP).stop, null);
    assert.match(requestCapCheck(TOOLSHOP).recorded, /= true/);
    const lan = requestCapCheck("http://172.20.1.5:4200");
    assert.equal(lan.local, false);
    assert.match(lan.stop ?? "", /isn't a local development host/);
});

const at = (s: number) => s * 1e9;
const event = (name: string, Action: string, s: number, Type = "container"): DockerEvent => ({ Type, Action, Actor: { ID: name, Attributes: { name } }, timeNano: at(s) });

const callEvents = (extra: DockerEvent[] = []) => [...extra, event("mr-onion-sandbox-a-net", "create", 1, "network"), event("mr-onion-sandbox-a-proxy", "start", 2), event("mr-onion-sandbox-a", "create", 4), event("mr-onion-sandbox-a", "start", 5), event("mr-onion-sandbox-a", "die", 25), event("mr-onion-sandbox-a-net", "destroy", 28, "network")];

test("the split comes from Docker's own timestamps, container start apart, the rest of the wall time as other", () => {
    assert.deepEqual(splitFromEvents(callEvents(), 30_000), { setUpMs: 3000, containerStartMs: 1000, testsMs: 20000, removalMs: 3000, otherMs: 3000, proxied: true });
});

test("a missing network or container event gives no split, never a 0", () => {
    assert.match(String(splitFromEvents(callEvents().filter((e) => !(e.Type === "network" && e.Action === "destroy")), 30_000)), /no network removal/);
    assert.match(String(splitFromEvents(callEvents().filter((e) => e.Action !== "create" || e.Type === "network"), 30_000)), /no test container creation/);
});

test("the split uses the call's own network, not an older one the call's prune removed", () => {
    const split = splitFromEvents(callEvents([event("mr-onion-sandbox-old-net", "destroy", 0.5, "network")]), 30_000);
    assert.ok(typeof split !== "string");
    assert.equal(split.removalMs, 3000);
});

test("a time is recorded only when the proxy's allowed set holds the target and its API", () => {
    const targets = [{ host: "localhost", port: 4200 }, { host: "localhost", port: 8091 }];
    assert.match(allowedSetMissing(null, targets) ?? "", /wasn't seen/);
    assert.match(allowedSetMissing({ allow: [], local: [] }, targets) ?? "", /empty allowed set/);
    assert.match(allowedSetMissing({ allow: [], local: [{ host: "localhost", port: 8091 }] }, targets) ?? "", /doesn't hold localhost:4200/);
    assert.match(allowedSetMissing({ allow: [], local: [{ host: "localhost", port: 4200 }] }, targets) ?? "", /doesn't hold localhost:8091/);
    assert.equal(allowedSetMissing({ allow: [], local: [{ host: "localhost", port: 4200 }, { host: "localhost", port: 8091 }] }, targets), null);
});

test("ruling 7: 1 worker, no retries and a 30 s timeout on both sides, or the harness stops", () => {
    const args = hostArgs({ cli: "cli.js", config: "c.ts", dir: "d" }, "run");
    const configs = { run: sandboxConfig(false, true, true, true), check: sandboxConfig(false, true, false, false) };
    assert.equal(ruleSevenBroken(args, configs), null, "the product's own sandbox configs and the harness's host command");
    assert.match(ruleSevenBroken(args.filter((a) => a !== "--retries=0"), configs) ?? "", /lacks --retries=0/);
    assert.match(ruleSevenBroken(args, { run: configs.run.replace("workers: 1,", "workers: 2,") }) ?? "", /1 worker/);
    assert.match(ruleSevenBroken(args, { run: configs.run.replace("timeout: 30000,", "timeout: 60000,") }) ?? "", /30 s timeout/);
    assert.match(ruleSevenBroken(args, { run: `${configs.run}\nretries: 2,` }) ?? "", /sets retries/);
    const nested = configs.run.replace("    timeout: 30000,", "    timeout: 60000,\n    expect: { timeout: 30000, },");
    assert.match(ruleSevenBroken(args, { run: nested }) ?? "", /30 s timeout/, "a nested timeout isn't the test timeout");
});

test("the gap check's host side has runGapSpec's reporters (JSON only); a run's pass has the executor's", () => {
    assert.ok(hostArgs({ cli: "cli.js", config: "c.ts", dir: "d" }, "check").includes("--reporter=json"));
    assert.match(hostArgs({ cli: "cli.js", config: "c.ts", dir: "d" }, "run").find((a) => a.startsWith("--reporter=")) ?? "", /progress-reporter\.cjs,.*timing-reporter\.cjs,json$/);
});

// The build review: results keyed by describe path, and a side counts only when its report is the spec's tests.

const reportOf = (suites: unknown[]) => ({ suites: [{ title: "x.spec.ts", specs: [], suites }] });
const specOf = (title: string, status: string) => ({ title, tests: [{ results: [{ status }] }] });

test("results are keyed by spec, describe path and title, and match the product's parse of the spec", () => {
    const spec = buildSpecs()["run-pass.spec.ts"];
    const keys = expectedKeys("run-pass.spec.ts", spec);
    assert.ok(keys.includes("run-pass.spec.ts › Stand-in checks › stand-in: the sign-in page has its form"));
    assert.ok(keys.some((key) => /› TFFU-001: /.test(key)), "a template test keeps its id in its title");
    const report = reportOf([{ title: "A", specs: [specOf("same", "passed")] }, { title: "B", specs: [specOf("same", "failed")] }]);
    assert.deepEqual(statusesOf(report, "x.spec.ts"), { "x.spec.ts › A › same": "passed", "x.spec.ts › B › same": "failed" });
    assert.throws(() => statusesOf(reportOf([{ title: "A", specs: [specOf("same", "passed"), specOf("same", "failed")] }]), "x.spec.ts"), /twice/);
});

test("a side that didn't run, or whose report isn't exactly the spec's tests, stops the pair", () => {
    const expected = ["s › a", "s › b"];
    assert.equal(sideIncomplete("host", expected, { "s › a": "passed", "s › b": "failed" }), null);
    assert.match(sideIncomplete("sandbox", expected, { "s › a": "passed", "s › b": "passed" }, false) ?? "", /didn't run/);
    assert.match(sideIncomplete("host", expected, {}) ?? "", /missing: s › a; s › b/);
    assert.match(sideIncomplete("host", expected, { "s › a": "passed", "s › b": "passed", "s › c": "passed" }) ?? "", /extra: s › c/);
});

test("a gap check's verdict counts only when it's a test result; the host's side is compared as pass or fail", () => {
    assert.equal(gapCheckStatus("passed"), "passed");
    assert.equal(gapCheckStatus("failed", "expect(locator).toBeVisible() failed"), "failed");
    // The product's own wording for no result: gapOutcomeOf's, from no report and from a report cut short.
    const noReport = gapOutcomeOf(null, "report.json isn't read");
    const cutShort = gapOutcomeOf("{ cut");
    // TFP-317's code review: a CPU limit Docker refused is no test result either (gap-run.ts shows the result's reason).
    const refused = `${SANDBOX_CPU_REFUSED} (the container wouldn't run (docker: Error response from daemon: range of CPUs is from 0.01 to 12.00))`;
    for (const message of [refused, `${SANDBOX_UNAVAILABLE} (Docker isn't answering)`, `the gap check couldn't run: ${SANDBOX_UNAVAILABLE}`, "sandbox unavailable: the container wouldn't run (docker: Error response from daemon: no)", noReport.verdict === "passed" ? "" : noReport.message, cutShort.verdict === "passed" ? "" : cutShort.message]) {
        assert.equal(gapCheckStatus("failed", message), null, message);
    }
    assert.equal(gapCheckStatus("breach", "read-only guard breach"), null);
    assert.equal(gapCheckStatus("invalid", "the body uses require"), null);
    assert.deepEqual((["passed", "failed", "timedOut", "interrupted"] as const).map(passOrFail), ["passed", "failed", "failed", "failed"]);
});

test("the sandbox's spec and config are read only once its proxy folder holds its config, so never part written", async () => {
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    // A folder of the test's own, so another test file's real sandbox folders are never picked up (the review).
    const temp = await mkdtemp(join(tmpdir(), "tfp-231-capture-"));
    const captured = await capturing(async () => {
        // runInSandbox's order: the specs folder, its spec written in two steps, the config; then the proxy's folder.
        const specs = await mkdtemp(join(temp, "mr-onion-sandbox-specs-"));
        await writeFile(join(specs, "sandbox.spec.ts"), "");
        await pause(120);
        await writeFile(join(specs, "sandbox.spec.ts"), "the whole spec");
        await writeFile(join(specs, "playwright.config.mjs"), "export default { workers: 1, timeout: 30000, };");
        await pause(120);
        const proxy = await mkdtemp(join(temp, "mr-onion-sandbox-proxy-"));
        await mkdir(join(proxy, "config"));
        await writeFile(join(proxy, "config", "config.json"), JSON.stringify({ allow: [], local: [{ host: "localhost", port: 4200 }] }));
        await pause(1000);
        await rm(specs, { recursive: true, force: true });
        await rm(proxy, { recursive: true, force: true });
        return "done";
    }, temp);
    await rm(temp, { recursive: true, force: true });
    assert.equal(captured.value, "done");
    assert.equal(captured.spec?.toString("utf8"), "the whole spec");
    assert.match(captured.config ?? "", /workers: 1/);
    assert.deepEqual(captured.proxy?.local, [{ host: "localhost", port: 4200 }]);
});

test("the app is never packed: package.json is private, so the release image is its only package", () => {
    assert.equal(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).private, true);
});

// Attack 5: the statistic and the band.

test("5 pairs give the median with min and max; per generation is the per-check median × 15", () => {
    const result = figures([10_000, 30_000, 20_000, 50_000, 40_000], [1_000, 3_000, 2_000, 5_000, 4_000]);
    assert.deepEqual(result.perRun, { medianMs: 30_000, minMs: 10_000, maxMs: 50_000 });
    assert.equal(result.perGenerationMs, 45_000);
});

test("the 54-66 s band asks for 5 more pairs on the figure being judged, per run or per generation", () => {
    assert.equal(needsMorePairs(figures([20_000, 20_000, 20_000, 20_000, 20_000], [2_000, 2_000, 2_000, 2_000, 2_000])), false);
    assert.equal(needsMorePairs(figures([60_000, 60_000, 60_000, 60_000, 60_000], [2_000, 2_000, 2_000, 2_000, 2_000])), true, "per run in the band");
    assert.equal(needsMorePairs(figures([20_000, 20_000, 20_000, 20_000, 20_000], [4_100, 4_100, 4_100, 4_100, 4_100])), true, "4.1 s × 15 = 61.5 s");
    assert.equal(needsMorePairs(figures(Array(10).fill(60_000), Array(10).fill(4_100))), false, "never past 10");
});

// TFP-314's Step 1: the diagnostic at CPU limits 2, 4 and 6.

test("TFP-314: a diagnostic variant gets 5 more pairs only when its per-check median × 15 is within 54-66 s", () => {
    assert.equal(diagnosticNeedsMorePairs(figures(Array(5).fill(12_000), Array(5).fill(3_000))), false, "3.0 s × 15 = 45 s");
    assert.equal(diagnosticNeedsMorePairs(figures(Array(5).fill(12_000), Array(5).fill(3_700))), true, "3.7 s × 15 = 55.5 s");
    assert.equal(diagnosticNeedsMorePairs(figures(Array(5).fill(60_000), Array(5).fill(3_000))), false, "per run in the band doesn't count");
    assert.equal(diagnosticNeedsMorePairs(figures(Array(10).fill(12_000), Array(10).fill(3_700))), false, "never past 10");
});

test("TFP-314: a CPU limit counts only when the container gets exactly that limit", () => {
    const args = (cpus: string) => ["run", "--cpus", cpus, "--memory", "2g"];
    assert.equal(cpuLimitProblem(6, args("6")), null);
    assert.match(cpuLimitProblem(246, args("12")) ?? "", /246.*12/, "a limit the machine can't give is clamped: refused, not measured at 12");
    assert.match(cpuLimitProblem(2.5, args("2.5")) ?? "", /whole number/);
    assert.match(cpuLimitProblem(0, args("0")) ?? "", /whole number/);
});

test("TFP-314: the window after a pair starts only after the 20 s settle", async () => {
    const order: string[] = [];
    const busy = await settledAfterWindow(async (ms) => { order.push(`wait ${ms}`); }, async () => { order.push("sample"); return 7; });
    assert.equal(busy, 7);
    assert.deepEqual(order, [`wait ${SETTLE_MS}`, "sample"]);
    assert.equal(SETTLE_MS, 20_000);
});

test("TFP-314: the readiness check and the stale-network sweep are timed separately, and a failure is no time", async () => {
    let now = 0;
    const clock = () => now;
    const timed = await timeReadinessAndSweep({ ready: async () => { now += 400; return null; }, sweep: async () => { now += 250; return true; } }, clock);
    assert.deepEqual(timed, { readinessMs: 400, sweepMs: 250, problem: null });
    const notReady = await timeReadinessAndSweep({ ready: async () => "Docker isn't running", sweep: async () => true }, clock);
    assert.equal(notReady.readinessMs, null);
    assert.match(notReady.problem ?? "", /readiness: Docker isn't running/);
    const sweepFailed = await timeReadinessAndSweep({ ready: async () => null, sweep: async () => false }, clock);
    assert.equal(sweepFailed.sweepMs, null);
    assert.match(sweepFailed.problem ?? "", /sweep/);
});

// TFP-317 (Decision 6, amended 2026-12-08): per check, a regression gate against a recorded baseline.
const BASELINE: Baseline = { perCheckMedianMs: 4_000, cpus: "12 × a test CPU", sandboxCpus: 4, date: "2026-12-08", measured: "a test" };
const atCheck = (ms: number) => figures(Array(5).fill(10_000), Array(5).fill(ms));

test("TFP-317: a per-check median more than 10 % above the baseline fails; 10 % or less passes", () => {
    assert.equal(judgeDecision6(atCheck(4_440), BASELINE).perCheck?.passes, false, "11 % above");
    assert.equal(judgeDecision6(atCheck(4_360), BASELINE).perCheck?.passes, true, "9 % above");
    assert.equal(judgeDecision6(atCheck(4_400), BASELINE).perCheck?.passes, true, "exactly 10 % above");
    assert.equal(judgeDecision6(atCheck(3_000), BASELINE).perCheck?.passes, true, "faster than the baseline");
    assert.deepEqual(judgeDecision6(atCheck(4_440), BASELINE).perCheck, { medianMs: 4_440, baselineMs: 4_000, limitMs: 4_400, abovePercent: 11, passes: false, baselineDate: "2026-12-08" });
});

test("TFP-317: the per-run limit stays 60 s, judged on its own; the old per-generation field is gone", () => {
    const verdict = judgeDecision6(figures(Array(5).fill(45_000), Array(5).fill(3_000)), BASELINE);
    assert.equal(verdict.perRunPasses, true);
    assert.equal("perGenerationPasses" in verdict, false);
    assert.equal(judgeDecision6(figures(Array(5).fill(61_000), Array(5).fill(1_000)), BASELINE).perRunPasses, false);
});

test("TFP-317: another machine, or another sandbox CPU limit, isn't compared with the baseline", () => {
    assert.equal(baselineMismatch(BASELINE, { cpus: BASELINE.cpus, sandboxCpus: 4 }), null);
    assert.match(baselineMismatch(BASELINE, { cpus: "8 × another CPU", sandboxCpus: 4 }) ?? "", /another machine/);
    assert.match(baselineMismatch(BASELINE, { cpus: BASELINE.cpus, sandboxCpus: 2 }) ?? "", /2 CPUs.*4/);
});

test("TFP-317: the recorded baseline reads, and a broken one is refused", () => {
    const recorded = readBaseline(readFileSync(BASELINE_FILE, "utf8"));
    assert.equal(recorded.perCheckMedianMs, 4_862);
    assert.equal(recorded.sandboxCpus, 4);
    assert.match(recorded.cpus, /^12 × /);
    assert.throws(() => readBaseline(JSON.stringify({ ...BASELINE, perCheckMedianMs: 0 })), /perCheckMedianMs/);
    assert.throws(() => readBaseline(JSON.stringify({ ...BASELINE, cpus: "" })), /cpus/);
    assert.throws(() => readBaseline("not json"));
});

// Attacks 6 and 7: Decision 7's scoring and its one expected difference.

const REFUSED = "stand-in: a host outside the allowed set answers";
const refusal = { host: "localhost", port: REFUSED_HOST_PORT, why: "not-allowed" };
const run = (host: Record<string, string>, sandbox: Record<string, string>, refused = [refusal]): Decision7Run => ({
    host: { [REFUSED]: "passed", ...host } as Decision7Run["host"],
    sandbox: { [REFUSED]: "failed", ...sandbox } as Decision7Run["sandbox"],
    refused,
});
const score = (runs: Decision7Run[]) => scoreDecision7(runs, REFUSED, { host: "localhost", port: REFUSED_HOST_PORT });

test("Decision 7 passes with every test the same and the refused host refused and named", () => {
    const result = score(Array.from({ length: 5 }, () => run({ a: "passed", b: "failed" }, { a: "passed", b: "failed" })));
    assert.equal(result.passes, true);
    assert.deepEqual(result.same, ["a", "b"]);
});

test("a test inconsistent in the sandbox is a difference, even when its majority matches the host", () => {
    const runs = Array.from({ length: 5 }, (_, i) => run({ a: "passed" }, { a: i === 3 ? "failed" : "passed" }));
    const result = score(runs);
    assert.equal(result.passes, false);
    assert.equal(result.differences[0]?.why, "inconsistent in the sandbox");
});

test("a tie in the sandbox is a difference", () => {
    const runs = Array.from({ length: 4 }, (_, i) => run({ a: "passed" }, { a: i < 2 ? "failed" : "passed" }));
    const result = scoreDecision7([...runs, run({ a: "passed" }, { a: "timedOut" })], REFUSED, { host: "localhost", port: REFUSED_HOST_PORT });
    assert.equal(result.differences[0]?.why, "tied in the sandbox");
});

test("a test inconsistent on the host is flaky, not a difference", () => {
    const result = score(Array.from({ length: 5 }, (_, i) => run({ a: i === 1 ? "failed" : "passed" }, { a: "passed" })));
    assert.deepEqual(result.flaky, ["a"]);
    assert.equal(result.passes, true);
});

test("a test inconsistent in the sandbox is a difference even when the host was flaky too", () => {
    const runs = Array.from({ length: 5 }, (_, i) => run({ a: i === 4 ? "failed" : "passed" }, { a: i % 2 ? "failed" : "passed" }));
    const result = score(runs);
    assert.equal(result.passes, false);
    assert.equal(result.differences[0]?.title, "a");
    assert.deepEqual(result.flaky, ["a"]);
});

test("a test consistent in the sandbox and against the host's majority is a difference, even when the host was flaky", () => {
    // Ruling 2 (2026-12-04): flaky, not a difference, only when the sandbox matches the host's majority.
    const runs = Array.from({ length: 5 }, (_, i) => run({ a: i === 2 ? "failed" : "passed" }, { a: "failed" }));
    const result = score(runs);
    assert.equal(result.passes, false);
    assert.equal(result.differences[0]?.title, "a");
    assert.deepEqual(result.flaky, ["a"]);
});

test("a test consistent in the sandbox is a difference when the host has no majority", () => {
    const statuses = ["passed", "passed", "failed", "failed", "timedOut"] as const;
    const result = score(statuses.map((status) => run({ a: status }, { a: "passed" })));
    assert.equal(result.passes, false);
    assert.equal(result.differences[0]?.title, "a");
});

test("a host-side flake is recorded against its pair", () => {
    // Ruling 1 (2026-12-04): the pair is kept for Decision 6, and its flake recorded.
    const same = run({ a: "passed", b: "passed" }, { a: "passed", b: "passed" });
    const flake = run({ a: "failed", b: "passed" }, { a: "passed", b: "passed" });
    assert.deepEqual(hostFlakesByPair([same, same, flake, same, same, same], REFUSED), [{ pair: 3, tests: ["a"] }]);
    assert.deepEqual(hostFlakesByPair([same, same, same], REFUSED), []);
});

test("the refused host counts as seen when the sandbox's test timed out on the named refusal", () => {
    const runs = Array.from({ length: 5 }, () => ({ ...run({ a: "passed" }, { a: "passed" }), sandbox: { [REFUSED]: "timedOut" as const, a: "passed" as const } }));
    assert.equal(score(runs).expected.seen, true);
});

test("Decision 6 is judged only on pairs whose results matched, extra pairs included", () => {
    const same = run({ a: "passed" }, { a: "passed" });
    assert.deepEqual(pairsWithDifferentResults([same, same, same, same, same], REFUSED), [], "the expected difference doesn't count");
    const fastFail = run({ a: "passed" }, { a: "failed" });
    assert.deepEqual(pairsWithDifferentResults([same, same, same, same, same, same, fastFail], REFUSED), [7]);
    const hostFlake = run({ a: "failed" }, { a: "passed" });
    assert.deepEqual(pairsWithDifferentResults([same, same, same, same, same, hostFlake, same], REFUSED), [], "a host-side flake isn't the sandbox's difference");
});

test("the split is refused when the container's end or the network's removal came after the call returned", () => {
    const events = callEvents();
    assert.match(String(splitFromEvents(events, 30_000, events.length - 1)), /network removal came after the call returned/);
    assert.match(String(splitFromEvents(events, 30_000, events.length - 2)), /container end came after the call returned/);
    assert.equal(typeof splitFromEvents(events, 30_000, events.length), "object");
});

test("the split is refused when Docker's events run past the call's return", () => {
    assert.match(String(splitFromEvents(callEvents(), 26_000)), /past the call's return/);
    assert.equal(typeof splitFromEvents(callEvents(), 27_600), "object", "within the 500 ms slack");
});

test("the settings each side's tests run with match, from the loaded configs, apart from the runner's own", async () => {
    const host = (await import(pathToFileURL(join(ROOT, "playwright.config.ts")).href)).default;
    const load = async (text: string) => (await import(`data:text/javascript,${encodeURIComponent(text)}`)).default;
    for (const sandbox of [sandboxConfig(false, true, true, true), sandboxConfig(false, true, false, false)]) assert.equal(settingsDiffer(host, await load(sandbox)), null);
    const sandbox = await load(sandboxConfig(false, true, false, false));
    const withUse = (use: Record<string, unknown>) => ({ ...sandbox, use: { ...sandbox.use, ...use } });
    assert.match(settingsDiffer(host, withUse({ locale: "de-DE" })) ?? "", /locale differs/);
    assert.match(settingsDiffer(host, withUse({ headless: false })) ?? "", /headless differs/);
    assert.match(settingsDiffer(host, withUse({ trace: "on" })) ?? "", /trace differs/);
    assert.match(settingsDiffer(host, withUse({ viewport: { width: 800, height: 600 } })) ?? "", /viewport differs/);
    assert.match(settingsDiffer(host, { ...sandbox, expect: { timeout: 10_000 } }) ?? "", /expect/);
    assert.match(settingsDiffer(host, { ...sandbox, timeout: 60_000 }) ?? "", /test timeout differs/);
    assert.match(settingsDiffer(host, { ...sandbox, projects: [{ name: "chromium", use: { browserName: "firefox" } }] }) ?? "", /Chromium/);
    assert.equal(settingsDiffer(host, withUse({ proxy: { server: "http://proxy:3128" } })), null, "the sandbox's proxy is the runner's own");
});

test("the host's run-folder config adds only its folder", async () => {
    const folder = await createRunFolder(await mkdtemp(join(tmpdir(), "tfp-231-folder-")), "run-x");
    const text = readFileSync(folder.config, "utf8");
    assert.equal(runFolderConfigAddsOnlyItsFolder(text), null, text);
    assert.match(runFolderConfigAddsOnlyItsFolder(text.replace("testDir: '.'", "testDir: '.', timeout: 60000")) ?? "", /sets more than its folder/);
});

test("Decision 7 is scored on the first 5 pairs only", () => {
    const runs = [...Array.from({ length: 5 }, () => run({ a: "passed" }, { a: "passed" })), ...Array.from({ length: 5 }, () => run({ a: "passed" }, { a: "failed" }))];
    const result = score(runs);
    assert.equal(result.pairsScored, 5);
    assert.equal(result.passes, true);
});

test("the refused host passing in the sandbox, or not named, fails Decision 7", () => {
    const notRefused = score(Array.from({ length: 5 }, () => ({ ...run({}, {}), sandbox: { [REFUSED]: "passed" as const } })));
    assert.equal(notRefused.passes, false);
    const unnamed = score(Array.from({ length: 5 }, () => run({}, {}, [])));
    assert.equal(unnamed.passes, false);
    assert.match(unnamed.expected.why, /named in every pair: false/);
});

// Attack 4: the load rule.

test("the CPU's busy share comes from the idle-time deltas", () => {
    const before = [{ times: { user: 100, sys: 0, idle: 900 } }, { times: { user: 0, sys: 0, idle: 1000 } }];
    const after = [{ times: { user: 300, sys: 0, idle: 1700 } }, { times: { user: 0, sys: 0, idle: 2000 } }];
    assert.ok(Math.abs(busyPercent(before, after) - 10) < 1e-9);
});

test("a 10 s window over 15% is busy, and the harness stops after 30 minutes or 3 repeats in a row", () => {
    assert.equal(windowTooBusy(14.9), false);
    assert.equal(windowTooBusy(15), true, "quiet is under 15%");
    assert.equal(loadStop(29 * 60_000, 2), null);
    assert.match(loadStop(30 * 60_000, 0) ?? "", /no quiet window/);
    assert.match(loadStop(0, 3) ?? "", /3 pairs in a row/);
});

// Attack 8: order.

test("the side that goes first alternates between pairs", () => {
    assert.deepEqual([0, 1, 2, 3].map(firstSide), ["host", "sandbox", "host", "sandbox"]);
});

// TFP-315 (owner rulings, 2026-12-05): the traced copies, the proxy and relay's share, and the stall's reading.

const TRACED_HASHES: Record<string, string> = JSON.parse(readFileSync(join(SPECS_DIR, "traced-hashes.json"), "utf8"));

test("TFP-315: each traced copy is its stand-in plus the listener lines only, on its own hash list", () => {
    const built = buildTracedSpecs();
    assert.deepEqual(Object.keys(TRACED_HASHES).sort(), Object.keys(built).sort());
    for (const [name, text] of Object.entries(built)) {
        const committed = readFileSync(join(SPECS_DIR, name));
        assert.equal(committed.toString("utf8"), text, `${name} differs from what make-specs builds`);
        assert.equal(admitSpec(name, committed, TRACED_HASHES), null);
        assert.equal(text, `${buildSpecs()[name.replace(".traced", "")]}${REQUEST_LISTENER}`);
        assert.ok(!(name in HASHES), "the traced copies aren't on the stand-ins' own list");
    }
    assert.doesNotMatch(REQUEST_LISTENER, /trace:|tracing\./, "no Playwright tracing (option B)");
});

const request = (url: string, startTime: number, requestStart: number, responseEnd: number, method = "GET"): RequestRecord => ({ method, url, startTime, requestStart, responseStart: requestStart, responseEnd });

test("TFP-315: a request's interval runs from sent to response end, and is unknown without both", () => {
    assert.deepEqual(interval(request("/a", 1000, 300, 340)), [1300, 1340], "the time before it was sent is left out (ruling 4)");
    assert.equal(interval(request("/a", 1000, -1, 340)), null);
    assert.equal(interval(request("/a", 1000, 300, -1)), null);
});

test("TFP-315: parallel requests count once in flight, not as their sum (ruling 1)", () => {
    const ten = Array.from({ length: 10 }, () => [0, 100] as [number, number]);
    assert.equal(inFlightMs(ten), 100);
    assert.equal(inFlightMs([[0, 100], [50, 150], [300, 400]]), 250);
    assert.equal(inFlightMs([]), 0);
});

test("TFP-315: requests match by method, URL and order; one-sided or untimed ones are listed and left out (ruling 7)", () => {
    const host = [request("/a", 0, 0, 10), request("/a", 0, 20, 30), request("/only-host", 0, 0, 5), request("/b", 0, 0, 5)];
    const sandbox = [request("/a", 0, 0, 12), request("/a", 0, 20, 35), request("/only-sandbox", 0, 0, 5), request("/b", 0, -1, 5)];
    const m = matchRequests(host, sandbox);
    assert.deepEqual(m.matched.map((r) => r.key), ["GET /a #1", "GET /a #2"]);
    assert.deepEqual(m.hostOnly, ["GET /only-host #1"]);
    assert.deepEqual(m.sandboxOnly, ["GET /only-sandbox #1"]);
    assert.deepEqual(m.untimed, ["GET /b #1"]);
});

const testRun = (key: string, durationMs: number, requests: RequestRecord[] | null, status: TestRun["status"] = "passed"): TestRun => ({ key, status, durationMs, requests });

test("TFP-315: a pair's ratio is the extra in-flight time over the extra duration of the same tests (rulings 1 and 3)", () => {
    const host = [testRun("t1", 1000, [request("/a", 0, 0, 100), request("/b", 0, 0, 100)]), testRun("shared", 2000, null)];
    const sandbox = [testRun("t1", 1400, [request("/a", 0, 0, 300), request("/b", 0, 0, 300)]), testRun("shared", 2600, null)];
    const pair = comparePair(host, sandbox);
    assert.equal(pair.extraInFlightMs, 200, "in flight, not the sum (400)");
    assert.equal(pair.durationDiffMs, 400, "the tests with request records only");
    assert.equal(pair.ratio, 0.5);
    assert.deepEqual(pair.allTests, { hostSumMs: 3000, sandboxSumMs: 4000 });
    const shared = comparePair([...host, testRun("empty", 500, [])], [...sandbox, testRun("empty", 900, [])]);
    assert.equal(shared.durationDiffMs, 400, "a test that attached an empty list (a shared visit) is left out of the ratio");
    assert.deepEqual(shared.allTests, { hostSumMs: 3500, sandboxSumMs: 4900 });
    assert.equal(comparePair([testRun("t1", 1000, [request("/a", 0, 0, 1)])], [testRun("t1", 900, [request("/a", 0, 0, 1)])]).ratio, null, "the rule applies only when sandbox minus host is above 0");
});

test("TFP-315: one answer, the median of the per-pair ratios, at least 50% for the cause (ruling 7)", () => {
    assert.deepEqual(ruleAnswer([0.2, 0.6, 0.5, 0.9, 0.1, 0.55]), { medianRatio: 0.525, cause: true, pairsCounted: 6, pairsLeftOut: [] });
    assert.equal(ruleAnswer([0.2, 0.4, 0.49, 0.9, 0.1, 0.3]).cause, false);
    assert.deepEqual(ruleAnswer([0.5, null, 0.5]), { medianRatio: 0.5, cause: true, pairsCounted: 2, pairsLeftOut: [1] });
    assert.deepEqual(ruleAnswer([null]), { medianRatio: null, cause: null, pairsCounted: 0, pairsLeftOut: [0] });
});

test("TFP-315: the proxy gets exactly --cpus 1 in variant (b) and exactly 0.5 everywhere else (ruling 5)", () => {
    const args = () => sandboxProxyArgs("p", "image", "config", "out");
    assert.equal(proxyCpuProblem(0.5, args()), null, "the product's own limit");
    assert.match(proxyCpuProblem(1, args()) ?? "", /is 0\.5, not 1/);
    const was = SANDBOX_PROXY_LIMITS.cpus;
    (SANDBOX_PROXY_LIMITS as { cpus: number }).cpus = 1;
    try {
        assert.equal(proxyCpuProblem(1, args()), null);
        assert.match(proxyCpuProblem(0.5, args()) ?? "", /is 1, not 0\.5/);
    } finally {
        (SANDBOX_PROXY_LIMITS as { cpus: number }).cpus = was;
    }
    assert.match(proxyCpuProblem(0.5, ["--memory", "1g"]) ?? "", /unset/);
});

test("TFP-315: a stall seen on the host at least half as often is the Toolshop's; less is sandbox-only (ruling 6)", () => {
    const tally = stallTally([
        { host: { a: "passed", b: "timedOut", c: "passed" }, sandbox: { a: "timedOut", b: "timedOut", c: "passed" } },
        { host: { a: "passed", b: "passed", c: "skipped" }, sandbox: { a: "timedOut", b: "failed", c: "skipped" } },
    ]);
    assert.deepEqual(tally.a, { runs: 2, sandboxFailures: 2, hostFailures: 0 });
    assert.equal(stallReading(tally.a), "sandbox-only");
    assert.equal(stallReading(tally.b), "the Toolshop's", "1 on the host against 2 in the sandbox: half as often");
    assert.equal(stallReading(tally.c), "not seen");
    assert.equal(stallReading({ sandboxFailures: 3, hostFailures: 1 }), "sandbox-only");
});

test("TFP-315: a report's tests carry their duration and the listener's requests, or none", () => {
    const body = Buffer.from(JSON.stringify([request("/a", 0, 1, 2)])).toString("base64");
    const report = { suites: [{ title: "x.spec.ts", specs: [], suites: [{ title: "D", specs: [
        { title: "with", tests: [{ results: [{ status: "passed", duration: 12, attachments: [{ name: "tfp-315-requests", body }] }] }] },
        { title: "without", tests: [{ results: [{ status: "timedOut", duration: 30001, attachments: [] }] }] },
    ] }] }] };
    const runs = testRuns(report, "x.spec.ts");
    assert.deepEqual(runs.map((r) => [r.key, r.status, r.durationMs, r.requests?.length ?? null]), [["x.spec.ts › D › with", "passed", 12, 1], ["x.spec.ts › D › without", "timedOut", 30001, null]]);
});

test("TFP-315: a side's folder is copied out before removal when asked, and not otherwise (ruling 1, Part 1)", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "tfp-315-keep-"));
    try {
        const folder = join(scratch, "side");
        await mkdir(join(folder, "artifacts"), { recursive: true });
        await writeFile(join(folder, "artifacts", "trace.zip"), "zip");
        const result = { statuses: { t: "timedOut" } } as unknown as SideResult;
        await keepFolder(folder, result, (r) => (Object.values(r.statuses).some((s) => s !== "passed") ? join(scratch, "kept") : null));
        assert.equal(readFileSync(join(scratch, "kept", "artifacts", "trace.zip"), "utf8"), "zip");
        await keepFolder(folder, { statuses: { t: "passed" } } as unknown as SideResult, () => null);
        await keepFolder(folder, result);
        assert.deepEqual(readdirSync(scratch).sort(), ["kept", "side"]);
    } finally {
        await rm(scratch, { recursive: true, force: true });
    }
});

test("TFP-315: docker stats lines are read through their terminal escapes, and only the sandbox's containers kept", () => {
    const line = '\u001b[H{"BlockIO":"0B / 0B","CPUPerc":"12.50%","MemUsage":"20MiB / 256MiB","Name":"mr-onion-sandbox-abc-proxy","PIDs":"3"}\u001b[K';
    assert.deepEqual(dockerStatsLine(line), { name: "mr-onion-sandbox-abc-proxy", cpu: "12.50%", memory: "20MiB / 256MiB" });
    assert.equal(dockerStatsLine('{"Name":"laravel-api","CPUPerc":"1%"}\u001b[K'), null);
    assert.equal(dockerStatsLine("\u001b[H"), null);
});


// --- TFP-316, Step 2: the reading rule, fixed before measuring (owner rulings, 2026-12-08, both reviews; code reviews).

const LOCAL = "localhost:4200";
const RELAYED = new Set([LOCAL]);
const proxyRequest = (fields: Partial<ProxyLog["requests"][number]>): ProxyLog["requests"][number] => ({ k: "req", type: "http", target: LOCAL, arrived: 0, asked: 1, connected: 2, firstByte: 50, closed: 60, end: "finished", ...fields });
const relayLine = (fields: Partial<RelayLog["connections"][number]> = {}): RelayLog["connections"][number] => ({ accepted: 3, connectedOnward: 4, firstByte: 40, end: "finished", ...fields });
const relayOf = (connections: RelayLog["connections"]): RelayLog => ({ connections, droppedNormal: 0, droppedAbnormal: 0 });

test("TFP-316: a drop is a logged request with no first byte within 5 s, however it ended; each is put at its hop, rules 1 and 2 with a code both the proxy", () => {
    const proxy: ProxyLog = {
        requests: [
            proxyRequest({}),
            proxyRequest({ asked: null, connected: null, firstByte: null, end: "client-gone" }), // rule 1: the proxy
            proxyRequest({ connected: null, firstByte: null, end: "upstream-error", code: "EMFILE" }), // rule 2 with a code: the proxy
            proxyRequest({ connected: null, firstByte: null, end: "client-gone" }), // rule 2, no code: Docker's route out
            proxyRequest({ firstByte: null, end: "client-gone" }), // connected: the relay's counts place it
            proxyRequest({ firstByte: null, end: "open-at-stop", closed: null }),
            proxyRequest({ firstByte: 6000, end: "finished" }), // a first byte after 5 s is a drop too
            proxyRequest({ target: "not allowed", asked: null, connected: null, firstByte: null, end: "refused" }), // left out
            proxyRequest({ firstByte: 100, closed: 9000, end: "client-gone" }), // rule 7: reported, not a drop
            proxyRequest({ type: "connect", firstByte: 100, closed: 90_000, end: "client-gone" }), // a tunnel stays open
        ],
    };
    // Relayed and connected: 6 (the answered one, the three connected drops, the unfinished answer, the tunnel). The relay
    // accepted 5: so one never accepted (rule 3); one never connected onward (rule 4); one connected onward with no first
    // byte (rule 5); two with their first byte in time.
    const relay = relayOf([relayLine(), relayLine(), relayLine(), relayLine({ connectedOnward: null, firstByte: null, end: "no-onward" }), relayLine({ firstByte: null, end: "no-first-byte" })]);
    const reading = readRun(proxy, relay, RELAYED);
    assert.deepEqual(reading.byHop, { "proxy": 2, "docker-route-out": 1, "docker-route-out-or-relay-accept": 1, "relay-onward-connect": 1, "wsl-or-toolshop": 1, "docker-route-back": 0 });
    assert.equal(reading.drops, 6);
    assert.equal(reading.unclassified, 0);
    assert.equal(reading.answerNotFinished, 1, "rule 7 is reported beside the reading");
    assert.equal(reading.topHop, "proxy", "ranked by hop: two rules name the proxy");
    assert.deepEqual([reading.stages.logged, reading.stages.connected, reading.stages.relayAccepted], [9, 6, 5]);
});

test("TFP-316: only requests to relayed targets are held against the relay; a connected drop to any other is unclassified", () => {
    const remote = Array.from({ length: 10 }, () => proxyRequest({ target: "shop.example:443", type: "connect", end: "closed" }));
    const reading = readRun({ requests: [...remote, proxyRequest({ firstByte: null, end: "client-gone" })] }, relayOf([relayLine({ firstByte: null, end: "no-first-byte" })]), RELAYED);
    assert.equal(reading.byHop["docker-route-out-or-relay-accept"], 0, "ten remote tunnels aren't relay connections never accepted");
    assert.equal(reading.byHop["wsl-or-toolshop"], 1);
    assert.equal(readRun({ requests: [proxyRequest({ target: "shop.example:443", firstByte: null, end: "client-gone" })] }, relayOf([]), RELAYED).unclassified, 1);
    // A relay stall beside a remote drop: the remote drop doesn't take the relay's stall.
    const remoteDrop = readRun({ requests: [proxyRequest({ target: "shop.example:443", firstByte: null, end: "client-gone" })] }, relayOf([relayLine({ firstByte: null, end: "no-first-byte" })]), RELAYED);
    assert.deepEqual([remoteDrop.byHop["wsl-or-toolshop"], remoteDrop.unclassified, remoteDrop.relayExcess], [0, 1, 1], "a remote host's drop isn't the Toolshop's");
});

test("TFP-316: rule 6 is counted, not left over: a delay before the relay accepted isn't Docker's route back; relay stalls beyond the drops are reported", () => {
    // 0.4 s waiting before the relay accepted, then the Toolshop's first byte 4.8 s later: 5.2 s for the proxy (a drop),
    // 4.8 s for the relay (in time). Neither rule 5 nor rule 6 fits it: unclassified.
    const queued = readRun({ requests: [proxyRequest({ connected: 400, firstByte: 5200, end: "finished" })] }, relayOf([relayLine({ accepted: 400, connectedOnward: 401, firstByte: 5200 })]), RELAYED);
    assert.equal(queued.byHop["docker-route-back"], 0);
    assert.equal(queued.unclassified, 1);
    // The relay had its first byte in time, the proxy never did: Docker's route back.
    const back = readRun({ requests: [proxyRequest({ firstByte: null, end: "client-gone" })] }, relayOf([relayLine()]), RELAYED);
    assert.equal(back.byHop["docker-route-back"], 1);
    // One connected drop, two relay stalls: one placed, the other reported, never all unclassified.
    const excess = readRun({ requests: [proxyRequest({ firstByte: null, end: "client-gone" }), proxyRequest({})] }, relayOf([relayLine({ firstByte: null, end: "no-first-byte" }), relayLine({ firstByte: null, end: "no-first-byte" })]), RELAYED);
    assert.deepEqual([excess.byHop["wsl-or-toolshop"], excess.unclassified, excess.relayExcess], [1, 0, 1]);
    assert.equal(readRun({ requests: [proxyRequest({ firstByte: null, end: "client-gone" })] }, null, RELAYED).unclassified, 1, "no relay log: unclassified");
});

test("TFP-316: Step 2 names a hop that tops 70% of the failing runs; otherwise the top two hops; over 30% unclassified names none; no drops says so", () => {
    const run = (topHop: RunReading["topHop"], unclassified = 0, drops = 10): RunReading => ({ stages: {} as RunReading["stages"], drops, byHop: {} as RunReading["byHop"], unclassified, relayExcess: 0, answerNotFinished: 0, topHop, capped: false, retried: 0, noConnect: 0, abandoned: 0 });
    const seven = [...Array(7).fill(run("wsl-or-toolshop")), ...Array(3).fill(run("docker-route-out-or-relay-accept"))];
    assert.deepEqual(pick(stepTwoOutcome(seven)), { outcome: "named", hop: "wsl-or-toolshop" });
    const six = [...Array(6).fill(run("wsl-or-toolshop")), ...Array(4).fill(run("docker-route-out-or-relay-accept"))];
    assert.deepEqual(pick(stepTwoOutcome(six)), { outcome: "top-two", hop: null });
    assert.deepEqual(stepTwoOutcome(six).topTwo, ["wsl-or-toolshop", "docker-route-out-or-relay-accept"]);
    // One clumped run can't decide it: 23 drops in one run, 1 each in three others pointing elsewhere.
    assert.deepEqual(pick(stepTwoOutcome([run("docker-route-back", 0, 23), run("wsl-or-toolshop", 0, 1), run("wsl-or-toolshop", 0, 1), run("wsl-or-toolshop", 0, 1)])), { outcome: "named", hop: "wsl-or-toolshop" });
    // A tie or an unclassified run is never named, but counts in the share's denominator.
    const ties = [...Array(4).fill(run("tie")), ...Array(3).fill(run("wsl-or-toolshop"))];
    assert.deepEqual(stepTwoOutcome(ties).topTwo, ["wsl-or-toolshop"]);
    assert.equal(stepTwoOutcome(ties).outcome, "top-two");
    // 70% of the failing runs (the record): a failing run whose log couldn't be read gives no hop, but counts.
    const unread = stepTwoOutcome([...Array(7).fill(run("wsl-or-toolshop")), null, null, null, null]);
    assert.deepEqual([unread.outcome, unread.readable, unread.unreadable], ["top-two", 7, 4], "7 of 11, not 7 of 7");
    assert.equal(stepTwoOutcome([...Array(7).fill(run("wsl-or-toolshop")), null, null, null]).outcome, "named", "7 of 10");
    // A capped reading is listed, not counted: it gives no hop and no drops, but counts as a failing run.
    const capped = (topHop: RunReading["topHop"]) => ({ ...run(topHop, 9), capped: true });
    const withCapped = stepTwoOutcome([...Array(5).fill(run("wsl-or-toolshop")), capped("wsl-or-toolshop"), capped("wsl-or-toolshop"), ...Array(3).fill(run("docker-route-back"))]);
    assert.deepEqual([withCapped.outcome, withCapped.perHop["wsl-or-toolshop"], withCapped.capped, withCapped.unclassifiedShare], ["top-two", 5, 2, 0], "5 of 10; the capped runs' unclassified drops aren't in the share");
    // Failing runs with no counted drop name nothing, and say so: not "top-two" with no hops.
    const noDrops = stepTwoOutcome([{ ...run(null, 0, 0), answerNotFinished: 2 }, { ...run(null, 0, 0), answerNotFinished: 1 }]);
    assert.deepEqual([noDrops.outcome, noDrops.hop, noDrops.topTwo, noDrops.answerNotFinished], ["no-drops", null, [], 3]);
    assert.deepEqual(pick(stepTwoOutcome([run("wsl-or-toolshop", 4, 10), run("wsl-or-toolshop", 4, 10)])), { outcome: "no-hop", hop: null });
    assert.equal(stepTwoOutcome([]).outcome, "no-failures");
    assert.deepEqual([HOP_SHARE, UNCLASSIFIED_LIMIT, DROP_MS], [0.7, 0.3, 5000]);
});
const pick = (o: { outcome: string; hop: string | null }) => ({ outcome: o.outcome, hop: o.hop });

test("TFP-316 A: rule 2 reads the attempts (a timeout anywhere is Docker's route out); retried and no-connect requests are counted; relay connections with 0 bytes from the proxy are left out of rules 3 to 6", () => {
    const attempt = (result: "connected" | "timeout" | "failed", code?: string) => ({ at: 0, result, ...(code ? { code } : {}) });
    const noConnect = (attempts: ReturnType<typeof attempt>[]) => proxyRequest({ connected: null, firstByte: null, end: "no-connect", attempts, ...(attempts.at(-1)?.code ? { code: attempts.at(-1)?.code } : {}) });
    const reading = readRun({
        requests: [
            noConnect([attempt("timeout"), attempt("timeout"), attempt("failed", "ECONNREFUSED")]), // a timeout first: Docker's route out
            noConnect([attempt("failed", "ECONNREFUSED"), attempt("failed", "ECONNREFUSED"), attempt("failed", "ECONNREFUSED")]), // codes only: the proxy
            proxyRequest({ attempts: [attempt("timeout"), attempt("connected")] }), // retried, then answered: not a drop
            proxyRequest({ attempts: [attempt("connected")] }),
        ],
    }, relayOf([relayLine({ up: 0, firstByte: null, end: "no-first-byte" }), relayLine({ up: 300 }), relayLine({ up: 300 })]), RELAYED);
    assert.deepEqual([reading.byHop["docker-route-out"], reading.byHop.proxy, reading.drops], [1, 1, 2]);
    assert.deepEqual([reading.retried, reading.noConnect, reading.abandoned], [3, 2, 1]);
    // An abandoned attempt isn't a stall at the Toolshop: a connected drop the relay never accepted stays rule 3.
    const never = readRun({ requests: [proxyRequest({ firstByte: null, end: "client-gone" })] }, relayOf([relayLine({ up: 0, firstByte: null, end: "no-first-byte" })]), RELAYED);
    assert.deepEqual([never.byHop["docker-route-out-or-relay-accept"], never.byHop["wsl-or-toolshop"], never.abandoned], [1, 0, 1]);
    // Attempts that failed with a code and none that timed out name the proxy, even when the client left first and the
    // line has no code of its own.
    const left = readRun({ requests: [proxyRequest({ connected: null, firstByte: null, end: "client-gone", attempts: [attempt("failed", "ECONNREFUSED"), attempt("failed", "ECONNREFUSED")] })] }, null, RELAYED);
    assert.deepEqual([left.byHop.proxy, left.byHop["docker-route-out"]], [1, 0], "an attempt's code names the proxy");
});

test("TFP-316 A: the clearance quotes, per run and in total, the drops, the retried requests and the no-connect requests", () => {
    const reading = (drops: number, retried: number, noConnect: number) => ({ ...readRun({ requests: [] }, null, RELAYED), drops, retried, noConnect });
    const counts = clearanceCounts([{ run: 1, reading: reading(0, 2, 0) }, { run: 2, reading: null }, { run: 3, reading: reading(1, 4, 1) }]);
    assert.deepEqual(counts.perRun, [{ run: 1, drops: 0, retried: 2, noConnect: 0 }, { run: 2, drops: null, retried: null, noConnect: null }, { run: 3, drops: 1, retried: 4, noConnect: 1 }]);
    assert.deepEqual(counts.total, { runs: 3, readable: 2, drops: 1, retried: 6, noConnect: 1 });
});

test("TFP-316: a cost pair is a sample only if both sides' gap checks passed; a failed check measures its stall, not the logging", () => {
    assert.equal(costPairProblem({ check: "passed" }, { check: "passed" }), null);
    assert.match(costPairProblem({ check: "timedOut" }, { check: "passed" }) ?? "", /the logs-on side's gap check didn't pass \(timedOut\)/);
    assert.match(costPairProblem({ check: "passed" }, { check: "failed" }) ?? "", /the logs-off side's gap check didn't pass \(failed\)/);
    assert.match(costPairProblem({}, { check: "passed" }) ?? "", /the logs-on side's gap check reported no result/);
});

test("TFP-316 round 2: the proxy-alone cost is the median of each repetition's on-minus-off, and the logging stays at no more than 0.2 s per 300 requests", () => {
    const answer = proxyCostAnswer([1000, 1300, 1250], [900, 1100, 1000]);
    assert.deepEqual([answer.perRepetitionCostMs, answer.costMs, answer.stays], [[100, 200, 250], 200, true], "200 ms is no more than the limit");
    assert.equal(proxyCostAnswer([1201], [1000]).stays, false, "201 ms is over it");
    assert.throws(() => proxyCostAnswer([1000], []), /1 on and 0 off/);
});
