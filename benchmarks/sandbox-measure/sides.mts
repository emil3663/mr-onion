// TFP-231: the two sides of a pair, each the product's own route (owner decision 1; third review, ruling 1), and what
// a pair needs around them: the Toolshop's reset, Docker's events, the refused host's server, the CPU's load.
import { spawn, type ChildProcess } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { runGapSpec } from "@/lib/gap-writer/gap-run";
import { createRunFolder, removeRunFolder } from "@/lib/run/run-folders";
import { runEnv } from "@/lib/run/child-env";
import { buildProgressReporterSource } from "@/lib/run/progress-reporter";
import { buildTimingReporterSource, TIMING_FILE_ENV_VAR } from "@/lib/run/timing";
import { underBothNames } from "@/lib/settings";
import { INTERACTIVE_ENV_VAR } from "@/lib/run/interactive";
import { CONNECTION_LOG_FILES, runSandboxPass } from "@/lib/sandbox/run-pass";
import { GAP_CHECK_TIMEOUT_MS, HERE, QUIET_WINDOW_MS, REFUSED_HOST_PORT, SETTLE_MS, RUN_PASS_TIMEOUT_MS, TEST_TIMEOUT_MS, TOOLSHOP } from "./constants.mts";
import { busyPercent, gapCheckStatus, sha256, statusesOf, type DockerEvent, type ProxyConfig, type Status } from "./rules.mts";

export interface SideResult {
    wallMs: number;
    /** The SHA-256 of the spec's bytes as this side received them: the host's written file, or the file the sandbox's
     * route wrote into the folder it mounts (read while the call ran), or null when it wasn't seen. */
    hash: string | null;
    statuses: Record<string, Status>;
    /** The sandbox ran its tests (always true on the host, whose report decides). */
    ran: boolean;
    refused: Array<{ host: string; port: number; why: string }>;
    /** The proxy's config as the sandbox's route wrote it, or null (the host, or not seen). */
    proxyConfig: ProxyConfig | null;
    /** The Playwright config the sandbox's route wrote for the container, or null (the host, or not seen). */
    sandboxConfig: string | null;
    /** The Playwright arguments the host side ran with (empty for the sandbox's side). */
    args: string[];
    notes: string[];
    /** TFP-315: the side's Playwright JSON report as parsed (empty when none came back). */
    report: unknown;
    /** TFP-316: the run's two connection logs as runSandboxPass stored them (sandbox only; null when not written). */
    connections?: { proxy: unknown; relay: unknown } | null;
}

/** TFP-315: where to copy a side's whole folder before the harness removes it, or null to keep nothing. */
export type KeepTo = (result: SideResult) => string | null;

/** TFP-315: the side's folder copied out when keepTo names a place for it, before it is removed. */
export async function keepFolder(folder: string, result: SideResult, keepTo?: KeepTo): Promise<SideResult> {
    const to = keepTo?.(result);
    if (to) await cp(folder, to, { recursive: true });
    return result;
}

/** The executor's environment for a run (runEnv), with the interactive switch off as the sandbox side has it. */
export const hostEnv = (report: string, timing = "timing.json") => runEnv({ [INTERACTIVE_ENV_VAR]: "0", PLAYWRIGHT_JSON_OUTPUT_FILE: report, [TIMING_FILE_ENV_VAR]: timing, FORCE_COLOR: "0", HOME: process.env.HOME ?? process.env.USERPROFILE ?? process.cwd() });

/** The host side's environment variable names (attack 2: recorded, names only). */
export const hostEnvNames = () => Object.keys(hostEnv("report.json")).sort();

/**
 * The host's Playwright arguments. The reporters match the sandbox route the spec is compared with (the build review):
 * a run's pass has the executor's progress, timing and JSON reporters on both sides; a gap check has JSON only, as
 * runGapSpec's config does.
 */
