/**
 * Phase 45, TFP-230 (owner decision 2026-11-30): a sandboxed suite's progress lines, read as untrusted data.
 *
 * ISTQB techniques:
 * - equivalence partitioning of a line: each event as the reporter writes it (kept); a line that isn't JSON, one with
 *   a field the reporter doesn't write, a field of the wrong type, an unknown event, a title not in the unit (dropped);
 * - boundary values: a line at and over the length cap, the line count at and over its cap;
 * - error guessing: a secret in a title (redacted), HTML in a title (kept as text, never markup), a line split across
 *   chunks, an overlong line split across chunks.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/progress.test.ts
 */
import assert from "node:assert";
import { test } from "node:test";
import { MAX_PROGRESS_BYTES, MAX_PROGRESS_LINE, MAX_PROGRESS_LINES, parseProgressLine, progressLine, PROGRESS_PREFIX, sandboxProgressReader } from "./progress.ts";

const TITLES = new Set(["first", "second", "<img src=x onerror=alert(1)>", "uses s3cr3t-token"]);
const line = (event: unknown) => `${PROGRESS_PREFIX}${JSON.stringify(event)}`;
const noRedact = (text: string) => text;

test("TFP-230 (condition 1): each event as the reporter writes it is kept; anything else is dropped", () => {
    const kept = [
        line({ type: "begin", total: 2, tests: [{ id: "a1", title: "first" }, { id: "b2", title: "second" }] }),
        line({ type: "test-begin", id: "a1", title: "first" }),
        line({ type: "test-end", id: "a1", title: "first", status: "passed", duration: 12 }),
    ];
    assert.deepEqual(kept.map((text) => parseProgressLine(text, TITLES)?.type), ["begin", "test-begin", "test-end"]);
    const dropped: Record<string, string> = {
        "not the prefix": JSON.stringify({ type: "test-begin", id: "a1", title: "first" }),
        "not JSON": `${PROGRESS_PREFIX}{type: test-begin`,
        "an array": line([1, 2]),
        "an unknown event": line({ type: "test-skip", id: "a1", title: "first" }),
        "a field the reporter doesn't write": line({ type: "test-begin", id: "a1", title: "first", html: "<b>x</b>" }),
        "a field missing": line({ type: "test-end", id: "a1", title: "first", status: "passed" }),
        "a title not in the unit": line({ type: "test-begin", id: "a1", title: "forged" }),
        "an id that isn't one": line({ type: "test-begin", id: "a 1;", title: "first" }),
        "a status the reporter doesn't write": line({ type: "test-end", id: "a1", title: "first", status: "won", duration: 1 }),
        "a duration that isn't a whole number": line({ type: "test-end", id: "a1", title: "first", status: "passed", duration: "12" }),
        "a negative duration": line({ type: "test-end", id: "a1", title: "first", status: "passed", duration: -1 }),
        "a begin whose total doesn't match": line({ type: "begin", total: 9, tests: [{ id: "a1", title: "first" }] }),
        "a begin with a forged test": line({ type: "begin", total: 1, tests: [{ id: "a1", title: "forged" }] }),
        "a begin test with an extra field": line({ type: "begin", total: 1, tests: [{ id: "a1", title: "first", status: "passed" }] }),
    };
    const wronglyKept = Object.entries(dropped).filter(([, text]) => parseProgressLine(text, TITLES) !== null).map(([name]) => name);
    assert.deepEqual(wronglyKept, [], "none of these is kept");
});

test("TFP-230 (condition 1): a line over the length cap is dropped and counted once, even split across chunks; after the line cap the rest are dropped and counted", () => {
    const valid = line({ type: "test-begin", id: "a1", title: "first" });
    const atCap = `${valid}${" ".repeat(MAX_PROGRESS_LINE - valid.length)}`;
    assert.equal(atCap.length, MAX_PROGRESS_LINE);
    assert.ok(parseProgressLine(atCap, TITLES), "a line at the cap is read");
    assert.equal(parseProgressLine(`${atCap} `, TITLES), null, "one over it isn't");

    const events: string[] = [];
    const reader = sandboxProgressReader(TITLES, noRedact, (event) => events.push(event.type));
    reader.feed(`${line({ type: "begin", total: 1, tests: [{ id: "a1", title: "first" }] })}\n`);
    const overlong = `${valid}${"x".repeat(MAX_PROGRESS_LINE + 10)}`;
    reader.feed(overlong.slice(0, 1000));
    reader.feed(overlong.slice(1000, MAX_PROGRESS_LINE + 5));
    reader.feed(`${overlong.slice(MAX_PROGRESS_LINE + 5)}\n${valid.slice(0, 10)}`);
    reader.feed(`${valid.slice(10)}\n`);
    reader.end();
    assert.deepEqual(events, ["begin", "test-begin"], "the line after the overlong one is read, split across chunks");
    assert.equal(reader.state.dropped, 1, "the overlong line is one drop");

    const many = sandboxProgressReader(TITLES, noRedact);
    many.feed(`${line({ type: "begin", total: 1, tests: [{ id: "a1", title: "first" }] })}\n`);
    many.feed(`${Array.from({ length: MAX_PROGRESS_LINES + 2 }, () => valid).join("\n")}\n`);
    many.end();
    assert.equal(many.state.kept.length, MAX_PROGRESS_LINES);
    assert.equal(many.state.dropped, 3);
});

