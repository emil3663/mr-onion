/**
 * Phase 34 (TFP-118): Option B's gap detection and merge.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/generate/gap-fill.test.ts
 */
import assert from "node:assert";
import { test } from "node:test";

const { findGapAreas, mergeLocalSuite, localModelSuiteTitle } = await import("./gap-fill.ts");
const { findTypeErrors } = await import("./validate.ts");

const TEMPLATE = "import { test, expect } from '@playwright/test';\ntest.use({ baseURL: 'http://x.test' });\ntest.describe('Functional Coverage', () => {\n  test('TFFU-001: loads', async ({ page }) => { await page.goto('/'); });\n});";

test("findGapAreas: in-scope areas with zero template tests, reliability never included", () => {
    assert.deepEqual(
        findGapAreas(["functional", "database", "reliability", "security"], { functional: 3, database: 0, reliability: 0, security: 2 }),
        ["database"]
    );
    assert.deepEqual(findGapAreas(["functional"], { functional: 1 }), []);
    assert.deepEqual(findGapAreas(["accessibility"], {}), ["accessibility"], "an area missing from the counts wrote nothing");
});

test("mergeLocalSuite: template kept whole; every @playwright/test import form dropped; one gap area gets its own block", () => {
    const local = [
        'import { test, expect } from "@playwright/test";',
        "import {test} from '@playwright/test'",
        "test.describe('Database', () => {",
        "  test('x', async ({ page }) => { await page.goto('/'); await expect(page.locator('body')).toBeVisible(); });",
        "});",
    ].join("\n");
    const merged = mergeLocalSuite(TEMPLATE, local, "mr-onion-qwen7b:latest", ["database"]);
    assert.ok(merged.startsWith(TEMPLATE));
    // Import statements, not mentions: since TFP-168 the model's page.goto adds tfGoto, whose type names @playwright/test.
    assert.equal((merged.match(/^\s*import\b[^\n]*@playwright\/test/gm) ?? []).length, 1, "only the template's import remains");
    assert.match(merged, /await tfGoto\(page, '\/'\)/, "the model's visit goes through tfGoto (TFP-168)");
    assert.match(merged, /test\.describe\('Local model \(mr-onion-qwen7b:latest\)', \{ annotation: \{ type: 'gate', description: 'interactive' \} \}, \(\) => \{\n    test\.skip\([^\n]+\);\n\n    test\.describe\('Database Coverage', \(\) => \{\n        test\.describe\('Database'/);
    assert.deepEqual(findTypeErrors(merged), []);
});

test("mergeLocalSuite: several gap areas are not forced under one area block", () => {
    const local = "test.describe('Security', () => {});\ntest.describe('Database', () => {});";
    const merged = mergeLocalSuite(TEMPLATE, local, "m", ["security", "database"]);
    assert.doesNotMatch(merged, /Security Coverage|Database Coverage/);
    assert.match(merged, /test\.describe\('Local model \(m\)', \{ annotation: \{ type: 'gate', description: 'interactive' \} \}, \(\) => \{\n    test\.skip\([^\n]+\);\n\n    test\.describe\('Security'/);
    assert.match(merged, /for the selected areas the template\n\/\/ generator left without tests: security, database/);
});

test("TFP-319 (finding 10): code that could leave the model's block, as the merge places it, is refused; code that stays is merged", async () => {
    const { ModelCodeOutsideBlock } = await import("./gap-fill.ts");
    const ways: Record<string, string> = {
        // Parses alone (a comment, then one string); the merge drops line 2, so the comment runs on and `});` closes.
        "a dropped import line that closed a comment": ["/*", "import */ ` from '@playwright/test';", "*/", "});", "});", "test('out', async () => {});", "test.describe('a', () => {", "test.describe('b', () => {", "//`"].join("\n"),
        "its own closing lines": "});\n});\ntest('out', async () => {});\ntest.describe('a', () => {\ntest.describe('b', () => {",
        "a comment it never closes": "test('in', async () => {});\n/*",
    };
    for (const [way, local] of Object.entries(ways)) {
        for (const areas of [["database"], ["security", "database"]] as const) {
            assert.throws(() => mergeLocalSuite(TEMPLATE, local, "m", areas), ModelCodeOutsideBlock, `${way}, ${areas.length} area(s)`);
        }
    }
    for (const areas of [["database"], ["security", "database"]] as const) {
        const kept = mergeLocalSuite(TEMPLATE, "/* a note */\ntest('in', async () => { const s = `});`; });", "m", areas);
        assert.deepEqual(findTypeErrors(kept), [], `a comment, and \`});\` inside a string, stay inside (${areas.length} area(s))`);
    }
});

test("TFP-319 (finding 10, code review): code the block runs as the file loads, which its test.skip doesn't reach, is refused; tests, hooks and helpers are merged", async () => {
    const { ModelCodeOutsideBlock } = await import("./gap-fill.ts");
    // On 4f3f7be, a statement in the block printed "MRONION_INTERACTIVE=0" from Playwright while the block's test was skipped.
    const atLoad: Record<string, string> = {
        "a statement in the block": "fetch('http://site.test/api/notes/1', { method: 'DELETE' });\ntest('x', async () => {});",
        "a declaration's initializer": "const gone = fetch('http://site.test/x');\ntest('x', async () => {});",
        "a describe's own statement": "test.describe('a', () => {\n  fetch('http://site.test/x');\n  test('x', async () => {});\n});",
        "a describe callback's default parameter": "test.describe('a', (x = fetch('http://site.test/x')) => {\n  test('x', async () => {});\n});",
        "a title computed at load": "test(String(fetch('http://site.test/x')), async () => {});",
        "a skip condition computed at load": "test.skip(Boolean(fetch('http://site.test/x')), 'r');\ntest('x', async () => {});",
        "a details getter": "test('x', { get annotation() { fetch('http://site.test/x'); return []; } }, async () => {});",
        "a details value that is a function": "test('x', { annotation: { type: 'a', description: { toString: () => String(fetch('http://site.test/x')) } } }, async () => {});",
        "a function named test": "const test = (title: string, fn: () => void) => fn();\ntest('x', () => { fetch('http://site.test/x'); });",
        "a class's static block": "class A { static { fetch('http://site.test/x'); } }\ntest('x', async () => {});",
        "a call that isn't test's": "expect(fetch('http://site.test/x')).toBeTruthy();",
        // Planning session, 2026-12-11: .only would focus a whole sandbox run on the model's own (skipped) tests.
        "test.only": "test.only('x', async () => {});",
        "test.describe.only": "test.describe.only('a', () => {\n  test('x', async () => {});\n});",
    };
    for (const [way, local] of Object.entries(atLoad)) {
        const named = way.endsWith(".only") ? `a call the block may not make: ${way}` : "runs when the file loads";
        assert.throws(() => mergeLocalSuite(TEMPLATE, local, "m", ["database"]), (error: Error) => error instanceof ModelCodeOutsideBlock && error.message.includes(named), way);
    }
    const typical = [
        "const NOTES = '/notes';",
        "const label = (text: string) => text.trim();",
        "test.use({ viewport: { width: 1280, height: 720 } });",
        "test.describe('Notes', () => {",
        "  test.describe.configure({ mode: 'serial' });",
        "  test.beforeEach(async ({ page }) => { await page.goto(NOTES); });",
        "  test('a note saves', { tag: '@db', annotation: [{ type: 'area', description: 'database' }] }, async ({ page }) => {",
        "    await expect(page.getByText(label(' Notes '))).toBeVisible();",
        "  });",
        "  test.skip(true, 'not on this site');",
        "});",
    ].join("\n");
    for (const areas of [["database"], ["security", "database"]] as const) {
        assert.deepEqual(findTypeErrors(mergeLocalSuite(TEMPLATE, typical, "m", areas)), [], `tests, hooks, helpers and a literal skip are merged (${areas.length} area(s))`);
    }
});

test("TFP-319 (planning session, 2026-12-11): a hook the block may hold never runs while its tests are skipped: a beforeAll's marker appears only with interactive tests on", { timeout: 5 * 60_000 }, async () => {
    const { runPlaywrightSpec } = await import("../../test-support/playwright-cli.ts");
    const { existsSync, mkdtempSync, readFileSync, rmSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-beforeall-"));
    try {
        const marker = join(dir, "marker.txt");
        // The marker's path reaches the suite through its environment, so no value is built into its code.
        const write = (text: "outer " | "nested ") => `(await import('node:fs')).appendFileSync(process.env.MRONION_TEST_MARKER!, '${text}');`;
        const local = `test.beforeAll(async () => { ${write("outer ")} });\ntest.describe('Notes', () => {\n  test.beforeAll(async () => { ${write("nested ")} });\n  test('a', async () => {});\n  test('b', async () => {});\n});`;
        const merged = mergeLocalSuite(TEMPLATE, local, "m", ["database"]);
        await runPlaywrightSpec(merged, "beforeall-off", ["--workers=1"], { MRONION_INTERACTIVE: "0", MRONION_TEST_MARKER: marker });
        assert.equal(existsSync(marker), false, "with interactive tests off, neither beforeAll ran");
        // The control: the same suite with the gate open writes the marker, so the probe sees a hook that runs.
        await runPlaywrightSpec(merged, "beforeall-on", ["--workers=1"], { MRONION_INTERACTIVE: "1", MRONION_TEST_MARKER: marker });
        assert.equal(readFileSync(marker, "utf8"), "outer nested ");
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("localModelSuiteTitle: the prefix the run report recognises", () => {
    assert.equal(localModelSuiteTitle("mr-onion-qwen7b:latest"), "Local model (mr-onion-qwen7b:latest)");
});

// --- GEN-43 (amended Decision 6) ---------------------------------------------

test("findGapAreas: an area the template inspected and found nothing to test in is not a gap", () => {
    const noForm = "Database: no form that saves visible text was found on the inspected pages";
    assert.deepEqual(findGapAreas(["database", "security"], { database: 0, security: 0 }, { database: noForm }), ["security"]);
});

test("mergeLocalSuite: the whole local block skips unless interactive tests are on, with a stated reason", () => {
    const merged = mergeLocalSuite(TEMPLATE, "test('x', async () => {});", "mr-onion-qwen7b:latest", ["database"]);
    const wrapper = merged.slice(merged.indexOf("test.describe('Local model"));
    const firstStatement = wrapper.split("\n")[1].trim();
    assert.equal(
        firstStatement,
        "test.skip(process.env.MRONION_INTERACTIVE !== '1', 'gap-fill test written by the local model (mr-onion-qwen7b:latest): it may submit forms on the live site, so it only runs when MRONION_INTERACTIVE=1 is set for the run');"
    );
    assert.ok(!TEMPLATE.includes("test.skip"), "the template's own tests are not touched by it");
    assert.deepEqual(findTypeErrors(merged), []);
});
