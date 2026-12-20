/**
 * Phase 42 (TFP-194, Decisions 5 and 6): gap tests, once per gap, opt-in per
 * site. Through POST /api/generate on the comparison fixture's /types shop,
 * pages inspected in a real browser, each written test run by Mr Onion
 * behind the read-only gate and the request guard. Claude Code is a
 * stand-in (src/test-support/fake-claude.mjs) reached by the real call path
 * (MRONION_CLAUDE_COMMAND): nothing in this file reaches Claude Code.
 *
 * ISTQB technique: decision table. Conditions: the site's opt-in (off; on)
 * and what the writer's test does (finds its target; fails, then is fixed
 * on revision; sends a POST). One column each:
 *   off                       -> the writer is never called, nothing is written, the report says nothing of gap tests
 *   on, finds its target      -> one test per uncovered element, each run and saved; covered ones never asked for
 *   on, the same site again   -> nothing asked, the saved gap tests reused
 *   on, fixed on revision     -> saved after two attempts, the second in the same session
 *   on, POSTs                 -> rejected as a gate breach, never saved, and not asked for again
 * Plus the per-site setting through its route, and the local model without
 * one configured. Gate: Phase 42 batch 2.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/gap-writer/gap-writer.test.ts
 */
import assert from "node:assert";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { SiteSuiteRecord } from "../report/types.ts";
import type { SiteSuiteManifest } from "../site-suites/store.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-gap-writer-"));
const savedEnv = Object.fromEntries(["MRONION_DATA_DIR", "MRONION_CLAUDE_COMMAND", "MRONION_GAP_LIMIT", "FAKE_CLAUDE_LOG", "FAKE_CLAUDE_MODE", "FAKE_CLAUDE_HELP", "FAKE_CLAUDE_HELP_LOG", "MRONION_OLLAMA_MODEL", "OPENAI_API_KEY"].map((key) => [key, process.env[key]]));
process.env.MRONION_CLAUDE_COMMAND = JSON.stringify([process.execPath, join(process.cwd(), "src/test-support/fake-claude.mjs")]);
delete process.env.MRONION_OLLAMA_MODEL;
delete process.env.OPENAI_API_KEY;

const generateRoute = await import("../../app/api/generate/route.ts");
const settingsRoute = await import("../../app/api/site-settings/route.ts");
const { NextRequest } = await import("next/server");
const { startRecordedFixture } = await import("../../test-support/comparison-fixture.ts");
const { chromiumSkipReason } = await import("../../test-support/chromium.ts");
const { loadSiteSuiteProfile } = await import("../site-suites/store.ts");
const { parseTestUnits } = await import("../site-suites/units.ts");
const { buildCoverageMap, untouched } = await import("../report/coverage-map.ts");
const { describeSiteSuite } = await import("../report/site-suite-text.ts");
const { gapLimit, writeGapTests } = await import("./write.ts");
const { claudeCodeWriter } = await import("./writers.ts");
const needsChromium = await chromiumSkipReason();
// TFP-292: these run model-written bodies, which don't run until Phase 45's sandbox; they come back with it.

// Two small pages: their nav links past the first three are checked only by URL, so they are the gaps.
const PATHS = ["types/legal/privacy", "types/help/terms"];
let fixture: Awaited<ReturnType<typeof startRecordedFixture>>;
let run = 0;

before(async () => {
    if (!needsChromium) fixture = await startRecordedFixture();
});

after(async () => {
    await fixture?.close();
    for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    rmSync(scratch, { recursive: true, force: true });
});

