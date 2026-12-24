import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { setting } from "../../src/lib/settings";
import { writeSampleRun, writeUnreadableRun, type SampleRun } from "../../src/test-support/sample-runs";
import { slowProxy } from "../../src/test-support/slow-proxy";

// Phase 49 (TFP-327, Decision 6, the wireframes as items 33 and 34 changed them, items 14, 17, 26 and 28 to 35,
// Acceptance Criteria 4): the evidence clean-up's screens in the real app, on the regression suite's temporary runs
// folder (playwright.regression.config.ts). Each test seeds saved runs there, as persistRunJob leaves them, and removes
// them after; approving and clearing happen only there. The states:
//   item 33: the Run page shows nothing; Site lookup before a search: one line under the search box, no card, no
//            numbers; "Review" opens the card, focus on it; after a search the card comes last; the lookup window
//            opened from the Run page is the same; the line goes once approved and after "Not now"
//   2  the card, waiting                                          -> its rows; reload keeps it; no address in a reply
//   3  approved (item 34)                                         -> removed on disk, "On", "Runs by itself ..."
//   4-6 a site's Saved evidence, the warning, afterwards           -> second click, focus, names, reports kept
//   7  nothing to remove; a refused or partly failed clean-up     -> says so; an alert beside its button
//   item 29: runs or evidence that couldn't be read, stopped early, a run going, the set changed
//   items 31 and 35: no answer isn't "nothing was removed" or "nothing was changed"
//   item 28: approved and a day due, a real run from the app      -> old evidence gone
//   item 17: "Not now", kept by the server until it restarts      -> last, as nothing in the suite can undo it

const runsRoot = setting("RUNS_ROOT");
const SHOP = "https://evidence-shop.example.com";
const EMPTY = "https://evidence-empty.example.com";
const LOCAL_APP = "http://127.0.0.1:3001";
const DAY = 24 * 60 * 60 * 1000;
const approvalFile = () => join(runsRoot!, "evidence-cleanup.json");

/** Only the runs folder inside the regression config's own temporary data folder, never a real one. */
function ownRegressionRuns(dir: string | undefined): boolean {
    if (!dir) return false;
    const full = resolve(dir);
    return full.startsWith(resolve(tmpdir()) + sep) && basename(dirname(full)).startsWith("mr-onion-regression-data-");
}

const seeded: string[] = [];
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();
async function seed(spec: Omit<SampleRun, "finishedAt"> & { daysOld?: number; finishedAt?: string }) {
    const folder = await writeSampleRun(runsRoot!, { site: SHOP, ...spec, finishedAt: spec.finishedAt ?? daysAgo(spec.daysOld ?? 40) });
    seeded.push(folder);
    return folder;
}
async function seedUnreadable() {
    const folder = await writeUnreadableRun(runsRoot!);
    seeded.push(folder);
    return folder;
}
const failing = (title: string) => ({ title, status: "Failed" as const, file: "on disk" as const });
const evidenceThere = (folder: string) => existsSync(join(runsRoot!, folder, "evidence"));
const recordThere = (folder: string) => existsSync(join(runsRoot!, folder, "run.json"));

/** Three old runs failing one test: the newest keeps its evidence (the rule), the two older are what goes. */
async function seedThreeRepeats(title = "checkout: the card form shows its errors") {
    const older = [await seed({ daysOld: 60, tests: [failing(title)] }), await seed({ daysOld: 50, tests: [failing(title)] })];
    const newest = await seed({ daysOld: 40, tests: [failing(title)] });
    return { older, newest };
}

async function writeApproval(approval: { state: "on" | "off"; approvedAt: string; lastCleanup: Record<string, unknown> | null }) {
    await mkdir(runsRoot!, { recursive: true });
    await writeFile(approvalFile(), JSON.stringify({ version: 1, ...approval }, null, 2));
}
const lastCleanup = (at: string, extra: Record<string, unknown> = {}) => ({
    at, clearedRuns: 2, clearedBytes: 2000, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0, notRead: 0, evidenceUnreadable: 0, marked: 0, ...extra,
});

test.beforeEach(async () => {
    expect(ownRegressionRuns(runsRoot), `the spec only touches the regression config's own temporary runs folder, not ${runsRoot}`).toBe(true);
    for (const folder of seeded.splice(0)) await rm(join(runsRoot!, folder), { recursive: true, force: true });
    await rm(approvalFile(), { force: true });
});

test.afterAll(async () => {
    if (!ownRegressionRuns(runsRoot)) return;
    for (const folder of seeded.splice(0)) await rm(join(runsRoot!, folder), { recursive: true, force: true });
    await rm(approvalFile(), { force: true });
});

/** Every reply behind the card, the notice and a site's evidence, kept to check for addresses (Decision 6, AC4). */
function repliesOf(page: Page) {
    const bodies: string[] = [];
    page.on("response", (response) => {
        if (new URL(response.url()).pathname.startsWith("/api/evidence-cleanup")) void response.text().then((text) => bodies.push(text), () => undefined);
    });
    return bodies;
}

const card = (page: Page | Locator) => page.getByRole("region", { name: "Clean up old evidence, all sites" });
/** Item 33: the line under the search box, while the first approval waits; "Review" opens the card. */
const LINE = "Old evidence from all sites can be cleaned up.";
/** Item 33: the card shows only after a search (or "Review"): /sites with a site searched that has nothing saved. */
const SEARCHED = `/sites?url=${encodeURIComponent(EMPTY)}`;
const row = (where: Locator, name: string) => where.getByRole("definition").filter({ has: where.page().locator(`xpath=preceding-sibling::dt[1][normalize-space(.)="${name}"]`) });

async function lookUp(page: Page | Locator, url: string): Promise<Locator> {
    await page.getByLabel("Site URL").fill(url);
    await page.getByRole("button", { name: "Look up" }).click();
    const results = page.getByRole("region", { name: "Results" });
    await expect(results.getByRole("heading", { level: 2, name: new URL(url).origin })).toBeVisible();
    return results;
}

/** The run form's Base URL, filled as soon as it is there, hydrated or not. Before D53's fix (TFP-306) hydration wrote
 *  the default in as well ("http://127.0.0.1:3001/http://localhost:3000"): the first case of a cold run, its page
 *  loaded through the slow proxy, saw it every time, so this waited for hydration. It no longer does, so a fill that
 *  lands before hydration here can also catch D53 coming back; header-ui's D53 cases are the ones that always do. */
async function fillBaseUrl(page: Page, value: string) {
    const field = page.getByLabel("Base URL");
    await field.fill(value);
    await expect(field).toHaveValue(value);
}

/** A real Standard run of the local app, from the run page, as the site lookup's spec makes one; resolves once it ends. */
async function realRunFromTheApp(page: Page) {
    await page.goto("/");
    await fillBaseUrl(page, `${LOCAL_APP}/`);
    await page.getByLabel("What do you want to test?").fill("Create SEO and usability coverage for the Mr Onion landing page including metadata, heading structure, canonical signals, and crawler files.");
    await expect(page.getByText(/\d+ active/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Generate test suite" }).click();
    const suitePanel = page.locator("section").filter({ has: page.getByRole("button", { name: /Generated Suite Review the generated Playwright code/i }) }).first();
    await expect(suitePanel.getByText("generated_test.spec.ts")).toBeVisible({ timeout: 60_000 });
    await suitePanel.getByRole("button", { name: "Run suite" }).first().click();
    // Going once the server has its id ("Stop run" needs it): a count answered before then says no run is going, as
    // item 29's case once saw, the second tab's count answered as the run was still being sent.
    await expect(page.getByRole("button", { name: "Stop run" })).toBeEnabled({ timeout: 30_000 });
    return {
        finished: () => expect(page.getByText("Release readiness at a glance")).toBeVisible({ timeout: 180_000 }),
    };
}

/** The card's top below the bottom of what it must follow. */
async function below(lower: Locator, upper: Locator) {
    const [low, up] = [await lower.boundingBox(), await upper.boundingBox()];
    expect(low!.y, "below").toBeGreaterThanOrEqual(up!.y + up!.height);
}
const SIZE = /\d(\.\d)? (B|KB|MB|GB)\b/;

test("item 33: the Run page shows nothing about the clean-up, even while the first approval waits", async ({ page }) => {
    await seedThreeRepeats();
    const asked = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/evidence-cleanup", { timeout: 5_000 }).catch(() => null);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Generate test suite" })).toBeVisible();
    expect(await asked, "the Run page doesn't ask for the clean-up's preview").toBeNull();
    await expect(page.getByText(/old (test )?evidence/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Review/ })).toHaveCount(0);
});

