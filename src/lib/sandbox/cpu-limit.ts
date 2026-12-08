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
    if (/^[1-9]\d*$/.test(count.trim())) cachedCount = count;
    return count;
}
export function forgetDockerCpuCount(): void {
    cachedCount = null;
}

export const SANDBOX_CPU_REFUSED = "sandbox refused: Docker wouldn't accept the sandbox's CPU limit";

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