export function hostArgs(paths: { cli: string; config: string; dir: string }, route: "run" | "check"): string[] {
    const reporters = route === "run" ? `${join(paths.dir, "progress-reporter.cjs")},${join(paths.dir, "timing-reporter.cjs")},json` : "json";
    return [paths.cli, "test", "--config", paths.config, `--reporter=${reporters}`, `--timeout=${TEST_TIMEOUT_MS}`, `--output=${join(paths.dir, "artifacts").replace(/\\/g, "/")}`, "--workers=1", "--retries=0", "--project=chromium"];
}

/** The host side: the executor's own Playwright command and environment, with 1 worker (owner decision 1, ruling 11). */
export async function runHost(name: string, text: string, route: "run" | "check", keepTo?: KeepTo): Promise<SideResult> {
    const runs = join(process.cwd(), ".playwright-runs");
    const { dir, config } = await createRunFolder(runs, `tfp-231-${Date.now()}`);
    try {
        await writeFile(join(dir, name), text, "utf8");
        const hash = sha256(await readFile(join(dir, name)));
        const report = join(dir, "report.json");
        await writeFile(join(dir, "progress-reporter.cjs"), buildProgressReporterSource(), "utf8");
        await writeFile(join(dir, "timing-reporter.cjs"), buildTimingReporterSource(), "utf8");
        const env = hostEnv(report, join(dir, "timing.json"));
        const args = hostArgs({ cli: join(process.cwd(), "node_modules", "playwright", "cli.js"), config, dir }, route);
        // The same overall limit as the sandbox route it's compared with: 10 minutes for a run's pass, runGapSpec's 3 for
        // a gap check (the build review).
        const limitMs = route === "check" ? GAP_CHECK_TIMEOUT_MS : RUN_PASS_TIMEOUT_MS;
        let stderr = "";
        const started = performance.now();
        const code = await new Promise<number | null>((resolve) => {
            // A hung host side ends at the run pass's own limit, so the night stops with a reason (the build review).
            const child = spawn(process.execPath, args, { cwd: process.cwd(), env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"], timeout: limitMs, killSignal: "SIGKILL" });
            child.stderr?.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-2000); });
            child.on("close", resolve);
            child.on("error", () => resolve(null));
        });
        const wallMs = performance.now() - started;
        if (code === null) throw new Error(`the host's Playwright didn't finish within ${limitMs / 60_000} minutes`);
        const parsed = JSON.parse(await readFile(report, "utf8").catch(() => "{}"));
        return await keepFolder(dir, { wallMs, hash, statuses: statusesOf(parsed, name), ran: true, refused: [], proxyConfig: null, sandboxConfig: null, args: args.slice(1), notes: [`exit ${code}`, ...(stderr.trim() ? [`stderr: ${stderr.trim().slice(-500)}`] : [])], report: parsed }, keepTo);
    } finally {
        await removeRunFolder(dir);
    }
}

/**
 * What a sandbox route wrote to the host while it ran: its spec file and Playwright config, in the folder it mounts
 * read-only into the container (mr-onion-sandbox-specs-*), and its proxy's config (mr-onion-sandbox-proxy-*). Both
 * folders are removed when the call returns, so they're read while it runs. runInSandbox writes the spec and config
 * before it makes the proxy's folder (sandbox.ts), so they're read only once that folder holds its config: never part
 * written (the build review, round 2). One call at a time, so the new folders are this call's.
 */
