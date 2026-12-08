/**
 * Phase 45 (TFP-229, Decision 3): the local-target route. A sandboxed test asks for `localhost:4200`; the proxy, in
 * its container, can't reach the host's loopback itself on every engine. So Mr Onion opens one relay port per local
 * endpoint of the run, on an address the proxy's container can reach, and each relay port connects to exactly one
 * port on this machine's loopback. Nothing is parsed: bytes in, bytes out, so the request reaches the target
 * unchanged, Host header and all.
 *
 * Where the relay listens (localRoute):
 * - Docker Desktop (Windows, macOS): on 127.0.0.1. A container reaches the host's loopback as host.docker.internal
 *   (probed 2026-11-23: a server bound to 127.0.0.1 only answered a container on the default bridge). While a run
 *   lasts, any container on the machine and any local process could reach the relay, and through it only that run's
 *   local target ports, which they reach anyway as host.docker.internal:<port> or localhost:<port>.
 * - A Linux engine on this machine: on the default bridge's gateway address (docker0), which is a host interface.
 *   host.docker.internal is that address there (`--add-host host.docker.internal:host-gateway`), and a service bound
 *   to 127.0.0.1 can't be reached through it, hence the relay. While a run lasts, other containers on the default
 *   bridge could reach the relay too, and through it only that run's own local target ports.
 * - Any other engine (a remote DOCKER_HOST): no route, so local endpoints aren't reachable and the run says why.
 *
 * Only the run's local endpoints get a relay port: Mr Onion's own server and every other local service have none.
 */
import { spawn } from "node:child_process";
import { createServer, connect, type Server, type Socket } from "node:net";
import { relayConnectionLog, type RelayConnectionLine, type RelayConnections } from "./connections";
import { isLoopbackHost, type SandboxEndpoint } from "./network";

export interface LocalRoute {
    /** Where the relay listens on this machine. */
    bind: string;
    /** The name the proxy's container dials to reach `bind`. */
    dial: string;
    /** Which engine this is, for the run record. */
    engine: "docker-desktop" | "linux";
}

export interface RelayRoute extends SandboxEndpoint {
    via: { host: string; port: number };
}

function output(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number | null; stdout: string }> {
    return new Promise((resolve) => {
        let stdout = "";
        const child = spawn(command, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
        const timer = setTimeout(() => child.kill(), 20_000);
        child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
        child.on("error", () => { clearTimeout(timer); resolve({ code: null, stdout }); });
        child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout }); });
    });
}

/** How local targets are reached with this Docker engine, or why they can't be. */
export async function localRoute(docker: string, dockerEnv: NodeJS.ProcessEnv): Promise<LocalRoute | { problem: string }> {
    const info = await output(docker, ["info", "--format", "{{.OperatingSystem}}"], dockerEnv);
    if (info.code !== 0) return { problem: "Docker didn't say which engine it is" };
    if (/docker desktop/i.test(info.stdout)) return { bind: "127.0.0.1", dial: "host.docker.internal", engine: "docker-desktop" };
    const inspect = await output(docker, ["network", "inspect", "bridge", "--format", "{{range .IPAM.Config}}{{.Gateway}} {{end}}"], dockerEnv);
    const gateways = inspect.stdout.trim().split(/\s+/).filter(Boolean);
    // Whether an address is this machine's is asked by binding to it, not by listing the interfaces: Node lists only
    // interfaces that are up, and docker0 is down while no container is on the default bridge, which is the case here,
    // before the proxy starts (the nightly on a native Linux engine, 2026-11-28).
    let gateway: string | undefined;
    for (const address of gateways) if (await isOwnAddress(address)) { gateway = address; break; }
    if (!gateway) return { problem: `the Docker engine isn't on this machine (its bridge gateway ${gateways.join(", ") || "is unknown"} isn't one of this machine's addresses), so local targets can't be reached` };
    return { bind: gateway, dial: "host.docker.internal", engine: "linux" };
}

/** Whether this machine holds `address`: a socket can be bound to it (EADDRNOTAVAIL otherwise). */
export function isOwnAddress(address: string): Promise<boolean> {
    return new Promise((resolve) => {
        const probe = createServer();
        probe.once("error", () => resolve(false));
        probe.listen(0, address, () => probe.close(() => resolve(true)));
    });
}

/** The loopback address to connect to for a local endpoint's host. */
function loopbackTarget(host: string): string {
    return host === "::1" || /^127\./.test(host) ? host : "localhost";
}

/**
 * One relay port per local endpoint, listening on `bind`; each connects only to its endpoint's port on loopback.
 * TFP-316: each relayed connection is logged (connections.ts), and `close` writes any still open as open-at-stop
 * before it ends them; `log()` reads the log back.
 */
