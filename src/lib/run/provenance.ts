/**
 * Phase 45 (TFP-230, owner decision 2026-11-29): what the server generated, so a run can tell which parts of a suite
 * are its own. When the server generates a suite it records, per site, the hashes of the parts it wrote itself
 * (split.ts's hostParts: the header's statements, and each describe's shell and each test the split puts on the host,
 * never a gap test, candidate or promoted entry it binds) from Mr Onion's own code, before any model's text is merged
 * in, less any test a person edited (a kept site-suite edit). A run reads that record
 * and runs on the host only the parts in it; everything else runs in the sandbox, the whole suite when a top-level
 * statement isn't one the server wrote. A suite with no record (an OpenAI suite, a suite the client wrote or edited,
 * a run with no address) is the sandbox's entire.
 *
 *   <data>/provenance/<site>.json   { generations: [{ at, parts: string[] }] }   the last GENERATIONS_KEPT of them
 *
 * Only hashes are kept: no code, nothing of the site's.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PAGE_VISIT_HELPER } from "@/lib/generate/page-visits";
import { originOf } from "@/lib/ownership/confirmation";
import { hostParts, provenanceParts } from "@/lib/run/split";
import { siteFolderName } from "@/lib/site-suites/store";
import { dataDir } from "@/lib/storage/data-dir";

/** A site's last few generations are trusted: a run uses the suite its page last generated, or one shortly before. */
const GENERATIONS_KEPT = 20;

type Record = { generations: Array<{ at: string; parts: string[] }> };

function fileFor(baseUrl: string): string | null {
    const origin = originOf(baseUrl);
    return origin ? join(dataDir(), "provenance", `${siteFolderName(origin)}.json`) : null;
}

async function load(file: string): Promise<Record> {
    try {
        const record = JSON.parse(await readFile(file, "utf8")) as Record;
        return Array.isArray(record?.generations) ? record : { generations: [] };
    } catch {
        return { generations: [] };
    }
}

/**
 * Records the parts of `mrOnionCode` (the server's own code, before any model's text) as the server's, for `baseUrl`'s
 * site: less the tests in `editedTests` (a person's edits, kept by the site suite), plus the fixed helper a model's
 * block may bring (routeAddedVisits' PAGE_VISIT_HELPER), which is Mr Onion's own text.
 */
export async function recordProvenance(baseUrl: string, mrOnionCode: string, editedTests: string[] = []): Promise<void> {
    const file = fileFor(baseUrl);
    if (!file) return;
    const edited = new Set(editedTests.flatMap((source) => provenanceParts(source).filter((part) => part.startsWith("test:"))));
    // Only what the split puts on the host (owner decision, 2026-12-01): a bound gap test, candidate or promoted entry
    // is never recorded, so it's the sandbox's even moved out of the title, annotation or describe that marks it.
    const parts = [...new Set([...hostParts(mrOnionCode), ...provenanceParts(PAGE_VISIT_HELPER)])].filter((part) => !edited.has(part));
    // One write at a time per site, each read after the one before: two runs started at once both land, neither lost.
    const previous = writing.get(file) ?? Promise.resolve();
    const done = previous.catch(() => {}).then(async () => {
        const record = await load(file);
        record.generations = [...record.generations, { at: new Date().toISOString(), parts }].slice(-GENERATIONS_KEPT);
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
