/**
 * Phase 45 (TFP-228, Decisions 2 and 5): run model-written specs inside a Docker container, one container per run.
 *
 * What the container gets, and nothing else:
 * - the run's specs and their config, read-only, at /sandbox/specs;
 * - one empty output folder, writable, at /sandbox/out;
 * - a signed-in run's session (storageState), read-only, when there is one. It's never copied into the image or the
 *   output folder;
 * - the environment set here, each entry given as NAME=value. Nothing comes from Mr Onion's own environment: no keys,
 *   tokens, settings or login variables (review item 9). Docker forwards a bare `-e NAME` from the host, so that form
 *   is refused.
 *
 * Limits: capped CPU, memory and processes; not privileged; every capability dropped; no new privileges; a non-root
 * user; a read-only root filesystem apart from the output folder and a temporary folder.
 *
 * The network (TFP-229, Decision 3): a run given its allowed set (`network`, from sandboxAllowList) sits on its own
 * internal Docker network, with no route out and no DNS beyond it, and no gateway either
 * (`gateway_mode_ipv4=isolated`): on a Linux engine an internal network's gateway is an address of the host itself,
 * where anything listening on all interfaces would answer (the fresh-context review). An engine that still gives it a
 * gateway makes the sandbox unavailable. Its only way out is the proxy (sandbox/proxy.mjs),
 * in a second, equally locked-down container from the same pinned image, on that network as `proxy` and on Docker's
 * default bridge. The browser is told to use it for everything, loopback included. Local targets go through Mr Onion's
 * relay on the host (relay.ts). What the proxy refused comes back as data (readRefusals). A run given no network gets
 * `--network none`, as at TFP-228.
 *
 * Decision 5: if Docker isn't running, or the image can't be built or the container won't start, the result is
 * "unavailable" with SANDBOX_UNAVAILABLE. There is no fallback to the host, and no option for one.
 *
 * This runs what it's given. It doesn't check the bodies: the code check is the caller's first filter, and the
 * sandbox is the boundary whether or not that check ran (review item 5). The containment tests hand it specs that
 * the code check would refuse.
 */
import { RUN_CONTEXT_OPTIONS } from "@/lib/run/browser-context";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { INTERACTIVE_ENV_VAR, OLD_INTERACTIVE_ENV_VAR } from "../run/interactive";
import { sandboxBuildArgs, sandboxImageTag } from "./image";
import { readRefusals, type SandboxAllowList, type SandboxRefusal } from "./network";
import { readSandboxOutput } from "./output";
import { localRoute, startRelays } from "./relay";

/** Decision 5's reason, word for word. */
export const SANDBOX_UNAVAILABLE = "sandbox unavailable: start Docker Desktop";

/** Every container this starts carries it, so one can be found (`docker ps --filter label=mr-onion.sandbox=1`). */
export const SANDBOX_LABEL = "mr-onion.sandbox=1";

/**
 * Names the run's own settings may not use: anything named like a credential (a login variable, a key, a token, a
 * secret, a password), and the ones that change how Node or the loader start. A caller that passes one is refused,
 * so the rule holds in code, not only in this comment (review item 9).
 */
const REFUSED_ENV = /LOGIN|KEY|TOKEN|SECRET|PASS|CREDENTIAL|^NODE_OPTIONS$|^NODE_PATH$|^LD_|^DYLD_/;

export const SANDBOX_LIMITS = { cpus: 2, memory: "2g", pids: 1024, tmp: "512m", shm: "1g" } as const;

const SPEC_NAME = /^[a-z0-9][a-z0-9-]*\.spec\.ts$/;
/** A module the specs import (the request cap's fixture), beside them; never a spec itself. */
const SUPPORT_NAME = /^[a-z0-9][a-z0-9-]*\.(ts|cjs)$/;
/** TFP-230: the timing reporter, a support file, which records where each test's time went for the starved rule. */
export const SANDBOX_TIMING_REPORTER = "timing-reporter.cjs";
/** TFP-230 (owner, 2026-11-30): the progress reporter, a support file: its events come out on the container's stdout (progress.ts). */
export const SANDBOX_PROGRESS_REPORTER = "progress-reporter.cjs";
export const SANDBOX_TIMING_FILE = "/sandbox/out/timing.json";
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;

