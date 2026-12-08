/**
 * Phase 45: the proxy container's settings (TFP-229), its config and stop (TFP-316), and the pieces it shares with the
 * test container's arguments (sandbox.ts, which re-exports what it always has). Moved out of sandbox.ts unchanged.
 */
import { CONNECTION_LOG } from "./connections";
import { REFUSAL_LOG, type SandboxAllowList } from "./network";

/** Every container this starts carries it, so one can be found (`docker ps --filter label=mr-onion.sandbox=1`). */
export const SANDBOX_LABEL = "mr-onion.sandbox=1";

/** The container's user: the image's pwuser, or on Linux the host's own user, so the output folder is writable. */
export function containerUser(): string {
    const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
    const gid = typeof process.getgid === "function" ? process.getgid() : undefined;
    return uid !== undefined && gid !== undefined && uid !== 0 ? `${uid}:${gid}` : "pwuser";
}

export function bindMount(source: string, target: string, readonly: boolean): string[] {
    // --mount splits on commas, and a quote would change how it's read: refused rather than escaped.
    if (/[,"]/.test(source)) throw new Error(`sandbox: a mounted path can't contain a comma or a quote: ${source}`);
    return ["--mount", `type=bind,source=${source},target=${target}${readonly ? ",readonly" : ""}`];
}

/** A run's time limit when the caller gives none. */
export const SANDBOX_DEFAULT_TIMEOUT_MS = 10 * 60_000;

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

/** Where the proxy's two logs go, in its output folder (mounted at /proxy/out). */
export const SANDBOX_PROXY_OUT = "/proxy/out";

/**
 * The proxy's config.json. TFP-316: the connection log is a file of its own, apart from the refusal log, so a burst of
 * connections can never push a later refusal out of the refusal log's cap.
 */
export function sandboxProxyConfig(network: SandboxAllowList, local: Array<{ host: string; port: number; via: { host: string; port: number } }>, unrouted: SandboxAllowList["local"], logging = connectionLogging) {
    return { listen: 3128, allow: network.remote, local, unrouted, own: network.own, connectionLimits: network.limits ?? [], log: `${SANDBOX_PROXY_OUT}/${REFUSAL_LOG}`, ...(logging ? { connectionLog: `${SANDBOX_PROXY_OUT}/${CONNECTION_LOG}` } : {}) };
}

let connectionLogging = true;

/**
 * Benchmarks only, as setMachineLimitForTests is: TFP-316's cost measurement runs pairs with the connection logs on and
 * off (owner ruling, 2026-12-08). Off, the proxy gets no log file, the relays log nothing and the proxy is removed
 * without the stop and its wait, as before TFP-316. Nothing in src/ calls it: the logs are permanent.
 */
export function setConnectionLoggingForMeasurement(on: boolean) {
    connectionLogging = on;
}

/** TFP-316: how long the proxy is given, once signalled, to write its open requests before Docker kills it. */
export const SANDBOX_PROXY_STOP_SECONDS = 2;

/** The proxy's stop: SIGTERM (through --init and its timeout entrypoint, checked 2026-12-08), then KILL after the wait. */
export function sandboxProxyStopArgs(name: string): string[] {
    return ["stop", "--time", String(SANDBOX_PROXY_STOP_SECONDS), name];
}

/** Whether the connection logs are on (always, outside TFP-316's cost measurement). */
export function connectionLoggingOn(): boolean {
    return connectionLogging;
}
