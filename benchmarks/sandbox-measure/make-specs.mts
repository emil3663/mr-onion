// TFP-231: builds the harness's committed stand-in specs from the product's own generators, so the bytes measured are
// the product's. Run once, by hand; its output (specs/ and specs/hashes.json) is committed, and harness.test.mts checks
// the committed bytes still equal what this builds. Stand-in specs carry no model markers (the design check's
// invariant 1): their titles and annotations are none of split.ts's.
//
//   node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types benchmarks/sandbox-measure/make-specs.mts
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gapSpec } from "@/lib/gap-writer/gap-run";
import { mockGenerate } from "@/lib/generate/mock";
import { normalizeContentRules, normalizeTestAuditMode } from "@/lib/generate/normalize";
import { REFUSED_HOST_PORT, SPECS_DIR, TOOLSHOP } from "./constants.mts";
import { sha256 } from "./rules.mts";

/** Stand-in tests: what a gap writer might write for the Toolshop, read-only, with no model marker. */
const STAND_INS = `
test.describe('Stand-in checks', () => {
  test('stand-in: the home page lists products from the API', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-test="product-name"]').first()).toBeVisible();
  });

  test('stand-in: a product page shows its name and price', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-test="product-name"]').first().click();
    await expect(page.locator('[data-test="product-name"]')).toBeVisible();
    await expect(page.locator('[data-test="unit-price"]')).toBeVisible();
  });

  test('stand-in: the sign-in page has its form', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
    await page.goto('/auth/login');
    await expect(page.locator('[data-test="email"]')).toBeVisible();
  });
});
`;

/** The one gap-check body, inside the product's guard, under a title and annotations that are no model marker's. */
const GAP_CHECK_TEST = `  test('stand-in check: the home page lists products', { annotation: [{ type: 'gate', description: 'read-only' }] }, async ({ page }) => {
    await tfReadOnlyGuarded(page, async () => {
      await page.goto('/');
      await expect(page.locator('[data-test="product-name"]').first()).toBeVisible();
    });
  });`;

/** Decision 7's one expected difference: a host outside the allowed set, a local server the harness starts. */
const REFUSED_HOST = `import { test, expect } from '@playwright/test';

test.use({ baseURL: '${TOOLSHOP}' });

test('stand-in: a host outside the allowed set answers', { annotation: { type: 'gate', description: 'read-only' } }, async ({ page }) => {
  await page.goto('http://localhost:${REFUSED_HOST_PORT}/');
  await expect(page.locator('body')).toContainText('TFP-231 refused-host server');
});
`;

/**
 * TFP-315 (owner ruling, 2026-12-05, option B): each request's own timing, from a requestfinished listener and
 * request.timing(), with no Playwright tracing (which records requests only with snapshots on). The same lines on both
 * sides; attached to each test's result, which both routes' reports keep. It sees the test's own `page` only: the
 * template's shared-visit tests open their own context, so they report none.
 */
export const REQUEST_LISTENER = `
// TFP-315: each request's own timing, recorded for the harness (diagnostic only; no Playwright tracing).
let tfpRequests: Array<Record<string, unknown>> = [];
test.beforeEach(async ({ page }) => {
  tfpRequests = [];
  const record = (request: import('@playwright/test').Request, failed?: string) => { const t = request.timing(); tfpRequests.push({ method: request.method(), url: request.url(), ...(failed === undefined ? {} : { failed }), startTime: t.startTime, requestStart: t.requestStart, responseStart: t.responseStart, responseEnd: t.responseEnd }); };
  page.on('requestfinished', (request) => record(request));
  page.on('requestfailed', (request) => record(request, request.failure()?.errorText ?? 'failed'));
});
test.afterEach(async ({}, testInfo) => {
  await testInfo.attach('tfp-315-requests', { body: JSON.stringify(tfpRequests), contentType: 'application/json' });
});
`;

/** TFP-315: the traced copies, each a stand-in spec with the listener lines added, on their own hash allow-list. */
export function buildTracedSpecs(): Record<string, string> {
    return { "run-pass.traced.spec.ts": `${buildSpecs()["run-pass.spec.ts"]}${REQUEST_LISTENER}` };
}

export function buildSpecs(): Record<string, string> {
    const template = mockGenerate(TOOLSHOP, "Check the site.", ["functional"], null, normalizeContentRules(undefined), normalizeTestAuditMode("fast"));
    return {
        "run-pass.spec.ts": `${template}${STAND_INS}`,
        "gap-check.spec.ts": gapSpec(TOOLSHOP, [GAP_CHECK_TEST]),
        "refused-host.spec.ts": REFUSED_HOST,
    };
}

if (process.argv[1]?.endsWith("make-specs.mts")) {
    const specs = buildSpecs();
    const hashes: Record<string, string> = {};
    for (const [name, text] of Object.entries(specs)) {
        writeFileSync(join(SPECS_DIR, name), text, "utf8");
        hashes[name] = sha256(text);
    }
    writeFileSync(join(SPECS_DIR, "hashes.json"), `${JSON.stringify(hashes, null, 2)}\n`, "utf8");
    const traced: Record<string, string> = {};
    for (const [name, text] of Object.entries(buildTracedSpecs())) {
        writeFileSync(join(SPECS_DIR, name), text, "utf8");
        traced[name] = sha256(text);
    }
    writeFileSync(join(SPECS_DIR, "traced-hashes.json"), `${JSON.stringify(traced, null, 2)}\n`, "utf8");
    console.log(hashes, traced);
}