export async function startRelays(local: SandboxEndpoint[], route: LocalRoute, logging = true): Promise<{ routes: RelayRoute[]; close: () => Promise<void>; log: () => RelayConnections | null }> {
    const servers: Server[] = [];
    const sockets = new Set<Socket>();
    const routes: RelayRoute[] = [];
    const connections = relayConnectionLog();
    const live = new Map<RelayConnectionLine, { inbound: Socket; outbound: Socket }>();
    let closed = false;
    const close = async () => {
        if (!closed) {
            closed = true;
            connections.stop((line) => {
                const pair = live.get(line);
                return { up: pair?.outbound.bytesWritten ?? 0, down: pair?.outbound.bytesRead ?? 0 };
            });
        }
        for (const socket of sockets) socket.destroy();
        await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
    };
    try {
        for (const endpoint of local) {
            if (!isLoopbackHost(endpoint.host)) throw new Error(`sandbox relay: ${endpoint.host} isn't a local host`);
            const shown = `${endpoint.host.includes(":") ? `[${endpoint.host}]` : endpoint.host}:${endpoint.port}`;
            const server = createServer((inbound) => {
                sockets.add(inbound);
                const outbound = connect({ host: loopbackTarget(endpoint.host), port: endpoint.port, autoSelectFamily: true });
                sockets.add(outbound);
                // Off only for TFP-316's cost measurement (sandbox.ts's setConnectionLoggingForMeasurement): the relay as
                // it was before the log, no listener added.
                if (!logging) {
                    const done = () => { inbound.destroy(); outbound.destroy(); sockets.delete(inbound); sockets.delete(outbound); };
                    inbound.on("error", done).on("close", done);
                    outbound.on("error", done).on("close", done);
                    inbound.pipe(outbound);
                    outbound.pipe(inbound);
                    return;
                }
                const log = connections.start(shown);
                live.set(log.line, { inbound, outbound });
                // Every attempt, with its family: a hung IPv6 attempt before IPv4 connects must show (TFP-316's Lows).
                const attempt = (family: number) => log.line.attempts.findLast((entry) => entry.family === family && entry.result === "pending");
                outbound.on("connectionAttempt", (_ip: string, _port: number, family: number) => {
                    log.line.attempts.push({ family: family === 6 ? 6 : 4, at: connections.now(), result: "pending" });
                });
                outbound.on("connectionAttemptFailed", (_ip: string, _port: number, family: number, error: NodeJS.ErrnoException) => {
                    const entry = attempt(family);
                    if (entry) {
                        entry.result = "failed";
                        entry.code = loggedCode(error);
                    }
                });
                outbound.on("connectionAttemptTimeout", (_ip: string, _port: number, family: number) => {
                    const entry = attempt(family);
                    if (entry) entry.result = "timed-out";
                });
                outbound.once("connect", () => {
                    log.line.connectedOnward = connections.now();
                    const won = attempt(outbound.remoteFamily === "IPv6" ? 6 : 4);
                    if (won) won.result = "connected";
                });
                outbound.once("data", () => { log.line.firstByte = connections.now(); });
                let failed: string | null = null;
                const done = () => {
                    inbound.destroy();
                    outbound.destroy();
                    sockets.delete(inbound);
                    sockets.delete(outbound);
                    live.delete(log.line);
                    const bytes = { up: outbound.bytesWritten ?? 0, down: outbound.bytesRead ?? 0 };
                    // A connection closed before its first byte came back is a stall, not an ordinary ending (the review).
                    const how = failed ? "error" : log.line.firstByte !== null ? "finished" : log.line.connectedOnward !== null ? "no-first-byte" : "no-onward";
                    log.end(how, failed ? { ...bytes, code: failed } : bytes);
                };
                const fail = (error: NodeJS.ErrnoException) => {
                    failed ??= loggedCode(error);
                    done();
                };
                inbound.on("error", fail).on("close", done);
                outbound.on("error", fail).on("close", done);
                inbound.pipe(outbound);
                outbound.pipe(inbound);
            });
            servers.push(server);
            await new Promise<void>((resolve, reject) => {
                server.once("error", reject);
                server.listen(0, route.bind, () => resolve());
            });
            const address = server.address();
            if (!address || typeof address === "string") throw new Error("sandbox relay: no port");
            routes.push({ ...endpoint, via: { host: route.dial, port: address.port } });
        }
    } catch (error) {
        await close();
        throw error;
    }
    return { routes, close, log: () => (logging ? connections.read() : null) };
}

/** An error's code, if it looks like one of Node's (ECONNREFUSED); OTHER otherwise: never the error's message. */
function loggedCode(error: NodeJS.ErrnoException | undefined): string {
    const code = error?.code;
    return typeof code === "string" && /^[A-Z][A-Z0-9_]{1,31}$/.test(code) ? code : "OTHER";
}