test("item 33: Site lookup before a search has the line under the search box, no card and no numbers; 'Review' opens the card with focus on it", async ({ page }) => {
    const replies = repliesOf(page);
    const { older, newest } = await seedThreeRepeats();
    const pinned = await seed({ daysOld: 70, pinned: true, tests: [failing("search: results load")] });
    await page.goto("/sites");
    const line = page.getByText(LINE);
    await expect(line).toBeVisible();
    await below(line, page.getByRole("search", { name: "Site lookup" }));
    await expect(card(page)).toHaveCount(0);
    expect(await page.locator("main").innerText(), "no numbers before a search").not.toMatch(SIZE);

    await page.getByRole("button", { name: "Review", exact: true }).click();
    const shown = card(page);
    await expect(shown.getByRole("heading", { name: "Clean up old evidence, all sites" })).toBeFocused();
    await expect(shown.getByText("Videos, traces and screenshots more than 30 days old, from every site you've tested. Reports and history always stay.")).toBeVisible();
    await expect(row(shown, "Would be removed")).toHaveText("2 runs, 2.0 KB");
    await expect(row(shown, "Kept, newest evidence of a failure not shown fixed")).toHaveText("1 run, 1.0 KB");
    await expect(row(shown, "Kept, pinned")).toHaveText("1 run");
    await expect(shown.getByText("After this, it runs by itself at most once a day, after a run. This can't be undone.")).toBeVisible();
    await expect(shown.getByRole("button", { name: "Clean up now and keep it on" })).toBeEnabled();
    await expect(shown.getByRole("button", { name: "Not now" })).toBeEnabled();
    await below(shown, page.getByRole("search", { name: "Site lookup" }));
    await page.reload();
    await expect(page.getByText(LINE)).toBeVisible();
    await expect(card(page)).toHaveCount(0);

    // Nothing was removed by looking; AC4: no reply behind the line or the card names a site.
    for (const folder of [...older, newest, pinned]) expect(evidenceThere(folder), folder).toBe(true);
    expect(replies.length).toBeGreaterThan(0);
    for (const body of replies) expect(body).not.toContain("evidence-shop.example.com");
});

test("item 33: after a search the card comes last, below the site searched, and 'Review' moves focus to it", async ({ page }) => {
    await seedThreeRepeats();
    await page.goto("/sites");
    const results = await lookUp(page, SHOP);
    const shown = card(page);
    await expect(row(shown, "Would be removed")).toHaveText("2 runs, 2.0 KB");
    await expect(results.getByRole("heading", { name: "Saved evidence for this site" })).toBeVisible();
    await below(shown, results);
    await expect(page.getByText(LINE)).toBeVisible();
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await expect(shown.getByRole("heading", { name: "Clean up old evidence, all sites" })).toBeFocused();
});

