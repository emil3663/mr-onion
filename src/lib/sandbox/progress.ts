/**
 * Phase 45 (TFP-230, owner decision 2026-11-30): a sandboxed suite's live progress. Mr Onion's progress reporter runs
 * inside the container and writes its events to the container's stdout, which is untrusted, the same as its report:
 * the sandbox protects the host, not whether its results are honest. So each line is read as data:
 *
 * - parsed against a strict schema (the three events the reporter writes, their fields and nothing else), with a cap
 *   on a line's length and on the number of lines; a title must be one of the unit's own parsed titles;
 * - anything that doesn't parse is dropped and counted, never shown;
 * - what's kept is redacted with the run's secrets (D28's condition 2) and written out again by Mr Onion, so what the
 *   run reads is its own serialisation, never the container's text.
 *
 * Titles stay plain text: they're shown only as React text, never as HTML. When the sandbox's report comes back it
 * decides the results; these events decide them only after a stop (run-pass.ts), and the run says so.
 */

/** The reporter's line prefix (output.ts reads the same on the host). */
export const PROGRESS_PREFIX = "MRONION_PROGRESS ";
/** A line longer than this is dropped. The reporter's longest line is its begin event: every test's id and title. */
export const MAX_PROGRESS_LINE = 200_000;
/** After this many lines (kept or dropped), the rest are dropped. */
export const MAX_PROGRESS_LINES = 5_000;
/** What is kept of a pass's progress, in bytes: past it, the rest are dropped and counted. */
export const MAX_PROGRESS_BYTES = 2_000_000;

const STATUSES = ["passed", "failed", "timedOut", "skipped", "interrupted"] as const;
export type SandboxTestStatus = (typeof STATUSES)[number];

export type SandboxProgressEvent =
    | { type: "begin"; total: number; tests: Array<{ id: string; title: string }> }
    | { type: "test-begin"; id: string; title: string }
    | { type: "test-end"; id: string; title: string; status: SandboxTestStatus; duration: number };

const ID = /^[A-Za-z0-9_-]{1,200}$/;
const MAX_TITLE = 2_000;

function hasExactly(value: object, keys: string[]) {
    const own = Object.keys(value).sort();
    return own.length === keys.length && [...keys].sort().every((key, index) => own[index] === key);
}

/**
 * One line, as the reporter writes it, or null when it doesn't match the schema exactly. `tests` is how many tests the
 * unit holds: a begin event may list ten times as many and ten more. TFP-319 (finding 22): counted by test, not by
 * distinct title, since a suite repeats a few titles once per page (30 pages of 2 checks: 60 tests, 2 titles).
 */
export function parseProgressLine(line: string, titles: ReadonlySet<string>, tests: number = titles.size): SandboxProgressEvent | null {
    if (line.length > MAX_PROGRESS_LINE || !line.startsWith(PROGRESS_PREFIX)) return null;
    let value: unknown;
    try {
        value = JSON.parse(line.slice(PROGRESS_PREFIX.length));
    } catch {
        return null;
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const event = value as Record<string, unknown>;
    const test = (entry: unknown): entry is { id: string; title: string } =>
        typeof entry === "object" && entry !== null && !Array.isArray(entry) && hasExactly(entry, ["id", "title"])
        && typeof (entry as { id: unknown }).id === "string" && ID.test((entry as { id: string }).id)
        && typeof (entry as { title: unknown }).title === "string" && (entry as { title: string }).title.length <= MAX_TITLE
        && titles.has((entry as { title: string }).title);
    if (event.type === "begin") {
        if (!hasExactly(event, ["type", "total", "tests"]) || !Array.isArray(event.tests) || event.tests.length > tests * 10 + 10) return null;
        if (!event.tests.every(test) || event.total !== event.tests.length) return null;
        return { type: "begin", total: event.total, tests: event.tests.map((entry) => ({ id: entry.id, title: entry.title })) };
    }
    if (event.type === "test-begin") {
        if (!hasExactly(event, ["type", "id", "title"]) || !test({ id: event.id, title: event.title })) return null;
        return { type: "test-begin", id: event.id as string, title: event.title as string };
    }
    if (event.type === "test-end") {
        if (!hasExactly(event, ["type", "id", "title", "status", "duration"]) || !test({ id: event.id, title: event.title })) return null;
        if (!STATUSES.includes(event.status as SandboxTestStatus)) return null;
        if (typeof event.duration !== "number" || !Number.isInteger(event.duration) || event.duration < 0 || event.duration > 24 * 3_600_000) return null;
        return { type: "test-end", id: event.id as string, title: event.title as string, status: event.status as SandboxTestStatus, duration: event.duration };
    }
    return null;
}

/**
 * Reads the container's stdout as it comes, in chunks: each whole line is parsed, and each event kept is redacted and
 * handed to `onEvent`. `kept` holds them in order (the record after a stop); `dropped` counts the rest.
 */
export function sandboxProgressReader(titles: ReadonlySet<string>, redact: (text: string) => string, onEvent: (event: SandboxProgressEvent) => void = () => {}, tests: number = titles.size) {
    let pending = "";
    let overlong = false;
    let lines = 0;
    // As stored: the list's brackets, and each event with its comma.
    let bytes = 2;
    // The container's ids, each given one of Mr Onion's at the (one) begin event: no id it wrote goes further, and an
    // event naming a test the begin event didn't list is dropped (TFP-230's review: an id could carry a secret, or
    // name a host test).
    let ids: Map<string, string> | null = null;
    const state = { kept: [] as SandboxProgressEvent[], dropped: 0 };
    const take = (line: string) => {
        if (line === "") return;
        lines++;
        if (lines > MAX_PROGRESS_LINES) {
            state.dropped++;
            return;
        }
        const event = parseProgressLine(line, titles, tests);
        if (!event) {
            state.dropped++;
            return;
        }
        let clean: SandboxProgressEvent;
        if (event.type === "begin") {
            if (ids) {
                state.dropped++;
                return;
            }
            const given = new Map<string, string>();
            for (const entry of event.tests) if (!given.has(entry.id)) given.set(entry.id, `sandbox-${given.size}`);
            ids = given;
            clean = { ...event, tests: event.tests.map((entry) => ({ id: given.get(entry.id)!, title: redact(entry.title) })) };
        } else {
            const own = ids?.get(event.id);
            if (!own) {
                state.dropped++;
                return;
            }
            clean = { ...event, id: own, title: redact(event.title) };
        }
        const size = JSON.stringify(clean).length + 1;
        if (bytes + size > MAX_PROGRESS_BYTES) {
            state.dropped++;
            return;
        }
        bytes += size;
        state.kept.push(clean);
        onEvent(clean);
    };
    return {
        state,
        feed(chunk: string) {
            const parts = (pending + chunk).split(/\r?\n/);
            pending = parts.pop() ?? "";
            for (const part of parts) {
                if (overlong) {
                    // The rest of a line already too long: one drop, counted when it began.
                    overlong = false;
                    continue;
                }
                take(part);
            }
            if (pending.length > MAX_PROGRESS_LINE) {
                // Never held whole: dropped now (counted once), and what follows of it until its line ends.
                if (!overlong) {
                    lines++;
                    state.dropped++;
                }
                pending = "";
                overlong = true;
            }
        },
        end() {
            if (!overlong) take(pending);
            pending = "";
            overlong = false;
        },
    };
}

/** An event as the host's progress reader takes it (output.ts), written by Mr Onion from the kept event. */
export function progressLine(event: SandboxProgressEvent): string {
    return `${PROGRESS_PREFIX}${JSON.stringify(event)}`;
}