export async function capturing<T>(call: () => Promise<T>, temp: string = tmpdir()): Promise<{ value: T; wallMs: number; spec: Buffer | null; config: string | null; proxy: ProxyConfig | null }> {
    // Listed before the call's clock starts, so the harness's own listing isn't counted as the sandbox's (the review).
    const before = new Set(await readdir(temp));
    let spec: Buffer | null = null;
    let config: string | null = null;
    let proxy: ProxyConfig | null = null;
    let done = false;
    const poll = (async () => {
        while (!done && !proxy) {
            const fresh = (await readdir(temp).catch(() => [] as string[])).filter((entry) => !before.has(entry));
            const proxyDir = fresh.find((entry) => entry.startsWith("mr-onion-sandbox-proxy-"));
            const specsDir = fresh.find((entry) => entry.startsWith("mr-onion-sandbox-specs-"));
            const text = proxyDir ? await readFile(join(temp, proxyDir, "config", "config.json"), "utf8").catch(() => null) : null;
            let parsed: ProxyConfig | null = null;
            try { parsed = text ? (JSON.parse(text) as ProxyConfig) : null; } catch { /* written partly: read again */ }
            if (parsed && specsDir) {
                const files = await readdir(join(temp, specsDir)).catch(() => [] as string[]);
                const specFile = files.find((file) => file.endsWith(".spec.ts"));
                spec = specFile ? await readFile(join(temp, specsDir, specFile)).catch(() => null) : null;
                config = await readFile(join(temp, specsDir, "playwright.config.mjs"), "utf8").catch(() => null);
                proxy = parsed;
            }
            // Every 100 ms, and only until the proxy's folder appears (about a second in), so the polling barely loads the
            // call it times (the build review).
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    })();
    try {
        const started = performance.now();
        const value = await call();
        return { value, wallMs: performance.now() - started, spec, config, proxy };
    } finally {
        done = true;
        await poll;
    }
}

/** The run side: a run's model-written pass, through runSandboxPass, as the executor calls it (no request cap). */
export async function runSandboxRun(name: string, text: string, keepTo?: KeepTo): Promise<SideResult> {
    const work = await mkdtemp(join(tmpdir(), "tfp-231-pass-"));
    try {
        const reportFile = join(work, "report.json");
        // As the executor calls it (startSandboxPass): a timing file, the switch under both names, a progress listener.
        const { value: result, wallMs, spec, config, proxy } = await capturing(() => runSandboxPass({ code: text, baseUrl: TOOLSHOP, reportFile, artifactDir: join(work, "artifacts"), redactions: [], timeoutMs: RUN_PASS_TIMEOUT_MS, timingFile: join(work, "timing.json"), env: underBothNames({ [INTERACTIVE_ENV_VAR]: "0" }), onProgress: () => {} }));
        const report = JSON.parse(await readFile(reportFile, "utf8").catch(() => "{}"));
        // TFP-316: the logs runSandboxPass stored with the run's evidence, read before the folder is removed.
        const stored = async (file: string) => JSON.parse(await readFile(join(work, "artifacts", "sandbox", file), "utf8").catch(() => "null")) as unknown;
        const logs = { proxy: await stored(CONNECTION_LOG_FILES.proxy), relay: await stored(CONNECTION_LOG_FILES.relay) };
        return await keepFolder(work, { wallMs, hash: spec ? sha256(spec) : null, statuses: statusesOf(report, name), ran: result.ran, refused: result.refused.map(({ host, port, why }) => ({ host, port, why })), proxyConfig: proxy, sandboxConfig: config, args: [], notes: result.notes, report, connections: logs.proxy || logs.relay ? logs : null }, keepTo);
    } finally {
        await removeRunFolder(work);
    }
}

/**
 * The check side: one gap check, through runGapSpec, with its own allowed set, output folder and 3-minute limit. Its
 * verdict is the test's result only when it is one (the build review): "passed", or "failed" from a report; no sandbox,
 * a breach or an invalid spec isn't a test result, and the pair stops on it.
 */
export async function runSandboxCheck(name: string, text: string, key: string): Promise<SideResult> {
    const { value: outcome, wallMs, spec, config, proxy } = await capturing(() => runGapSpec(text));
    const status = gapCheckStatus(outcome.verdict, outcome.verdict === "passed" ? "" : outcome.message);
    return {
        wallMs,
        hash: spec ? sha256(spec) : null,
        statuses: status ? { [key]: status } : {},
        ran: status !== null,
        refused: [],
        proxyConfig: proxy,
        sandboxConfig: config,
        args: [],
        notes: outcome.verdict === "passed" ? [] : [`${name}: ${outcome.verdict}: ${outcome.message.slice(0, 300)}`],
        report: {},
    };
}

/** Invariant 2 (ruling 6): the Toolshop's data reset before every run, with its own seeding command. */
export async function resetToolshop(): Promise<number> {
    const started = performance.now();
    const code = await new Promise<number | null>((resolve) => {
        const child = spawn("wsl", ["-d", "Ubuntu", "--cd", join(process.cwd(), "scripts", "toolshop-local"), "-e", "bash", "./toolshop.sh", "compose", "sprint5", "exec", "-T", "laravel-api", "php", "artisan", "migrate:fresh", "--seed", "--force"], { windowsHide: true, stdio: "ignore", timeout: 5 * 60_000 });
        child.on("close", resolve);
        child.on("error", () => resolve(null));
    });
    if (code !== 0) throw new Error(`the Toolshop's reset failed (exit ${code})`);
    return performance.now() - started;
}

/**
 * Docker's container and network events for the sandbox's own names (mr-onion-sandbox-*), kept as they come. By name,
 * not label: a network's events don't carry its labels, so a label filter drops them (the first dry run's split).
 */
export function watchDockerEvents(): { events: DockerEvent[]; stop: () => void } {
    const events: DockerEvent[] = [];
    const child: ChildProcess = spawn("docker", ["events", "--filter", "type=container", "--filter", "type=network", "--format", "{{json .}}"], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let buffer = "";
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
            try {
                const parsed = JSON.parse(line) as DockerEvent;
                if ((parsed.Actor?.Attributes?.name ?? "").startsWith("mr-onion-sandbox-")) events.push(parsed);
            } catch { /* not an event */ }
        }
    });
    return { events, stop: () => child.kill() };
}

