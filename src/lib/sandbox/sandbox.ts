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
 * "unavailable" with SANDBOX_UNAVAILABLE. There is no fallback to the host, and no option for one. TFP-317: a CPU limit
 * Docker refuses is "unavailable" with SANDBOX_CPU_REFUSED instead, so it never reads as "start Docker Desktop".
 *
 * This runs what it's given. It doesn't check the bodies: the code check is the caller's first filter, and the
 * sandbox is the boundary whether or not that check ran (review item 5). The containment tests hand it specs that
 * the code check would refuse.
 */
import { RUN_CONTEXT_OPTIONS } from "@/lib/run/browser-context";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { INTERACTIVE_ENV_VAR, OLD_INTERACTIVE_ENV_VAR } from "../run/interactive";
import { sandboxBuildArgs, sandboxImageTag } from "./image";
import { readProxyConnections, shownTarget, type ProxyConnections, type RelayConnections } from "./connections";
import { bindMount, connectionLoggingOn, containerUser, SANDBOX_DEFAULT_TIMEOUT_MS, SANDBOX_LABEL, sandboxProxyArgs, sandboxProxyConfig, sandboxProxyStopArgs } from "./proxy-container";
export { SANDBOX_LABEL, SANDBOX_PROXY_LIMITS, SANDBOX_PROXY_OUT, sandboxProxyArgs, sandboxProxyConfig, sandboxProxyStopArgs, setConnectionLoggingForMeasurement } from "./proxy-container";
import { readRefusals, type SandboxAllowList, type SandboxRefusal } from "./network";
import { readSandboxOutput } from "./output";
import { cpuRefusal, DOCKER_INFO_FORMAT, dockerCpuCount, readinessFromInfo, SANDBOX_CPU_REFUSED, SANDBOX_CPUS_UNKNOWN, SANDBOX_LIMITS_REFUSED } from "./cpu-limit";
export { SANDBOX_CPU_REFUSED, SANDBOX_LIMITS_REFUSED } from "./cpu-limit";
import { localRoute, startRelays } from "./relay";
import { dockerNotAnswering, exec, removeContainer } from "./docker-cli";
import { dockerSaid, withoutPaths } from "./docker-words";
import { describeCap, type OutputCap, SANDBOX_OUTPUT_CAP, watchOutput } from "./output-watch";

/** Decision 5's reason, word for word: said only when Docker isn't answering (TFP-334). */
export const SANDBOX_UNAVAILABLE = "sandbox unavailable: start Docker Desktop";
/** TFP-322 (D79): the start of the reason a run stopped at its output cap is given; the cap follows in brackets. */
export const SANDBOX_OUTPUT_CAPPED = "sandbox stopped: its output folder passed its cap";
/** TFP-334 (D92): the start of every reason for no sandbox. When Docker answers, what didn't start and Docker's own words follow. */
export const SANDBOX_UNAVAILABLE_PREFIX = "sandbox unavailable: ";
type NotStartedReason = `${typeof SANDBOX_UNAVAILABLE_PREFIX}${string}`;
type OutputCappedReason = `${typeof SANDBOX_OUTPUT_CAPPED} (${string})`;

/**
 * Names the run's own settings may not use: anything named like a credential (a login variable, a key, a token, a
 * secret, a password), and the ones that change how Node or the loader start. A caller that passes one is refused,
 * so the rule holds in code, not only in this comment (review item 9).
 */
const REFUSED_ENV = /LOGIN|KEY|TOKEN|SECRET|PASS|CREDENTIAL|^NODE_OPTIONS$|^NODE_PATH$|^LD_|^DYLD_/;

/** TFP-317: `cpus` is the chosen CPU limit; the container gets it within Docker's own count (cpu-limit.ts). */
export const SANDBOX_LIMITS = { cpus: 4, memory: "2g", pids: 1024, tmp: "512m", shm: "1g" } as const;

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
    /** TFP-322 (D79): the output folder's cap while the container runs. For the tests; the product's is SANDBOX_OUTPUT_CAP. */
    outputCap?: OutputCap;
}

