import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { setting } from "../../src/lib/settings";
import { writeSampleRun, writeUnreadableRun, type SampleRun } from "../../src/test-support/sample-runs";

// Phase 49 (TFP-327, Decision 6, the wireframes, items 14, 17, 26 and 28 to 30, Acceptance Criteria 4): the evidence
// clean-up's screens in the real app, on the regression suite's temporary runs folder (playwright.regression.config.ts).
// Each test seeds saved runs there, as persistRunJob leaves them, and removes them after; approving and clearing
// happen only there. The states, by wireframe:
//   1  the run page's notice, while the first approval waits      -> its size, and "Review clean-up" opens the card
//   2  the card, waiting                                          -> its rows; reload keeps it; no address in a reply
//   3  approved                                                   -> removed on disk, "On. Last cleaned ..."; Turn off
//   4-6 a site's Saved evidence, the warning, afterwards           -> second click, focus, names, reports kept
//   7  nothing old enough; a refused or partly failed clean-up    -> says so; an alert beside its button
//   item 29: runs or evidence that couldn't be read, stopped early, a run going, the set changed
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

const card = (page: Page | Locator) => page.getByRole("region", { name: "Evidence clean-up" });
const row = (where: Locator, name: string) => where.getByRole("definition").filter({ has: where.page().locator(`xpath=preceding-sibling::dt[1][normalize-space(.)="${name}"]`) });

async function lookUp(page: Page, url: string): Promise<Locator> {
    await page.getByLabel("Site URL").fill(url);
    await page.getByRole("button", { name: "Look up" }).click();
    const results = page.getByRole("region", { name: "Results" });
    await expect(results.getByRole("heading", { level: 2 })).toBeVisible();
    return results;
}

/** A real Standard run of the local app, from the run page, as the site lookup's spec makes one; resolves once it ends. */
async function realRunFromTheApp(page: Page) {
    await page.goto("/");
    await page.getByLabel("Base URL").fill(`${LOCAL_APP}/`);
    await page.getByLabel("What do you want to test?").fill("Create SEO and usability coverage for the Mr Onion landing page including metadata, heading structure, canonical signals, and crawler files.");
    await expect(page.getByText(/\d+ active/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Generate test suite" }).click();
    const suitePanel = page.locator("section").filter({ has: page.getByRole("button", { name: /Generated Suite Review the generated Playwright code/i }) }).first();
    await expect(suitePanel.getByText("generated_test.spec.ts")).toBeVisible({ timeout: 60_000 });
    await suitePanel.getByRole("button", { name: "Run suite" }).first().click();
    return {
        finished: () => expect(page.getByText("Release readiness at a glance")).toBeVisible({ timeout: 180_000 }),
    };
}

test("wireframes 1 and 2: the run page's notice opens the waiting card, which counts what goes and what stays, and a reload keeps it", async ({ page }) => {
    const replies = repliesOf(page);
    const { older, newest } = await seedThreeRepeats();
    const pinned = await seed({ daysOld: 70, pinned: true, tests: [failing("search: results load")] });

    await page.goto("/");
    const notice = page.getByText("Old test evidence is using 2.0 KB. Nothing is removed until you say so.");
    await expect(notice).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Review clean-up" }).click();
    const dialog = page.getByRole("dialog", { name: "Site lookup" });
    const shown = card(dialog);
    await expect(shown.getByText("Videos, traces and screenshots more than 30 days old. Reports and history always stay.")).toBeVisible();
    await expect(row(shown, "Would be removed")).toHaveText("2 runs, 2.0 KB");
    await expect(row(shown, "Kept, newest evidence of a failure not shown fixed")).toHaveText("1 run, 1.0 KB");
    await expect(row(shown, "Kept, pinned")).toHaveText("1 run");
    await expect(shown.getByText("After this, it runs by itself at most once a day, after a run. This can't be undone.")).toBeVisible();
    await expect(shown.getByRole("button", { name: "Clean up now and keep it on" })).toBeEnabled();
    await expect(shown.getByRole("button", { name: "Not now" })).toBeEnabled();
    // The card sits above the search box, in the dialog as on the page.
    const cardBox = await shown.boundingBox();
    const searchBox = await dialog.getByLabel("Site URL").boundingBox();
    expect(cardBox!.y + cardBox!.height).toBeLessThanOrEqual(searchBox!.y);
    await dialog.getByRole("button", { name: "Close" }).click();

    await page.goto("/sites");
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    await page.reload();
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");

    // Nothing was removed by looking.
    for (const folder of [...older, newest, pinned]) expect(evidenceThere(folder), folder).toBe(true);
    // AC4: no reply behind the card or the notice names a site.
    expect(replies.length).toBeGreaterThan(0);
    for (const body of replies) expect(body).not.toContain("evidence-shop.example.com");
});

test("wireframe 3: 'Clean up now and keep it on' removes what the card showed, then reads On, after a reload too; 'Turn off' stays off", async ({ page }) => {
    const { older, newest } = await seedThreeRepeats();
    await page.goto("/sites");
    const shown = card(page);
    await shown.getByRole("button", { name: "Clean up now and keep it on" }).click();

    await expect(shown.getByRole("status")).toHaveText("Cleaned up: 2 runs, 2.0 KB removed.");
    await expect(shown.getByText(/^On\. Last cleaned \d{4}-\d{2}-\d{2}: 2 runs, 2\.0 KB removed\.$/)).toBeVisible();
    for (const folder of older) {
        expect(evidenceThere(folder), `${folder}'s evidence`).toBe(false);
        expect(recordThere(folder), `${folder}'s report`).toBe(true);
    }
    expect(evidenceThere(newest), "the newest evidence of an unfixed failure").toBe(true);
    await page.reload();
    await expect(card(page).getByText(/^On\. Last cleaned \d{4}-\d{2}-\d{2}: 2 runs, 2\.0 KB removed\.$/)).toBeVisible();

    await card(page).getByRole("button", { name: "Turn off" }).click();
    await expect(card(page).getByRole("status")).toHaveText("Turned off.");
    await expect(card(page).getByRole("status")).toBeFocused();
    await expect(card(page).getByText("The clean-up is off.")).toBeVisible();
    expect(JSON.parse(await readFile(approvalFile(), "utf8")).state).toBe("off");
    await page.reload();
    await expect(card(page).getByText("The clean-up is off.")).toBeVisible();
    // Off asks again, as waiting does; with the old repeats gone, nothing is old enough, so it offers "Turn it on".
    await expect(card(page).getByText("There's nothing to remove right now.")).toBeVisible();
    await expect(card(page).getByRole("button", { name: "Turn it on" })).toBeVisible();
    // Off isn't "waiting": the run page has no notice.
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Generate test suite" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Review clean-up" })).toHaveCount(0);
});

