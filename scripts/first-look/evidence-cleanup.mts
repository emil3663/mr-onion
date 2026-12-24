// Phase 49 (TFP-327, item 30): the owner's first look at the evidence clean-up's screens (QUALITY_GATES.md §4), on a
// temporary runs folder with sample runs, so every button can be pressed safely. The real runs/ folder waits for
// Gate B.
//
//   npm run first-look:evidence [-- waiting | unread | stopped | nothing | slow | count-fails]
//
// It builds the app (as the regression suite does), writes sample runs into a new folder under the system's temporary
// folder, and starts the app on http://127.0.0.1:3002 with that folder as its data folder and runs folder. The folder
// is refused unless it is inside the temporary folder and outside this repo, and it is removed when the app stops
// (Ctrl+C), tried again while Windows still holds a file (item 32). The app reads its runs folder from MRONION_RUNS_ROOT only (src/lib/run/persistence.ts), set here for it.
// TFP-329 (item 59): "slow" and "count-fails" put a pass-through on that port (src/test-support/slow-proxy.ts), with
// the app behind it on 3012, holding its replies as a big folder's counts and deletes would take, so each message shows.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { writeSampleRun, writeUnreadableRun, type SampleTest } from "../../src/test-support/sample-runs.ts";
import { type Slowed, slowProxy } from "../../src/test-support/slow-proxy.ts";

export const STATES = ["waiting", "unread", "stopped", "nothing", "slow", "count-fails"] as const;
export type State = (typeof STATES)[number];
const PORT = "3002";
/** Behind the pass-through, for "slow" and "count-fails". */
const APP_PORT = "3012";
const SLOW_MS = 12_000;

/**
 * TFP-329: what the pass-through holds, or null for a state without one. "slow": every count (all sites', one site's,
 * the saved suites) for 12 s, and each delete's status, then its new numbers, for 12 s each, so every message and the
 * line past 10 s show. "count-fails": every other all-sites count fails after 1.5 s, the first included, so the failure
 * shows on opening and "Try again" then works.
 */
export function slowRules(state: State): ((method: string, path: string) => Slowed | null) | null {
    const pathOf = (path: string) => new URL(path, "http://127.0.0.1").pathname;
    if (state === "slow") {
        return (method, path) => {
            const at = pathOf(path);
            if (method === "POST" && (at === "/api/evidence-cleanup" || at === "/api/evidence-cleanup/site")) return { head: SLOW_MS, body: SLOW_MS };
            if (method === "GET" && (at === "/api/evidence-cleanup" || at === "/api/evidence-cleanup/site" || at === "/api/site-suites")) return { head: SLOW_MS };
            return null;
        };
    }
    if (state === "count-fails") {
        let counts = 0;
        return (method, path) => (method === "GET" && pathOf(path) === "/api/evidence-cleanup" ? { head: 1_500, fail: ++counts % 2 === 1 } : null);
    }
    return null;
}
const DAY = 24 * 60 * 60 * 1000;
const MB = 1_000_000;