/** "unavailable": no test result, and the reason why (no Docker, a limit refused, or TFP-322's output cap passed). */
export type SandboxRunResult =
    | { status: "unavailable"; reason: typeof SANDBOX_UNAVAILABLE | NotStartedReason | typeof SANDBOX_CPU_REFUSED | typeof SANDBOX_LIMITS_REFUSED | OutputCappedReason; detail: string }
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
          /** TFP-316: the proxy's connection log, read as data (connections.ts); null with no network or no proxy read. */
          connections: ProxyConnections | null;
          /** TFP-316: the relay's connection log; null when the run had no local target. */
          relayConnections: RelayConnections | null;
      };

function unavailable(detail: string): SandboxRunResult {
    return { status: "unavailable", reason: SANDBOX_UNAVAILABLE, detail };
}

function notStarted(why: string): SandboxRunResult {
    const detail = withoutPaths(why);
    return { status: "unavailable", reason: `${SANDBOX_UNAVAILABLE_PREFIX}${detail}`, detail };
}

/**
 * A container Docker wouldn't run (the sandbox's or its proxy), with Docker's own reason (TFP-334): its `docker: ...`
 * line with an exit code it gives for a container that didn't start. All of it is Docker's: the container's stderr isn't
 * attached (sandboxRunArgs). Whoever shows it redacts it, then cuts it. A refused CPU limit keeps its reason (TFP-317).
 */
export function containerWouldNotRun(code: number | null, stderr: string, what = "the container wouldn't run"): SandboxRunResult {
    const refused = cpuRefusal(code, stderr);
    if (refused) return { status: "unavailable", reason: SANDBOX_CPU_REFUSED, detail: `${what} (${refused})`.slice(0, 500) };
    const said = code !== null && code >= 125 && code <= 127 ? dockerSaid(stderr) : "";
    return notStarted(`${what} (${said.startsWith("docker: ") ? said : code === null ? "Docker gave no answer in time" : `exit ${code}`})`);
}

