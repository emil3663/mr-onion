/**
 * TFP-319 part 4, finding 25: a Docker test must not skip where Docker is meant to exist. With MRONION_REQUIRE_DOCKER=1
 * (nightly's unit step sets it), dockerSkipReason() throws when Docker isn't answering, so the test file fails to load and
 * the run fails, instead of the night going green on a skip. Without it, the skip reason is returned as before.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/test-support/docker.test.ts
 */
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dockerSkipReason } from "./docker.ts";

const NAMES = ["MRONION_REQUIRE_DOCKER", "DOCKER_HOST", "DOCKER_CONTEXT"] as const;

/** Runs `body` with a Docker address nothing listens on (the CLI is there, the engine isn't), then restores the three variables. */
function withDeadDocker(requireDocker: string | undefined, body: () => void): void {
    const saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
    try {
        if (requireDocker === undefined) delete process.env.MRONION_REQUIRE_DOCKER;
        else process.env.MRONION_REQUIRE_DOCKER = requireDocker;
        process.env.DOCKER_HOST = "tcp://127.0.0.1:9";
        process.env.DOCKER_CONTEXT = "";
        body();
    } finally {
        for (const name of NAMES) {
            if (saved[name] === undefined) delete process.env[name];
            else process.env[name] = saved[name];
        }
    }
}

test("TFP-319 finding 25: with MRONION_REQUIRE_DOCKER=1 and no Docker answering, dockerSkipReason throws instead of skipping", () => {
    withDeadDocker("1", () => {
        assert.throws(
            () => dockerSkipReason(),
            (error: unknown) => {
                assert.ok(error instanceof Error);
                assert.match(error.message, /needs Docker for the sandbox/);
                assert.match(error.message, /MRONION_REQUIRE_DOCKER=1/);
                return true;
            },
        );
    });
});

test("TFP-319 finding 25: without MRONION_REQUIRE_DOCKER, no Docker answering still gives the skip reason", () => {
    withDeadDocker(undefined, () => {
        const reason = dockerSkipReason();
        assert.equal(typeof reason, "string");
        assert.match(String(reason), /^needs Docker for the sandbox/);
    });
});

test("TFP-319 finding 25: nightly's unit step sets MRONION_REQUIRE_DOCKER=1, so a Docker skip fails the night", () => {
    const workflow = readFileSync(".github/workflows/nightly.yml", "utf8");
    const start = workflow.indexOf("- name: Run the unit suite");
    assert.ok(start >= 0, "the unit step is in nightly.yml");
    const rest = workflow.slice(start + 1);
    const next = rest.indexOf("- name:");
    const step = next >= 0 ? workflow.slice(start, start + 1 + next) : workflow.slice(start);
    assert.match(step, /MRONION_REQUIRE_DOCKER: "1"/);
});