const realOf = (path: string) => {
    try {
        return realpathSync(path);
    } catch {
        return resolve(path);
    }
};
/** Inside, not the same folder: by path, so `C:\runs-other` isn't inside `C:\runs`. */
const isInside = (child: string, parent: string) => {
    const rel = relative(realOf(parent), realOf(child));
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

/**
 * The runs folder the first look uses: dataDir's runs/, only if dataDir is inside the temporary folder and neither
 * the repo nor inside it, so the repo's runs/ can't be the one. Throws otherwise, before anything is written.
 */
export function firstLookRunsFolder(dataDir: string, repoRoot: string, tempRoot: string = tmpdir()): string {
    if (!isInside(dataDir, tempRoot)) throw new Error(`refused: ${dataDir} isn't inside the temporary folder ${tempRoot}`);
    if (realOf(dataDir) === realOf(repoRoot) || isInside(dataDir, repoRoot)) throw new Error(`refused: ${dataDir} is inside the repo ${repoRoot}`);
    return join(dataDir, "runs");
}

/** The app's environment: this folder for its data and runs, the old names dropped so they can't stand in. */
type Env = Record<string, string | undefined>;
export function firstLookEnv(dataDir: string, runsRoot: string, base: Env): Env {
    const env: Env = { ...base, MRONION_DATA_DIR: dataDir, MRONION_RUNS_ROOT: runsRoot };
    delete env.TESTFORGE_DATA_DIR;
    delete env.TESTFORGE_RUNS_ROOT;
    return env;
}

export const SITES = { shop: "https://old-shop.example", fixed: "https://fixed-shop.example", quiet: "https://reports-only.example" };

/** Sample runs for each state. Sizes are 1.5 MB a file, so the card's sizes look like a real folder's. */
export async function seedSamples(runsRoot: string, state: State, now = Date.now()) {
    const fail = (title: string): SampleTest => ({ title, status: "Failed", file: "on disk" });
    const pass = (title: string): SampleTest => ({ title, status: "Passed" });
    const run = (site: string, daysOld: number, tests: SampleTest[], extra: { pinned?: boolean; unreadableEvidence?: boolean } = {}) =>
        writeSampleRun(runsRoot, { site, finishedAt: new Date(now - daysOld * DAY).toISOString(), tests, fileBytes: 1.5 * MB, ...extra });
    const checkout = "checkout: the card form shows its errors";
    const search = "search: results load";
    const cart = "cart: the quantity updates";
    const login = "login: it remembers the user";

    if (state === "nothing") {
        await run(SITES.shop, 12, [fail(checkout), fail(search)]);
        await run(SITES.shop, 3, [fail(checkout)]);
        await run(SITES.quiet, 5, [pass("home: loads")]);
        return;
    }
    // Old repeats of unfixed failures (cleared), their newest evidence (kept), a failure fixed since (cleared),
    // a pinned run (kept), and a recent run (under 30 days: kept by the daily clean-up, cleared with its site).
    await run(SITES.shop, 90, [fail(checkout), fail(search)]);
    await run(SITES.shop, 75, [fail(checkout), fail(cart)]);
    await run(SITES.shop, 60, [fail(checkout), fail(login)]);
    await run(SITES.shop, 45, [fail(checkout), fail(search), fail("account: the address saves")]);
    await run(SITES.shop, 40, [fail(login)]);
    await run(SITES.shop, 10, [pass(cart), fail("banner: the offer shows")]);
    await run(SITES.shop, 120, [fail("wishlist: an item stays")], { pinned: true });
    // Every failure shown fixed: its warning names none.
    await run(SITES.fixed, 70, [fail("home: the hero image loads")]);
    await run(SITES.fixed, 20, [pass("home: the hero image loads")]);
    // Reports and no evidence.
    await run(SITES.quiet, 50, [pass("home: loads")]);
    await run(SITES.quiet, 5, [pass("home: loads")]);

    if (state === "unread") {
        await writeUnreadableRun(runsRoot);
        await run(SITES.shop, 50, [fail(checkout)], { unreadableEvidence: true });
    }
    if (state === "stopped") {
        const at = new Date(now - DAY / 2).toISOString();
        writeFileSync(join(runsRoot, "evidence-cleanup.json"), JSON.stringify({
            version: 1,
            state: "on",
            approvedAt: new Date(now - 3 * DAY).toISOString(),
            lastCleanup: {
                at, clearedRuns: 2, clearedBytes: 6 * MB, notCleared: { runs: 1, bytes: 3 * MB }, recordsNotMarked: 0, notRead: 0, evidenceUnreadable: 0, marked: 0,
                stoppedEarly: "A run started, so the clean-up stopped; it carries on once runs have finished.",
            },
        }, null, 2));
    }
}

type Remove = (dir: string, options: { recursive: boolean; force: boolean; maxRetries: number; retryDelay: number }) => Promise<void>;
/**
 * Item 32: the first look's folder, removed when it stops. Windows refuses to delete a file that is still open (a
 * viewer, the stopping server), so it is tried again while it is held, for up to waitMs; then, or if it fails, the
 * first look says so, with the folder to delete, rather than throwing or seeming to hang after Ctrl+C.
 * fs.promises.rm, not rmSync: Node 24's rmSync takes maxRetries and gives up at once (EPERM after 0.0 s), and rm
 * waits as long as a file is held (3 s for a 3 s hold, 60 s for a 60 s one; measured 2026-12-23), hence the bound.
 */
export async function removeFolder(dir: string, remove: Remove = rm, waitMs = 15_000): Promise<string> {
    const gaveUp = Symbol("gave up");
    let timer: NodeJS.Timeout | undefined;
    try {
        const removing = remove(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        const outcome = await Promise.race([removing, new Promise((resolve) => { timer = setTimeout(resolve, waitMs, gaveUp); })]);
        if (outcome === gaveUp) return `Couldn't remove ${dir} within ${waitMs / 1000} s: a file in it is still in use. Close what holds it, then delete the folder.`;
        return `Removed ${dir}.`;
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? String(error);
        return `Couldn't remove ${dir} (${code}): a file in it is still in use. Close what holds it, then delete the folder.`;
    } finally {
        clearTimeout(timer);
    }
}

/** TFP-329: what the two slowed states show, in the order the owner meets it. */
const STATE_NOTES: Partial<Record<State, string[]>> = {
    slow: [
        "",
        "  Slowed (this state): every count, and each delete, takes about 12 s, as on a big folder.",
        `  /sites: "Counting old evidence..." under the search box, and after 10 s "This can take a few minutes. You can leave this page open."`,
        `  Look up ${SITES.shop}: the confirmation and settings at once, the saved suites and saved evidence after.`,
        `  "Clear this site's evidence": "Checking what would be removed..."; "Clear: yes": "Removing evidence from <n> runs...",`,
        `  then "Updating the numbers...". "Clean up now and keep it on": "Checking, then removing evidence from <n> runs...", then`,
        `  "Updating the numbers...". The button pressed stays busy. On the Run page, open and close the lookup window while it counts.`,
    ],
    "count-fails": [
        "",
        `  Failing (this state): the count under the search box fails after 1.5 s: "Old evidence couldn't be counted." with "Try again".`,
        `  "Try again" counts again, and works; a reload fails again.`,
    ],
};

/** What the first look prints: where each part of the clean-up is, in the layout of item 33 (the owner's first look). */
export function guide(state: State, runsRoot: string) {
    const url = `http://127.0.0.1:${PORT}`;
    return [
        "",
        `Mr Onion's evidence clean-up on sample runs (${state}): ${url}`,
        `  Runs folder: ${runsRoot}`,
        "  It is removed when you stop this (Ctrl+C). The repo's runs/ folder isn't used.",
        "",
        `  ${url}/sites   Site lookup. Under the search box, while the first approval waits:`,
        `      "Old evidence from all sites can be cleaned up." with "Review", which opens the card at the bottom, for all sites.`,
        `      There: "Clean up now and keep it on" or "Not now" ("Not now" lasts until you restart this);`,
        `      once on, the "On" label and "Turn off automatic clean-up".`,
        `  Look up ${SITES.shop} (failures not shown fixed, a pinned run), ${SITES.fixed} (all fixed),`,
        `  or ${SITES.quiet} (reports, no evidence): "Saved evidence for this site", then "Clear this site's evidence";`,
        "  the card for all sites comes after it, at the bottom.",
        `  The Run page (${url}/) shows nothing about the clean-up; its "This site's confirmation and settings" opens the`,
        "  same Site lookup in a window.",
        "",
        "  Changed since shown: open /sites in two tabs, clean up in one, then in the other.",
        `  A run going: start a run on the Run page (${url} itself can be its site), then open /sites in another tab and "Review".`,
        ...(STATE_NOTES[state] ?? []),
        "  Other states: npm run first-look:evidence -- unread | stopped | nothing | slow | count-fails",
        "",
    ].join("\n");
}

async function main() {
    const state = (process.argv[2] ?? "waiting") as State;
    if (!STATES.includes(state)) {
        console.error(`Usage: npm run first-look:evidence [-- ${STATES.join(" | ")}]`);
        process.exit(2);
    }
    const repoRoot = process.cwd();
    const dataDir = mkdtempSync(join(tmpdir(), "mr-onion-first-look-"));
    const runsRoot = firstLookRunsFolder(dataDir, repoRoot);
    await seedSamples(runsRoot, state);

    // The values the self-test build was made with (.env.development); this folder's settings win.
    const fromFile = parseEnv(readFileSync(join(repoRoot, ".env.development"), "utf8"));
    const env = firstLookEnv(dataDir, runsRoot, { ...fromFile, ...process.env });
    const slow = slowRules(state);
    // The pass-through before the app (the fresh-context review): if its port is taken, no app is left running.
    let proxy: Awaited<ReturnType<typeof slowProxy>> | null = null;
    if (slow) {
        try {
            proxy = await slowProxy(`http://127.0.0.1:${APP_PORT}`, slow, Number(PORT));
        } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            console.error(code === "EADDRINUSE" ? `Port ${PORT} is in use: stop what is on it (another first look?), then try again.` : `The pass-through on ${PORT} couldn't start: ${String(error)}`);
            console.log(await removeFolder(dataDir));
            process.exit(1);
        }
    }
    const app = spawn(process.execPath, [join(repoRoot, "node_modules", "next", "dist", "bin", "next"), "start", "--hostname", "127.0.0.1", "--port", slow ? APP_PORT : PORT], { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "inherit", "inherit"] });
    console.log(guide(state, runsRoot));

    let done = false;
    const appExited = new Promise<void>((resolve) => app.once("exit", () => resolve()));
    /** Stops the app and waits for it (up to 5 s), so it holds none of the folder's files, then removes the folder. */
    const finish = async (code: number) => {
        if (done) return;
        done = true;
        await proxy?.close();
        if (app.exitCode === null && app.signalCode === null) app.kill();
        await Promise.race([appExited, new Promise((resolve) => setTimeout(resolve, 5_000))]);
        console.log(`Removing ${dataDir}...`);
        console.log(await removeFolder(dataDir));
        process.exit(code);
    };
    process.on("SIGINT", () => void finish(0));
    process.on("SIGTERM", () => void finish(0));
    app.on("exit", (code) => void finish(code ?? 0));
}

// Run as a script, not when its test imports it.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
