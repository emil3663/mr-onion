/**
 * TFP-329 (items 48 and 52): what Site lookup asks the clean-up for, and when it asks nothing: one count for the line
 * and the card, none while the clean-up is on or after "Not now", and none after a failure until "Try again".
 *
 * Run: node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/app/_lib/use-cleanup-answer.test.ts
 */
import assert from "node:assert";
import { test } from "node:test";
import type { CleanupAnswer } from "@/lib/run/evidence-cleanup";

const { countsToAsk } = await import("./use-cleanup-answer.ts");

const status = (state: "waiting" | "on" | "off", notNow = false): CleanupAnswer => ({ state, notNow, runGoing: false, lastCleanup: null, counted: false });
const counted = (state: "waiting" | "off"): CleanupAnswer => ({
    ...status(state),
    counted: true,
    clear: { runs: 1, bytes: 1 },
    keptNewest: { runs: 0, bytes: 0 },
    keptPinned: { runs: 0 },
    notRead: 0,
    evidenceUnreadable: 0,
    fingerprint: "f",
});

test("nothing known yet: the line asks only for a waiting count, the card for its numbers", () => {
    assert.equal(countsToAsk(null, "", false), "waiting");
    assert.equal(countsToAsk(null, "", true), "not on");
});

test("the line's count serves the card: a counted answer is never asked for again", () => {
    for (const cardShown of [false, true]) assert.equal(countsToAsk(counted("waiting"), "", cardShown), null);
    assert.equal(countsToAsk(counted("off"), "", true), null);
});

test("off and not counted (the line asked): the card, once shown, asks for its numbers; the line alone asks nothing", () => {
    assert.equal(countsToAsk(status("off"), "", false), null);
    assert.equal(countsToAsk(status("off"), "", true), "not on");
});

test("on, or 'Not now': nothing is counted for anyone", () => {
    for (const cardShown of [false, true]) {
        assert.equal(countsToAsk(status("on"), "", cardShown), null);
        assert.equal(countsToAsk(status("waiting", true), "", cardShown), null);
        assert.equal(countsToAsk(status("off", true), "", cardShown), null);
    }
});

test("a failed read waits for 'Try again', so a failure never loops", () => {
    for (const cardShown of [false, true]) assert.equal(countsToAsk(null, "Mr Onion didn't answer.", cardShown), null);
});
