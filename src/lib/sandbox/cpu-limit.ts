/**
 * TFP-317 (TFP-314's CPU fix and its design check): the sandbox container's CPU limit, from Docker's own count
 * (`docker info`'s NCPU), not the host's: `min(chosen, max(2, NCPU - 2), NCPU)`.
 * - Never above Docker's count, which Docker refuses.
 * - Never below today's 2 where Docker has 2.
 * - Leaves the app and the model two CPUs where it can.
 * - Today's 2 when Docker reports no count, never 0 (which Docker reads as no limit).
 * A resource cap, not an isolation control: a hostile body can use more CPU for up to its timeout.
 */
export const SANDBOX_CPUS_UNKNOWN = 2;

/**
 * TFP-317's review (planning session, 2026-12-08): Docker's count, read once per process with `read` (`docker info`,
 * slower than the per-check readiness probe) and kept; forgotten after Docker refuses a limit, so the next check reads
 * it again. A read that failed (null) or gave no count (Docker still starting) isn't kept. Two checks starting together
 * may both read: harmless. One process talks to one Docker engine.
 */
let cachedCount: string | null = null;
export async function dockerCpuCount(read: () => Promise<string | null>): Promise<string> {
    if (cachedCount !== null) return cachedCount;
    const count = (await read()) ?? "";
    // TFP-319 (finding 24's code review): kept only with every limit enforced, so an engine fixed between runs is seen.
    if (/^[1-9]\d*(\s+true)*$/.test(count.trim())) cachedCount = count;
    return count;
}
export function forgetDockerCpuCount(): void {
    cachedCount = null;
}

export const SANDBOX_CPU_REFUSED = "sandbox refused: Docker wouldn't accept the sandbox's CPU limit";
/** TFP-319 (finding 24, Ponytail): Docker answers, but would drop a limit: not "start Docker Desktop". */
export const SANDBOX_LIMITS_REFUSED = "sandbox refused: this Docker engine can't enforce the sandbox's limits";

/**
 * Docker's own refusal of a CPU limit, from a `docker run` it wouldn't start: its line, or null. Read from the whole of
 * Docker's stderr (its refusal is the first of three lines). Only exit 125 with Docker's own prefix counts: an attached
 * run's stderr carries the container's too, so a test body could print the same words (TFP-317's code review). After
 * a refusal, Docker's count is read again for the next check (its CPUs may have changed).
 */
export function cpuRefusal(code: number | null, stderr: string): string | null {
    if (code !== 125) return null;
    const line = stderr.split("\n").map((text) => text.trim()).find((text) => /^docker: Error response from daemon: .*(range of CPUs|NanoCPUs)/i.test(text));
    if (!line) return null;
    forgetDockerCpuCount();
    return line;
}

export function sandboxCpus(ncpu: string, chosen: number): number {
    const count = /^\d+$/.test(ncpu.trim()) ? Number(ncpu.trim()) : 0;
    if (!Number.isSafeInteger(count) || count < 1) return SANDBOX_CPUS_UNKNOWN;
    return Math.min(chosen, Math.max(2, count - 2), count);
}

/** What the readiness check reads with Docker's count (TFP-319 finding 24): whether it can enforce each limit it's given. */
export const DOCKER_INFO_FORMAT = "{{.NCPU}} {{.MemoryLimit}} {{.SwapLimit}} {{.PidsLimit}}";
const ENFORCED = ["memory", "swap", "process"];

/**
 * TFP-319 (finding 24): an engine without the cgroup controllers (rootless on cgroup v1, no swap accounting) prints
 * "Limitation discarded" and starts the container with no memory or process limit; only a CPU limit it can't take is
 * refused. So an engine that says it can't enforce one of them makes the sandbox unavailable, before anything starts.
 * An info that wasn't read, or without the three flags (a CLI or engine without the fields), is refused too: finding
 * 24's engine could be behind either (the code review).
 */
export function readinessFromInfo(info: string, chosen: number): { cpus: number } | { problem: string; reason: typeof SANDBOX_LIMITS_REFUSED } {
    const [ncpu = "", ...flags] = info.trim().split(/\s+/);
    // A count of 0 is no read: Docker's CLI prints zeros, "0 false false false", and exits 0 when the engine's info fails.
    if (flags.length !== ENFORCED.length || !/^[1-9]\d*$/.test(ncpu)) return { reason: SANDBOX_LIMITS_REFUSED, problem: "Mr Onion couldn't read whether this Docker engine can enforce the sandbox's memory, swap and process limits (`docker info` gave no MemoryLimit, SwapLimit and PidsLimit), so it isn't used" };
    const missing = ENFORCED.filter((_, index) => flags[index] !== "true");
    if (missing.length > 0) return { reason: SANDBOX_LIMITS_REFUSED, problem: `this Docker engine can't enforce the sandbox's ${missing.join(", ")} limit${missing.length > 1 ? "s" : ""} (its cgroup controllers are missing), so it would run without ${missing.length > 1 ? "them" : "it"}` };
    return { cpus: sandboxCpus(ncpu, chosen) };
}