test("item 33: the lookup window opened from the Run page has the same layout", async ({ page }) => {
    await seedThreeRepeats();
    await page.goto("/");
    // The window opens on the run form's site, already searched (Decision 1; an empty Base URL falls back to its
    // default, so it is never opened before a search): the line under the search box, then the site, then the card.
    await fillBaseUrl(page, SHOP);
    await page.getByRole("button", { name: "This site's confirmation and settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Site lookup" });
    let results = dialog.getByRole("region", { name: "Results" });
    await expect(results.getByRole("heading", { level: 2, name: new URL(SHOP).origin })).toBeVisible();
    await expect(dialog.getByText(LINE)).toBeVisible();
    await below(results, dialog.getByText(LINE));
    await below(card(dialog), results);
    await expect(results.getByRole("heading", { name: "Saved evidence for this site" })).toBeVisible();
    await expect(row(card(dialog), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    await dialog.getByRole("button", { name: "Review", exact: true }).click();
    await expect(card(dialog).getByRole("heading", { name: "Clean up old evidence, all sites" })).toBeFocused();
    // Another search in the window keeps the card last.
    results = await lookUp(dialog, EMPTY);
    await below(card(dialog), results);
});

test("wireframe 3: 'Clean up now and keep it on' removes what the card showed, then reads On, after a reload too; 'Turn off' stays off", async ({ page }) => {
    const { older, newest } = await seedThreeRepeats();
    await page.goto(SEARCHED);
    const shown = card(page);
    await shown.getByRole("button", { name: "Clean up now and keep it on" }).click();

    await expect(shown.getByRole("status")).toHaveText("Cleaned up: 2 runs, 2.0 KB removed.");
    await expect(shown.getByText(/^Runs by itself, at most once a day\. Last cleaned \d{4}-\d{2}-\d{2}: 2 runs, 2\.0 KB removed\.$/)).toBeVisible();
    for (const folder of older) {
        expect(evidenceThere(folder), `${folder}'s evidence`).toBe(false);
        expect(recordThere(folder), `${folder}'s report`).toBe(true);
    }
    expect(evidenceThere(newest), "the newest evidence of an unfixed failure").toBe(true);
    await page.reload();
    await expect(card(page).getByText(/^Runs by itself, at most once a day\. Last cleaned \d{4}-\d{2}-\d{2}: 2 runs, 2\.0 KB removed\.$/)).toBeVisible();

    // Item 34: on, the card can't be misread: an "On" label, what it does by itself, and what the button turns off.
    await expect(card(page).getByText("On", { exact: true })).toBeVisible();
    await expect(page.getByText(LINE), "the line is gone once approved").toHaveCount(0);
    await card(page).getByRole("button", { name: "Turn off automatic clean-up", exact: true }).click();
    await expect(card(page).getByRole("status")).toHaveText("Turned off.");
    await expect(card(page).getByRole("status")).toBeFocused();
    await expect(card(page).getByText("The clean-up is off.")).toBeVisible();
    await expect(card(page).getByText("On", { exact: true })).toHaveCount(0);
    expect(JSON.parse(await readFile(approvalFile(), "utf8")).state).toBe("off");
    await page.reload();
    await expect(card(page).getByText("The clean-up is off.")).toBeVisible();
    // Off asks again, as waiting does; with the old repeats gone, nothing is old enough, so it offers "Turn it on".
    await expect(card(page).getByText("There's nothing to remove right now.")).toBeVisible();
    await expect(card(page).getByRole("button", { name: "Turn it on" })).toBeVisible();
    // Off isn't "waiting": no line under the search box.
    await expect(page.getByText(LINE)).toHaveCount(0);
});

test("item 29: a set changed since the card was shown removes nothing and shows the new numbers", async ({ page }) => {
    const { older, newest } = await seedThreeRepeats();
    await page.goto(SEARCHED);
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    const another = await seed({ daysOld: 45, tests: [failing("checkout: the card form shows its errors")] });
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();

    await expect(card(page).getByRole("alert")).toHaveText("This has changed since you opened it, so nothing was removed. Here are the new numbers.");
    await expect(row(card(page), "Would be removed")).toHaveText("3 runs, 3.0 KB");
    for (const folder of [...older, newest, another]) expect(evidenceThere(folder), folder).toBe(true);
    expect(existsSync(approvalFile()), "nothing was approved").toBe(false);
});

test("wireframe 7: with nothing old enough the card says so and still offers to turn the clean-up on; there is no line under the search box", async ({ page }) => {
    await seed({ daysOld: 3, tests: [failing("checkout: the card form shows its errors")] });
    await page.goto(SEARCHED);
    await expect(card(page).getByText("There's nothing to remove right now.")).toBeVisible();
    await expect(page.getByText(LINE)).toHaveCount(0);
    await card(page).getByRole("button", { name: "Turn it on" }).click();
    await expect(card(page).getByText(/^Runs by itself, at most once a day\. Last cleaned \d{4}-\d{2}-\d{2}: 0 runs, 0 B removed\.$/)).toBeVisible();
    expect(JSON.parse(await readFile(approvalFile(), "utf8")).state).toBe("on");
});

test("item 29: runs that couldn't be read hold the clean-up back, and evidence that couldn't be read is said", async ({ page }) => {
    await seedThreeRepeats();
    await seedUnreadable();
    await seed({ daysOld: 40, tests: [failing("cart: the quantity updates")], unreadableEvidence: true });
    await page.goto(SEARCHED);
    await expect(card(page).getByText("1 saved run couldn't be read, so nothing is cleared for now.")).toBeVisible();
    await expect(card(page).getByText("1 run is kept because its evidence couldn't be read.")).toBeVisible();
    await expect(card(page).getByRole("button", { name: "Clean up now and keep it on" })).toHaveCount(0);
    await expect(card(page).getByRole("button", { name: "Not now" })).toBeVisible();
    // Item 31: with runs unread, every row would read 0, which looks like an answer: the table and "After this" go.
    await expect(card(page).getByText("Would be removed")).toHaveCount(0);
    await expect(card(page).getByText(/^After this, it runs by itself/)).toHaveCount(0);
});

test("item 29 and wireframe 7: an approved clean-up that stopped early, or left files, says so", async ({ page }) => {
    await writeApproval({ state: "on", approvedAt: daysAgo(2), lastCleanup: lastCleanup(daysAgo(1), { stoppedEarly: "A run started, so the clean-up stopped; it carries on once runs have finished.", notCleared: { runs: 1, bytes: 1500 } }) });
    await page.goto(SEARCHED);
    await expect(card(page).getByText("Stopped when a run started: 2 runs, 2.0 KB removed so far. It carries on after the next run.")).toBeVisible();
    await expect(card(page).getByText("1 run, 1.5 KB couldn't be removed. The next clean-up tries again.")).toBeVisible();
    await expect(card(page).getByRole("button", { name: "Turn off automatic clean-up", exact: true })).toBeVisible();
});

test("item 29: a clean-up stopped for another reason gives that reason, not a run's", async ({ page }) => {
    await writeApproval({ state: "on", approvedAt: daysAgo(2), lastCleanup: lastCleanup(daysAgo(1), { stoppedEarly: "The clean-up was turned off, so it stopped; the rest stays." }) });
    await page.goto(SEARCHED);
    await expect(card(page).getByText("Stopped early: 2 runs, 2.0 KB removed so far. The clean-up was turned off, so it stopped; the rest stays.")).toBeVisible();
    await expect(card(page).getByText(/Stopped when a run started/)).toHaveCount(0);
});

test("wireframe 7: a partly failed clean-up is an alert beside its button, with how much was cleared and how much wasn't", async ({ page }) => {
    // The API's answer is stood in for here, and only here. A partly failed clean-up needs a file held open for longer
    // than the delete's retries: on Windows a held file's delete waits until it is let go (122 s measured, 2026-12-22,
    // with the file held for 120 s), so the real case can't be made in a test's time. That answer is proven against
    // the disk by retention-disk.test.ts's attack 8; this proves the screen shows it, beside the button pressed.
    await seedThreeRepeats();
    await page.route("**/api/evidence-cleanup", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.fulfill({
            json: { outcome: "cleaned", result: { clearedRuns: 1, clearedBytes: 1000, notCleared: { runs: 1, bytes: 1000 }, recordsNotMarked: 0, notRead: 0, evidenceUnreadable: 0, marked: 0 }, preview: null },
        });
    });
    await page.goto(SEARCHED);
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();
    await expect(card(page).getByRole("status")).toHaveText("Cleaned up: 1 run, 1.0 KB removed.");
    await expect(card(page).getByTestId("cleanup-actions").getByRole("alert")).toHaveText("1 run, 1.0 KB removed; 1 run, 1.0 KB couldn't be removed. The next clean-up tries again.");
});

test("wireframes 4 to 6, items 26 and 29: a site's evidence is cleared after a warning that names its failures, on the second click", async ({ page }) => {
    const replies = repliesOf(page);
    const titles = ["account: the address saves", "cart: the quantity updates", "checkout: the card form shows its errors", "login: it remembers the user", "search: results load"];
    const runs = [];
    for (const [index, title] of titles.entries()) runs.push(await seed({ daysOld: 5 + index, tests: [failing(title)] }));
    // Item 26: an undated run is cleared with its site, and its failure is named.
    runs.push(await seed({ finishedAt: "not a date", tests: [failing("banner: the offer shows")] }));
    const pinned = await seed({ daysOld: 9, pinned: true, tests: [failing("wishlist: an item stays")] });
    await seedUnreadable();

    await page.goto(SEARCHED);
    const results = await lookUp(page, `${SHOP}/shop`);
    const section = results.getByRole("region", { name: "Saved evidence" });
    await expect(section.getByText("6 runs with videos, traces or screenshots, 6.0 KB.")).toBeVisible();
    await expect(section.getByText("1 pinned run is skipped.")).toBeVisible();

    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    const confirm = section.getByRole("button", { name: "Clear: yes, remove 6.0 KB" });
    await expect(confirm).toBeFocused();
    await expect(section.getByText("6 failures on this site aren't shown fixed. Their videos and traces will be gone for good.")).toBeVisible();
    const named = section.getByRole("list", { name: "Failures not shown fixed" }).getByRole("listitem");
    // Named as the API names them: the title and its browser.
    await expect(named).toHaveText(["account: the address saves (chromium)", "banner: the offer shows (chromium)", "cart: the quantity updates (chromium)"]);
    await section.getByRole("button", { name: "Show all 6" }).click();
    await expect(named).toHaveCount(6);
    await expect(named.filter({ hasText: "search: results load (chromium)" })).toHaveCount(1);
    await expect(section.getByText("1 saved run couldn't be read, so this list may be missing failures.")).toBeVisible();
    await expect(section.getByText("The 7 reports for this site stay.")).toBeVisible();
    for (const folder of runs) expect(evidenceThere(folder), `the first click removes nothing: ${folder}`).toBe(true);

    await section.getByRole("button", { name: "Keep it" }).click();
    await expect(section.getByRole("button", { name: "Clear this site's evidence" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(confirm).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(section.getByRole("status")).toHaveText("Evidence cleared: 6 runs, 6.0 KB.");
    await expect(section.getByRole("status")).toBeFocused();
    for (const folder of runs) {
        expect(evidenceThere(folder), `${folder}'s evidence`).toBe(false);
        expect(recordThere(folder), `${folder}'s report`).toBe(true);
    }
    expect(evidenceThere(pinned), "the pinned run").toBe(true);
    await page.reload();
    const again = page.getByRole("region", { name: "Results" }).getByRole("region", { name: "Saved evidence" });
    await expect(again.getByText("No saved evidence to clear for this site. Its 7 reports are kept.")).toBeVisible();
    await expect(again.getByText("1 pinned run is skipped.")).toBeVisible();
    for (const body of replies) expect(body).not.toContain("evidence-shop.example.com");
});

test("wireframe 6: a site with reports and no saved evidence says so", async ({ page }) => {
    await seed({ site: EMPTY, daysOld: 3, tests: [{ title: "home: loads", status: "Passed" }] });
    await seed({ site: EMPTY, daysOld: 50, tests: [{ title: "home: loads", status: "Passed" }] });
    await page.goto(SEARCHED);
    const results = await lookUp(page, EMPTY);
    await expect(results.getByRole("region", { name: "Saved evidence" }).getByText("No saved evidence for this site. Its 2 reports are kept.")).toBeVisible();
    await expect(results.getByRole("button", { name: "Clear this site's evidence" })).toHaveCount(0);
});

test("wireframe 7: a site's clear refused by the API is an alert beside its button, in its words, and nothing goes", async ({ page }) => {
    const first = await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    const second = await seed({ daysOld: 6, tests: [failing("search: results load")] });
    await page.goto(SEARCHED);
    const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await expect(section.getByRole("button", { name: /^Clear: yes, remove / })).toBeFocused();
    // A run the warning counted is gone before the second click: the API refuses the whole request.
    await rm(join(runsRoot!, second), { recursive: true, force: true });
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByTestId("site-evidence-actions").getByRole("alert")).toHaveText("This site's saved runs have changed, so nothing was removed. Look again before clearing.");
    await expect(section.getByRole("button", { name: "Clear this site's evidence" }), "focus goes back to the first button").toBeFocused();
    expect(evidenceThere(first), "nothing was cleared").toBe(true);
});

test("wireframe 7: a refused clear that leaves nothing to clear keeps focus in the section, on its status line", async ({ page }) => {
    const only = await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    await page.goto(SEARCHED);
    const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await expect(section.getByRole("button", { name: /^Clear: yes, remove / })).toBeFocused();
    // The only run the warning counted is gone before the second click: refused, and the re-read finds nothing left.
    await rm(join(runsRoot!, only), { recursive: true, force: true });
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByTestId("site-evidence-actions").getByRole("alert")).toHaveText("This site's saved runs have changed, so nothing was removed. Look again before clearing.");
    await expect(section.getByRole("button", { name: "Clear this site's evidence" })).toHaveCount(0);
    await expect(section.getByRole("status")).toBeFocused();
});

test("item 29: a site's clear stopped by a run says how much went and that the rest stays, as an alert", async ({ page }) => {
    // The API's answer is stood in for: a run starting between two removals can't be timed in a test. clearSite's
    // stop is proven against the disk by retention's tests; this proves the screen doesn't call it a full clear.
    await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    await seed({ daysOld: 6, tests: [failing("search: results load")] });
    await page.route("**/api/evidence-cleanup/site", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.fulfill({
            json: {
                outcome: "cleared",
                result: { clearedRuns: 1, clearedBytes: 1000, notCleared: { runs: 0, bytes: 0 }, recordsNotMarked: 0, notRead: 0, evidenceUnreadable: 0, marked: 0, stoppedEarly: "A run started, so the clean-up stopped; it carries on once runs have finished." },
                keptPinned: 0,
            },
        });
    });
    await page.goto(SEARCHED);
    const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByRole("status")).toHaveText("Evidence cleared: 1 run, 1.0 KB.");
    await expect(section.getByTestId("site-evidence-actions").getByRole("alert")).toHaveText(
        "Stopped when a run started: 1 run, 1.0 KB removed so far. Clear this site's evidence again once the run has finished.",
    );
});

