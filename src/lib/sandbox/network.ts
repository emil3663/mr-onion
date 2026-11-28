/**
 * Phase 45 (TFP-229, Decision 3; review item 7): what a sandbox run may reach, and reading back what it was refused.
 *
 * The allowed set is exact host:port pairs, never whole hosts (planning session, 2026-11-28):
 * - the run's target, with its port;
 * - the pages the site's saved crawls visited, and the requests they recorded, whose host is the site's own by Phase
 *   43's same-site rule (the Public Suffix List; `sameSite`), each with the port it used. A third party is never
 *   allowed, a page a redirect took the crawl to included (stricter than Phase 43's ownHostsOfSite, which counts
 *   every page's host: review item 7 is about a signed-in session reaching a third party);
 * - a local endpoint (localhost, a .localhost name, 127.0.0.0/8, ::1) only when the target itself is local, so a
 *   remote site's run can't name a service on this machine;
 * - never Mr Onion's own server, nor the local model's server, whatever the run names: they're refused by name
 *   (mrOnionOwnPorts), and the proxy refuses them again;
 * - never Docker's own names (host.docker.internal and the like).
 *
 * The proxy (sandbox/proxy.mjs) writes one JSON line per refusal into its own output folder. Every host in it is the
 * test's text, so it's read through readSandboxOutput's rules (a regular file, no link, capped) and each line is
 * checked field by field: a host that isn't a host name or an IP address isn't shown, only counted.
 */
import { isIP } from "node:net";
import { sameSite } from "@/lib/ownership/site-hosts";
import { DEFAULT_OLLAMA_BASE_URL } from "@/lib/generate/ollama";
import { setting } from "@/lib/settings";
import { readSandboxOutput } from "./output";

export interface SandboxEndpoint {
    /** Lower case, without brackets or a trailing dot. */
    host: string;
    port: number;
}

/** A port on this machine the sandbox never reaches, and what it is. */
export interface OwnPort {
    port: number;
    what: string;
}

export interface SandboxAllowList {
    /** Remote pairs: the proxy connects to them only at a public address it looked up itself. */
    remote: SandboxEndpoint[];
    /** Local pairs, reached through Mr Onion's relay on the host. */
    local: SandboxEndpoint[];
    /** What the run named but isn't allowed, with why: for the run record. */
    left: Array<SandboxEndpoint & { why: string }>;
    /** The ports the proxy refuses by name. */
    own: OwnPort[];
}

export const REFUSAL_REASONS = {
    "not-allowed": "not in this run's allowed set",
    "own-server": "a service of Mr Onion's on this machine, never reachable from the sandbox",
    "private-address": "its name resolves to an address that isn't public",
    "no-address": "its name has no address",
    "no-local-route": "a local target this Docker engine can't reach",
} as const;
export type RefusalReason = keyof typeof REFUSAL_REASONS;

export interface SandboxRefusal extends SandboxEndpoint {
    why: RefusalReason;
    detail?: string;
}

const LOOPBACK_V4 = /^127(\.\d{1,3}){3}$/;

