/**
 * TFP-312 (Phase 45, found after Gate A by /ponytail-review, confirmed by the planning session): a model-written body
 * that closes its own test early (`});` twice, or three times), then runs statements, then opens as many blocks again
 * for Mr Onion's own closing lines to close, leaves code outside its test: two levels from a promoted entry lands in the
 * template's Functional describe, a host unit; three from a gap test lands at the top of the file, in every host unit.
 *
 * Three layers stop it, and each reproduction holds every one of them to the same attack, so removing any one layer
 * turns it red:
 *   1. the code check (code-check.ts) refuses a body that isn't exactly one function body with no parse errors;
 *   2. provenance (provenance.ts) records Mr Onion's own code, before any model text is merged in, so code that
 *      escaped a test is never the server's, and the split sends it to the sandbox;
 *   3. the executor's last guard (split.ts's hostUnitRefusal) checks each host unit against that record, not only
 *      the markers, so a host unit holding code the server didn't write is refused.
 * Layers 2 and 3 are reached through a route the code check doesn't see: the site suite, which merges its saved gap
 * tests and kept hand edits as they are.
 *
 * ISTQB techniques:
 * - error guessing (an attack from a review): the two reproductions, two levels and three;
 * - fault injection on the defences: each layer's assertion on its own, so the layers are three checks, not one.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/body-escape.test.ts
 */
import assert from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { PromotedEntry } from "../candidates/promotion.ts";
import type { ContentProfile } from "../generate/mock/types.ts";
import type { SiteSuiteManifest } from "../site-suites/store.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-body-escape-"));
const savedEnv = Object.fromEntries(["MRONION_DATA_DIR", "MRONION_LIBRARY_PROMOTED_DIR", "MRONION_OLLAMA_MODEL", "OPENAI_API_KEY"].map((key) => [key, process.env[key]]));
process.env.MRONION_DATA_DIR = join(scratch, "data");
delete process.env.MRONION_OLLAMA_MODEL;
delete process.env.OPENAI_API_KEY;
after(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    rmSync(scratch, { recursive: true, force: true });
});

const { generateSuite } = await import("../pipeline/generate.ts");
const { forbiddenConstruct } = await import("../gap-writer/code-check.ts");
const { composeGapTest } = await import("../gap-writer/gap-run.ts");
const { GAP_DESCRIBE } = await import("../gap-writer/write.ts");
const { bindPromotedEntries } = await import("../library/promoted.ts");
const { candidateId, patternOf } = await import("../candidates/pool.ts");
const { buildCoverageMap } = await import("../report/coverage-map.ts");
const { mockGenerate } = await import("../generate/mock/index.ts");
const { SUITE_TITLES } = await import("../generate/mock/suite.ts");
const { BEST_PRACTICE_OPTIONS } = await import("../generate/mock/types.ts");
const { normalizeContentProfile, normalizeContentRules, normalizeTestAuditMode } = await import("../generate/normalize.ts");
const { hashOf, unitFileName } = await import("../site-suites/store.ts");
const { parseTestUnits } = await import("../site-suites/units.ts");
const { recordProvenance, trustedParts } = await import("./provenance.ts");
const { applySiteSuite } = await import("../site-suites/reuse.ts");
const { escapeForSingleQuotedString } = await import("../generate/mock/format.ts");
const { hostParts, hostUnitRefusal, provenanceParts, splitSuite } = await import("./split.ts");

const rawProfile = JSON.parse(readFileSync(join(process.cwd(), "benchmarks/2026-10-14-tfp193-library/fixture-profile.json"), "utf8"));
const profile = normalizeContentProfile(rawProfile) as ContentProfile;

