/**
 * TFP-318: the under-load harness reads each failure from node --test's own "failing tests" section.
 *
 * Run via:
 * node --test scripts/under-load/read-suite.test.mjs
 */
import assert from "node:assert";
import { test } from "node:test";
import { readSuite } from "./read-suite.mjs";

test("two failures in a row: each one's error line comes from its own block, never the next one's", () => {
    const log = [
        "✔ a test that passed (1.2ms)",
        "ℹ tests 3",
        "ℹ pass 1",
        "ℹ fail 2",
        "ℹ cancelled 0",
        "ℹ skipped 0",
        "",
        "✖ failing tests:",
        "",
        "test at src\\lib\\sandbox\\network.test.ts:1:1",
        "✖ src\\lib\\sandbox\\network.test.ts (3251.6768ms)",
        "",
        "test at src\\lib\\run\\timing.test.ts:12:1",
        "✖ the settle wait reaches its cap (5012.1ms)",
        "  AssertionError [ERR_ASSERTION]: waited 4 s, not 5",
        "",
    ].join("\n");
    assert.deepEqual(readSuite(log).failures, [
        { at: "src/lib/sandbox/network.test.ts:1:1", title: "src\\lib\\sandbox\\network.test.ts", error: "" },
        { at: "src/lib/run/timing.test.ts:12:1", title: "the settle wait reaches its cap", error: "AssertionError [ERR_ASSERTION]: waited 4 s, not 5" },
    ]);
});

test("the last failure with no error line of its own: npm's lines after the section aren't its error", () => {
    // As run 2 of limits-full ended: npm writes to the same log after node --test.
    const log = [
        "✖ failing tests:",
        "",
        "test at src\\lib\\sandbox\\network.test.ts:1:1",
        "✖ src\\lib\\sandbox\\network.test.ts (3251.6768ms)",
        "npm notice",
        "npm notice New minor version of npm available! 11.11.0 -> 11.21.3",
        "npm error Lifecycle script `test:unit` failed with error:",
        "",
    ].join("\n");
    assert.deepEqual(readSuite(log).failures, [{ at: "src/lib/sandbox/network.test.ts:1:1", title: "src\\lib\\sandbox\\network.test.ts", error: "" }]);
});