test("item 29: a set changed since the card was shown removes nothing and shows the new numbers", async ({ page }) => {
    const { older, newest } = await seedThreeRepeats();
    await page.goto("/sites");
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    const another = await seed({ daysOld: 45, tests: [failing("checkout: the card form shows its errors")] });
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();

    await expect(card(page).getByRole("alert")).toHaveText("This has changed since you opened it, so nothing was removed. Here are the new numbers.");
    await expect(row(card(page), "Would be removed")).toHaveText("3 runs, 3.0 KB");
    for (const folder of [...older, newest, another]) expect(evidenceThere(folder), folder).toBe(true);
    expect(existsSync(approvalFile()), "nothing was approved").toBe(false);
});

test("wireframe 7: with nothing old enough the card says so and still offers to turn the clean-up on; the run page has no notice", async ({ page }) => {
    await seed({ daysOld: 3, tests: [failing("checkout: the card form shows its errors")] });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Generate test suite" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Review clean-up" })).toHaveCount(0);

    await page.goto("/sites");
    await expect(card(page).getByText("There's nothing to remove right now.")).toBeVisible();
    await card(page).getByRole("button", { name: "Turn it on" }).click();
    await expect(card(page).getByText(/^On\. Last cleaned \d{4}-\d{2}-\d{2}: 0 runs, 0 B removed\.$/)).toBeVisible();
    expect(JSON.parse(await readFile(approvalFile(), "utf8")).state).toBe("on");
});

test("item 29: runs that couldn't be read hold the clean-up back, and evidence that couldn't be read is said", async ({ page }) => {
    await seedThreeRepeats();
    await seedUnreadable();
    await seed({ daysOld: 40, tests: [failing("cart: the quantity updates")], unreadableEvidence: true });
    await page.goto("/sites");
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
    await page.goto("/sites");
    await expect(card(page).getByText("Stopped when a run started: 2 runs, 2.0 KB removed so far. It carries on after the next run.")).toBeVisible();
    await expect(card(page).getByText("1 run, 1.5 KB couldn't be removed. The next clean-up tries again.")).toBeVisible();
    await expect(card(page).getByRole("button", { name: "Turn off" })).toBeVisible();
});

test("item 29: a clean-up stopped for another reason gives that reason, not a run's", async ({ page }) => {
    await writeApproval({ state: "on", approvedAt: daysAgo(2), lastCleanup: lastCleanup(daysAgo(1), { stoppedEarly: "The clean-up was turned off, so it stopped; the rest stays." }) });
    await page.goto("/sites");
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
    await page.goto("/sites");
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

    await page.goto("/sites");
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
    await page.goto("/sites");
    const results = await lookUp(page, EMPTY);
    await expect(results.getByRole("region", { name: "Saved evidence" }).getByText("No saved evidence for this site. Its 2 reports are kept.")).toBeVisible();
    await expect(results.getByRole("button", { name: "Clear this site's evidence" })).toHaveCount(0);
});

