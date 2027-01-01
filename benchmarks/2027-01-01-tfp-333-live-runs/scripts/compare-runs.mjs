// Compares each site's run before and after, test by test, by name. Reads records/, writes names.md beside this folder.
//   node benchmarks/2027-01-01-tfp-333-live-runs/scripts/compare-runs.mjs
// A name is the title without its TFxx-NNN number (numbers shift when a test is added or removed), with each Toolshop
// database id (a ULID, new at every start) as <id>, and every same name numbered (#2, #3) in the order it ran.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const folder = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITES = [["Mr Onion's own page", "own"], ["Toolshop, clean", "clean"], ["Toolshop, with-bugs", "with-bugs"]];
const nameOf = (title) => title.replace(/^TF\w+-\d+: /, "").replace(/\b01[0-9A-HJKMNP-TV-Z]{24}\b/g, "<id>");

function load(site, side) {
    const run = JSON.parse(readFileSync(join(folder, "records", `${site}-${side}.json`), "utf8"));
    const tests = new Map();
    for (const record of run.records) {
        let name = nameOf(record.title);
        for (let n = 2; tests.has(name); n++) name = `${nameOf(record.title)} #${n}`;
        tests.set(name, record);
    }
    return { ...run, tests };
}

const list = (names) => (names.length === 0 ? ["None."] : names.map((name) => `- ${name.replace(/[|<>]/g, (c) => `\\${c}`)}`));
const out = ["# The tests by name, before and after", "", "Written by `scripts/compare-runs.mjs` from `records/`.", ""];
const table = ["| Site | Tests before | Tests after | Failed before | Failed after | Failing in both | No longer failing | Newly failing |", "| --- | --- | --- | --- | --- | --- | --- | --- |"];
const details = [];
for (const [label, site] of SITES) {
    const before = load(site, "before");
    const after = load(site, "after");
    const failing = (run) => [...run.tests].filter(([, record]) => record.status === "Failed").map(([name]) => name);
    const [was, is] = [failing(before), failing(after)];
    const both = was.filter((name) => is.includes(name));
    const gone = was.filter((name) => !is.includes(name));
    const fresh = is.filter((name) => !was.includes(name));
    table.push(`| ${label} | ${before.tests.size} | ${after.tests.size} | ${was.length} | ${is.length} | ${both.length} | ${gone.length} | ${fresh.length} |`);
    const removed = [...before.tests.keys()].filter((name) => !after.tests.has(name));
    const added = [...after.tests.keys()].filter((name) => !before.tests.has(name));
    const moved = [...before.tests.keys()].filter((name) => after.tests.has(name) && before.tests.get(name).status !== after.tests.get(name).status);
    const withStatus = (run, names) => names.map((name) => `${name} (${run.tests.get(name).status})`);
    details.push("", `## ${label}`, "", `Before: commit \`${before.commit}\`, run ${before.runId}. After: commit \`${after.commit}\`, run ${after.runId}.`,
        "", `**Tests removed (${removed.length}):**`, "", ...list(withStatus(before, removed)), "", `**Tests added (${added.length}):**`, "", ...list(withStatus(after, added)),
        "", `**Same name, other status (${moved.length}):**`, "", ...list(moved.map((name) => `${name} (${before.tests.get(name).status} to ${after.tests.get(name).status})`)),
        "", `**Newly failing (${fresh.length}):**`, "", ...list(fresh), "", `**No longer failing (${gone.length}):**`, "", ...list(gone), "", `**Failing before and after (${both.length}):**`, "", ...list(both));
}
writeFileSync(join(folder, "names.md"), [...out, ...table, ...details, ""].join("\n"));
console.log(table.join("\n"));