// Item 31: the screens never say more than they know, and never contradict themselves.
const NO_ANSWER_MAY_HAVE = "Mr Onion didn't answer. Some evidence may have been removed.";
/** The request reaches the app, which clears; then the connection drops, so its answer never arrives. */
async function dropAfterClearing(page: Page, path: string) {
    await page.route(`**${path}`, async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.fetch();
        await route.abort("connectionreset");
    });
}

test("item 31: no answer while cleaning up isn't 'nothing was removed': the card says some may be gone and reads its numbers again", async ({ page }) => {
    const { older } = await seedThreeRepeats();
    await dropAfterClearing(page, "/api/evidence-cleanup");
    await page.goto(SEARCHED);
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();
    await expect(card(page).getByTestId("cleanup-actions").getByRole("alert")).toHaveText(NO_ANSWER_MAY_HAVE);
    await expect(card(page).getByText(/^Runs by itself, at most once a day\. Last cleaned \d{4}-\d{2}-\d{2}: 2 runs, 2\.0 KB removed\.$/)).toBeVisible();
    await expect(card(page).getByText(/nothing was removed/i)).toHaveCount(0);
    for (const folder of older) expect(evidenceThere(folder), `${folder}: the clean-up did begin`).toBe(false);
});

test("item 31: no answer while clearing a site isn't 'nothing was removed': the section says some may be gone and reads its numbers again", async ({ page }) => {
    const first = await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    const second = await seed({ daysOld: 6, tests: [failing("search: results load")] });
    await dropAfterClearing(page, "/api/evidence-cleanup/site");
    await page.goto(SEARCHED);
    const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByTestId("site-evidence-actions").getByRole("alert")).toHaveText(NO_ANSWER_MAY_HAVE);
    await expect(section.getByText("No saved evidence for this site. Its 2 reports are kept.")).toBeVisible();
    await expect(section.getByText(/nothing was removed/i)).toHaveCount(0);
    for (const folder of [first, second]) expect(evidenceThere(folder), `${folder}: the clear did begin`).toBe(false);
});

test("item 31: a site with reports or evidence isn't 'Nothing saved'; a site with neither is", async ({ page }) => {
    await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    await page.goto(SEARCHED);
    const shop = await lookUp(page, SHOP);
    await expect(shop.getByRole("region", { name: "Saved evidence" }).getByText("1 run with videos, traces or screenshots, 1.0 KB.")).toBeVisible();
    await expect(shop.getByText(/^Nothing saved for /)).toHaveCount(0);
    const empty = await lookUp(page, EMPTY);
    await expect(empty.getByText(`Nothing saved for ${EMPTY} (port 443)`)).toBeVisible();
});

test("item 31: old evidence that is kept isn't 'nothing old enough': the card says there's nothing to remove right now", async ({ page }) => {
    await seed({ daysOld: 40, tests: [failing("checkout: the card form shows its errors")] });
    await page.goto(SEARCHED);
    await expect(row(card(page), "Kept, newest evidence of a failure not shown fixed")).toHaveText("1 run, 1.0 KB");
    await expect(card(page).getByText("There's nothing to remove right now.")).toBeVisible();
    await expect(card(page).getByText(/old enough/)).toHaveCount(0);
});

test("item 31: approving once it is already on says nothing more was removed, not 'Here are the new numbers'", async ({ page, context }) => {
    await seedThreeRepeats();
    await page.goto(SEARCHED);
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    const other = await context.newPage();
    await other.goto(SEARCHED);
    await card(other).getByRole("button", { name: "Clean up now and keep it on" }).click();
    await expect(card(other).getByRole("status")).toHaveText("Cleaned up: 2 runs, 2.0 KB removed.");
    await other.close();
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();
    await expect(card(page).getByRole("alert")).toHaveText("The clean-up is already on, so nothing more was removed.");
    await expect(card(page).getByText(/^Runs by itself, at most once a day\. Last cleaned /)).toBeVisible();
});

test("item 31: after a site is cleared, the card above reads its numbers again", async ({ page }) => {
    await seedThreeRepeats();
    await page.goto(SEARCHED);
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByRole("status")).toHaveText("Evidence cleared: 3 runs, 3.0 KB.");
    await expect(row(card(page), "Would be removed")).toHaveText("0 runs, 0 B");
});

test("item 31 and TFP-329: an approval whose answer is cut off after its status says the clean-up finished, never that nothing was removed, and offers to read the numbers again", async ({ page }) => {
    const { older } = await seedThreeRepeats();
    // The app cleans; its answer starts (200) and is cut off part-way, so the body can't be read.
    await page.route("**/api/evidence-cleanup", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.fetch();
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"outcome":"clea' });
    });
    await page.goto(SEARCHED);
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();
    const alert = card(page).getByTestId("cleanup-actions").getByRole("alert");
    await expect(alert).toContainText(CLEANUP_CUT_OFF);
    await expect(card(page).getByText(/nothing (more )?was removed/i)).toHaveCount(0);
    await alert.getByRole("button", { name: READ_AGAIN }).click();
    await expect(card(page).getByText(/^Runs by itself, at most once a day\. Last cleaned /)).toBeVisible();
    for (const folder of older) expect(evidenceThere(folder), `${folder}: the clean-up did begin`).toBe(false);
});

test("item 31: a site's clear that fails part-way still has the card read its numbers again", async ({ page }) => {
    await seedThreeRepeats();
    // The app clears; then its answer is a 500 with no reason, as when it throws part-way.
    await page.route("**/api/evidence-cleanup/site", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.fetch();
        await route.fulfill({ status: 500, body: "" });
    });
    await page.goto(SEARCHED);
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByTestId("site-evidence-actions").getByRole("alert")).toBeVisible();
    await expect(row(card(page), "Would be removed")).toHaveText("0 runs, 0 B");
});

