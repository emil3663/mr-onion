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

/** Item 59: what the screens say while they work, once a step has taken SHOW_AFTER_MS; past LONG_AFTER_MS, LONG too. */
export const SHOW_AFTER_MS = 300;
export const LONG_AFTER_MS = 10_000;
export const COUNTING = "Counting old evidence...";
export const NOT_COUNTED = "Old evidence couldn't be counted.";
export const CHECKING = "Checking what would be removed...";
export const UPDATING = "Updating the numbers...";
export const LONG = "This can take a few minutes. You can leave this page open.";
/** "Removing evidence from 2 runs...", the site's second click. */
export const removing = (runs: number) => `Removing evidence from ${count(runs, "run", "runs")}...`;
/** "Checking, then removing evidence from 2 runs...": the approval judges the set again before it removes (item 9). */
export const checkingThenRemoving = (runs: number) => `Checking, then removing evidence from ${count(runs, "run", "runs")}...`;
/**
 * TFP-329: a clear's or a clean-up's status came (it had ended) and the connection dropped before its result: what is
 * known, never "nothing was removed", and "Read the numbers again" beside it.
 */
export const CLEAR_CUT_OFF = "The clear finished, but its result and the new numbers didn't arrive.";
export const CLEANUP_CUT_OFF = "The clean-up finished, but its result and the new numbers didn't arrive.";
export const READ_AGAIN = "Read the numbers again";