/** Two levels: out of the request guard's function and the test's, statements in the describe, two blocks opened again. */
const ESCAPE_TWO = "});\n});\nconst tfp312EscapedTwo = Math.max(1, 2);\nPromise.resolve().then(async () => {\nawait Promise.resolve().then(async () => {";
/** Three levels: out of the describe too, so the statements are at the top of the file. */
const ESCAPE_THREE = "});\n});\n});\nconst tfp312EscapedThree = Math.max(1, 2);\nPromise.resolve().then(async () => {\nawait Promise.resolve().then(async () => {\nawait Promise.resolve().then(async () => {";

const request = (site: string, practices: string[], extra: { contentProfile?: unknown; contentRules?: unknown } = {}) => ({ baseUrl: site, description: "Check the shop.", selectedPractices: practices, contentProfile: rawProfile, autoInspect: false, ...extra });

async function generate(site: string, practices = ["functional"], extra: { contentProfile?: unknown; contentRules?: unknown } = {}): Promise<{ code: string; store: string; reused: number }> {
    const outcome = await generateSuite(request(site, practices, extra), { models: false });
    assert.ok(outcome.ok, outcome.ok ? "" : outcome.error);
    const body = outcome.body as { code: string; siteSuite: { store: string; reused: number } };
    return { code: body.code, store: body.siteSuite.store, reused: body.siteSuite.reused };
}

/** The units a run of `code` on `site` makes, and whether the executor's last guard refuses them, as executor.ts does. */
async function plan(site: string, code: string) {
    const trusted = await trustedParts(site);
    const units = splitSuite(code, { trusted });
    return { trusted, units, refusal: hostUnitRefusal(units, trusted) };
}

const hostUnitsWith = (units: Array<{ name: string; kind: string; code: string }>, marker: string) => units.filter((unit) => unit.kind !== "sandbox" && unit.code.includes(marker)).map((unit) => unit.name);