test("item 14: a run on screen whose evidence is cleared shows 'Evidence cleared' in place of Download once the lookup closes", async ({ page }) => {
    test.setTimeout(420_000); // two real runs
    // Only the generated suite is swapped, for one failing test, so the real run leaves evidence (as
    // mr-onion.sections.spec.ts's run does); the run, its saved evidence, the clear and the re-read are all real.
    await page.route("**/api/run", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const code = [
            "import { test, expect } from '@playwright/test';",
            "test.describe('Usability Coverage', () => {",
            "  test('keeps the primary call to action visible', async ({ page }) => {",
            `    await page.goto('${LOCAL_APP}/');`,
            "    expect(1).toBe(2);",
            "  });",
            "});",
        ].join("\n");
        await route.continue({ postData: JSON.stringify({ ...body, code }) });
    });
    const started = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/run" && response.request().method() === "POST");
    const run = await realRunFromTheApp(page);
    const shownRunId = ((await (await started).json()) as { runId: string }).runId;
    await run.finished();
    await page.getByRole("button", { name: "Defects", exact: true }).click();
    await expect(page.getByRole("link", { name: "Download" }).first()).toBeVisible();

    // A run folds the run form away; opened again, its link opens the lookup on this run's site, over the page.
    await page.getByRole("button", { name: /^Test Suite Creation/ }).click();
    await page.getByRole("button", { name: "This site's confirmation and settings" }).click();
    const dialog = page.getByRole("dialog");
    const section = dialog.getByRole("region", { name: "Saved evidence" });
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByRole("status")).toHaveText(/^Evidence cleared: /);
    await dialog.getByRole("button", { name: "Close" }).click();

    await expect(page.getByText("Evidence cleared", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Download" })).toHaveCount(0);

    // A re-read still on its way when the next run starts is dropped: the old run never comes back over the new one.
    // The re-read's answer is held (not changed) until the next run has started, then let through.
    let release = () => {};
    const held = new Promise<void>((done) => { release = done; });
    await page.route((url) => url.pathname === "/api/run" && url.searchParams.get("runId") === shownRunId, async (route) => {
        await held;
        await route.fallback();
    });
    await page.getByRole("button", { name: "This site's confirmation and settings" }).click();
    await dialog.getByRole("button", { name: "Close" }).click();
    const suiteToggle = page.getByRole("button", { name: /Generated Suite Review the generated Playwright code/i });
    if ((await suiteToggle.getAttribute("aria-expanded")) === "false") await suiteToggle.click();
    await page.getByRole("button", { name: "Run suite" }).first().click();
    await expect(page.getByText("Release readiness at a glance")).toHaveCount(0);
    const reread = page.waitForResponse((response) => new URL(response.url()).searchParams.get("runId") === shownRunId);
    release();
    await reread;
    // One second for React to render the answer, then one count, not retried: a run takes far longer than that to
    // finish, so a report on screen now can only be the old run's.
    await page.waitForTimeout(1_000);
    expect(await page.getByText("Release readiness at a glance").count(), "the old run's report is not shown again").toBe(0);
    await run.finished();
});

test("item 29: while a run is going the card says so and offers no clean-up; once it ends, it does", async ({ page, context }) => {
    test.setTimeout(300_000);
    await seedThreeRepeats();
    const run = await realRunFromTheApp(page);
    const other = await context.newPage();
    await other.goto(SEARCHED);
    await expect(card(other).getByText("A run is going. You can clean up when it has finished.")).toBeVisible({ timeout: 30_000 });
    await expect(card(other).getByRole("button", { name: "Clean up now and keep it on" })).toBeDisabled();
    await run.finished();
    await other.reload();
    await expect(card(other).getByRole("button", { name: "Clean up now and keep it on" })).toBeEnabled();
    await expect(card(other).getByText("A run is going. You can clean up when it has finished.")).toHaveCount(0);
});

test("item 28: approved and a day due, a real run from the app clears old evidence once it is saved", async ({ page }) => {
    test.setTimeout(300_000);
    const { older, newest } = await seedThreeRepeats();
    const lastAt = daysAgo(1.05);
    await writeApproval({ state: "on", approvedAt: daysAgo(3), lastCleanup: lastCleanup(lastAt) });
    const run = await realRunFromTheApp(page);
    await run.finished();
    // The clean-up runs after the run is saved, not waited for by it.
    await expect.poll(async () => JSON.parse(await readFile(approvalFile(), "utf8")).lastCleanup.at, { timeout: 60_000 }).not.toBe(lastAt);
    for (const folder of older) {
        expect(evidenceThere(folder), `${folder}'s evidence`).toBe(false);
        expect(recordThere(folder), `${folder}'s report`).toBe(true);
    }
    expect(evidenceThere(newest), "the newest evidence of an unfixed failure").toBe(true);
    await page.goto(SEARCHED);
    await expect(card(page).getByText(/^Runs by itself, at most once a day\. Last cleaned \d{4}-\d{2}-\d{2}: 2 runs, 2\.0 KB removed\.$/)).toBeVisible();
});

// Item 35: no answer while turning it off or choosing "Not now" doesn't say "nothing was changed".
const MAY_NOT_HAVE = "Mr Onion didn't answer, so this may not have changed.";

test("item 35: no answer while turning it off says it may not have changed, and reads the state again", async ({ page }) => {
    await writeApproval({ state: "on", approvedAt: daysAgo(2), lastCleanup: lastCleanup(daysAgo(1)) });
    // The app turns it off; then the connection drops, so its answer never arrives.
    await page.route("**/api/evidence-cleanup", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.fetch();
        await route.abort("connectionreset");
    });
    await page.goto(SEARCHED);
    await card(page).getByRole("button", { name: "Turn off automatic clean-up", exact: true }).click();
    await expect(card(page).getByTestId("cleanup-actions").getByRole("alert")).toHaveText(MAY_NOT_HAVE);
    await expect(card(page).getByText("The clean-up is off.")).toBeVisible();
    await expect(card(page).getByText(/nothing was changed/i)).toHaveCount(0);
    // Its button is gone with the change: focus goes to the card, not to the page.
    await expect(card(page).getByRole("heading", { name: "Clean up old evidence, all sites" })).toBeFocused();
});

test("item 35: no answer while choosing 'Not now' says it may not have changed, and reads the state again", async ({ page }) => {
    await seedThreeRepeats();
    // The request never reaches the app ("Not now" can't be undone in the suite, so it isn't let through).
    await page.route("**/api/evidence-cleanup", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.abort("connectionreset");
    });
    await page.goto(SEARCHED);
    await card(page).getByRole("button", { name: "Not now" }).click();
    await expect(card(page).getByTestId("cleanup-actions").getByRole("alert")).toHaveText(MAY_NOT_HAVE);
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    await expect(page.getByText(LINE)).toBeVisible();
});

test("item 35: when 'Not now' gets no answer but the state read again shows it was recorded, the card goes as if answered", async ({ page }) => {
    await seedThreeRepeats();
    // "Not now" can't be undone in the suite, so the app never gets the request; the state read again after it is the
    // app's real answer with "Not now" recorded, as it would be had the connection dropped after the app acted.
    let posted = false;
    await page.route("**/api/evidence-cleanup", async (route) => {
        if (route.request().method() === "POST") {
            posted = true;
            return route.abort("connectionreset");
        }
        if (!posted) return route.fallback();
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), notNow: true } });
    });
    await page.goto(SEARCHED);
    await card(page).getByRole("button", { name: "Not now" }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByText(LINE)).toHaveCount(0);
    await expect(page.getByLabel("Site URL")).toBeFocused();
});

// ---- TFP-329 (items 46, 48, 52 and 59): say what is happening, and count once ----
// The slowed replies are real ones held by a pass-through (src/test-support/slow-proxy.ts): a held reply keeps one of
// the browser's six connections to the server, as a slow count does (item 52), where page.route's would not.

const COUNTING = "Counting old evidence...";
const NOT_COUNTED = "Old evidence couldn't be counted.";
const CHECKING = "Checking what would be removed...";
const UPDATING = "Updating the numbers...";
const CLEANUP_CUT_OFF = "The clean-up finished, but its result and the new numbers didn't arrive.";
const READ_AGAIN = "Read the numbers again";
const LONG = "This can take a few minutes. You can leave this page open.";
const SHOP_SEARCHED = `/sites?url=${encodeURIComponent(SHOP)}`;
const isCount = (method: string, path: string) => method === "GET" && new URL(path, LOCAL_APP).pathname === "/api/evidence-cleanup";
const isSiteCount = (method: string, path: string) => method === "GET" && new URL(path, LOCAL_APP).pathname === "/api/evidence-cleanup/site";

async function behindProxy(slow: Parameters<typeof slowProxy>[1], test: (proxy: Awaited<ReturnType<typeof slowProxy>>) => Promise<void>) {
    const proxy = await slowProxy(LOCAL_APP, slow);
    try {
        await test(proxy);
    } finally {
        await proxy.close();
    }
}