test("wireframe 7: a site's clear refused by the API is an alert beside its button, in its words, and nothing goes", async ({ page }) => {
    const first = await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    const second = await seed({ daysOld: 6, tests: [failing("search: results load")] });
    await page.goto("/sites");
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
    await page.goto("/sites");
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
    await page.goto("/sites");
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
    await page.goto("/sites");
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();
    await expect(card(page).getByTestId("cleanup-actions").getByRole("alert")).toHaveText(NO_ANSWER_MAY_HAVE);
    await expect(card(page).getByText(/^On\. Last cleaned \d{4}-\d{2}-\d{2}: 2 runs, 2\.0 KB removed\.$/)).toBeVisible();
    await expect(card(page).getByText(/nothing was removed/i)).toHaveCount(0);
    for (const folder of older) expect(evidenceThere(folder), `${folder}: the clean-up did begin`).toBe(false);
});

test("item 31: no answer while clearing a site isn't 'nothing was removed': the section says some may be gone and reads its numbers again", async ({ page }) => {
    const first = await seed({ daysOld: 5, tests: [failing("cart: the quantity updates")] });
    const second = await seed({ daysOld: 6, tests: [failing("search: results load")] });
    await dropAfterClearing(page, "/api/evidence-cleanup/site");
    await page.goto("/sites");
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
    await page.goto("/sites");
    const shop = await lookUp(page, SHOP);
    await expect(shop.getByRole("region", { name: "Saved evidence" }).getByText("1 run with videos, traces or screenshots, 1.0 KB.")).toBeVisible();
    await expect(shop.getByText(/^Nothing saved for /)).toHaveCount(0);
    const empty = await lookUp(page, EMPTY);
    await expect(empty.getByText(`Nothing saved for ${EMPTY} (port 443)`)).toBeVisible();
});

test("item 31: old evidence that is kept isn't 'nothing old enough': the card says there's nothing to remove right now", async ({ page }) => {
    await seed({ daysOld: 40, tests: [failing("checkout: the card form shows its errors")] });
    await page.goto("/sites");
    await expect(row(card(page), "Kept, newest evidence of a failure not shown fixed")).toHaveText("1 run, 1.0 KB");
    await expect(card(page).getByText("There's nothing to remove right now.")).toBeVisible();
    await expect(card(page).getByText(/old enough/)).toHaveCount(0);
});

test("item 31: approving once it is already on says nothing more was removed, not 'Here are the new numbers'", async ({ page, context }) => {
    await seedThreeRepeats();
    await page.goto("/sites");
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    const other = await context.newPage();
    await other.goto("/sites");
    await card(other).getByRole("button", { name: "Clean up now and keep it on" }).click();
    await expect(card(other).getByRole("status")).toHaveText("Cleaned up: 2 runs, 2.0 KB removed.");
    await other.close();
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();
    await expect(card(page).getByRole("alert")).toHaveText("The clean-up is already on, so nothing more was removed.");
    await expect(card(page).getByText(/^On\. Last cleaned /)).toBeVisible();
});

test("item 31: after a site is cleared, the card above reads its numbers again", async ({ page }) => {
    await seedThreeRepeats();
    await page.goto("/sites");
    await expect(row(card(page), "Would be removed")).toHaveText("2 runs, 2.0 KB");
    const section = (await lookUp(page, SHOP)).getByRole("region", { name: "Saved evidence" });
    await section.getByRole("button", { name: "Clear this site's evidence" }).click();
    await section.getByRole("button", { name: /^Clear: yes, remove / }).click();
    await expect(section.getByRole("status")).toHaveText("Evidence cleared: 3 runs, 3.0 KB.");
    await expect(row(card(page), "Would be removed")).toHaveText("0 runs, 0 B");
});

test("item 31: an approval whose answer is cut off is no answer: the card says some evidence may be gone", async ({ page }) => {
    const { older } = await seedThreeRepeats();
    // The app cleans; its answer starts (200) and is cut off part-way, so the body can't be read.
    await page.route("**/api/evidence-cleanup", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await route.fetch();
        await route.fulfill({ status: 200, contentType: "application/json", body: '{"outcome":"clea' });
    });
    await page.goto("/sites");
    await card(page).getByRole("button", { name: "Clean up now and keep it on" }).click();
    await expect(card(page).getByTestId("cleanup-actions").getByRole("alert")).toHaveText(NO_ANSWER_MAY_HAVE);
    await expect(card(page).getByText(/^On\. Last cleaned /)).toBeVisible();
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
    await page.goto("/sites");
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
    await other.goto("/sites");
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
    await page.goto("/sites");
    await expect(card(page).getByText(/^On\. Last cleaned \d{4}-\d{2}-\d{2}: 2 runs, 2\.0 KB removed\.$/)).toBeVisible();
});

// Last: "Not now" lasts until the server restarts, and nothing in the suite restarts it.
test("item 17: 'Not now' hides the card and the run page's notice, after a reload too", async ({ page }) => {
    await seedThreeRepeats();
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Review clean-up" })).toBeVisible({ timeout: 20_000 });
    await page.goto("/sites");
    await card(page).getByRole("button", { name: "Not now" }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByLabel("Site URL")).toBeFocused();
    await page.reload();
    await expect(page.getByLabel("Site URL")).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Generate test suite" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Review clean-up" })).toHaveCount(0);
    expect(existsSync(approvalFile()), "Not now writes nothing to the folder").toBe(false);
});