/** A test saved in the site suite as `source`; `writtenHash` is what Mr Onion wrote (a different one is a hand edit). */
function saveUnit(store: string, unit: { key: string; title: string; describe: string[]; source: string; writtenHash: string; origin?: "gap-writer"; covers?: string }) {
    const manifestFile = join(store, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as SiteSuiteManifest;
    const file = unitFileName(unit.key);
    writeFileSync(join(store, "tests", file), unit.source, "utf8");
    manifest.units.push({ unit: file, key: unit.key, describe: unit.describe, title: unit.title, type: "site", writtenHash: unit.writtenHash, writtenAt: new Date().toISOString(), ...(unit.origin ? { origin: unit.origin, covers: unit.covers } : {}) });
    writeFileSync(manifestFile, JSON.stringify(manifest), "utf8");
}

/** The fixture's element pattern on the most pages, and a promoted entry for it with `body`. */
function promotedFor(body: string): PromotedEntry {
    const template = mockGenerate("http://127.0.0.1:4173", "Check the shop.", ["functional"], profile, normalizeContentRules(undefined), normalizeTestAuditMode("fast"));
    const elements = buildCoverageMap(profile, template)!.entries.filter((item) => item.kind === "element");
    const name = elements[0].name;
    const pattern = patternOf("element", name);
    return { id: candidateId(pattern), pattern, body, gate: "read-only", technique: "error guessing", writer: "claude-code", sources: [], evidence: [], approved: { by: "the tester", at: "2026-12-02T00:00:00.000Z" }, caught: [] };
}

function promotedDir(name: string, entries: PromotedEntry[]): string {
    const dir = join(scratch, `promoted-${name}`);
    mkdirSync(dir, { recursive: true });
    for (const entry of entries) writeFileSync(join(dir, `${entry.id}.json`), JSON.stringify(entry), "utf8");
    return dir;
}

test("TFP-312 reproduction 1: a promoted entry's body breaking out two levels never runs on the host", async (t) => {
    const marker = "tfp312EscapedTwo";

    await t.test("layer 1: the code check refuses the body, so generation binds nothing of it", async () => {
        assert.notEqual(forbiddenConstruct(ESCAPE_TWO), null, "the code check refuses a body that closes its own test");
        process.env.MRONION_LIBRARY_PROMOTED_DIR = promotedDir("escape-two", [promotedFor(ESCAPE_TWO)]);
        try {
            const { code } = await generate("http://127.0.0.1:4311");
            assert.ok(!code.includes(marker), "the promoted entry isn't bound into the suite");
        } finally {
            delete process.env.MRONION_LIBRARY_PROMOTED_DIR;
        }
    });

    // The same promoted test, as the binder writes it with the escaping body in it, kept in the site suite (its file
    // changed since Mr Onion saved it): the site suite merges it into the Functional describe without the code check.
    const site = "http://127.0.0.1:4312";
    process.env.MRONION_LIBRARY_PROMOTED_DIR = promotedDir("none", []);
    const first = await generate(site);
    const benign = bindPromotedEntries(first.code, profile, [promotedFor("await page.waitForTimeout(312);")]);
    const unit = parseTestUnits(benign.code).find((item) => item.title.startsWith("library promoted."))!;
    assert.deepEqual(unit.describe, [SUITE_TITLES.functional]);
    const escaped = unit.source.replace("await page.waitForTimeout(312);", ESCAPE_TWO.split("\n").join("\n      "));
    saveUnit(first.store, { key: unit.key, title: unit.title, describe: unit.describe, source: escaped, writtenHash: hashOf(unit.source) });
    const { code } = await generate(site);
    delete process.env.MRONION_LIBRARY_PROMOTED_DIR;
    assert.ok(code.includes(marker), "the escaped code is in the generated suite: the route past the code check is real");

    await t.test("layer 2: the record isn't the escaped code's, so the split sends it to the sandbox", async () => {
        const { units, refusal } = await plan(site, code);
        assert.equal(refusal, null, "the split, with a clean record, gives the guard nothing to refuse");
        assert.deepEqual(hostUnitsWith(units, marker), [], "no host unit holds the escaped code");
        assert.ok(units.some((item) => item.kind === "sandbox" && item.code.includes(marker)), "it runs in the sandbox");
    });

    await t.test("layer 3: the executor's last guard refuses a host unit holding it, markers or not", async () => {
        const trusted = await trustedParts(site);
        const byMarkersOnly = splitSuite(code);
        assert.ok(hostUnitsWith(byMarkersOnly, marker).length > 0, "a split by the markers alone leaves it in a host unit");
        assert.notEqual(hostUnitRefusal(byMarkersOnly, trusted), null, "the guard refuses that run");
    });
});

test("TFP-312 reproduction 2: a gap test's body breaking out three levels never reaches the top of a host unit", async (t) => {
    const marker = "tfp312EscapedThree";

    await t.test("layer 1: the code check refuses the body", () => {
        assert.notEqual(forbiddenConstruct(ESCAPE_THREE), null, "the code check refuses a body that closes its own test and describe");
    });

    // A gap test saved in the site suite as the writer saves it (gap-writer/write.ts), its body escaping three levels.
    const site = "http://127.0.0.1:4313";
    const first = await generate(site);
    const target = { key: "element:tfp312", page: "/", kind: "element", name: "Escape", label: "Escape" } as never;
    const source = composeGapTest(target, ESCAPE_THREE);
    const unit = parseTestUnits(`test.describe('${GAP_DESCRIBE}', () => {\n${composeGapTest(target, "await page.goto('/');")}\n});`)[0];
    saveUnit(first.store, { key: unit.key, title: unit.title, describe: [GAP_DESCRIBE], source, writtenHash: hashOf(source), origin: "gap-writer", covers: "element:tfp312" });
    const { code } = await generate(site);
    assert.ok(code.includes(marker), "the escaped code is in the generated suite: the route past the code check is real");

    await t.test("layer 2: the record isn't the escaped code's, so the whole suite goes to the sandbox", async () => {
        const { units, refusal } = await plan(site, code);
        assert.equal(refusal, null);
        assert.deepEqual(hostUnitsWith(units, marker), [], "no host unit holds the escaped code");
        assert.ok(units.some((item) => item.kind === "sandbox" && item.code.includes(marker)), "it runs in the sandbox");
    });

    await t.test("layer 3: the executor's last guard refuses a host unit holding it, markers or not", async () => {
        const trusted = await trustedParts(site);
        const byMarkersOnly = splitSuite(code);
        assert.ok(hostUnitsWith(byMarkersOnly, marker).length > 0, "a split by the markers alone puts it in every host unit");
        assert.notEqual(hostUnitRefusal(byMarkersOnly, trusted), null, "the guard refuses that run");
    });
});

test("TFP-312 layer 2: a generation records only Mr Onion's own code; nothing merged in after it (a promoted entry, a saved gap test, a kept hand edit) adds to the record", async () => {
    const site = "http://127.0.0.1:4314";
    process.env.MRONION_LIBRARY_PROMOTED_DIR = promotedDir("none-2", []);
    const first = await generate(site);
    const own = await trustedParts(site);
    assert.ok(own.size > 0, "the first generation, with nothing merged, is recorded");

    // A kept hand edit and a saved gap test that each leave a statement outside their test, and a promoted entry.
    const edited = parseTestUnits(first.code).find((item) => item.describe[0] === SUITE_TITLES.functional)!;
    saveUnit(first.store, { key: `${edited.key}-kept`, title: `${edited.title} (kept)`, describe: edited.describe, source: edited.source.replace(/\}\);\s*$/, "});\nconst tfp312KeptEdit = 1;"), writtenHash: "edited" });
    const target = { key: "element:tfp312-layer2", page: "/", kind: "element", name: "Layer", label: "Layer" } as never;
    const gap = composeGapTest(target, ESCAPE_TWO);
    const gapUnit = parseTestUnits(`test.describe('${GAP_DESCRIBE}', () => {\n${composeGapTest(target, "await page.goto('/');")}\n});`)[0];
    saveUnit(first.store, { key: gapUnit.key, title: gapUnit.title, describe: [GAP_DESCRIBE], source: gap, writtenHash: hashOf(gap), origin: "gap-writer", covers: "element:tfp312-layer2" });
    process.env.MRONION_LIBRARY_PROMOTED_DIR = promotedDir("benign", [promotedFor("await page.waitForTimeout(312);")]);
    try {
        const second = await generate(site);
        assert.ok(second.code.includes("tfp312KeptEdit") && second.code.includes("tfp312EscapedTwo") && second.code.includes("library promoted."), "each was merged into the suite");
    } finally {
        delete process.env.MRONION_LIBRARY_PROMOTED_DIR;
    }
    const added = [...(await trustedParts(site))].filter((part) => !own.has(part));
    assert.deepEqual(added, [], "the second generation's record is the first's: Mr Onion's own code only");
});