export function normalHost(host: string): string {
    return host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

/** localhost, a .localhost name, 127.0.0.0/8 or ::1: the names the relay serves. */
export function isLoopbackHost(host: string): boolean {
    const h = normalHost(host);
    return h === "localhost" || h.endsWith(".localhost") || LOOPBACK_V4.test(h) || h === "::1";
}

const DOCKER_NAME = /(^|\.)docker\.internal$|^proxy$/;

/** The endpoint an http(s) address names, its default port filled in; null for anything else. */
export function endpointOf(url: string | URL): SandboxEndpoint | null {
    let parsed: URL;
    try {
        parsed = typeof url === "string" ? new URL(url) : url;
    } catch {
        return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
    return { host: normalHost(parsed.hostname), port };
}

const key = (endpoint: SandboxEndpoint) => `${endpoint.host}|${endpoint.port}`;

/** "host:port", with brackets around an IPv6 address. */
export function showEndpoint(endpoint: SandboxEndpoint): string {
    return `${endpoint.host.includes(":") ? `[${endpoint.host}]` : endpoint.host}:${endpoint.port}`;
}

/** Mr Onion's own server (the port `next start` or `next dev` listens on) and the local model's, when it's local. */
export function mrOnionOwnPorts(env: Record<string, string | undefined> = process.env): OwnPort[] {
    const own: OwnPort[] = [];
    const serverPort = Number(env.PORT);
    if (Number.isInteger(serverPort) && serverPort > 0) own.push({ port: serverPort, what: "Mr Onion's own server" });
    const ollama = endpointOf(setting("OLLAMA_BASE_URL")?.trim() || DEFAULT_OLLAMA_BASE_URL);
    if (ollama && isLoopbackHost(ollama.host) && !own.some((entry) => entry.port === ollama.port)) own.push({ port: ollama.port, what: "the local model's server (Ollama)" });
    return own;
}

/**
 * The run's allowed set, from its target and what the site's saved crawls recorded (`urlsTheCrawlRecorded`). Pure:
 * the caller reads the crawls and the own ports.
 */
export function sandboxAllowList(input: { target: string; pageUrls?: Array<string | URL>; requestUrls?: Array<string | URL>; own?: OwnPort[] }): SandboxAllowList {
    const target = endpointOf(input.target);
    if (!target) throw new Error(`sandbox: the target isn't an http(s) address: ${input.target}`);
    const own = input.own ?? [];
    const localTarget = isLoopbackHost(target.host);
    const remote = new Map<string, SandboxEndpoint>();
    const local = new Map<string, SandboxEndpoint>();
    const left = new Map<string, SandboxEndpoint & { why: string }>();

    const consider = (endpoint: SandboxEndpoint | null, sameSiteRequired: boolean) => {
        if (!endpoint) return;
        const id = key(endpoint);
        if (remote.has(id) || local.has(id) || left.has(id)) return;
        if (isLoopbackHost(endpoint.host)) {
            const ownPort = own.find((entry) => entry.port === endpoint.port);
            if (ownPort) left.set(id, { ...endpoint, why: `${ownPort.what}: never reachable from the sandbox` });
            else if (!localTarget) left.set(id, { ...endpoint, why: "a local address, and this run's target isn't local" });
            else if (sameSiteRequired && !sameSite(endpoint.host, target.host)) left.set(id, { ...endpoint, why: "not the site's own host" });
            else local.set(id, endpoint);
            return;
        }
        if (DOCKER_NAME.test(endpoint.host)) left.set(id, { ...endpoint, why: "one of Docker's own names" });
        else if (sameSiteRequired && !sameSite(endpoint.host, target.host)) left.set(id, { ...endpoint, why: "a third party: not the site's own host" });
        else remote.set(id, endpoint);
    };

    consider(target, false);
    // A page the crawl visited is the site's only if it's same-site too: a redirect may have taken it elsewhere.
    for (const url of input.pageUrls ?? []) consider(endpointOf(url), true);
    for (const url of input.requestUrls ?? []) consider(endpointOf(url), true);
    return { remote: [...remote.values()], local: [...local.values()], left: [...left.values()], own };
}

const HOST_NAME = /^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]{0,62})(\.[a-z0-9_]([a-z0-9_-]{0,62}))*$/;
const DETAIL = /^[A-Za-z0-9 .:()_,'/-]{0,160}$/;

/** One line of the proxy's log, checked field by field, or null if any field isn't what the proxy writes. */
export function parseRefusalLine(line: string): SandboxRefusal | null {
    let value: unknown;
    try {
        value = JSON.parse(line);
    } catch {
        return null;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const { host, port, why, detail, ...rest } = value as Record<string, unknown>;
    if (Object.keys(rest).length > 0) return null;
    if (typeof host !== "string" || !(HOST_NAME.test(host) || isIP(host) !== 0)) return null;
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    if (typeof why !== "string" || !Object.hasOwn(REFUSAL_REASONS, why)) return null;
    if (detail !== undefined && (typeof detail !== "string" || !DETAIL.test(detail))) return null;
    return { host, port, why: why as RefusalReason, ...(detail !== undefined ? { detail } : {}) };
}

/** The proxy's log file, in its output folder. */
export const REFUSAL_LOG = "refused.jsonl";
const REFUSAL_LOG_MAX_BYTES = 256 * 1024;

/**
 * What the proxy refused, read as data: the refusals it could read, how many lines it couldn't, whether it stopped
 * writing at its cap (so later refusals aren't named), and why none could be read, if so.
 */
export async function readRefusals(proxyOutputDir: string): Promise<{ refused: SandboxRefusal[]; unreadable: number; logFull: boolean; problem: string | null }> {
    const read = await readSandboxOutput(proxyOutputDir, REFUSAL_LOG, REFUSAL_LOG_MAX_BYTES);
    if (!read.ok) {
        // Nothing refused is the usual case: the proxy writes the file only for a refusal.
        return { refused: [], unreadable: 0, logFull: false, problem: /wasn't written$/.test(read.reason) ? null : read.reason };
    }
    const refused: SandboxRefusal[] = [];
    let unreadable = 0;
    let logFull = false;
    for (const line of read.content.toString("utf8").split("\n")) {
        if (!line.trim()) continue;
        if (/^\{"logFull":\d{1,4}\}$/.test(line)) {
            logFull = true;
            continue;
        }
        const refusal = parseRefusalLine(line);
        if (refusal) refused.push(refusal);
        else unreadable++;
    }
    return { refused, unreadable, logFull, problem: null };
}

/** "blocked.example:443: not in this run's allowed set", for the results. The host was checked by parseRefusalLine. */
export function describeRefusal(refusal: SandboxRefusal): string {
    return `${showEndpoint(refusal)}: ${REFUSAL_REASONS[refusal.why]}${refusal.detail ? ` (${refusal.detail})` : ""}`;
}