/** Every text a status line or an alert took, in order: each message must be said once (the screen checklist). */
async function recordWhatIsSaid(page: Page) {
    await page.addInitScript(() => {
        const said: string[] = [];
        const last = new WeakMap<Element, string>();
        (window as unknown as { __said: string[] }).__said = said;
        new MutationObserver(() => {
            for (const region of document.querySelectorAll("[role=status], [role=alert]")) {
                const text = (region.textContent ?? "").trim();
                if (text && last.get(region) !== text) said.push(text);
                last.set(region, text);
            }
        }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    return () => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
}
const timesSaid = (said: string[], text: string) => said.filter((line) => line === text).length;

test("items 48 and 52: with a count still going, the lookup window closed and opened again shows the site's confirmation and settings within a second, and so does a second tab", async ({ page, context }) => {
    test.setTimeout(240_000);
    await seedThreeRepeats();
    // Every count, all sites' and one site's, takes a minute: the owner's walkthrough had them at 1.5 to 3 minutes.
    await behindProxy((method, path) => (isCount(method, path) || isSiteCount(method, path) ? { head: 60_000 } : null), async (proxy) => {
        await page.goto(`${proxy.url}/`);
        await fillBaseUrl(page, SHOP);
        const dialog = page.getByRole("dialog", { name: "Site lookup" });
        const waits: number[] = [];
        let lastOpened = 0;
        for (let time = 1; time <= 3; time++) {
            const opened = (lastOpened = Date.now());
            await page.getByRole("button", { name: "This site's confirmation and settings" }).click();
            await expect(dialog.getByTestId("confirmation-status")).toHaveText("None", { timeout: 90_000 });
            await expect(dialog.getByTestId("gap-writer-now")).toHaveText("Off", { timeout: 90_000 });
            waits.push(Date.now() - opened);
            if (time < 3) await dialog.getByRole("button", { name: "Close" }).click();
        }
        console.log(`TFP-329 item 48, the window opened three times: shown after ${waits.join(", ")} ms`);
        // The first opening also loads the lookup's routes for the first time; the criterion is the window opened again.
        for (const wait of waits.slice(1)) expect(wait, "the site's confirmation and settings, after opening the window again").toBeLessThan(1_000);
        // Closing the window cancelled its counts: each one held when it closed was closed by the browser.
        const counts = proxy.passed.filter((entry) => isCount(entry.method, entry.path) || isSiteCount(entry.method, entry.path));
        const closedWhileHeld = counts.filter((entry) => entry.arrived < lastOpened);
        expect(closedWhileHeld.length, "the first two windows' counts").toBeGreaterThan(0);
        for (const entry of closedWhileHeld) expect(entry.cancelled, `${entry.method} ${entry.path}`).toBe(true);

        // A second tab shares the browser's six connections, with the third window's counts still going.
        const other = await context.newPage();
        const started = Date.now();
        await other.goto(`${proxy.url}${SHOP_SEARCHED}`, { waitUntil: "commit" });
        await expect(other.getByTestId("confirmation-status")).toHaveText("None", { timeout: 90_000 });
        await expect(other.getByTestId("gap-writer-now")).toHaveText("Off", { timeout: 90_000 });
        const tabWait = Date.now() - started;
        console.log(`TFP-329 item 48, a second tab: shown after ${tabWait} ms`);
        expect(tabWait, "the second tab's confirmation and settings").toBeLessThan(1_000);
        await other.close();
    });
});

test("TFP-329: opening Site lookup and pressing 'Review' makes one count; with the clean-up on, none", async ({ page }) => {
    await seedThreeRepeats();
    const answers: Array<{ counted: boolean }> = [];
    page.on("response", (response) => {
        if (isCount(response.request().method(), response.url())) void response.json().then((body: Record<string, unknown>) => answers.push({ counted: "clear" in body }), () => undefined);
    });
    await page.goto("/sites");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    await page.waitForTimeout(1_000);
    expect(answers.filter((answer) => answer.counted), "one count for the line and the card").toHaveLength(1);

    await writeApproval({ state: "on", approvedAt: daysAgo(2), lastCleanup: lastCleanup(daysAgo(1)) });
    answers.length = 0;
    await page.goto(SEARCHED);
    await expect(card(page).getByText(/^Runs by itself, at most once a day\./)).toBeVisible();
    await page.waitForTimeout(1_000);
    expect(answers.length, "the card's state was asked for").toBeGreaterThan(0);
    expect(answers.filter((answer) => answer.counted), "on: nothing counted").toHaveLength(0);
});

test("TFP-329: clearing one site makes three requests: the search, the warning and the clear, which brings the new numbers", async ({ page }) => {
    await seedThreeRepeats();
    await page.goto("/sites");
    await expect(page.getByText(LINE)).toBeVisible();
    const asked: string[] = [];
    page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith("/api/evidence-cleanup")) asked.push(`${request.method()} ${path}`);
    });
    const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByRole("status")).toHaveText("Evidence cleared: 3 runs, 3.0 KB.");
    await expect(section.getByText("No saved evidence for this site. Its 3 reports are kept.")).toBeVisible();
    await expect(row(card(page), "Would be removed")).toHaveText("0 runs, 0 B");
    await expect(page.getByText(LINE), "nothing left to remove: no line").toHaveCount(0);
    await page.waitForTimeout(1_000);
    expect(asked).toEqual(["GET /api/evidence-cleanup/site", "GET /api/evidence-cleanup/site", "POST /api/evidence-cleanup/site"]);
});

test("item 59: a slow count says 'Counting old evidence...' under the search box, after 10 seconds that it can take a few minutes, and each once", async ({ page }) => {
    test.setTimeout(120_000);
    await seedThreeRepeats();
    const said = await recordWhatIsSaid(page);
    await behindProxy((method, path) => (isCount(method, path) ? { head: 12_000 } : null), async (proxy) => {
        const opened = Date.now();
        await page.goto(`${proxy.url}/sites`);
        const counting = page.getByText(COUNTING);
        await expect(counting).toBeVisible({ timeout: 2_000 });
        await below(counting, page.getByRole("search", { name: "Site lookup" }));
        // role=status is atomic unless told otherwise: then the note past 10 s would say the message again.
        await expect(page.getByRole("status").filter({ hasText: COUNTING })).toHaveAttribute("aria-atomic", "false");
        await expect(page.getByText(LONG)).toBeVisible({ timeout: 12_000 });
        expect(Date.now() - opened, "not before 10 seconds").toBeGreaterThanOrEqual(10_000);
        await expect(page.getByText(LINE)).toBeVisible({ timeout: 20_000 });
        await expect(counting, "the answer replaces the message").toHaveCount(0);
        await expect(page.getByText(LONG)).toHaveCount(0);
        const lines = await said();
        expect(timesSaid(lines, COUNTING), lines.join(" | ")).toBe(1);
        expect(lines.filter((line) => line.includes(LONG)), lines.join(" | ")).toHaveLength(1);
    });
});

test("item 59: a count that fails says 'Old evidence couldn't be counted.' in place of the message, and 'Try again' counts again", async ({ page }) => {
    await seedThreeRepeats();
    let fails = true;
    await behindProxy((method, path) => (isCount(method, path) ? { head: 1_500, fail: fails } : null), async (proxy) => {
        await page.goto(`${proxy.url}/sites`);
        await expect(page.getByText(COUNTING)).toBeVisible();
        const failed = page.getByRole("alert").filter({ hasText: NOT_COUNTED });
        await expect(failed).toBeVisible({ timeout: 10_000 });
        await expect(page.getByText(COUNTING), "the failure replaces the message").toHaveCount(0);
        fails = false;
        await page.getByRole("button", { name: "Try again" }).click();
        await expect(page.getByText(COUNTING)).toBeVisible();
        await expect(failed).toHaveCount(0);
        await expect(page.getByText(LINE)).toBeVisible({ timeout: 10_000 });
    });
});

