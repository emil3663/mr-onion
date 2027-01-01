// Generates Standard suites from saved page data with one tree's own generator, normalised first as a real run's is.
//   node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types generate-suites.mjs <tree> <evidence folder> <out.json>
// Run from inside <tree> (a worktree of the commit), once for each commit; then compare-suites.mjs <before.json> <after.json>.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const [tree, folder, out] = process.argv.slice(2);
const load = (path) => import(pathToFileURL(join(tree, path)).href);
const { mockGenerate } = await load("src/lib/generate/mock/index.ts");
const { normalizeContentProfile, normalizeContentRules, normalizeTestAuditMode } = await load("src/lib/generate/normalize.ts");
const ALL = ["functional", "responsive/mobile", "performance/load", "security", "accessibility", "usability", "seo/content", "cookie/session", "database", "reliability"];
const TFP_167 = "benchmarks/2026-10-06-toolshop-known-bugs/runs-tfp167";
const INPUTS = [
    ["saved before TFP-333: own page", join(folder, "page-data/own-before.json.gz")],
    ["saved before TFP-333: Toolshop clean (TFP-167)", join(tree, TFP_167, "clean-standard-profile.json")],
    ["saved before TFP-333: Toolshop with-bugs (TFP-167)", join(tree, TFP_167, "with-bugs-standard-profile.json")],
    ["inspected with TFP-333: own page", join(folder, "page-data/own-after.json.gz")],
    ["inspected with TFP-333: Toolshop clean", join(folder, "page-data/clean-after.json.gz")],
    ["inspected with TFP-333: Toolshop with-bugs", join(folder, "page-data/with-bugs-after.json.gz")],
];
const suites = {};
for (const [label, file] of INPUTS) {
    const raw = JSON.parse(file.endsWith(".gz") ? gunzipSync(readFileSync(file)).toString("utf8") : readFileSync(file, "utf8"));
    const saved = raw.contentProfile ?? raw;
    const profile = normalizeContentProfile(saved);
    const rules = normalizeContentRules({ paths: saved.pages.map((page) => page.path) });
    suites[label] = mockGenerate(saved.baseUrl, "Check the site.", ALL, profile, rules, normalizeTestAuditMode("fast"));
}
writeFileSync(out, JSON.stringify(suites));
