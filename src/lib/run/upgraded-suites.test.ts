/**
 * After an upgrade that changes how page text is written into a suite (mock/format.ts's TEXT_RULES), what the version
 * before left in the data folder isn't trusted as it was: its record of the code it generated, and the saved tests
 * nobody edited. A person's own edits are kept word for word.
 *
 * The data folder is made as 0.7.0 left it: the suite this version generates, with one test's text as 0.7.0 wrote it
 * for a page whose description holds a slash, saved and recorded without the rules' number.
 *
 * ISTQB technique: decision table. Conditions: who wrote the saved test's text last (0.7.0, a person), and what is run
 * (the suite 0.7.0 generated, still open in a browser; the site generated again).
 *   0.7.0's suite, run as it is          -> nothing of it on the host
 *   generated again, 0.7.0's own text    -> written again under these rules, on the host
 *   generated again, a person's edit     -> kept word for word, in the sandbox
 *   generated again, the page changed    -> reused: the saved test is the baseline, whatever version saved it
 *   generated again, unchanged text      -> reused
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/upgraded-suites.test.ts
 */
import assert from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { SiteSuiteManifest } from "../site-suites/store.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-upgraded-"));
const savedEnv = Object.fromEntries(["MRONION_DATA_DIR", "MRONION_OLLAMA_MODEL", "OPENAI_API_KEY"].map((key) => [key, process.env[key]]));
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
const { hashOf, siteFolderName } = await import("../site-suites/store.ts");
const { parseTestUnits, withId } = await import("../site-suites/units.ts");
const { trustedParts } = await import("./provenance.ts");
const { hostParts, hostUnitRefusal, splitSuite } = await import("./split.ts");

const MARK = "tfEarlier()";
const DESCRIPTION = `x/,${MARK},/x`;
const profile = JSON.parse(readFileSync(join(process.cwd(), "benchmarks/2026-10-14-tfp193-library/fixture-profile.json"), "utf8"));
profile.pages[0].metaDescription = DESCRIPTION;

type Body = { code: string; siteSuite: { store: string; reused: number; regenerated: number; generated: number; edited: number } };
async function generate(site: string): Promise<Body> {
    const outcome = await generateSuite({ baseUrl: site, description: "Check the shop.", selectedPractices: ["seo/content", "functional"], contentProfile: profile, autoInspect: false }, { models: false });
    assert.ok(outcome.ok);
    return outcome.body as Body;
}

const descriptionTest = (code: string) => parseTestUnits(code).find((unit) => unit.title === `keeps meta description stable for ${profile.pages[0].path}`)!;

/** The site's data folder as 0.7.0 left it, and the suite it gave. */
async function as070(site: string) {
    const { code, siteSuite } = await generate(site);
    const now = descriptionTest(code);
    const earlier = now.source.replace(/\/x\\\/,.*\/i\)/, `/${DESCRIPTION.replace(/[()]/g, "\\$&")}/i)`).replace("\\(\\)", "()");
    assert.ok(earlier.includes(`/x/,${MARK},/x/i`), "the description as 0.7.0 wrote it");
    const suite = code.replace(now.source, earlier);
    assert.notEqual(suite, code);

    const manifestFile = join(siteSuite.store, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as SiteSuiteManifest;
    delete manifest.textRules;
    const unit = manifest.units.find((item) => item.key === now.key)!;
    unit.writtenHash = hashOf(earlier);
    const file = join(siteSuite.store, "tests", unit.unit);
    writeFileSync(file, earlier, "utf8");
    writeFileSync(manifestFile, JSON.stringify(manifest), "utf8");
    writeFileSync(join(process.env.MRONION_DATA_DIR!, "provenance", `${siteFolderName(site)}.json`), JSON.stringify({ generations: [{ at: "2026-12-25T00:00:00.000Z", parts: hostParts(suite) }] }), "utf8");
    return { suite, earlier, file };
}

/** What a run of `code` puts on the host and in the sandbox, as executor.ts decides it. */
async function plan(site: string, code: string) {
    const trusted = await trustedParts(site);
    const units = splitSuite(code, { trusted });
    assert.equal(hostUnitRefusal(units, trusted), null);
    const text = (sandbox: boolean) => units.filter((unit) => (unit.kind === "sandbox") === sandbox).map((unit) => unit.code).join("\n");
    return { host: text(false), sandbox: text(true) };
}

test("a suite 0.7.0 generated, run after the upgrade without generating again: nothing of it runs on the host", async () => {
    const site = "http://127.0.0.1:4331";
    const { suite } = await as070(site);
    const { host, sandbox } = await plan(site, suite);
    assert.equal(host, "");
    assert.ok(sandbox.includes(MARK));
});

test("a test 0.7.0 saved, nobody edited: generated again, it is written under today's rules and runs on the host", async () => {
    const site = "http://127.0.0.1:4332";
    const { earlier, file } = await as070(site);
    const { code, siteSuite } = await generate(site);
    assert.ok(!code.includes(`/x/,${MARK}`), "0.7.0's text isn't in the suite");
    assert.notEqual(readFileSync(file, "utf8"), earlier, "nor in the saved test");
    assert.deepEqual([siteSuite.regenerated, siteSuite.generated, siteSuite.edited], [1, 0, 0], "counted as written again, and only it: the rest are reused");
    assert.ok(siteSuite.reused > 0);
    const { sandbox } = await plan(site, code);
    assert.equal(sandbox, "", "the whole suite is this version's own");

    const again = await generate(site);
    assert.deepEqual([again.siteSuite.regenerated, again.siteSuite.generated], [0, 0], "once: the next generation reuses it");
});

test("a test 0.7.0 saved and a person edited is kept word for word, and runs in the sandbox only", async () => {
    const site = "http://127.0.0.1:4333";
    const { earlier, file } = await as070(site);
    const edited = earlier.replace("await page.waitForLoadState('domcontentloaded');", "await page.waitForLoadState('load'); // mine");
    assert.notEqual(edited, earlier);
    writeFileSync(file, edited, "utf8");
    for (const time of ["first", "second"]) {
        const { code, siteSuite } = await generate(site);
        const kept = descriptionTest(code);
        assert.equal(kept.source, withId(edited, kept.id), `kept as it was, the ${time} time`);
        assert.equal(readFileSync(file, "utf8"), edited);
        assert.equal(siteSuite.edited, 1);
        const { host, sandbox } = await plan(site, code);
        assert.ok(!host.includes(MARK) && sandbox.includes(MARK), "in the sandbox, never on the host");
    }
});

test("a test 0.7.0 saved whose page has changed since is still the baseline: only text that got out of its place is written again", async () => {
    const site = "http://127.0.0.1:4334";
    await as070(site);
    const titleTest = (code: string) => parseTestUnits(code).find((unit) => unit.title === `keeps page title stable for ${profile.pages[0].path}`)!.source;
    const before = profile.pages[0].title;
    profile.pages[0].title = "Broken: 500 oops";
    try {
        const { code, siteSuite } = await generate(site);
        assert.ok(titleTest(code).includes(`toHaveTitle('${before}')`), "the test still expects the title it was saved with");
        assert.equal(siteSuite.regenerated, 1, "only the description's test is written again");
    } finally {
        profile.pages[0].title = before;
    }
});