test("item 59: a site's first click says 'Checking what would be removed...', its second 'Removing evidence from <n> runs...' then 'Updating the numbers...'; the button pressed is busy and can't be pressed twice", async ({ page }) => {
    await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    await seed({ daysOld: 6, tests: [failing("search: results load")] });
    const said = await recordWhatIsSaid(page);
    let siteCounts = 0;
    await behindProxy((method, path) => {
        // The shop's second read is the warning (its first is the search; the empty site's came before).
        if (isSiteCount(method, path) && path.includes(encodeURIComponent(SHOP)) && ++siteCounts === 2) return { head: 2_000 };
        if (method === "POST" && new URL(path, LOCAL_APP).pathname === "/api/evidence-cleanup/site") return { head: 2_000, body: 2_000 };
        return null;
    }, async (proxy) => {
        await page.goto(`${proxy.url}${SEARCHED}`);
        const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
        const first = section.getByRole("button", { name: "Clear this site's evidence" });
        await first.click();
        await expect(section.getByRole("status")).toHaveText(CHECKING, { timeout: 1_000 });
        await expect(section.getByRole("status")).toHaveAttribute("aria-atomic", "false");
        await expect(first).toHaveAttribute("aria-busy", "true");
        await first.click();
        const confirm = section.getByRole("button", { name: /^Clear: yes, remove / });
        await expect(confirm).toBeFocused({ timeout: 5_000 });
        const shopReads = proxy.passed.filter((entry) => isSiteCount(entry.method, entry.path) && entry.path.includes(encodeURIComponent(SHOP)));
        expect(shopReads, "the busy button sent nothing more").toHaveLength(2);

        await confirm.click();
        await expect(section.getByRole("status")).toHaveText("Removing evidence from 2 runs...", { timeout: 1_000 });
        await expect(confirm).toHaveAttribute("aria-busy", "true");
        await confirm.click();
        await expect(section.getByRole("status")).toHaveText(UPDATING, { timeout: 4_000 });
        await expect(section.getByRole("status")).toHaveText("Evidence cleared: 2 runs, 2.0 KB.", { timeout: 6_000 });
        expect(proxy.passed.filter((entry) => entry.method === "POST"), "one clear").toHaveLength(1);
        const lines = await said();
        for (const message of [CHECKING, "Removing evidence from 2 runs...", UPDATING]) expect(timesSaid(lines, message), `${message}: ${lines.join(" | ")}`).toBe(1);
    });
});

test("item 59: 'Clean up now and keep it on' says 'Checking, then removing evidence from <n> runs...' then 'Updating the numbers...', and is busy meanwhile", async ({ page }) => {
    await seedThreeRepeats();
    const said = await recordWhatIsSaid(page);
    await behindProxy((method, path) => (method === "POST" && new URL(path, LOCAL_APP).pathname === "/api/evidence-cleanup" ? { head: 2_000, body: 2_000 } : null), async (proxy) => {
        await page.goto(`${proxy.url}${SEARCHED}`);
        const approve = card(page).getByRole("button", { name: "Clean up now and keep it on" });
        await approve.click();
        const status = card(page).getByRole("status");
        await expect(status).toHaveText("Checking, then removing evidence from 2 runs...", { timeout: 1_000 });
        await expect(status).toHaveAttribute("aria-atomic", "false");
        await expect(approve).toHaveAttribute("aria-busy", "true");
        await expect(approve).toBeDisabled();
        await expect(status).toHaveText(UPDATING, { timeout: 4_000 });
        await expect(status).toHaveText("Cleaned up: 2 runs, 2.0 KB removed.", { timeout: 6_000 });
        const lines = await said();
        for (const message of ["Checking, then removing evidence from 2 runs...", UPDATING]) expect(timesSaid(lines, message), `${message}: ${lines.join(" | ")}`).toBe(1);
    });
});

const CLEAR_CUT_OFF = "The clear finished, but its result and the new numbers didn't arrive.";
const isClear = (method: string, path: string) => method === "POST" && new URL(path, LOCAL_APP).pathname === "/api/evidence-cleanup/site";
const isApproval = (method: string, path: string) => method === "POST" && new URL(path, LOCAL_APP).pathname === "/api/evidence-cleanup";
const archived = async (folder: string) => JSON.parse(await readFile(join(runsRoot!, folder, "run.json"), "utf8")).retention === "archived";

/** The Run page's lookup window, opened on the shop, behind the proxy. */
async function windowOnShop(page: Page, proxyUrl: string) {
    await page.goto(`${proxyUrl}/`);
    await fillBaseUrl(page, SHOP);
    await page.getByRole("button", { name: "This site's confirmation and settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Site lookup" });
    await expect(dialog.getByTestId("confirmation-status")).toBeVisible();
    return dialog;
}
const theOne = (proxy: Awaited<ReturnType<typeof slowProxy>>, which: (method: string, path: string) => boolean) => proxy.passed.filter((entry) => which(entry.method, entry.path));

test("TFP-329: closing the lookup window while a site's clear is on its way doesn't cancel it: it reaches the server and clears", async ({ page }) => {
    const runs = [await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] }), await seed({ daysOld: 6, tests: [failing("search: results load")] })];
    // The clear is held on its way for 2 s: closed by the browser meanwhile, it would never reach the app.
    await behindProxy((method, path) => (isClear(method, path) ? { request: 2_000, head: 0 } : null), async (proxy) => {
        const dialog = await windowOnShop(page, proxy.url);
        const section = dialog.getByRole("region", { name: "Saved evidence" });
        await section.getByRole("button", { name: "Clear this site's evidence" }).click();
        await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
        await dialog.getByRole("button", { name: "Close" }).click();
        await expect(dialog).toBeHidden();
        await expect.poll(() => theOne(proxy, isClear)[0]?.ended ?? null, { timeout: 15_000 }).not.toBeNull();
        expect(theOne(proxy, isClear)[0], "the clear went to the app and its answer came back").toMatchObject({ forwarded: true, cancelled: false, status: 200 });
        for (const folder of runs) {
            expect(evidenceThere(folder), `${folder}'s evidence`).toBe(false);
            expect(await archived(folder), `${folder}'s record says so`).toBe(true);
        }
    });
});

test("TFP-329: closing the lookup window while 'Clean up now and keep it on' is on its way doesn't cancel it: it cleans up and records it", async ({ page }) => {
    const { older, newest } = await seedThreeRepeats();
    await behindProxy((method, path) => (isApproval(method, path) ? { request: 2_000, head: 0 } : null), async (proxy) => {
        const dialog = await windowOnShop(page, proxy.url);
        await card(dialog).getByRole("button", { name: "Clean up now and keep it on" }).click();
        await dialog.getByRole("button", { name: "Close" }).click();
        await expect(dialog).toBeHidden();
        await expect.poll(() => theOne(proxy, isApproval)[0]?.ended ?? null, { timeout: 15_000 }).not.toBeNull();
        expect(theOne(proxy, isApproval)[0], "the approval went to the app and its answer came back").toMatchObject({ forwarded: true, cancelled: false, status: 200 });
        for (const folder of older) expect(evidenceThere(folder), `${folder}'s evidence`).toBe(false);
        expect(evidenceThere(newest)).toBe(true);
        const approval = JSON.parse(await readFile(approvalFile(), "utf8"));
        expect({ state: approval.state, cleared: approval.lastCleanup?.clearedRuns }).toEqual({ state: "on", cleared: 2 });
    });
});

test("TFP-329: closing the lookup window halfway through a clear's answer, its status come and its numbers not: the clear stands, recorded, and its answer is read to the end", async ({ page }) => {
    const runs = [await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] }), await seed({ daysOld: 6, tests: [failing("search: results load")] })];
    await behindProxy((method, path) => (isClear(method, path) ? { head: 0, body: 3_000 } : null), async (proxy) => {
        const dialog = await windowOnShop(page, proxy.url);
        const section = dialog.getByRole("region", { name: "Saved evidence" });
        await section.getByRole("button", { name: "Clear this site's evidence" }).click();
        await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
        await expect(section.getByRole("status")).toHaveText(UPDATING);
        await dialog.getByRole("button", { name: "Close" }).click();
        await expect(dialog).toBeHidden();
        await expect.poll(() => theOne(proxy, isClear)[0]?.ended ?? null, { timeout: 15_000 }).not.toBeNull();
        expect(theOne(proxy, isClear)[0]).toMatchObject({ forwarded: true, cancelled: false, status: 200 });
        for (const folder of runs) {
            expect(evidenceThere(folder), `${folder}'s evidence`).toBe(false);
            expect(await archived(folder), `${folder}'s record says so`).toBe(true);
        }
        // Opened again, the window shows the clear done.
        await page.getByRole("button", { name: "This site's confirmation and settings" }).click();
        await expect(dialog.getByRole("region", { name: "Saved evidence" }).getByText("No saved evidence for this site. Its 2 reports are kept.")).toBeVisible();
    });
});

