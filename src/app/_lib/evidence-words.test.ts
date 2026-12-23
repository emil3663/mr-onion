import assert from "node:assert/strict";
import test from "node:test";
import { count, dayOf, formatBytes, runsAndSize } from "./evidence-words.ts";

// Phase 49 (TFP-327): the clean-up screens' sizes and counts, as the record writes them ("1.3 GB", "321.9 MB").

test("sizes are in powers of 1,000, with one decimal from a kilobyte up", () => {
    assert.equal(formatBytes(0), "0 B");
    assert.equal(formatBytes(999), "999 B");
    assert.equal(formatBytes(1000), "1.0 KB");
    assert.equal(formatBytes(1500), "1.5 KB");
    assert.equal(formatBytes(321_900_000), "321.9 MB");
    assert.equal(formatBytes(1_299_600_000), "1.3 GB");
});

test("a size that rounds up to 1,000 of a unit is said in the next unit", () => {
    assert.equal(formatBytes(999_960), "1.0 MB");
    assert.equal(formatBytes(999_940), "999.9 KB");
});

test("a size that isn't a number is never shown as NaN", () => {
    assert.equal(formatBytes(Number.NaN), "0 B");
    assert.equal(formatBytes(-5), "0 B");
});

test("counts take their word's number, and a run row joins both", () => {
    assert.equal(count(1, "run", "runs"), "1 run");
    assert.equal(count(0, "run", "runs"), "0 runs");
    assert.equal(runsAndSize(2, 2000), "2 runs, 2.0 KB");
    assert.equal(runsAndSize(1, 1000), "1 run, 1.0 KB");
});

test("a day is the time's UTC date, and a time that can't be read is shown as written", () => {
    assert.equal(dayOf("2026-12-22T23:30:00.000Z"), "2026-12-22");
    assert.equal(dayOf("not a date"), "not a date");
});