/** What kept the sandbox from starting, unless Docker has stopped answering since: then that's the reason (TFP-334). */
async function unlessDockerStopped(docker: string, dockerEnv: NodeJS.ProcessEnv, result: SandboxRunResult): Promise<SandboxRunResult> {
    const stopped = await dockerNotAnswering(docker, dockerEnv);
    return stopped ? unavailable(stopped) : result;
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

// TFP-319 (finding 23): Docker's client adds its config's `proxies` (a password included) to every `docker run`; each
// is given empty, which Docker leaves as given. The browser reaches the run's proxy through its Playwright config.
const DOCKER_CONFIG_PROXY_ENV = ["HTTP_PROXY", "HTTPS_PROXY", "FTP_PROXY", "ALL_PROXY", "NO_PROXY"].flatMap((name) => [name, name.toLowerCase()]);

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
    // TFP-319: a .only fails the load loudly (runSandboxPass reports every test Not run with why), never runs alone.
    forbidOnly: true,
    use: {
        // The same client as the host's runs and their login (browser-context.ts): a site can bind a session to it.
        ...${JSON.stringify(RUN_CONTEXT_OPTIONS)},
        headless: true,${signedIn ? "\n        storageState: '/sandbox/state/state.json'," : ""}${proxied ? `\n        proxy: { server: '${SANDBOX_PROXY}', bypass: '<-loopback>' },` : ""}
        // TFP-319 (finding 8): no downloads, as in the host's runs (playwright.config.ts, TFP-292).
        acceptDownloads: false,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
    },
    projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
};
`;
}

/**
 * The `docker run` arguments for one sandbox run. Exported for the tests, which check every limit is there.
 *
 * The container enforces its own time limit (coreutils `timeout -s KILL`), so it ends even if a test blocks Node's
 * event loop, or Mr Onion's process dies before it can remove it; --rm then removes it.
 */
export function sandboxRunArgs(name: string, image: string, specsDir: string, outputDir: string, storageState: string | undefined, env: Record<string, string>, timeoutMs: number = SANDBOX_DEFAULT_TIMEOUT_MS, network = "none", selection?: { grep?: string | null; grepInvert?: string | null }, cpuLimit: number = SANDBOX_CPUS_UNKNOWN): string[] {
    const environment: string[] = [];
    for (const [key, value] of Object.entries({ HOME: "/tmp", FORCE_COLOR: "0", ...env })) {
        if (!ENV_NAME.test(key)) throw new Error(`sandbox: not an environment variable name: ${key}`);
        if (REFUSED_ENV.test(key)) throw new Error(`sandbox: ${key} may not be set for a sandbox run: no credential, key or loader setting enters it`);
        environment.push("--env", `${key}=${value}`);
    }
    for (const name of DOCKER_CONFIG_PROXY_ENV) environment.push("--env", `${name}=`);
    return [
        // Its stdout only (the progress lines), so what Docker's client says on stderr is never a test's (TFP-334).
        "run", "--rm", "--init", "--attach", "stdout",
        "--name", name,
        "--label", SANDBOX_LABEL,
        "--network", network,
        "--read-only",
        // The two temporary folders, /tmp and /dev/shm (the browser's shared memory), are the only writable places
        // besides the output folder; nothing written to either can be run, and both go with the container.
        "--tmpfs", `/tmp:rw,noexec,nosuid,nodev,size=${SANDBOX_LIMITS.tmp}`,
        "--shm-size", SANDBOX_LIMITS.shm,
        "--cpus", String(cpuLimit),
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

/**
 * Docker is answering, can enforce the limits (finding 24), and the image is here or just built: the CPU limit from its
 * own count (TFP-317). Otherwise, why not. `docker version` is asked on every check, so Docker stopping is caught; its
 * count once per process while the limits hold (dockerCpuCount). Limits it can't read are refused (finding 24).
 */
export async function sandboxReadiness(docker = "docker", dockerEnv: NodeJS.ProcessEnv = process.env, root: string = process.cwd()): Promise<{ problem: string; reason?: typeof SANDBOX_LIMITS_REFUSED | NotStartedReason } | { cpus: number }> {
    const stopped = await dockerNotAnswering(docker, dockerEnv);
    if (stopped) return { problem: stopped };
    const info = await dockerCpuCount(async () => {
        const read = await exec(docker, ["info", "--format", DOCKER_INFO_FORMAT], dockerEnv, 20_000);
        return read.code === 0 ? read.stdout : null;
    });
    const ready = readinessFromInfo(info, SANDBOX_LIMITS.cpus);
    if ("problem" in ready) return ready;
    const image = sandboxImageTag(root);
    const inspect = await exec(docker, ["image", "inspect", "--format", "{{.Id}}", image], dockerEnv, 20_000);
    if (inspect.code === 0) return ready;
    const build = await exec(docker, sandboxBuildArgs(root), dockerEnv, 20 * 60_000);
    if (build.code === 0) return ready;
    const problem = `the sandbox image couldn't be built (${dockerSaid(build.stderr) || `exit ${build.code}`})`;
    return { problem, reason: `${SANDBOX_UNAVAILABLE_PREFIX}${problem}` };
}

/** Docker is answering, and the image is here or has just been built: null. Otherwise, why not. */
export async function sandboxReady(docker = "docker", dockerEnv: NodeJS.ProcessEnv = process.env, root: string = process.cwd()): Promise<string | null> {
    const ready = await sandboxReadiness(docker, dockerEnv, root);
    return "problem" in ready ? ready.problem : null;
}