const post = (url: string, body: unknown) => new NextRequest(new URL(url), { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

/** A fresh data folder and Claude Code log for one column. */
function fresh(mode: string) {
    const id = run++;
    process.env.MRONION_DATA_DIR = join(scratch, `data-${id}`);
    process.env.FAKE_CLAUDE_LOG = join(scratch, `claude-${id}.log`);
    process.env.FAKE_CLAUDE_MODE = mode;
}

const calls = () => (existsSync(process.env.FAKE_CLAUDE_LOG!) ? readFileSync(process.env.FAKE_CLAUDE_LOG!, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { args: string[]; prompt: string; session: string }) : []);

async function optIn(gapWriter: string) {
    const response = await settingsRoute.POST(post("http://localhost/api/site-settings", { baseUrl: fixture.origin, gapWriter }));
    assert.equal(response.status, 200);
}

async function generate(practices = ["seo/content"]) {
    // TFP-205: the template's functional checks now check every link on these pages, so they leave no gap for the
    // writer. Without the functional area, the pages' 16 links are gaps, as they were here before TFP-205.
    const response = await generateRoute.POST(post("http://localhost/api/generate", { baseUrl: fixture.origin, description: "Check the pages.", selectedPractices: practices, contentRules: { paths: PATHS } }));
    assert.equal(response.status, 200);
    return (await response.json()) as { code: string; siteSuite: SiteSuiteRecord };
}

const manifestOf = async (store: string) => JSON.parse(await readFile(join(store, "manifest.json"), "utf8")) as SiteSuiteManifest;

test("the site setting: off by default, set and read through its route, anything else refused", async () => {
    fresh("good");
    const origin = "http://127.0.0.1:9";
    const read = async () => (await (await settingsRoute.GET(new NextRequest(new URL(`http://localhost/api/site-settings?baseUrl=${encodeURIComponent(origin)}/x`)))).json()).gapWriter;
    assert.equal(await read(), "off");
    assert.equal((await settingsRoute.POST(post("http://localhost/api/site-settings", { baseUrl: origin, gapWriter: "openai" }))).status, 400);
    assert.equal((await settingsRoute.POST(post("http://localhost/api/site-settings", { gapWriter: "claude-code" }))).status, 400, "a site must be named");
    assert.equal((await settingsRoute.POST(post("http://localhost/api/site-settings", { baseUrl: `${origin}/y`, gapWriter: "claude-code" }))).status, 200);
    assert.equal(await read(), "claude-code", "by origin, whatever the path");
});

test("a blank MRONION_GAP_LIMIT is unset, so the default of 5 applies; 0 still turns gap tests off (TFP-323)", () => {
    const before = process.env.MRONION_GAP_LIMIT;
    try {
        delete process.env.MRONION_GAP_LIMIT;
        assert.equal(gapLimit(), 5, "unset");
        for (const [value, expected] of [["", 5], ["  ", 5], ["3", 3], ["0", 0]] as const) {
            process.env.MRONION_GAP_LIMIT = value;
            assert.equal(gapLimit(), expected, `MRONION_GAP_LIMIT=${JSON.stringify(value)}`);
        }
    } finally {
        if (before === undefined) delete process.env.MRONION_GAP_LIMIT;
        else process.env.MRONION_GAP_LIMIT = before;
    }
});

test("opt-in off: Claude Code is never called and no gap test is written (TFP-194)", { skip: needsChromium }, async () => {
    fresh("good");
    const body = await generate();
    assert.deepEqual(calls(), []);
    assert.equal(body.siteSuite.gapTests, undefined);
    assert.ok(!body.code.includes("gap test:"));
});

test("opt-in on: a test for each uncovered element only, each run and saved; the same site again asks for nothing (TFP-194)", { skip: needsChromium }, async () => {
    fresh("good");
    process.env.MRONION_GAP_LIMIT = "50";
    await optIn("claude-code");
    const first = await generate();
    const gaps = first.siteSuite.gapTests;
    assert.ok(gaps, "the record says what the writer did");
    // TFP-313: the stand-in's help (the real 2.1.335 help) passed the flag check, so the writer was asked.
    assert.equal(gaps.note, undefined, gaps.note);
    assert.ok(gaps.asked > 0 && gaps.asked === gaps.gaps, `${gaps.asked} asked of ${gaps.gaps}`);
    assert.equal(gaps.saved, gaps.asked, JSON.stringify(gaps.tests.filter((t) => !t.outcome.startsWith("saved"))));
    // One call to write each test, one per revision (a run can fail under load and be revised), and one to
    // generalise each saved test into a candidate (TFP-195); the cost is what the calls reported.
    const revisions = gaps.tests.reduce((sum, written) => sum + written.attempts - 1, 0);
    assert.equal(calls().filter((call) => call.prompt.startsWith("Write the body")).length, gaps.asked);
    assert.equal(calls().filter((call) => call.prompt.startsWith("Generalise")).length, gaps.saved);
    assert.equal(calls().length, gaps.asked + revisions + gaps.saved);
    assert.equal(gaps.costUsd.toFixed(4), (0.0125 * calls().length).toFixed(4));
    // Every saved test was generalised; a candidate whose bound-back run fails under load is not kept, which is the rule.
    assert.equal(gaps.candidates!.matched, 0);
    assert.equal(gaps.candidates!.added + gaps.candidates!.notKept, gaps.saved);
    assert.ok(gaps.candidates!.added > 0);

    // Only uncovered elements: every target was on the in-context gap list of the suite before the gap tests.
    const profile = await loadSiteSuiteProfile(first.siteSuite.store);
    const before = first.code.slice(0, first.code.indexOf("// Kept from the site suite (Gap tests)"));
    const gapKeys = new Set(untouched(buildCoverageMap(profile, before)!).map((entry) => entry.key));
    for (const written of gaps.tests) assert.ok(gapKeys.has(written.covers), `${written.covers} was uncovered`);
    // Covered ones are never asked for. TFP-205: with the functional area the template checks every link and element
    // on these pages, so the same site, opted in, asks the writer for nothing.
    const callsSoFar = calls().length;
    const functional = await generate(["functional"]);
    assert.equal(functional.siteSuite.gapTests?.gaps, 0, JSON.stringify(functional.siteSuite.gapTests));
    assert.equal(calls().length, callsSoFar, "nothing covered is asked for");

    const manifest = await manifestOf(first.siteSuite.store);
    assert.equal(manifest.units.filter((unit) => unit.origin === "gap-writer").length, gaps.saved);
    assert.equal(parseTestUnits(first.code).filter((unit) => unit.describe[0] === "Gap tests").length, gaps.saved);
    assert.match(describeSiteSuite(first.siteSuite), new RegExp(`Gap tests: Claude Code was asked for ${gaps.asked} gaps, at a cost of \\$${gaps.costUsd.toFixed(2)}: ${gaps.saved} saved to the site suite`));

    // The same site again: nothing asked, the gap tests reused as saved.
    const callsBefore = calls().length;
    const again = await generate();
    assert.equal(calls().length, callsBefore, "no new call");
    assert.equal(again.siteSuite.gapTests?.asked, 0);
    assert.equal(again.siteSuite.generated, 0);
    assert.equal(parseTestUnits(again.code).filter((unit) => unit.describe[0] === "Gap tests").length, gaps.saved);
    assert.match(describeSiteSuite(again.siteSuite), /Gap tests: Claude Code was asked for nothing; no gap is left that hasn't been written for or tried\./);
    delete process.env.MRONION_GAP_LIMIT;
});

test("a test that fails is revised in the same session and saved once it passes (TFP-194)", { skip: needsChromium }, async () => {
    fresh("revise");
    process.env.MRONION_GAP_LIMIT = "1";
    await optIn("claude-code");
    const body = await generate();
    delete process.env.MRONION_GAP_LIMIT;
    const [written] = body.siteSuite.gapTests!.tests;
    assert.deepEqual({ outcome: written.outcome.replace(/; candidate \w+ added$/, ""), attempts: written.attempts }, { outcome: "saved", attempts: 2 });
    const [firstCall, secondCall] = calls();
    assert.ok(!firstCall.args.includes("--resume"));
    assert.deepEqual(secondCall.args.slice(-2), ["--resume", firstCall.session], "the revision resumes the first call's session");
    // TFP-202: what the run said goes back as untrusted data.
    assert.match(secondCall.prompt, /^The test failed\.\nWhat Mr Onion's run of it said is between the two RUN-OUTPUT lines/);
});

test("a test that breaches the read-only gate is rejected, never saved, and not asked for again (TFP-194)", { skip: needsChromium }, async () => {
    fresh("breach");
    process.env.MRONION_GAP_LIMIT = "1";
    await optIn("claude-code");
    const body = await generate();
    const gaps = body.siteSuite.gapTests!;
    assert.deepEqual({ asked: gaps.asked, saved: gaps.saved, rejected: gaps.rejected }, { asked: 1, saved: 0, rejected: 1 });
    assert.equal(gaps.tests[0].outcome, "rejected: read-only gate breach");
    assert.equal(calls().length, 1, "a breach isn't sent back for revision");
    const manifest = await manifestOf(body.siteSuite.store);
    assert.equal(manifest.units.filter((unit) => unit.origin === "gap-writer").length, 0);
    assert.deepEqual(manifest.gapAttempts?.map((attempt) => [attempt.key, attempt.outcome]), [[gaps.tests[0].covers, "breach"]]);
    assert.ok(!body.code.includes("gap test:"));
    // The next generation asks for the next gap, never the rejected one again.
    const again = await generate();
    delete process.env.MRONION_GAP_LIMIT;
    assert.equal(calls().length, 2);
    assert.notEqual(again.siteSuite.gapTests!.tests[0].covers, gaps.tests[0].covers);
});

test("TFP-313 attack 6: the CLI changing between generations - each checks again; a failed check skips gap tests and candidates, says why, and marks no gap tried", { skip: needsChromium }, async () => {
    fresh("good");
    process.env.MRONION_GAP_LIMIT = "1";
    const real = readFileSync(join(process.cwd(), "src/test-support/claude-help-2.1.335.txt"), "utf8");
    const helpFile = join(scratch, "help-attack-6.txt");
    const helpLog = join(scratch, "help-attack-6.log");
    writeFileSync(helpFile, real);
    process.env.FAKE_CLAUDE_HELP = helpFile;
    process.env.FAKE_CLAUDE_HELP_LOG = helpLog;
    const checks = () => (existsSync(helpLog) ? readFileSync(helpLog, "utf8").trim().split("\n").filter(Boolean).length : 0);
    try {
        await optIn("claude-code");
        const first = await generate();
        assert.equal(first.siteSuite.gapTests?.note, undefined);
        assert.equal(first.siteSuite.gapTests?.asked, 1);
        assert.equal(checks(), 1, "generation 1 checked the CLI");
        const callsBefore = calls().length;
        const before = await manifestOf(first.siteSuite.store);

        // The CLI updates itself between generations and loses --safe-mode.
        writeFileSync(helpFile, real.replace("\n  --safe-mode ", "\n  --safe "));
        const second = await generate();
        const gaps = second.siteSuite.gapTests!;
        assert.equal(checks(), 2, "generation 2 checked again: no result kept from generation 1");
        assert.equal(gaps.asked, 0);
        assert.ok(gaps.gaps > 0, "gaps were waiting");
        assert.equal(calls().length, callsBefore, "no model call: neither a gap test nor a candidate");
        assert.match(gaps.note ?? "", /^the Claude Code CLI \(2\.1\.335\) lacks --safe-mode, .*so gap tests and candidates were skipped$/);
        assert.match(describeSiteSuite(second.siteSuite), /Gap tests: none written, as the Claude Code CLI \(2\.1\.335\) lacks --safe-mode, .*so gap tests and candidates were skipped\./);
        const after = await manifestOf(second.siteSuite.store);
        assert.deepEqual(after.gapAttempts ?? [], before.gapAttempts ?? [], "no gap marked tried");
        assert.equal(after.units.filter((unit) => unit.origin === "gap-writer").length, before.units.filter((unit) => unit.origin === "gap-writer").length);

        // Fixed: the next generation checks again, and asks for a gap generation 2 skipped.
        writeFileSync(helpFile, real);
        const third = await generate();
        assert.equal(checks(), 3);
        assert.equal(third.siteSuite.gapTests?.note, undefined);
        assert.equal(third.siteSuite.gapTests?.asked, 1);
        assert.equal(third.siteSuite.gapTests?.gaps, gaps.gaps, "the gaps generation 2 skipped are still open");
        assert.ok(calls().length > callsBefore);
        assert.notEqual(third.siteSuite.gapTests!.tests[0].covers, first.siteSuite.gapTests!.tests[0].covers);
    } finally {
        delete process.env.MRONION_GAP_LIMIT;
        delete process.env.FAKE_CLAUDE_HELP;
        delete process.env.FAKE_CLAUDE_HELP_LOG;
    }
});

test("TFP-313 review finding 4: a writer refused at its first call (its preflight skipped) leaves the note, not a tried gap", { skip: needsChromium }, async () => {
    fresh("good");
    process.env.MRONION_GAP_LIMIT = "1";
    const real = readFileSync(join(process.cwd(), "src/test-support/claude-help-2.1.335.txt"), "utf8");
    const helpFile = join(scratch, "help-finding-4.txt");
    writeFileSync(helpFile, real);
    process.env.FAKE_CLAUDE_HELP = helpFile;
    try {
        await optIn("claude-code");
        const first = await generate();
        const before = await manifestOf(first.siteSuite.store);
        writeFileSync(helpFile, real.replace("\n  --safe-mode ", "\n  --safe "));
        const callsBefore = calls().length;
        // writeGapTests asks a writer's preflight first; this one has none, so only the call's own check stands.
        const { preflight: _skipped, ...writer } = claudeCodeWriter();
        void _skipped;
        const profile = await loadSiteSuiteProfile(first.siteSuite.store);
        const { record } = await writeGapTests({ baseUrl: fixture.origin, store: first.siteSuite.store, code: first.code, profile, writer }).finally(() => writer.dispose?.());
        assert.equal(record.asked, 0, JSON.stringify(record.tests));
        assert.match(record.note ?? "", /lacks --safe-mode, .*so gap tests and candidates were skipped$/);
        assert.equal(calls().length, callsBefore, "no model call");
        const after = await manifestOf(first.siteSuite.store);
        assert.deepEqual(after.gapAttempts ?? [], before.gapAttempts ?? [], "no gap marked tried");
    } finally {
        delete process.env.MRONION_GAP_LIMIT;
        delete process.env.FAKE_CLAUDE_HELP;
    }
});

test("TFP-313 review finding 6: a skipped generation's report still says which gaps a pool candidate already matched", () => {
    const text = describeSiteSuite({
        store: "/data/site-suites/x", firstRun: false, reused: 3, generated: 0, regenerated: 0, retired: 0, edited: 0, changedTypes: [], newTypes: [], goneTypes: [], editedOnChangedPages: [],
        gapTests: { writer: "claude-code", gaps: 2, asked: 0, saved: 0, rejected: 0, failed: 0, costUsd: 0, tests: [], note: "the Claude Code CLI (2.1.335) lacks --safe-mode, one of the flags, so gap tests and candidates were skipped", candidates: { matched: 3, added: 0, notKept: 0 } },
    });
    assert.match(text, /Gap tests: none written, as the Claude Code CLI \(2\.1\.335\) lacks --safe-mode, one of the flags, so gap tests and candidates were skipped\. 3 gaps already had a pool candidate, so no test was written for them\./);
});

test("the local model chosen with none configured: nothing written, and the report says why (TFP-194)", { skip: needsChromium }, async () => {
    fresh("good");
    await optIn("local-model");
    const body = await generate();
    assert.deepEqual(calls(), []);
    assert.equal(body.siteSuite.gapTests?.note, "the site chose the local model, and no MRONION_OLLAMA_MODEL is set");
    assert.match(describeSiteSuite(body.siteSuite), /Gap tests: none written, as the site chose the local model, and no MRONION_OLLAMA_MODEL is set\./);
});
