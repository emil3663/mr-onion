/**
 * Phase 42 (TFP-191, Decision 1's stale-test rule; owner decision, 2026-10-13): a
 * reused test that fails has its page read again; a changed page has its
 * type's tests regenerated and re-run, and only the re-run counts. Generated
 * through POST /api/generate and run through POST /api/run, on the
 * comparison fixture's /types shop, in a real browser.
 *
 * ISTQB technique: decision table. Conditions: whether the failing test was
 * reused from the site suite (or written by this generation), and whether its
 * page's structure changed since it was saved. One column each:
 *   reused, page changed (Subject becomes a list)    -> type regenerated and re-run; only the re-run is reported, and the report says why
 *   reused, page unchanged (a field turns read-only) -> the failure stands, as it is
 *   written by this generation, page changed         -> not read again: the failure stands
 * Gate: Phase 42 Gate A.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/site-suites/stale.test.ts
 */
import assert from "node:assert";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { RunReport, SiteSuiteRecord } from "../report/types.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-stale-"));
const savedEnv = { data: process.env.MRONION_DATA_DIR, runs: process.env.MRONION_RUNS_ROOT };
process.env.MRONION_RUNS_ROOT = join(scratch, "runs");

const generateRoute = await import("../../app/api/generate/route.ts");
const runRoute = await import("../../app/api/run/route.ts");
const { runJobs } = await import("../run/jobs.ts");
const { NextRequest } = await import("next/server");
const { startRecordedFixture } = await import("../../test-support/comparison-fixture.ts");
const { chromiumSkipReason } = await import("../../test-support/chromium.ts");
const { dockerSkipReason } = await import("../../test-support/docker.ts");
const { waitForSavedRun } = await import("../../test-support/saved-run.ts");
const { parseTestUnits } = await import("./units.ts");
const { describeSiteSuite } = await import("../report/site-suite-text.ts");
const needsChromium = await chromiumSkipReason();

const PATHS = ["types", "types/product/101", "types/product/102", "types/product/103", "types/category/tools", "types/category/garden", "types/account/login", "types/account/contact", "types/legal/privacy", "types/help/terms"];
const PRACTICES = ["functional", "accessibility", "seo"];
const ACCOUNT = "/types/account/:slug";

let fixture: Awaited<ReturnType<typeof startRecordedFixture>>;
let folder = 0;

before(async () => {
    if (!needsChromium) fixture = await startRecordedFixture();
});