export async function runInSandbox(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const docker = options.docker ?? "docker";
    const dockerEnv = options.dockerEnv ?? process.env;
    const root = options.root ?? process.cwd();
    // TFP-316: read once, as the run starts, so the proxy's config, the relays, the stop and the read all agree.
    const logging = connectionLoggingOn();
    for (const spec of options.specs) {
        if (!SPEC_NAME.test(spec.name)) throw new Error(`sandbox: not a spec file name: ${spec.name}`);
    }
    if ((await readdir(options.outputDir)).length > 0) throw new Error(`sandbox: the output folder isn't empty: ${options.outputDir}`);
    // Gate A's condition 3, here so no caller can pass anything else.
    for (const name of Object.keys(options.env ?? {})) {
        if (!(SANDBOX_ENV_ALLOWED as readonly string[]).includes(name)) throw new Error(`sandbox: ${name} isn't one of the settings a sandbox run is given (${SANDBOX_ENV_ALLOWED.join(", ")})`);
    }

    const readiness = await sandboxReadiness(docker, dockerEnv, root);
    if ("problem" in readiness) return readiness.reason ? { status: "unavailable", reason: readiness.reason, detail: readiness.problem } : unavailable(readiness.problem);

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
                    relays = await startRelays(network.local, route, logging);
                    local = relays.routes;
                }
            }
            proxyDir = await mkdtemp(join(tmpdir(), "mr-onion-sandbox-proxy-"));
            await mkdir(join(proxyDir, "config"));
            await mkdir(join(proxyDir, "out"));
            const config = sandboxProxyConfig(network, local, unrouted, logging);
            await writeFile(join(proxyDir, "config", "config.json"), JSON.stringify(config, null, 2), "utf8");

            // A run whose Mr Onion process died leaves its network (its containers end by their own limits, --rm takes
            // them). Swept here, best effort: only the sandbox's own, only unused, and only older than any run's start.
            await exec(docker, sandboxPruneArgs(), dockerEnv, 30_000);
            // Marked before each is made, so a timeout after Docker made it still has it removed (quiet if it's absent).
            netCreated = true;
            const created = await exec(docker, sandboxNetworkArgs(netName), dockerEnv, 30_000);
            if (created.code !== 0) return await unlessDockerStopped(docker, dockerEnv, notStarted(`the sandbox's network couldn't be made (${dockerSaid(created.stderr) || `exit ${created.code}`})`));
            const gateway = await exec(docker, ["network", "inspect", netName, "--format", "{{range .IPAM.Config}}{{.Gateway}}{{end}}"], dockerEnv, 30_000);
            if (gateway.code !== 0 || /\d+\.\d+\.\d+\.\d+|:/.test(gateway.stdout.replace(/invalid IP/g, ""))) {
                return await unlessDockerStopped(docker, dockerEnv, notStarted(`the sandbox's network has a gateway on the host (${gateway.stdout.trim() || dockerSaid(gateway.stderr) || `exit ${gateway.code}`}): this Docker engine doesn't isolate it (gateway_mode_ipv4=isolated)`));
            }
            proxyArgs = sandboxProxyArgs(proxyName, image, join(proxyDir, "config"), join(proxyDir, "out"), timeoutMs);
            proxyStarted = true;
            const started = await exec(docker, proxyArgs, dockerEnv, 60_000);
            if (started.code !== 0) return await unlessDockerStopped(docker, dockerEnv, containerWouldNotRun(started.code, started.stderr, "the sandbox's proxy wouldn't start"));
            const joined = await exec(docker, ["network", "connect", "--alias", "proxy", netName, proxyName], dockerEnv, 30_000);
            if (joined.code !== 0) return await unlessDockerStopped(docker, dockerEnv, notStarted(`the sandbox's proxy couldn't join its network (${dockerSaid(joined.stderr) || `exit ${joined.code}`})`));
            const ready = await waitForProxy(docker, dockerEnv, proxyName);
            if (ready) return await unlessDockerStopped(docker, dockerEnv, notStarted(`the sandbox's proxy wouldn't start (${ready})`));
        }

        const args = sandboxRunArgs(name, image, specsDir, options.outputDir, options.storageState, options.env ?? {}, timeoutMs, network ? netName : "none", options.selection, readiness.cpus);
        // The host's limit is a little past the container's own, which should end it first.
        let stopping: Promise<boolean> | undefined;
        let running = true;
        // TFP-230: a run the tester stops stops its sandbox too: the container is removed, as at the time limit. Until
        // `docker run` ends, a container not there yet may still be made, so the removal keeps at it (D77 finding 26).
        const stop = () => {
            stopping ??= removeContainer(docker, dockerEnv, name, () => running);
        };
        // A stop during the set-up (the readiness check, the prune, the network, the proxy) ends the run here, so
        // `docker run` never starts (TFP-230's review).
        if (options.signal?.aborted) return notStarted("stopped: the run was stopped before the sandbox's tests began");
        options.signal?.addEventListener("abort", stop, { once: true });
        // TFP-322 (D79): the output folder, walked from the host while the container runs; past the cap the container is
        // removed, as at a stop, and nothing it wrote is read.
        const cap = options.outputCap ?? SANDBOX_OUTPUT_CAP;
        let over = null as OutputCap | null;
        const watch = watchOutput(options.outputDir, cap, (size) => {
            over = size;
            stop();
        });
        const run = await exec(docker, args, dockerEnv, timeoutMs + 15_000, stop, options.onStdout).finally(() => {
            running = false;
            watch.stop();
            options.signal?.removeEventListener("abort", stop);
        });
        // Nothing in the output folder is read unless the container is confirmed gone: the client can end with it
        // still running (the engine's connection lost, the client signalled).
        const gone = await (stopping ?? removeContainer(docker, dockerEnv, name));
        if (over) {
            const written = `${Math.round(over.bytes / 1024 ** 2)} MiB in ${over.entries} entries when it was stopped`;
            return { status: "unavailable", reason: `${SANDBOX_OUTPUT_CAPPED} (${describeCap(cap)})`, detail: `${written}${gone ? "" : "; the container couldn't be confirmed gone"}` };
        }
        const read = gone ? await readSandboxOutput(options.outputDir, "report.json") : { ok: false as const, reason: "report.json isn't read: the container couldn't be confirmed gone" };
        const report = read.ok ? read.content.toString("utf8") : null;

        // The proxy's log is read the same way: only once the proxy is gone.
        let refused: SandboxRefusal[] = [];
        let refusalsUnreadable = 0;
        let refusalsCapped = false;
        let connections: ProxyConnections | null = null;
        if (network && proxyDir) {
            // TFP-316: stopped with a signal and a short wait first, so it writes the requests still open (a stalled
            // one is) as open-at-stop; only then removed. Its --rm takes it once stopped; removal confirms it's gone.
            if (logging) await exec(docker, sandboxProxyStopArgs(proxyName), dockerEnv, 30_000);
            const proxyGone = await removeContainer(docker, dockerEnv, proxyName);
            proxyStarted = !proxyGone;
            if (!proxyGone) networkProblem = [networkProblem, "the proxy's log isn't read: the proxy couldn't be confirmed gone"].filter(Boolean).join("; ");
            else {
                const log = await readRefusals(join(proxyDir, "out"));
                refused = log.refused;
                refusalsUnreadable = log.unreadable;
                refusalsCapped = log.logFull;
                if (log.problem) networkProblem = [networkProblem, `the proxy's log isn't read: ${log.problem}`].filter(Boolean).join("; ");
                // Held to the pairs the proxy was given, so a forged target can't be stored (the review).
                const allowed = new Set([...network.remote, ...(relays?.routes ?? [])].map(shownTarget));
                if (logging) connections = await readProxyConnections(join(proxyDir, "out"), allowed);
            }
        }
        // TFP-316: the relays close before the result is built, so connections still open are logged as open-at-stop.
        await relays?.close();
        const relayConnections = relays?.log() ?? null;

        // 124: the container's own limit ended it (uutils' timeout, which Ubuntu 26.04 ships; GNU's gives 137 for KILL).
        const timedOut = run.timedOut || run.code === 124 || run.code === 137;
        // 125 and up, with no report and no time limit reached: Docker couldn't start the container (a bad mount, no
        // memory for the limits), or what it starts wasn't there (126, 127), or the engine went away mid-run. None of
        // that is a test result.
        if (run.error || (report === null && !timedOut && (run.code === null || run.code >= 125))) {
            return await unlessDockerStopped(docker, dockerEnv, run.error ? notStarted(`the container wouldn't run (${run.error})`) : containerWouldNotRun(run.code, run.stderr));
        }
        return { status: "ran", exitCode: run.code, timedOut, report, reportProblem: read.ok ? null : read.reason, args, refused, refusalsUnreadable, refusalsCapped, networkProblem, proxyArgs, connections, relayConnections };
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