test("TFP-312 (review round 2): with layer 1 off, a body that plants a test under a template test's key isn't recorded as Mr Onion's on the next generation", async (t) => {
    const marker = "tfp312Planted";
    const site = "http://127.0.0.1:4315";
    process.env.MRONION_LIBRARY_PROMOTED_DIR = promotedDir("none-3", []);
    try {
        // The template's suite for this site, and its identity and inputs, from a generation whose save is then removed,
        // so the generation below is the site's first: one where every test is written, none reused.
        const template = await generate(site);
        const { identity, inputs } = JSON.parse(readFileSync(join(template.store, "manifest.json"), "utf8")) as SiteSuiteManifest;
        rmSync(template.store, { recursive: true, force: true });

        // A promoted entry's body that breaks out to the top level and writes, ahead of the template's own, a copy of
        // the first test in "Page / > Functional Coverage" with a line added: the copy takes the template test's key.
        const real = parseTestUnits(template.code).find((item) => item.describe[0] === "Page /")!;
        const end = real.source.lastIndexOf("});");
        const planted = `${real.source.slice(0, end)}  const ${marker} = Math.max(1, 2);\n  ${real.source.slice(end)}`;
        const escape = [
            "});", "});", "});",
            ...real.describe.map((title) => `test.describe('${escapeForSingleQuotedString(title)}', () => {`),
            planted,
            ...real.describe.map(() => "});"),
            "Promise.resolve().then(async () => {", "await Promise.resolve().then(async () => {", "await Promise.resolve().then(async () => {",
        ].join("\n");
        assert.notEqual(forbiddenConstruct(escape), null, "layer 1 would refuse it; this test turns layer 1 off");

        // Generation 1, layer 1 off: what generate.ts does with the entry bound, its body unchecked.
        const benign = bindPromotedEntries(template.code, profile, [promotedFor("await page.waitForTimeout(312);")]);
        const library = benign.code.replace("await page.waitForTimeout(312);", escape.split("\n").join("\n      "));
        const copy = parseTestUnits(library).find((item) => item.source.includes(marker))!;
        assert.equal(copy.key, real.key, "the planted copy has the template test's key");
        await applySiteSuite(library, profile, new URL(site).origin, identity, inputs);
        await recordProvenance(site, template.code, []);

        // Generation 2, as a person runs it: nothing promoted, nothing in the code from a model.
        const { code } = await generate(site);
        assert.ok(code.includes(marker), "the site suite reuses the planted copy as the template test, as Mr Onion's");

        await t.test("layer 2: the record isn't the planted copy's, so the split sends it to the sandbox", async () => {
            const { units, refusal } = await plan(site, code);
            assert.equal(refusal, null);
            assert.deepEqual(hostUnitsWith(units, marker), [], "no host unit holds the planted copy");
            assert.ok(units.some((item) => item.kind === "sandbox" && item.code.includes(marker)), "it runs in the sandbox");
        });

        await t.test("layer 3: the executor's last guard refuses a host unit holding it, markers or not", async () => {
            const byMarkersOnly = splitSuite(code);
            assert.ok(hostUnitsWith(byMarkersOnly, marker).length > 0, "a split by the markers alone leaves it in a host unit");
            assert.notEqual(hostUnitRefusal(byMarkersOnly, await trustedParts(site)), null, "the guard refuses that run");
        });
    } finally {
        delete process.env.MRONION_LIBRARY_PROMOTED_DIR;
    }
});

