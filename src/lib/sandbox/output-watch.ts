import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

/**
 * TFP-322 (D79): the sandbox's output folder is a writable bind mount in the host's temp folder, so nothing in the
 * engine limits it, and a test could write until the host's disk is full within its time limit. This watchdog walks it
 * from the host while the container runs (so it works on every engine; no size-limited volume), and the run stops the
 * container once it passes the cap. It bounds steady growth: a single fast write, or a file preallocated at a large size
 * (fallocate), can get far past the cap between two walks, before the stop. Only an engine-side limit would stop that,
 * and the sandbox must work on every engine (D79's ruling).
 *
 * The cap, decided before measuring: 2 GiB and 100,000 entries (files and folders). What comes out is read at most 1 GiB a pass, 64 MiB a
 * file (output.ts, TFP-319), so a run whose output would all be kept never comes near 2 GiB: the cap stops only runs
 * past what Mr Onion would keep twice over. The entry cap stops a flood of small files, which the byte cap can't see
 * and which makes each walk slow; a real run leaves a few files per failing test.
 */
export const SANDBOX_OUTPUT_CAP: OutputCap = { bytes: 2 * 1024 ** 3, entries: 100_000 };
/** How often the folder is walked. What a test writes between two walks, plus the stop's own time, is the overshoot. */
export const SANDBOX_OUTPUT_WATCH_MS = 1000;

export interface OutputCap {
    bytes: number;
    entries: number;
}

/** Past the cap: more bytes, or more entries, than it allows. */
export function overCap(size: OutputCap, cap: OutputCap): boolean {
    return size.bytes > cap.bytes || size.entries > cap.entries;
}

/** The cap as a person reads it: "2 GiB or 100,000 files and folders". */
export function describeCap(cap: OutputCap): string {
    const bytes = cap.bytes >= 1024 ** 3 && cap.bytes % 1024 ** 3 === 0 ? `${cap.bytes / 1024 ** 3} GiB` : `${Math.round(cap.bytes / 1024 ** 2)} MiB`;
    return `${bytes} or ${cap.entries.toLocaleString("en-GB")} files and folders`;
}

/**
 * Bytes and entries under `dir`, by each entry's own size (a link isn't followed, so it counts as itself). The walk
 * ends as soon as either passes the cap. A file or folder removed mid-walk is skipped.
 */
export async function measureOutput(dir: string, cap: OutputCap): Promise<OutputCap> {
    const size = { bytes: 0, entries: 0 };
    const pending = [dir];
    while (pending.length > 0 && !overCap(size, cap)) {
        const folder = pending.pop()!;
        const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
            size.entries++;
            const path = join(folder, entry.name);
            if (entry.isDirectory()) pending.push(path);
            else size.bytes += (await lstat(path).catch(() => null))?.size ?? 0;
            if (overCap(size, cap)) break;
        }
    }
    return size;
}

/**
 * Walks `dir` every `intervalMs` until stopped; the first time it's over the cap, calls `onOver` with what it
 * measured, once, and stops walking. One walk at a time.
 */
export function watchOutput(dir: string, cap: OutputCap, onOver: (size: OutputCap) => void, intervalMs = SANDBOX_OUTPUT_WATCH_MS): { stop(): void } {
    let stopped = false;
    let timer: NodeJS.Timeout | undefined;
    const tick = async () => {
        const size = await measureOutput(dir, cap);
        if (stopped) return;
        if (overCap(size, cap)) {
            stopped = true;
            onOver(size);
            return;
        }
        timer = setTimeout(tick, intervalMs);
    };
    timer = setTimeout(tick, intervalMs);
    return {
        stop() {
            stopped = true;
            clearTimeout(timer);
        },
    };
}