export interface SandboxSpec {
    /** A file name: lower case, digits and hyphens, ending in .spec.ts. */
    name: string;
    content: string;
}

export interface SandboxRunOptions {
    specs: SandboxSpec[];
    /** Modules the specs import, written beside them read-only (TFP-230: the request cap's fixture). */
    support?: SandboxSpec[];
    /** The run's selection (selection.ts's grep patterns), so a test left out isn't run in the sandbox either. */
    selection?: { grep?: string | null; grepInvert?: string | null };
    /** An empty folder on the host. The only thing that comes back. */
    outputDir: string;
    /** A signed-in run's storageState file on the host, mounted read-only. */
    storageState?: string;
    /** Set for the tests on purpose: the interactive switch and the like. Never a credential. */
    env?: Record<string, string>;
    /** The whole run, start to removal. A run over it is stopped and removed. */
    timeoutMs?: number;
    /** A stop from the tester (TFP-230): the container is removed, as at the time limit. */
    signal?: AbortSignal;
    /** The container's stdout as it comes (the progress reporter's lines, read by progress.ts as untrusted data). */
    onStdout?: (chunk: string) => void;
    /** The Docker CLI, and its own environment (DOCKER_HOST and the like). Neither reaches the container. */
    docker?: string;
    dockerEnv?: NodeJS.ProcessEnv;
    /** Where sandbox/Dockerfile is: the repo root. */
    root?: string;
    /** The run's allowed set (sandboxAllowList). Without it the container has no network at all. */
    network?: SandboxAllowList;
}

export type SandboxRunResult =
    | { status: "unavailable"; reason: typeof SANDBOX_UNAVAILABLE; detail: string }
    | {
          status: "ran";
          exitCode: number | null;
          timedOut: boolean;
          /**
           * Playwright's JSON report as text, or null. Read as data, and only as a regular file directly in the output
           * folder, never through a link (readSandboxOutput); it's never run.
           */
          report: string | null;
          /** Why there's no report: it wasn't written, or what the container left in its place isn't read. */
          reportProblem: string | null;
          /** The container's arguments, for the run record and the tests. */
          args: string[];
          /** What the proxy refused, each host checked as data (readRefusals). Empty with no network. */
          refused: SandboxRefusal[];
          /** Lines of the proxy's log that weren't what it writes: counted, never shown. */
          refusalsUnreadable: number;
          /** The proxy stopped writing at its cap, so refusals after it aren't named. */
          refusalsCapped: boolean;
          /** Why the refusals or the local targets couldn't be had, or null. */
          networkProblem: string | null;
          /** The proxy container's arguments, when there was one. */
          proxyArgs: string[] | null;
      };

interface Exec {
    code: number | null;
    stdout: string;
    stderr: string;
    error?: string;
}

function exec(command: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number, onTimeout?: () => void, onStdout?: (chunk: string) => void): Promise<Exec & { timedOut: boolean }> {
    return new Promise((resolve) => {
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        let child;
        try {
            child = spawn(command, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        } catch (error) {
            resolve({ code: null, stdout, stderr, error: error instanceof Error ? error.message : String(error), timedOut });
            return;
        }
        const timer = setTimeout(() => {
            timedOut = true;
            if (onTimeout) onTimeout();
            else child.kill();
        }, timeoutMs);
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
            stdout = (stdout + chunk).slice(-20_000);
            onStdout?.(chunk);
        });
        child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-20_000); });
        child.on("error", (error) => { clearTimeout(timer); resolve({ code: null, stdout, stderr, error: error.message, timedOut }); });
        child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut }); });
    });
}

/**
 * Removes the container if it's there; true once Docker says it's gone. A removal --rm already began is waited for.
 * At most five tries of 20 s, so an engine that went away costs under two minutes, not a hang.
 */