test("TFP-329: closing the lookup window halfway through an approval's answer: the clean-up stands and is recorded", async ({ page }) => {
    const { older } = await seedThreeRepeats();
    await behindProxy((method, path) => (isApproval(method, path) ? { head: 0, body: 3_000 } : null), async (proxy) => {
        const dialog = await windowOnShop(page, proxy.url);
        await card(dialog).getByRole("button", { name: "Clean up now and keep it on" }).click();
        await expect(card(dialog).getByRole("status")).toHaveText(UPDATING);
        await dialog.getByRole("button", { name: "Close" }).click();
        await expect(dialog).toBeHidden();
        await expect.poll(() => theOne(proxy, isApproval)[0]?.ended ?? null, { timeout: 15_000 }).not.toBeNull();
        expect(theOne(proxy, isApproval)[0]).toMatchObject({ forwarded: true, cancelled: false, status: 200 });
        for (const folder of older) expect(evidenceThere(folder), `${folder}'s evidence`).toBe(false);
        const approval = JSON.parse(await readFile(approvalFile(), "utf8"));
        expect({ state: approval.state, cleared: approval.lastCleanup?.clearedRuns }).toEqual({ state: "on", cleared: 2 });
    });
});

test("TFP-329: a site's clear whose connection drops after its status says the clear finished, never that nothing was removed, and offers to read the numbers again", async ({ page }) => {
    const runs = [await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] }), await seed({ daysOld: 6, tests: [failing("search: results load")] })];
    await behindProxy((method, path) => (isClear(method, path) ? { head: 0, cut: true } : null), async (proxy) => {
        await page.goto(`${proxy.url}${SEARCHED}`);
        const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
        await section.getByRole("button", { name: "Clear this site's evidence" }).click();
        await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
        const alert = section.getByTestId("site-evidence-actions").getByRole("alert");
        await expect(alert).toContainText(CLEAR_CUT_OFF);
        await expect(page.getByText(/nothing was removed/i)).toHaveCount(0);
        await expect(page.getByText(NO_ANSWER_MAY_HAVE), "what is known, not a guess").toHaveCount(0);
        for (const folder of runs) expect(evidenceThere(folder), `${folder}: the clear did end`).toBe(false);
        await alert.getByRole("button", { name: READ_AGAIN }).click();
        await expect(section.getByText("No saved evidence for this site. Its 2 reports are kept.")).toBeVisible();
        await expect(alert).toHaveCount(0);
    });
});

// ---- TFP-329's fresh-context review ----
const isSuites = (method: string, path: string) => method === "GET" && new URL(path, LOCAL_APP).pathname === "/api/site-suites";

test("TFP-329 review: a change in the lookup is said, and focus moves, without waiting for the saved suites", async ({ page }) => {
    await behindProxy((method, path) => (isSuites(method, path) ? { head: 8_000 } : null), async (proxy) => {
        await page.goto(`${proxy.url}${SEARCHED}`);
        const results = page.getByRole("region", { name: "Results" });
        await expect(results.getByTestId("confirmation-status")).toBeVisible();
        await expect(results.getByText("No saved suite for this site.")).toBeVisible({ timeout: 15_000 });
        try {
            await results.getByLabel("Who writes gap tests").selectOption("claude-code");
            await results.getByRole("button", { name: "Save gap writer" }).click();
            const status = page.getByTestId("lookup-status");
            // The re-read's suites are held for 8 s; the change is said, and focused, long before.
            await expect(status).toHaveText("The gap writer was saved.", { timeout: 3_000 });
            await expect(status).toBeFocused({ timeout: 1_000 });
        } finally {
            await expect(results.getByText("No saved suite for this site.")).toBeVisible({ timeout: 15_000 });
            await results.getByLabel("Who writes gap tests").selectOption("off");
            await results.getByRole("button", { name: "Save gap writer" }).click();
            await expect(results.getByTestId("gap-writer-now")).toHaveText("Off", { timeout: 15_000 });
        }
    });
});

test("TFP-329 review: saved suites that can't be read say so in their section; the rest of the site stays", async ({ page }) => {
    await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    await behindProxy((method, path) => (isSuites(method, path) ? { head: 500, fail: true } : null), async (proxy) => {
        await page.goto(`${proxy.url}${SHOP_SEARCHED}`);
        const results = page.getByRole("region", { name: "Results" });
        await expect(results.getByText(/^This site's saved suites couldn't be read/)).toBeVisible();
        await expect(results.getByTestId("confirmation-status")).toHaveText("None");
        await expect(results.getByRole("region", { name: "Saved evidence" }).getByRole("button", { name: "Clear this site's evidence" })).toBeVisible();
        await expect(page.getByText(/^This site couldn't be looked up/)).toHaveCount(0);
    });
});

test("TFP-329 review: a count that fails is said in the card too, with the reason and 'Try again', and announced once", async ({ page }) => {
    await seedThreeRepeats();
    let fails = true;
    await behindProxy((method, path) => (isCount(method, path) ? { head: 0, fail: fails } : null), async (proxy) => {
        await page.goto(`${proxy.url}${SEARCHED}`);
        const shown = card(page);
        await expect(shown.getByText("Old evidence couldn't be counted.")).toBeVisible();
        await expect(shown.getByText("held and failed by the test's proxy", { exact: false })).toBeVisible();
        await expect(page.getByRole("alert").filter({ hasText: NOT_COUNTED }), "one alert for one failure").toHaveCount(1);
        fails = false;
        await shown.getByRole("button", { name: "Try again" }).click();
        await expect(row(shown, "Would be removed")).toHaveText("2 runs, 2.0 KB");
        await expect(page.getByText(NOT_COUNTED)).toHaveCount(0);
    });
});

test("TFP-329 review: a quick count says nothing in the card either: no 'Counting old evidence...' under 0.3 s", async ({ page }) => {
    await writeApproval({ state: "off", approvedAt: daysAgo(2), lastCleanup: lastCleanup(daysAgo(1)) });
    await page.addInitScript((text) => {
        new MutationObserver(() => {
            if (document.body?.textContent?.includes(text)) (window as unknown as { __counting: boolean }).__counting = true;
        }).observe(document, { subtree: true, childList: true, characterData: true });
    }, COUNTING);
    await page.goto(SEARCHED);
    await expect(card(page).getByText("The clean-up is off.")).toBeVisible();
    await expect(row(card(page), "Would be removed")).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __counting?: boolean }).__counting ?? false), "said for a count under 0.3 s").toBe(false);
});

test("TFP-329 review: a count whose answer is cut off after its status is a failure, said once, and isn't asked again and again", async ({ page }) => {
    await seedThreeRepeats();
    await behindProxy((method, path) => (isCount(method, path) ? { head: 0, cut: true } : null), async (proxy) => {
        await page.goto(`${proxy.url}${SEARCHED}`);
        await expect(page.getByRole("alert").filter({ hasText: NOT_COUNTED })).toBeVisible();
        await page.waitForTimeout(3_000);
        expect(theOne(proxy, isCount).length, "asked until 'Try again', not in a loop").toBeLessThanOrEqual(2);
    });
});

// Last: "Not now" lasts until the server restarts, and nothing in the suite restarts it.
test("item 17: 'Not now' hides the card and the line under the search box, after a reload too", async ({ page }) => {
    await seedThreeRepeats();
    await page.goto("/sites");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await card(page).getByRole("button", { name: "Not now" }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByText(LINE)).toHaveCount(0);
    await expect(page.getByLabel("Site URL")).toBeFocused();
    await page.reload();
    await expect(page.getByLabel("Site URL")).toBeVisible();
    await expect(page.getByText(LINE)).toHaveCount(0);
    await lookUp(page, EMPTY);
    await expect(card(page)).toHaveCount(0);
    expect(existsSync(approvalFile()), "Not now writes nothing to the folder").toBe(false);
});
