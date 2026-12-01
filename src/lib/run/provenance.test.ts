/**
 * Phase 45, TFP-230 (owner decision 1, 2026-11-29): the server's record of the parts it generated.
 *
 * ISTQB techniques:
 * - error guessing for concurrency: generations recorded at once for one site (two runs started together) each land,
 *   none lost and none failing on another's temporary file.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/provenance.test.ts
 */
import assert from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-provenance-test-"));
const savedData = process.env.MRONION_DATA_DIR;
process.env.MRONION_DATA_DIR = join(scratch, "data");
after(() => {
    if (savedData === undefined) delete process.env.MRONION_DATA_DIR;
    else process.env.MRONION_DATA_DIR = savedData;
    rmSync(scratch, { recursive: true, force: true });
});

const { recordProvenance, trustedParts } = await import("./provenance.ts");
const { provenanceParts, splitSuite, SANDBOX_UNIT } = await import("./split.ts");

test("TFP-230 (owner decision, 2026-12-01): the server records only the parts the split puts on the host, so a bound model-written test is never trusted, even moved out of what marks it", async () => {
    const site = "http://127.0.0.1:4101/";
    const template = "test('home loads', async ({ page }) => { await page.goto('/'); });";
    const promoted = "test('library promoted.p1: home has a title', async ({ page }) => { await page.goto('/'); });";
    const gap = "test('gap test: the footer on /', { annotation: [{ type: 'gap-test', description: 'k1' }] }, async ({ page }) => { await page.goto('/'); });";
    const byDescribe = "test('checks the menu', async ({ page }) => { await page.goto('/menu'); });";
    const candidate = "test('candidate c1: the form on /', { annotation: [{ type: 'candidate', description: 'c1' }] }, async ({ page }) => { await page.goto('/'); });";
    const header = "import { test, expect } from '@playwright/test';\n\n";
    const suite = `${header}test.describe('Functional', () => {\n  ${template}\n  ${promoted}\n});\n\ntest.describe('Gap tests', () => {\n  ${gap}\n  ${byDescribe}\n});\n\ntest.describe('Candidate tests', () => {\n  ${candidate}\n});\n`;
    await recordProvenance(site, suite);
    const trusted = await trustedParts(site);
    const partOf = (source: string) => provenanceParts(source)[0];
    assert.ok(trusted.has(partOf(template)), "the template's test is the server's");
    const recorded = Object.entries({ promoted, gap, byDescribe, candidate }).filter(([, source]) => trusted.has(partOf(source))).map(([name]) => name);
    assert.deepEqual(recorded, [], "no model-written test the server bound is in its record");

    // The test marked only by its describe, moved unchanged into the template's describe: unrecorded, so the sandbox's.
    const moved = `${header}test.describe('Functional', () => {\n  ${template}\n  ${byDescribe}\n});\n`;
    const units = splitSuite(moved, { trusted });
    const hostWithIt = units.filter((unit) => unit.name !== SANDBOX_UNIT && unit.code.includes("checks the menu")).map((unit) => unit.name);
    assert.deepEqual(hostWithIt, [], "the moved test is in no host unit");
    assert.ok(units.find((unit) => unit.name === SANDBOX_UNIT)?.code.includes("checks the menu"), "it runs in the sandbox");
    assert.ok(units.some((unit) => unit.name !== SANDBOX_UNIT && unit.code.includes("home loads")), "the template's test stays on the host");
});

test("TFP-230: generations recorded at once for one site all land: none fails on another's temporary file, none is lost", async () => {
    const site = "http://127.0.0.1:4100/";
    const suites = Array.from({ length: 10 }, (_, index) => `import { test } from '@playwright/test';\ntest('t${index}', async () => {});\n`);
    const outcomes = await Promise.allSettled(suites.map((code) => recordProvenance(site, code)));
    assert.deepEqual(outcomes.filter((outcome) => outcome.status === "rejected").map((outcome) => String((outcome as PromiseRejectedResult).reason).slice(0, 200)), [], "every record written");
    const trusted = await trustedParts(site);
    const missing = suites.filter((code) => !provenanceParts(code).every((part) => trusted.has(part))).length;
    assert.equal(missing, 0, "every generation's parts are trusted");
});