/** The refused host: a separate process (so its port is never one of this process's own), answering one line. */
export async function startRefusedHost(): Promise<() => void> {
    const child = spawn(process.execPath, ["-e", `require("http").createServer((q, s) => s.end("<p>TFP-231 refused-host server</p>")).listen(${REFUSED_HOST_PORT}, "127.0.0.1", () => console.log("up"))`], { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
    await new Promise<void>((resolve, reject) => {
        child.stdout?.once("data", () => resolve());
        child.once("exit", (code) => reject(new Error(`the refused host's server exited (${code}): is port ${REFUSED_HOST_PORT} free?`)));
    });
    return () => child.kill();
}

export async function sampleBusy(ms: number = QUIET_WINDOW_MS): Promise<number> {
    const before = cpus();
    await new Promise((resolve) => setTimeout(resolve, ms));
    return busyPercent(before, cpus());
}

/** The crawl record the product would have for the Toolshop: its page and the API its pages call (both routes read it). */
export async function seedCrawlRecord(dataDir: string, folder: string) {
    const dir = join(dataDir, "site-suites", folder, "tfp-231-harness");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "profile.json"), await readFile(join(HERE, "crawl-profile.json"), "utf8"), "utf8");
    return dir;
}

/** TFP-314: the window after a pair, sampled once the settle period has passed. */
export async function settledAfterWindow(wait: (ms: number) => Promise<void>, sample: () => Promise<number>): Promise<number> {
    await wait(SETTLE_MS);
    return sample();
}

/**
 * TFP-314's Step 1: the readiness check and the stale-network sweep each sandbox call runs before its own work, timed
 * separately. The product's routes give no hook inside a call, so the harness runs the same two (sandboxReady and
 * sandboxPruneArgs) itself, once per kept pair. A step that fails gives no time, and says why.
 */
export async function timeReadinessAndSweep(steps: { ready: () => Promise<string | null>; sweep: () => Promise<boolean> }, clock: () => number = () => performance.now()): Promise<{ readinessMs: number | null; sweepMs: number | null; problem: string | null }> {
    const problems: string[] = [];
    let started = clock();
    const notReady = await steps.ready();
    const readinessMs = notReady === null ? clock() - started : null;
    if (notReady !== null) problems.push(`readiness: ${notReady}`);
    started = clock();
    const swept = await steps.sweep();
    const sweepMs = swept ? clock() - started : null;
    if (!swept) problems.push("sweep: the stale-network sweep failed");
    return { readinessMs, sweepMs, problem: problems.length ? problems.join("; ") : null };
}
