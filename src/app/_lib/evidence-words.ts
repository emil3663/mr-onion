/**
 * Phase 49 (TFP-327): how the evidence clean-up's screens say the API's counts. Words only: what goes and what stays
 * is decided by the API (the record's invariant: one function decides), never here.
 */

const UNITS = ["KB", "MB", "GB", "TB"];

/** Sizes as the record writes them, in powers of 1,000: "0 B", "999 B", "1.0 KB", "321.9 MB", "1.3 GB". */
export function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 1000) return `${Math.max(0, Math.round(Number.isFinite(bytes) ? bytes : 0))} B`;
    let value = bytes / 1000;
    let unit = 0;
    // Rounded first, so 999,960 bytes is "1.0 MB", never "1000.0 KB".
    while (Number(value.toFixed(1)) >= 1000 && unit < UNITS.length - 1) {
        value /= 1000;
        unit += 1;
    }
    return `${value.toFixed(1)} ${UNITS[unit]}`;
}

/** "1 run", "3 runs": the count with its word. */
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2 runs, 2.0 KB": a card row, and what a clean-up removed. */
export const runsAndSize = (runs: number, bytes: number) => `${count(runs, "run", "runs")}, ${formatBytes(bytes)}`;

/** The day of an ISO time, as the site lookup shows dates: "2026-12-22". */
export const dayOf = (iso: string) => (Number.isFinite(Date.parse(iso)) ? new Date(iso).toISOString().slice(0, 10) : iso);

/**
 * Phase 49 item 31: a clear whose answer never came may have removed some evidence (the connection can drop once it
 * has begun), so neither the card nor a site's section says nothing went (Decision 8); each reads its numbers again.
 */
export const NO_ANSWER_CLEARING = "Mr Onion didn't answer. Some evidence may have been removed.";

/** Fired when a site's evidence may have been cleared, so the clean-up card reads its numbers again (item 31). */
export const EVIDENCE_CLEARED = "mronion:evidence-cleared";

/** Fired when the clean-up's card changed its state (approved, turned off, "Not now"), so the line under Site lookup's
 * search box reads it again (item 33). */
export const CLEANUP_CHANGED = "mronion:cleanup-changed";
