import { spawnSync } from "node:child_process";

/**
 * Phase 45 (TFP-228): unit tests that run the sandbox skip, with this reason, where Docker isn't answering, as
 * chromiumSkipReason does for the browser. Returns false when it answers, so it can be passed to node:test's `skip`.
 * The tests that prove what happens without Docker don't use it: they run everywhere.
 * TFP-319 finding 25: with MRONION_REQUIRE_DOCKER=1 (nightly's unit step) it throws instead, so a test file that calls it
 * at module top level fails to load and the run fails, rather than the Docker tests skipping and the night going green.
 */
export function dockerSkipReason(): string | false {
    const result = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], { encoding: "utf8", timeout: 20_000, windowsHide: true });
    if (result.status === 0) return false;
    const why = result.error?.message ?? (result.stderr.trim().split("\n")[0] || `exit ${result.status}`);
    const reason = `needs Docker for the sandbox, and it isn't answering (${why}); start Docker Desktop, or the Docker service`;
    if (process.env.MRONION_REQUIRE_DOCKER === "1") {
        throw new Error(`${reason}; MRONION_REQUIRE_DOCKER=1: this run requires Docker, so a Docker test fails here instead of skipping`);
    }
    return reason;
}

/** Where this machine's engine listens, as net.connect takes it (a named pipe, a Unix socket or host and port). */
export function engineAddress(): { path: string } | { host: string; port: number } {
    const host = spawnSync("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], { encoding: "utf8" }).stdout.trim();
    if (host.startsWith("npipe://")) return { path: host.slice("npipe://".length).replace(/\//g, "\\") };
    if (host.startsWith("unix://")) return { path: host.slice("unix://".length) };
    const url = new URL(host.replace(/^tcp:/, "http:"));
    return { host: url.hostname, port: Number(url.port) };
}