test("TFP-312 (review round 2): an unchanged site generated twice runs every reused test on the host: the second split has no sandbox unit", async () => {
    // The record holds only the generator's suite, so a reused test stays on the host only while its saved text is
    // what the generator writes now. A change that saved something else would send every reused test to the sandbox,
    // Not run without Docker, with nothing else turning red.
    const site = "http://127.0.0.1:4316";
    process.env.MRONION_LIBRARY_PROMOTED_DIR = promotedDir("none-4", []);
    try {
        await generate(site);
        const second = await generate(site);
        assert.ok(second.reused > 0, "the second generation reuses the saved tests");
        const { units, refusal } = await plan(site, second.code);
        assert.equal(refusal, null);
        assert.deepEqual(units.filter((unit) => unit.kind === "sandbox").map((unit) => unit.name), [], "nothing runs in the sandbox");
    } finally {
        delete process.env.MRONION_LIBRARY_PROMOTED_DIR;
    }
});

test("TFP-312 (code review): every practice with journeys selected, and the noted suites without Functional, each with a saved gap test that calls the request guard: only the gap test runs in the sandbox", async (t) => {
    // The template writes notes (// lines) right above a describe: Security's, Reliability's and Database's always,
    // Functional's when journeys are selected (mock/index.ts). With Functional selected, the template writes both guards'
    // helpers at the top level itself, so the merge adds none. Without it, the merge's helper goes in before the first
    // test, and that describe's note must stay that describe's, or neither the helper nor the describe's shell matches
    // the record and the whole suite runs in the sandbox (Not run without Docker).
    const journeysProfile = JSON.parse(readFileSync(join(process.cwd(), "benchmarks/2026-09-29/content-profile.json"), "utf8"));
    const extra = { contentProfile: journeysProfile, contentRules: { selectedJourneyIds: journeysProfile.journeys.map((journey: { id: string }) => journey.id) } };
    const cases = [
        { name: "every practice, journeys selected", port: 4317, practices: [...BEST_PRACTICE_OPTIONS], noted: ["Functional Coverage", "Security Coverage", "Reliability Coverage", "Database Coverage"], helperAdded: false },
        { name: "every practice but Functional", port: 4318, practices: BEST_PRACTICE_OPTIONS.filter((practice) => practice !== "functional"), noted: ["Security Coverage", "Reliability Coverage", "Database Coverage"], helperAdded: true },
        { name: "the noted suites without Functional", port: 4319, practices: ["security", "reliability", "database"], noted: ["Security Coverage", "Reliability Coverage", "Database Coverage"], helperAdded: true },
    ];
    const helpers = (code: string) => code.split("function tfReadOnlyGuarded(").length - 1;
    const noteAbove = (code: string, title: string) => code.includes(`\ntest.describe('${title}'`) && code.split(`\ntest.describe('${title}'`)[0].split("\n").pop()!.startsWith("// ");
    for (const item of cases) {
        await t.test(item.name, async () => {
            const site = `http://127.0.0.1:${item.port}`;
            process.env.MRONION_LIBRARY_PROMOTED_DIR = promotedDir(`none-${item.port}`, []);
            try {
                const first = await generate(site, item.practices, extra);
                for (const title of item.noted) assert.ok(noteAbove(first.code, title), `a note sits right above ${title}`);
                const target = { key: "element:tfp312-note", page: "/", kind: "element", name: "Note", label: "Note" } as never;
                const source = composeGapTest(target, "await page.goto('/');");
                assert.match(source, /tfReadOnlyGuarded\(/, "the gap test calls the request guard");
                const unit = parseTestUnits(`test.describe('${GAP_DESCRIBE}', () => {\n${source}\n});`)[0];
                saveUnit(first.store, { key: unit.key, title: unit.title, describe: [GAP_DESCRIBE], source, writtenHash: hashOf(source), origin: "gap-writer", covers: "element:tfp312-note" });
                const second = await generate(site, item.practices, extra);
                assert.equal(helpers(second.code), helpers(first.code) + (item.helperAdded ? 1 : 0), item.helperAdded ? "the merge added the guard's helper" : "the template's own helper serves the gap test");
                const { units, refusal } = await plan(site, second.code);
                assert.equal(refusal, null);
                const sandboxed = units.filter((unit) => unit.kind === "sandbox").flatMap((unit) => parseTestUnits(unit.code).map((test) => test.title));
                assert.deepEqual(sandboxed, [unit.title], "only the gap test runs in the sandbox");
                for (const title of item.noted) assert.ok(noteAbove(second.code, title), `the note still sits right above ${title}`);
            } finally {
                delete process.env.MRONION_LIBRARY_PROMOTED_DIR;
            }
        });
    }
});

test("TFP-312: the executor's last guard refuses a host unit holding any part the server didn't record (a top-level statement, a describe's own statement, a test), markers or not; a recorded suite's host units all pass", async () => {
    const generated = `import { test, expect } from '@playwright/test';

test.use({ baseURL: 'http://site.test' });

test.describe('Functional Coverage', () => {
  // The describe's own helper.
  const tfLabel = (name: string) => name.trim();

  test('TFFN-001: the home page answers', async ({ page }) => {
    await page.goto('/');
  });

  // A gap test the split sends away, so the host's copy of this describe is written without it.
  test('gap test: the footer on /', { annotation: [{ type: 'gap-test', description: 'k1' }] }, async ({ page }) => {
    await page.goto('/');
  });

  test('TFFN-002: the heading reads', { annotation: { type: 'gate', description: 'interactive' } }, async ({ page }) => {
    await page.goto('/');
    expect(tfLabel(' a ')).toBe('a');
  });
});

test.describe('Page /about', () => {
  test('TFFN-003: about answers', async ({ page }) => {
    await page.goto('/about');
  });
});
`;
    const trusted = new Set(hostParts(generated));
    const units = splitSuite(generated, { trusted });
    assert.deepEqual(units.map((unit) => unit.kind), ["describe", "page", "serial", "sandbox"], "a host describe, a page, the serial group and the sandbox's unit");
    assert.equal(hostUnitRefusal(units, trusted), null, "the recorded suite's host units, each written without the tests sent elsewhere, all pass");

    // Units as a split that ignored the record would write them: each holds a part the server didn't write, and no marker.
    const host = units[0];
    const cases: Record<string, string> = {
        "a top-level statement": host.code.replace("test.use({ baseURL: 'http://site.test' });", "test.use({ baseURL: 'http://site.test' });\nconst escaped = 1;"),
        "a statement in the describe": host.code.replace("const tfLabel = (name: string) => name.trim();", "const tfLabel = (name: string) => name.trim();\n  const escaped = 1;"),
        "a test": host.code.replace("    await page.goto('/');\n  });", "    await page.goto('/');\n    const escaped = 1;\n  });"),
    };
    for (const [name, code] of Object.entries(cases)) {
        assert.ok(provenanceParts(code).some((part) => !trusted.has(part)), `${name}: a part the server didn't record`);
        assert.ok(!splitSuite(code).some((unit) => unit.kind === "sandbox"), `${name}: no marker for the old guard to find`);
    }
    const passed = Object.entries(cases).filter(([, code]) => hostUnitRefusal([{ ...host, code }, ...units.slice(1)], trusted) === null).map(([name]) => name);
    assert.deepEqual(passed, [], "each refused");
});

test("TFP-312 (review): a hand edit that only adds a comment is still a hand edit, wherever the comment sits, so it runs in the sandbox", () => {
    const generated = `import { test, expect } from '@playwright/test';

test.use({ baseURL: 'http://site.test' });

test.describe('Functional Coverage', () => {
  test('TFFN-001: the home page answers', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();
  });

  test('TFFN-002: the about page answers', async ({ page }) => {
    await page.goto('/about');
  });
});
`;
    const trusted = new Set(hostParts(generated));
    assert.deepEqual(splitSuite(generated, { trusted }).map((unit) => unit.kind), ["describe"], "as generated: on the host");
    const edits: Record<string, string> = {
        "at a line's end in a test": generated.replace("await page.goto('/');", "await page.goto('/'); // EDITED"),
        "inside a line": generated.replace("page.locator('h1')", "page.locator(/* EDITED */ 'h1')"),
        "on its own line in a test": generated.replace("    await page.goto('/about');", "    // EDITED\n    await page.goto('/about');"),
        "after a test's end, on its line": generated.replace("toBeVisible();\n  });", "toBeVisible();\n  }); // EDITED"),
        "on its own line above a test": generated.replace("  test('TFFN-002", "  // EDITED\n  test('TFFN-002"),
        "above a describe": generated.replace("test.describe('Functional", "// EDITED\ntest.describe('Functional"),
        "above a top-level statement": generated.replace("test.use(", "// EDITED\ntest.use("),
    };
    const onHost = Object.entries(edits)
        .filter(([, code]) => splitSuite(code, { trusted }).some((unit) => unit.kind !== "sandbox" && unit.code.includes("EDITED")))
        .map(([name]) => name);
    assert.deepEqual(onHost, [], "no comment-only edit stays on the host");
    // Whitespace alone is not an edit.
    const reindented = generated.replace("    await page.goto('/about');", "      await page.goto('/about');");
    assert.deepEqual(splitSuite(reindented, { trusted }).map((unit) => unit.kind), ["describe"]);
});