async function removeContainer(docker: string, dockerEnv: NodeJS.ProcessEnv, name: string): Promise<boolean> {
    for (let attempt = 0; attempt < 5; attempt++) {
        const removed = await exec(docker, ["rm", "--force", name], dockerEnv, 20_000);
        if (removed.code === 0 || /no such container/i.test(removed.stderr)) return true;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return false;
}

function unavailable(detail: string): SandboxRunResult {
    return { status: "unavailable", reason: SANDBOX_UNAVAILABLE, detail };
}

/**
 * The only settings a sandbox run is given (Gate A's condition 3; runInSandbox refuses any other name): the run's own switches, and on a capped host the
 * request cap's (its slot server's address in the sandbox, the slot token under a name without "TOKEN", the site's
 * domain, the proxy to reach it through, the timed checks it doesn't judge). Never a credential or a site's URL.
 */
export const SANDBOX_ENV_ALLOWED = [
    INTERACTIVE_ENV_VAR, OLD_INTERACTIVE_ENV_VAR,
    "MRONION_REQUEST_CAP_URL", "MRONION_REQUEST_CAP_SLOT", "MRONION_REQUEST_CAP_DOMAIN", "MRONION_REQUEST_CAP_PROXY",
    "MRONION_NOT_JUDGED_TITLES", "MRONION_NOT_JUDGED_REASON",
    // Where the timing reporter writes, in the output folder (TFP-230).
    "MRONION_TIMING_FILE",
] as const;

/** The container's user: the image's pwuser, or on Linux the host's own user, so the output folder is writable. */
function containerUser(): string {
    const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
    const gid = typeof process.getgid === "function" ? process.getgid() : undefined;
    return uid !== undefined && gid !== undefined && uid !== 0 ? `${uid}:${gid}` : "pwuser";
}

/** Where the test container finds the proxy on the run's network. */
export const SANDBOX_PROXY = "http://proxy:3128";

/**
 * The config the specs run under, at container paths. Chromium only (Phase 16), one worker. With a network, every
 * request goes to the proxy: `<-loopback>` takes away Chromium's own exception for localhost, so a local target goes
 * through it too.
 */
export function sandboxConfig(signedIn: boolean, proxied = false, timing = false, progress = false): string {
    return `// Written by Mr Onion for one sandbox run (TFP-228).
export default {
    testDir: '/sandbox/specs',
    outputDir: '/sandbox/out/artifacts',
    reporter: [['json', { outputFile: '/sandbox/out/report.json' }]${timing ? `, ['/sandbox/specs/${SANDBOX_TIMING_REPORTER}']` : ""}${progress ? `, ['/sandbox/specs/${SANDBOX_PROGRESS_REPORTER}']` : ""}],
    workers: 1,
    timeout: 30000,
    use: {
        // The same client as the host's runs and their login (browser-context.ts): a site can bind a session to it.
        ...${JSON.stringify(RUN_CONTEXT_OPTIONS)},
        headless: true,${signedIn ? "\n        storageState: '/sandbox/state/state.json'," : ""}${proxied ? `\n        proxy: { server: '${SANDBOX_PROXY}', bypass: '<-loopback>' },` : ""}
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
    },
    projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
};
`;
}

function bindMount(source: string, target: string, readonly: boolean): string[] {
    // --mount splits on commas, and a quote would change how it's read: refused rather than escaped.
    if (/[,"]/.test(source)) throw new Error(`sandbox: a mounted path can't contain a comma or a quote: ${source}`);
    return ["--mount", `type=bind,source=${source},target=${target}${readonly ? ",readonly" : ""}`];
}

/** A run's time limit when the caller gives none. */
export const SANDBOX_DEFAULT_TIMEOUT_MS = 10 * 60_000;

/**
 * The `docker run` arguments for one sandbox run. Exported for the tests, which check every limit is there.
 *
 * The container enforces its own time limit (coreutils `timeout -s KILL`), so it ends even if a test blocks Node's
 * event loop, or Mr Onion's process dies before it can remove it; --rm then removes it.
 */
export function sandboxRunArgs(name: string, image: string, specsDir: string, outputDir: string, storageState: string | undefined, env: Record<string, string>, timeoutMs: number = SANDBOX_DEFAULT_TIMEOUT_MS, network = "none", selection?: { grep?: string | null; grepInvert?: string | null }): string[] {
    const environment: string[] = [];
    for (const [key, value] of Object.entries({ HOME: "/tmp", FORCE_COLOR: "0", ...env })) {
        if (!ENV_NAME.test(key)) throw new Error(`sandbox: not an environment variable name: ${key}`);
        if (REFUSED_ENV.test(key)) throw new Error(`sandbox: ${key} may not be set for a sandbox run: no credential, key or loader setting enters it`);
        environment.push("--env", `${key}=${value}`);
    }
    return [
        "run", "--rm", "--init",
        "--name", name,
        "--label", SANDBOX_LABEL,
        "--network", network,
        "--read-only",
        // The two temporary folders, /tmp and /dev/shm (the browser's shared memory), are the only writable places
        // besides the output folder; nothing written to either can be run, and both go with the container.
        "--tmpfs", `/tmp:rw,noexec,nosuid,nodev,size=${SANDBOX_LIMITS.tmp}`,
        "--shm-size", SANDBOX_LIMITS.shm,
        "--cpus", String(Math.min(SANDBOX_LIMITS.cpus, cpus().length || 1)),
        "--memory", SANDBOX_LIMITS.memory,
        "--memory-swap", SANDBOX_LIMITS.memory,
        "--pids-limit", String(SANDBOX_LIMITS.pids),
        "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges",
        "--user", containerUser(),
        "--workdir", "/sandbox",
        ...bindMount(specsDir, "/sandbox/specs", true),
        ...bindMount(outputDir, "/sandbox/out", false),
        ...(storageState ? bindMount(storageState, "/sandbox/state/state.json", true) : []),
        ...environment,
        "--entrypoint", "/usr/bin/timeout",
        image,
        "-s", "KILL", `${Math.max(1, Math.ceil(timeoutMs / 1000))}s`,
        "/sandbox/node_modules/.bin/playwright", "test", "--config", "/sandbox/specs/playwright.config.mjs",
        // TFP-230: the run's selection, as the host's passes get it (selection.ts), so a test left out isn't run here.
        ...(selection?.grep ? [`--grep=${selection.grep}`] : []),
        ...(selection?.grepInvert ? [`--grep-invert=${selection.grepInvert}`] : []),
    ];
}

export const SANDBOX_PROXY_LIMITS = { cpus: 0.5, memory: "256m", pids: 64, tmp: "16m" } as const;

/**
 * The proxy container's `docker run` arguments: the sandbox's own image (pinned by digest, sandbox/Dockerfile copies
 * the proxy in), the same limits as the test container's but smaller, on Docker's default bridge, its config read-only
 * and one writable folder for its refusal log. host.docker.internal is mapped to the host's gateway so the relay is
 * reachable on a Linux engine too (Docker Desktop maps it already). Its own time limit is a little past the run's.
 */
export function sandboxProxyArgs(name: string, image: string, configDir: string, outputDir: string, timeoutMs: number = SANDBOX_DEFAULT_TIMEOUT_MS): string[] {
    return [
        "run", "--detach", "--rm", "--init",
        "--name", name,
        "--label", SANDBOX_LABEL,
        "--network", "bridge",
        "--add-host", "host.docker.internal:host-gateway",
        "--read-only",
        "--tmpfs", `/tmp:rw,noexec,nosuid,nodev,size=${SANDBOX_PROXY_LIMITS.tmp}`,
        "--cpus", String(SANDBOX_PROXY_LIMITS.cpus),
        "--memory", SANDBOX_PROXY_LIMITS.memory,
        "--memory-swap", SANDBOX_PROXY_LIMITS.memory,
        "--pids-limit", String(SANDBOX_PROXY_LIMITS.pids),
        "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges",
        "--user", containerUser(),
        ...bindMount(configDir, "/proxy/config", true),
        ...bindMount(outputDir, "/proxy/out", false),
        "--entrypoint", "/usr/bin/timeout",
        image,
        // Past the run's own limit by the proxy's start, its join and its readiness wait (up to 30 s each), and a margin.
        "-s", "KILL", `${Math.max(1, Math.ceil(timeoutMs / 1000) + 120)}s`,
        "node", "/sandbox/proxy/proxy.mjs", "/proxy/config/config.json",
    ];
}

/** Docker is answering, and the image is here or has just been built: null. Otherwise, why not. */
export async function sandboxReady(docker = "docker", dockerEnv: NodeJS.ProcessEnv = process.env, root: string = process.cwd()): Promise<string | null> {
    const version = await exec(docker, ["version", "--format", "{{.Server.Version}}"], dockerEnv, 20_000);
    if (version.code !== 0) return `Docker isn't answering (${(version.error ?? version.stderr.trim()) || `exit ${version.code}`})`.slice(0, 500);
    const image = sandboxImageTag(root);
    const inspect = await exec(docker, ["image", "inspect", "--format", "{{.Id}}", image], dockerEnv, 20_000);
    if (inspect.code === 0) return null;
    const build = await exec(docker, sandboxBuildArgs(root), dockerEnv, 20 * 60_000);
    return build.code === 0 ? null : `the sandbox image couldn't be built (${build.stderr.trim().split("\n").slice(-3).join(" ") || `exit ${build.code}`})`.slice(0, 500);
}

export async function runInSandbox(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const docker = options.docker ?? "docker";
    const dockerEnv = options.dockerEnv ?? process.env;
    const root = options.root ?? process.cwd();
    for (const spec of options.specs) {
        if (!SPEC_NAME.test(spec.name)) throw new Error(`sandbox: not a spec file name: ${spec.name}`);
    }
    if ((await readdir(options.outputDir)).length > 0) throw new Error(`sandbox: the output folder isn't empty: ${options.outputDir}`);
    // Gate A's condition 3, here so no caller can pass anything else.
    for (const name of Object.keys(options.env ?? {})) {
        if (!(SANDBOX_ENV_ALLOWED as readonly string[]).includes(name)) throw new Error(`sandbox: ${name} isn't one of the settings a sandbox run is given (${SANDBOX_ENV_ALLOWED.join(", ")})`);
    }

    const notReady = await sandboxReady(docker, dockerEnv, root);
    if (notReady) return unavailable(notReady);

    const specsDir = await mkdtemp(join(tmpdir(), "mr-onion-sandbox-specs-"));
    const id = randomBytes(6).toString("hex");
    const name = `mr-onion-sandbox-${id}`;
    const network = options.network;
    const netName = `${name}-net`;
    const proxyName = `${name}-proxy`;
    let proxyDir: string | undefined;
    let netCreated = false;
    let proxyStarted = false;
    let relays: Awaited<ReturnType<typeof startRelays>> | undefined;
    let networkProblem: string | null = null;
    try {
        for (const spec of options.specs) await writeFile(join(specsDir, spec.name), spec.content, "utf8");
        for (const file of options.support ?? []) {
            if (!SUPPORT_NAME.test(file.name) || SPEC_NAME.test(file.name)) throw new Error(`sandbox: not a support module's name: ${file.name}`);
            await writeFile(join(specsDir, file.name), file.content, "utf8");
        }
        await writeFile(join(specsDir, "playwright.config.mjs"), sandboxConfig(Boolean(options.storageState), Boolean(network), (options.support ?? []).some((file) => file.name === SANDBOX_TIMING_REPORTER), (options.support ?? []).some((file) => file.name === SANDBOX_PROGRESS_REPORTER)), "utf8");
        const timeoutMs = options.timeoutMs ?? SANDBOX_DEFAULT_TIMEOUT_MS;
        const image = sandboxImageTag(root);

        let proxyArgs: string[] | null = null;
        if (network) {
            // Local targets need a route to this machine's loopback; without one they're refused, and the run says why.
            let local: Array<{ host: string; port: number; via: { host: string; port: number } }> = [];
            let unrouted: typeof network.local = [];
            if (network.local.length > 0) {
                const route = await localRoute(docker, dockerEnv);
                if ("problem" in route) {
                    networkProblem = `local targets aren't reachable: ${route.problem}`;
                    unrouted = network.local;
                } else {
                    relays = await startRelays(network.local, route);
                    local = relays.routes;
                }
            }
            proxyDir = await mkdtemp(join(tmpdir(), "mr-onion-sandbox-proxy-"));
            await mkdir(join(proxyDir, "config"));
            await mkdir(join(proxyDir, "out"));
            const config = { listen: 3128, allow: network.remote, local, unrouted, own: network.own, connectionLimits: network.limits ?? [], log: "/proxy/out/refused.jsonl" };
            await writeFile(join(proxyDir, "config", "config.json"), JSON.stringify(config, null, 2), "utf8");

            // A run whose Mr Onion process died leaves its network (its containers end by their own limits, --rm takes
            // them). Swept here, best effort: only the sandbox's own, only unused, and only older than any run's start.
            await exec(docker, sandboxPruneArgs(), dockerEnv, 30_000);
            // Marked before each is made, so a timeout after Docker made it still has it removed (quiet if it's absent).
            netCreated = true;
            const created = await exec(docker, sandboxNetworkArgs(netName), dockerEnv, 30_000);
            if (created.code !== 0) return unavailable(`the sandbox's network couldn't be made (${created.stderr.trim() || `exit ${created.code}`})`.slice(0, 500));
            const gateway = await exec(docker, ["network", "inspect", netName, "--format", "{{range .IPAM.Config}}{{.Gateway}}{{end}}"], dockerEnv, 30_000);
            if (gateway.code !== 0 || /\d+\.\d+\.\d+\.\d+|:/.test(gateway.stdout.replace(/invalid IP/g, ""))) {
                return unavailable(`the sandbox's network has a gateway on the host (${gateway.stdout.trim() || gateway.stderr.trim() || `exit ${gateway.code}`}): this Docker engine doesn't isolate it (gateway_mode_ipv4=isolated)`.slice(0, 500));
            }
            proxyArgs = sandboxProxyArgs(proxyName, image, join(proxyDir, "config"), join(proxyDir, "out"), timeoutMs);
            proxyStarted = true;
            const started = await exec(docker, proxyArgs, dockerEnv, 60_000);
            if (started.code !== 0) return unavailable(`the sandbox's proxy wouldn't start (${started.stderr.trim().split("\n").slice(-2).join(" ") || `exit ${started.code}`})`.slice(0, 500));
            const joined = await exec(docker, ["network", "connect", "--alias", "proxy", netName, proxyName], dockerEnv, 30_000);
            if (joined.code !== 0) return unavailable(`the sandbox's proxy couldn't join its network (${joined.stderr.trim() || `exit ${joined.code}`})`.slice(0, 500));
            const ready = await waitForProxy(docker, dockerEnv, proxyName);
            if (ready) return unavailable(`the sandbox's proxy wouldn't start (${ready})`.slice(0, 500));
        }

        const args = sandboxRunArgs(name, image, specsDir, options.outputDir, options.storageState, options.env ?? {}, timeoutMs, network ? netName : "none", options.selection);
        // The host's limit is a little past the container's own, which should end it first.
        let stopping: Promise<boolean> | undefined;
        // TFP-230: a run the tester stops stops its sandbox too: the container is removed, as at the time limit.
        const stop = () => {
            stopping ??= removeContainer(docker, dockerEnv, name);
        };
        // A stop during the set-up (the readiness check, the prune, the network, the proxy) ends the run here: removing a
        // container not yet made would do nothing, and `docker run` would start it anyway (TFP-230's review).
        if (options.signal?.aborted) return unavailable("stopped: the run was stopped before the sandbox's tests began");
        options.signal?.addEventListener("abort", stop, { once: true });
        const run = await exec(docker, args, dockerEnv, timeoutMs + 15_000, stop, options.onStdout).finally(() => options.signal?.removeEventListener("abort", stop));
        // Nothing in the output folder is read unless the container is confirmed gone: the client can end with it
        // still running (the engine's connection lost, the client signalled).
        const gone = await (stopping ?? removeContainer(docker, dockerEnv, name));
        const read = gone ? await readSandboxOutput(options.outputDir, "report.json") : { ok: false as const, reason: "report.json isn't read: the container couldn't be confirmed gone" };
        const report = read.ok ? read.content.toString("utf8") : null;

        // The proxy's log is read the same way: only once the proxy is gone.
        let refused: SandboxRefusal[] = [];
        let refusalsUnreadable = 0;
        let refusalsCapped = false;
        if (network && proxyDir) {
            const proxyGone = await removeContainer(docker, dockerEnv, proxyName);
            proxyStarted = !proxyGone;
            if (!proxyGone) networkProblem = [networkProblem, "the proxy's log isn't read: the proxy couldn't be confirmed gone"].filter(Boolean).join("; ");
            else {
                const log = await readRefusals(join(proxyDir, "out"));
                refused = log.refused;
                refusalsUnreadable = log.unreadable;
                refusalsCapped = log.logFull;
                if (log.problem) networkProblem = [networkProblem, `the proxy's log isn't read: ${log.problem}`].filter(Boolean).join("; ");
            }
        }

        // 124: the container's own limit ended it (uutils' timeout, which Ubuntu 26.04 ships; GNU's gives 137 for KILL).
        const timedOut = run.timedOut || run.code === 124 || run.code === 137;
        // 125 and up, with no report and no time limit reached: Docker couldn't start the container (a bad mount, no
        // memory for the limits), or what it starts wasn't there (126, 127), or the engine went away mid-run. None of
        // that is a test result.
        if (run.error || (report === null && !timedOut && (run.code === null || run.code >= 125))) {
            return unavailable(`the container wouldn't run (${run.error ?? (run.stderr.trim().split("\n").slice(-2).join(" ") || `exit ${run.code}`)})`.slice(0, 500));
        }
        return { status: "ran", exitCode: run.code, timedOut, report, reportProblem: read.ok ? null : read.reason, args, refused, refusalsUnreadable, refusalsCapped, networkProblem, proxyArgs };
    } finally {
        // --rm removes it when it ends; this covers a stopped or timed-out run, and is quiet when it's already gone.
        await exec(docker, ["rm", "--force", name], dockerEnv, 60_000);
        if (proxyStarted) await removeContainer(docker, dockerEnv, proxyName);
        if (netCreated) await removeNetwork(docker, dockerEnv, netName);
        await relays?.close();
        await rm(specsDir, { recursive: true, force: true });
        if (proxyDir) await rm(proxyDir, { recursive: true, force: true });
    }
}

/**
 * The sweep of networks a dead run left (TFP-230): Docker's prune takes only networks no container is on, and these
 * filters narrow it to the sandbox's own (its label) made more than ORPHAN_AGE ago. A run attaches its proxy within
 * seconds of making its network, so another run's network in use, or just made, is never taken.
 */
export const SANDBOX_ORPHAN_AGE = "10m";
export function sandboxPruneArgs(): string[] {
    return ["network", "prune", "--force", "--filter", `label=${SANDBOX_LABEL}`, "--filter", `until=${SANDBOX_ORPHAN_AGE}`];
}

/** The run's network: internal, labelled, and with no gateway on the host. Exported for the tests. */
export function sandboxNetworkArgs(name: string): string[] {
    return ["network", "create", "--internal", "--opt", "com.docker.network.bridge.gateway_mode_ipv4=isolated", "--label", SANDBOX_LABEL, name];
}

/** Removes the run's network, trying again while a container that's going still holds it; quiet if it's gone. */
async function removeNetwork(docker: string, dockerEnv: NodeJS.ProcessEnv, name: string): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
        const removed = await exec(docker, ["network", "rm", name], dockerEnv, 30_000);
        if (removed.code === 0 || /not found|no such network/i.test(removed.stderr)) return;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
}

/** null once the proxy says it's listening; otherwise why not, within 30 s. */
async function waitForProxy(docker: string, dockerEnv: NodeJS.ProcessEnv, name: string): Promise<string | null> {
    const until = Date.now() + 30_000;
    while (Date.now() < until) {
        const logs = await exec(docker, ["logs", name], dockerEnv, 10_000);
        if (/mr-onion-proxy listening on 3128/.test(logs.stdout)) return null;
        if (logs.code !== 0) return (logs.stderr.trim() || `exit ${logs.code}`).slice(0, 300);
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return "it didn't say it was listening within 30 s";
}
