/**
 * TFP-322 (D73 finding 2): a candidate's file and a site suite's manifest and profile are each written to a temporary
 * file and renamed over the real one. With one fixed `.tmp` name, two saves at once share it: one renames the other's
 * half-written file into place, or finds it already renamed away (ENOENT). Each save gets its own name (the process id
 * plus a random id), and a save that fails leaves no temporary file behind. The gap writer's site settings were saved the
 * same way (the Ponytail review), and so were run records (the fresh-context review), so they're here too.
 *
 * ISTQB technique: equivalence partitioning over the save's outcome (saves at once, all succeeding; one failing),
 * for each of the two writers.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/storage/concurrent-saves.test.ts
 */
import assert from "node:assert";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Candidate } from "../candidates/pool.ts";
import type { SiteSuiteManifest } from "../site-suites/store.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-concurrent-saves-"));
const savedDataDir = process.env.MRONION_DATA_DIR;
const savedRunsRoot = process.env.MRONION_RUNS_ROOT;
process.env.MRONION_DATA_DIR = join(scratch, "data");
process.env.MRONION_RUNS_ROOT = join(scratch, "runs");
after(() => {
    if (savedDataDir === undefined) delete process.env.MRONION_DATA_DIR;
    else process.env.MRONION_DATA_DIR = savedDataDir;
    if (savedRunsRoot === undefined) delete process.env.MRONION_RUNS_ROOT;
    else process.env.MRONION_RUNS_ROOT = savedRunsRoot;
    rmSync(scratch, { recursive: true, force: true });
});

const { saveCandidate } = await import("../candidates/pool.ts");
const { saveSiteSuite, siteSuiteDir } = await import("../site-suites/store.ts");
const { saveSiteSettings } = await import("../gap-writer/settings.ts");
const { runJsonPath, setRunPinned } = await import("../run/persistence.ts");

const SAVES = 20;
const temporaries = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".tmp"));

function candidate(id: string, n: number): Candidate {
    return { id, body: `// save ${n}\n${"x".repeat(64 * 1024)}`, status: "candidate", sources: [], evidence: [] } as unknown as Candidate;
}

function manifest(origin: string, n: number): SiteSuiteManifest {
    return { version: 1, origin, identity: { runType: "standard", practices: ["functional"], auditMode: "fast" }, savedAt: `save ${n}`, siteTypes: [], types: {}, units: [], gapAttempts: Array.from({ length: 500 }, (_, i) => ({ key: `k${n}-${i}`, type: "/" })) } as unknown as SiteSuiteManifest;
}

test("TFP-322: candidate saves at once all land, the file is one whole save, and no temporary file is left", async () => {
    const results = await Promise.allSettled(Array.from({ length: SAVES }, (_, n) => saveCandidate(candidate("same", n))));
    const failed = results.filter((result) => result.status === "rejected").map((result) => String((result as PromiseRejectedResult).reason));
    assert.deepEqual(failed, [], "every save succeeds");
    const dir = join(process.env.MRONION_DATA_DIR!, "candidates");
    const saved = JSON.parse(readFileSync(join(dir, "same.json"), "utf8")) as { body: string };
    assert.match(saved.body, /^\/\/ save \d+\n/, "the file is one save, whole");
    assert.deepEqual(temporaries(dir), []);
});

test("TFP-322: a candidate save that fails leaves no temporary file", async () => {
    const dir = join(process.env.MRONION_DATA_DIR!, "candidates");
    mkdirSync(join(dir, "blocked.json"), { recursive: true });
    await assert.rejects(saveCandidate(candidate("blocked", 0)));
    assert.deepEqual(temporaries(dir), []);
});

test("TFP-322: site-suite saves at once all land, the manifest and profile are each one whole save, and no temporary file is left", async () => {
    const origin = "https://concurrent.example";
    const results = await Promise.allSettled(Array.from({ length: SAVES }, (_, n) => saveSiteSuite(manifest(origin, n), new Map(), { save: n } as never)));
    const failed = results.filter((result) => result.status === "rejected").map((result) => String((result as PromiseRejectedResult).reason));
    assert.deepEqual(failed, [], "every save succeeds");
    const dir = siteSuiteDir(origin, manifest(origin, 0).identity);
    const saved = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as { savedAt: string };
    assert.match(saved.savedAt, /^save \d+$/);
    assert.equal(typeof (JSON.parse(readFileSync(join(dir, "profile.json"), "utf8")) as { save: number }).save, "number");
    assert.deepEqual(temporaries(dir), []);
});

test("TFP-322: a site-suite save that fails leaves no temporary file", async () => {
    const origin = "https://blocked.example";
    const dir = siteSuiteDir(origin, manifest(origin, 0).identity);
    mkdirSync(join(dir, "manifest.json"), { recursive: true });
    await assert.rejects(saveSiteSuite(manifest(origin, 0), new Map(), { save: 0 } as never));
    assert.deepEqual(temporaries(dir), []);
});

test("TFP-322 (review): site-settings saves at once all land, and no temporary file is left", async () => {
    const origin = "https://settings.example";
    const writers = ["off", "claude-code", "local-model"] as const;
    const results = await Promise.allSettled(Array.from({ length: SAVES }, (_, n) => saveSiteSettings(origin, { gapWriter: writers[n % 3] })));
    const failed = results.filter((result) => result.status === "rejected").map((result) => String((result as PromiseRejectedResult).reason));
    assert.deepEqual(failed, [], "every save succeeds");
    const dir = join(process.env.MRONION_DATA_DIR!, "site-suites", "https_settings.example");
    assert.deepEqual(temporaries(dir), []);
});

test("TFP-322 (review): a run record updated twice at once (pin, first access) never fails on a shared temporary file", async () => {
    const runId = randomUUID();
    const file = runJsonPath(runId);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ runId, pinned: false, lastAccessedAt: null, padding: "x".repeat(256 * 1024) }));
    const results = await Promise.allSettled(Array.from({ length: SAVES }, (_, n) => setRunPinned(runId, n % 2 === 0)));
    const failed = results.filter((result) => result.status === "rejected").map((result) => String((result as PromiseRejectedResult).reason));
    assert.deepEqual(failed, [], "every update succeeds");
    assert.equal(typeof (JSON.parse(readFileSync(file, "utf8")) as { pinned: boolean }).pinned, "boolean", "the record is one update, whole");
    assert.deepEqual(temporaries(dirname(file)), []);
});