after(async () => {
    await fixture?.close();
    for (const [key, value] of [["MRONION_DATA_DIR", savedEnv.data], ["MRONION_RUNS_ROOT", savedEnv.runs]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    rmSync(scratch, { recursive: true, force: true });
});

const post = (url: string, body: unknown) => new NextRequest(new URL(url), { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

async function generate() {
    const response = await generateRoute.POST(post("http://localhost/api/generate", { baseUrl: fixture.origin, description: "Check the shop.", selectedPractices: PRACTICES, contentRules: { paths: PATHS } }));
    assert.equal(response.status, 200);
    return (await response.json()) as { code: string; siteSuite: SiteSuiteRecord };
}

/** Runs the suite's tests of one page, as the app does, and waits for the finished run's report. */
async function runPage(generated: { code: string; siteSuite: SiteSuiteRecord }, path: string, started: (runId: string) => void = () => {}): Promise<RunReport> {
    const titles = parseTestUnits(generated.code).filter((unit) => unit.paths.includes(path)).map((unit) => (unit.id ? `${unit.id}: ${unit.title}` : unit.title));
    assert.ok(titles.length > 0, `tests on ${path}`);
    const response = await runRoute.POST(post("http://localhost/api/run", {
        code: generated.code,
        baseUrl: fixture.origin,
        selectedPractices: PRACTICES,
        description: "Check the shop.",
        includeTestTitles: titles,
        generation: { generatedBy: "template", gates: [], siteSuite: generated.siteSuite },
    }));
    assert.equal(response.status, 202);
    const { runId } = (await response.json()) as { runId: string };
    started(runId);
    await waitForSavedRun(runId, 300_000);
    const report = runJobs.get(runId)!.result!.report;
    assert.ok(report, runJobs.get(runId)!.result!.output);
    return report;
}

/** A fresh data folder, a suite saved on the clean site, and the suite a second generation reuses. */
async function reusedSuite() {
    process.env.MRONION_DATA_DIR = join(scratch, `data-${folder++}`);
    await fixture.control("/__fixture/defect?set=none");
    await generate();
    const second = await generate();
    assert.equal(second.siteSuite.generated, 0, "the second generation reuses every test");
    return second;
}

test("a reused test fails on a page whose structure changed: its type is regenerated and re-run, and only the re-run counts (TFP-191)", { skip: needsChromium }, async () => {
    const reused = await reusedSuite();
    const subject = parseTestUnits(reused.code).find((unit) => unit.title === "form element check: subject [Email] [input]");
    assert.ok(subject, "the saved suite checks the Subject text field");

    await fixture.control("/__fixture/defect?set=types-contact-subject-list");
    const report = await runPage(reused, "/types/account/contact");

    const recheck = report.generation?.siteSuite?.recheck;
    assert.ok(recheck, "the generation record carries the recheck");
    assert.equal(recheck.unchanged, 0);
    assert.equal(recheck.regenerations.length, 1);
    const [regeneration] = recheck.regenerations;
    assert.equal(regeneration.type, ACCOUNT);
    assert.deepEqual(regeneration.pages.map((page) => page.path), ["/types/account/contact"]);
    assert.match(regeneration.pages[0].before, /\[email,text,textarea\]/);
    assert.match(regeneration.pages[0].after, /\[email,select,textarea\]/);
    assert.ok(regeneration.failed.includes(`${subject.id}: ${subject.title}`), regeneration.failed.join(" | "));
    assert.ok(regeneration.rerun > 0);

    // Only the re-run's results: the stale Subject check is gone, its regenerated check (a list) passes,
    // and every contact test reported is the re-run's. The re-run's other failures are the page's own
    // (the WCAG scan's target size, the tab order of its inline labels), reported as the re-run found them.
    assert.ok(!report.execution.some((record) => record.title.endsWith("subject [Email] [input]")), "the stale Subject check's result is not reported");
    const list = report.execution.find((record) => record.title.includes("[select]"));
    assert.ok(list, report.execution.map((record) => record.title).join(" | "));
    assert.equal(list.status, "Passed", list.rawMessage);
    assert.equal(report.execution.length, regeneration.rerun);
    assert.equal(report.execution.filter((record) => record.status === "Failed").length, regeneration.failedAgain);
    assert.equal(report.execution.filter((record) => record.status === "Passed").length, regeneration.passed);
    assert.match(describeSiteSuite(report.generation!.siteSuite!), new RegExp(`${ACCOUNT.replace(/[/:]/g, "\\$&")} changed since its tests were saved \\(/types/account/contact: .* -> .*\\), so ${regeneration.failed.length} failing reused tests? .* regenerated from a fresh inspection and re-run: ${regeneration.passed} passed, ${regeneration.failedAgain} failed of ${regeneration.rerun}\\. Only the re-run's results are reported\\.`));
});

test("a stale re-check runs in a folder of its own under .playwright-runs, its tests execute, and the folder is removed after (TFP-222)", { skip: needsChromium }, async () => {
    const reused = await reusedSuite();
    await fixture.control("/__fixture/defect?set=types-contact-subject-list");
    // Every re-check folder seen while the run goes, with what it held when first seen.
    const root = join(process.cwd(), ".playwright-runs");
    const seen = new Map<string, { files: string[]; config: string }>();
    const watch = setInterval(() => {
        for (const entry of (() => { try { return readdirSync(root); } catch { return [] as string[]; } })()) {
            if (!entry.startsWith("recheck-") || seen.get(entry)?.files.some((file) => file.endsWith(".spec.ts"))) continue;
            try {
                const files = readdirSync(join(root, entry));
                seen.set(entry, { files, config: files.includes("playwright.config.ts") ? readFileSync(join(root, entry, "playwright.config.ts"), "utf8") : "" });
            } catch { /* removed between the two reads */ }
        }
    }, 20);
    let runId = "";
    let report: RunReport;
    try {
        report = await runPage(reused, "/types/account/contact", (id) => { runId = id; });
    } finally {
        clearInterval(watch);
    }
    const regeneration = report.generation?.siteSuite?.recheck?.regenerations[0];
    assert.ok(regeneration && regeneration.rerun > 0, "the re-check regenerated and re-ran tests");
    // Its tests executed: every contact result reported is the re-run's.
    assert.equal(report.execution.length, regeneration.rerun);
    assert.ok(regeneration.passed > 0, `${regeneration.passed} passed of ${regeneration.rerun}`);
    // One folder of its own, named for the run, holding its spec and a config whose testDir is the folder itself.
    const mine = [...seen].filter(([name]) => name.startsWith(`recheck-${runId}-`));
    assert.equal(mine.length, 1, [...seen.keys()].join(", ") || "no re-check folder seen");
    const [[name, held]] = mine;
    // TFP-230: the suite's host units, one file each, and none of the sandbox's.
    assert.ok(held.files.some((file) => /^regenerated-\d{3}-.+\.spec\.ts$/.test(file)), held.files.join(", "));
    assert.ok(!held.files.some((file) => file.includes("sandbox.spec.ts")), held.files.join(", "));
    assert.match(held.config, /testDir: '\.'/);
    // Removed after.
    assert.equal(existsSync(join(root, name)), false, `${name} removed`);
});

test("a reused test fails on a page whose structure did not change: the failure stands (TFP-191)", { skip: needsChromium }, async () => {
    const reused = await reusedSuite();
    await fixture.control("/__fixture/defect?set=types-quantity-readonly");
    const report = await runPage(reused, "/types/product/101");

    const failed = report.execution.filter((record) => record.status === "Failed");
    assert.ok(failed.some((record) => record.title.endsWith("form element check: 1 [Item 101] [input]")), failed.map((record) => record.title).join(" | "));
    const recheck = report.generation?.siteSuite?.recheck;
    assert.ok(recheck);
    assert.equal(recheck.failedReused, failed.length);
    assert.equal(recheck.unchanged, failed.length);
    assert.deepEqual(recheck.regenerations, []);
    assert.match(describeSiteSuite(report.generation!.siteSuite!), new RegExp(`${failed.length} failing reused tests? (is|are) on (a page|pages) that has not changed: reported as (it is|they are)\\.`));
});

test("a test this generation wrote fails on a changed page: it isn't read again, and the failure stands (TFP-191)", { skip: needsChromium }, async () => {
    process.env.MRONION_DATA_DIR = join(scratch, `data-${folder++}`);
    await fixture.control("/__fixture/defect?set=none");
    const first = await generate();
    assert.equal(first.siteSuite.firstRun, true);
    await fixture.control("/__fixture/defect?set=types-contact-subject-list");
    const report = await runPage(first, "/types/account/contact");

    assert.ok(report.execution.some((record) => record.status === "Failed" && record.title.endsWith("subject [Email] [input]")));
    assert.deepEqual(report.generation?.siteSuite?.recheck, { failedReused: 0, unchanged: 0, regenerations: [] });
});

test("TFP-230 (review, owner decision 1): a kept hand edit is never written to the stale re-check's host files", { skip: needsChromium }, async () => {
    await reusedSuite();
    // A person edits one saved test on the contact page; the next generation keeps it as they left it.
    const store = (await generate()).siteSuite.store;
    const manifest = JSON.parse(readFileSync(join(store, "manifest.json"), "utf8")) as { units: Array<{ unit: string; key: string; title: string }> };
    const contact = manifest.units.find((unit) => unit.key.includes("/types/account/contact") && !unit.title.includes("subject"));
    assert.ok(contact, "a saved test on the contact page");
    const file = join(store, "tests", contact.unit);
    const source = readFileSync(file, "utf8");
    const at = source.lastIndexOf("});");
    writeFileSync(file, `${source.slice(0, at)}  // EDITED-BY-HAND\n${source.slice(at)}`, "utf8");
    const withEdit = await generate();
    assert.ok(withEdit.code.includes("EDITED-BY-HAND"), "the edit is kept in the suite");

    await fixture.control("/__fixture/defect?set=types-contact-subject-list");
    const root = join(process.cwd(), ".playwright-runs");
    const hostFiles: string[] = [];
    const watch = setInterval(() => {
        for (const entry of (() => { try { return readdirSync(root); } catch { return [] as string[]; } })()) {
            if (!entry.startsWith("recheck-")) continue;
            try {
                for (const name of readdirSync(join(root, entry))) {
                    if (name.endsWith(".spec.ts")) hostFiles.push(readFileSync(join(root, entry, name), "utf8"));
                }
            } catch { /* removed between the reads */ }
        }
    }, 20);
    let report: RunReport;
    try {
        report = await runPage(withEdit, "/types/account/contact");
    } finally {
        clearInterval(watch);
    }
    assert.ok((report.generation?.siteSuite?.recheck?.regenerations[0]?.rerun ?? 0) > 0, "the re-check ran");
    assert.ok(hostFiles.length > 0, "its host files were seen");
    assert.ok(!hostFiles.some((code) => code.includes("EDITED-BY-HAND")), "the edited test isn't in a host file the re-check runs");
});

// TFP-319 (finding 11, the owner's ruling on part 4's code review): the re-check re-runs on the host only the server's
// own tests (stale-recheck.ts). A gap test of the stale type keeps its sandbox result only while it's still in the
// suite; one the re-check retires (TFP-194: its own page changed) loses it, so the report matches the suite it saves.
test("TFP-319 (finding 11): a gap test the stale re-check retires from the site suite has no result left in the report", { skip: needsChromium || dockerSkipReason(), timeout: 600_000 }, async () => {
    const { composeGapTest } = await import("../gap-writer/gap-run.ts");
    const { GAP_DESCRIBE } = await import("../gap-writer/write.ts");
    const { hashOf, unitFileName } = await import("./store.ts");
    const reused = await reusedSuite();
    // A gap test the writer saved for the contact page, as write.ts saves one.
    const store = reused.siteSuite.store;
    const manifest = JSON.parse(readFileSync(join(store, "manifest.json"), "utf8")) as { units: unknown[] };
    const source = composeGapTest({ key: "element:contact-tfp319", page: "/types/account/contact", kind: "element", name: "Contact", label: "Contact" } as never, "await page.goto('/types/account/contact');");
    const unit = parseTestUnits(`test.describe('${GAP_DESCRIBE}', () => {\n${source}\n});`)[0];
    const file = unitFileName(unit.key);
    writeFileSync(join(store, "tests", file), source, "utf8");
    manifest.units.push({ unit: file, key: unit.key, describe: [GAP_DESCRIBE], title: unit.title, type: ACCOUNT, writtenHash: hashOf(source), writtenAt: new Date().toISOString(), origin: "gap-writer", covers: "element:contact-tfp319" });
    writeFileSync(join(store, "manifest.json"), JSON.stringify(manifest), "utf8");
    const withGap = await generate();
    assert.ok(withGap.code.includes(unit.title), "the suite carries the gap test");

    await fixture.control("/__fixture/defect?set=types-contact-subject-list");
    let runId = "";
    const report = await runPage(withGap, "/types/account/contact", (id) => (runId = id));
    assert.ok((report.generation?.siteSuite?.recheck?.regenerations.length ?? 0) > 0, "the contact type was found stale and re-checked");
    const shown = `${report.execution.map((record) => `${record.title}: ${record.status}`).join(" | ")} | output: ${runJobs.get(runId)?.result?.output.slice(-1500)}`;
    assert.match(runJobs.get(runId)?.result?.output ?? "", /the model-written tests ran in the Docker sandbox/, `the gap test ran in the sandbox: ${shown}`);
    const after = JSON.parse(readFileSync(join(store, "manifest.json"), "utf8")) as { units: Array<{ key: string }> };
    assert.equal(after.units.some((entry) => entry.key === unit.key), false, "the re-check retired the gap test from the site suite (TFP-194)");
    assert.equal(report.execution.find((record) => record.title.endsWith(unit.title)), undefined, `the retired gap test's result is gone: ${shown}`);
});