test("TFP-230 (conditions 2 and 3): a kept event is redacted, and written out again by Mr Onion: a title with HTML stays the same text, never markup", () => {
    const events: unknown[] = [];
    const reader = sandboxProgressReader(TITLES, (text) => text.replaceAll("s3cr3t-token", "[redacted]"), (event) => events.push(event));
    reader.feed(`${line({ type: "begin", total: 2, tests: [{ id: "a1", title: "uses s3cr3t-token" }, { id: "b2", title: "<img src=x onerror=alert(1)>" }] })}\n`);
    reader.feed(`${line({ type: "test-begin", id: "a1", title: "uses s3cr3t-token" })}\n`);
    reader.feed(`${line({ type: "test-end", id: "b2", title: "<img src=x onerror=alert(1)>", status: "failed", duration: 3 })}\nconsole output a test printed\n`);
    reader.end();
    assert.deepEqual(events.slice(1), [
        { type: "test-begin", id: "sandbox-0", title: "uses [redacted]" },
        { type: "test-end", id: "sandbox-1", title: "<img src=x onerror=alert(1)>", status: "failed", duration: 3 },
    ]);
    assert.equal(reader.state.dropped, 1, "the test's own console line is dropped, never shown");
    assert.ok(!JSON.stringify(reader.state.kept).includes("s3cr3t-token"), "the stored record is redacted too");
    // What the host's reader is given: Mr Onion's serialisation of the kept event (JSON text, not the container's line).
    assert.equal(progressLine(reader.state.kept[2]), `${PROGRESS_PREFIX}{"type":"test-end","id":"sandbox-1","title":"<img src=x onerror=alert(1)>","status":"failed","duration":3}`);
});

test("TFP-230 (review): a progress event's id is Mr Onion's own, given at the begin event: an id the begin event didn't list is dropped, and no id the container wrote is passed on or stored", () => {
    const secretId = "sessionCookieValue0123456789abcdef";
    const events: Array<{ type: string; id?: string }> = [];
    const reader = sandboxProgressReader(TITLES, noRedact, (event) => events.push(event));
    reader.feed(`${line({ type: "begin", total: 2, tests: [{ id: secretId, title: "first" }, { id: "b2", title: "second" }] })}\n`);
    reader.feed(`${line({ type: "test-begin", id: secretId, title: "first" })}\n`);
    reader.feed(`${line({ type: "test-end", id: "hostTestId99", title: "first", status: "passed", duration: 1 })}\n`);
    reader.end();
    assert.deepEqual(events.map((event) => event.type), ["begin", "test-begin"], "the event naming an id the begin event didn't list is dropped");
    assert.equal(reader.state.dropped, 1);
    assert.ok(!JSON.stringify(reader.state.kept).includes(secretId), "the container's id is in nothing kept");
    assert.ok(events.every((event) => event.type === "begin" || /^sandbox-\d+$/.test(event.id ?? "")), JSON.stringify(events));
});

test("TFP-230 (review): one begin event is read, and what's kept is capped in bytes: a suite can't make the host hold more", () => {
    const begin = line({ type: "begin", total: 1, tests: [{ id: "a1", title: "first" }] });
    const reader = sandboxProgressReader(TITLES, noRedact);
    reader.feed(`${begin}\n${begin}\n`);
    reader.end();
    assert.equal(reader.state.kept.length, 1, "a second begin event is dropped");
    assert.equal(reader.state.dropped, 1);

    const long = "t".repeat(1_900);
    const many = sandboxProgressReader(new Set([long]), noRedact);
    many.feed(`${line({ type: "begin", total: 1, tests: [{ id: "a1", title: long }] })}\n`);
    const step = line({ type: "test-begin", id: "a1", title: long });
    many.feed(`${Array.from({ length: 4_000 }, () => step).join("\n")}\n`);
    many.end();
    assert.ok(JSON.stringify(many.state.kept).length <= MAX_PROGRESS_BYTES, `kept ${JSON.stringify(many.state.kept).length} bytes`);
    assert.ok(many.state.dropped > 0, "the rest are dropped and counted");
});
