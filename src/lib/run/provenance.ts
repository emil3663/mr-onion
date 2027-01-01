/**
 * Phase 45 (TFP-230, owner decision 2026-11-29): what the server generated, so a run can tell which parts of a suite
 * are its own. When the server generates a suite it records, per site, the hashes of the parts of Mr Onion's own code
 * that the split puts on the host (split.ts's hostParts: each top-level statement, each describe's shell, each test it
 * keeps on the host), and a run runs on the host only the parts in that record; everything else runs in the sandbox,
 * the whole suite when a top-level statement isn't in it.
 *
 * What "Mr Onion's own code" is (TFP-312): the generator's suite as it wrote it this generation, and nothing from the
 * site suite: not its saved tests, even reused unedited (it is saved from the merged suite, so a body that closed its
 * own test could save a test under a template test's key), its gap tests or a person's kept edits; nor promoted
 * entries, pool candidates or the gap writer's new tests. A reused saved test whose text matches the template's is on
 * the host by its parts; one that differs (an older template version's) runs in the sandbox. Before
 * TFP-312 the record was taken from the merged suite, so a body that closed its own test early left its middle in a
 * describe's shell or the header, and that was recorded as the server's. Also recorded: the fixed helpers a merge
 * may add at the top level (the page-visit helper, the request and covered-host guards), which are Mr Onion's own text.
 * Less any test a person edited. A suite with no record (an OpenAI suite, a suite the client wrote or edited, a run
 * with no address) is the sandbox's entire.
 *
 *   <data>/provenance/<site>.json   { generations: [{ at, textRules, parts: string[] }] }   the last GENERATIONS_KEPT of them
 *
 * A generation counts only if its text was written under today's rules (mock/format.ts's TEXT_RULES): one from before
 * them is the server's no longer, so its suite runs in the sandbox until it is generated again.
 *
 * Only hashes are kept (of each part's tokens, split.ts's partHash): no code, nothing of the site's.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ACTIVE_GUARD_HELPER } from "@/lib/generate/active-guard";
import { TEXT_RULES } from "@/lib/generate/mock/format";
import { PAGE_VISIT_HELPER } from "@/lib/generate/page-visits";
import { READ_ONLY_GUARD_HELPER } from "@/lib/generate/read-only-guard";
import { originOf } from "@/lib/ownership/confirmation";
import { hostParts, provenanceParts } from "@/lib/run/split";
import { siteFolderName } from "@/lib/site-suites/store";
import { dataDir } from "@/lib/storage/data-dir";

/** A site's last few generations are trusted: a run uses the suite its page last generated, or one shortly before. */
const GENERATIONS_KEPT = 20;

type Record = { generations: Array<{ at: string; textRules?: number; parts: string[] }> };

function fileFor(baseUrl: string): string | null {
    const origin = originOf(baseUrl);
    return origin ? join(dataDir(), "provenance", `${siteFolderName(origin)}.json`) : null;
}

async function load(file: string): Promise<Record> {
    try {
        const record = JSON.parse(await readFile(file, "utf8")) as Record;
        return { generations: Array.isArray(record?.generations) ? record.generations.filter((generation) => generation?.textRules === TEXT_RULES) : [] };
    } catch {
        return { generations: [] };
    }
}

/**
 * Records the parts of `mrOnionCode` as the server's, for `baseUrl`'s site. `mrOnionCode` must be the generator's suite as
 * it wrote it this generation, never a suite with the site suite's or a model's text merged in (TFP-312). Less the tests in `editedTests`
 * (a person's edits, kept by the site suite), plus the fixed helpers a merge may add at the top level: a model's
 * block's PAGE_VISIT_HELPER (routeAddedVisits) and the guards' helpers withGuardHelper adds for a merged test.
 */
export async function recordProvenance(baseUrl: string, mrOnionCode: string, editedTests: string[] = []): Promise<void> {
    const file = fileFor(baseUrl);
    if (!file) return;
    const edited = new Set(editedTests.flatMap((source) => provenanceParts(source).filter((part) => part.startsWith("test:"))));
    // Only what the split puts on the host (owner decision, 2026-12-01): a bound gap test, candidate or promoted entry
    // is never recorded, so it's the sandbox's even moved out of the title, annotation or describe that marks it.
    const parts = [...new Set([...hostParts(mrOnionCode), ...[PAGE_VISIT_HELPER, READ_ONLY_GUARD_HELPER, ACTIVE_GUARD_HELPER].flatMap(provenanceParts)])].filter((part) => !edited.has(part));
    // One write at a time per site, each read after the one before: two runs started at once both land, neither lost.
    const previous = writing.get(file) ?? Promise.resolve();
    const done = previous.catch(() => {}).then(async () => {
        const record = await load(file);
        record.generations = [...record.generations, { at: new Date().toISOString(), textRules: TEXT_RULES, parts }].slice(-GENERATIONS_KEPT);
        await mkdir(join(file, ".."), { recursive: true });
        // Its own temporary file, so a write in another Mr Onion process never renames this one's away.
        const temporary = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
        await writeFile(temporary, JSON.stringify(record), "utf8");
        await rename(temporary, file);
    });
    writing.set(file, done);
    try {
        await done;
    } finally {
        if (writing.get(file) === done) writing.delete(file);
    }
}

/** Each site's record write in progress in this process. */
const writing = new Map<string, Promise<void>>();

/** Every part the server recorded as its own for `baseUrl`'s site; empty when there's none, or no address. */
export async function trustedParts(baseUrl: string | undefined): Promise<Set<string>> {
    const file = baseUrl ? fileFor(baseUrl) : null;
    if (!file) return new Set();
    return new Set((await load(file)).generations.flatMap((generation) => generation.parts));
}
