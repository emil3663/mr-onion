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

/** One relay port per local endpoint, listening on `bind`; each connects only to its endpoint's port on loopback. */
export async function startRelays(local: SandboxEndpoint[], route: LocalRoute): Promise<{ routes: RelayRoute[]; close: () => Promise<void> }> {
    const servers: Server[] = [];
    const sockets = new Set<Socket>();
    const routes: RelayRoute[] = [];
    const close = async () => {
        for (const socket of sockets) socket.destroy();
        await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
    };
    try {
        for (const endpoint of local) {
            if (!isLoopbackHost(endpoint.host)) throw new Error(`sandbox relay: ${endpoint.host} isn't a local host`);
            const server = createServer((inbound) => {
                sockets.add(inbound);
                const outbound = connect({ host: loopbackTarget(endpoint.host), port: endpoint.port, autoSelectFamily: true });
                sockets.add(outbound);
                const done = () => { inbound.destroy(); outbound.destroy(); sockets.delete(inbound); sockets.delete(outbound); };
                inbound.on("error", done).on("close", done);
                outbound.on("error", done).on("close", done);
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
    return { routes, close };
}
