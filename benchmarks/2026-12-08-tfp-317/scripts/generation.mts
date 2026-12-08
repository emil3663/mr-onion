// TFP-317 Step 1: one real generation on the local Toolshop (http://localhost:4200), as the UI makes it: the page
// inspection (POST /api/introspect), then POST /api/generate with its profile, both called in-process (as TFP-313's
// proof run did). Claude Code is the site's gap writer, at the product's defaults (MRONION_GAP_LIMIT unset: 5 gaps;
// 3 attempts). Its own data folder; LOCALAPPDATA and PLAYWRIGHT_BROWSERS_PATH are set by the caller. Run from the
// repo root:
// node --import ./scripts/register-node-test-ts-resolver.mjs --import <dir>/register-hook.mjs --experimental-strip-types <this file> <outDir>
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const out = process.argv[2];
mkdirSync(out, { recursive: true });
process.env.MRONION_DATA_DIR = join(out, "data");
delete process.env.MRONION_GAP_LIMIT;
process.env.RECORD_CLAUDE_LOG = join(out, "claude-calls.jsonl");
process.env.RECORD_SANDBOX_LOG = join(out, "sandbox-checks.jsonl");
process.env.MRONION_CLAUDE_COMMAND = JSON.stringify([process.execPath, join(import.meta.dirname, "record-claude.mjs")]);

const root = process.cwd();
const at = (path: string) => pathToFileURL(join(root, path)).href;
const introspectRoute = await import(at("src/app/api/introspect/route.ts"));
const generateRoute = await import(at("src/app/api/generate/route.ts"));
const settingsRoute = await import(at("src/app/api/site-settings/route.ts"));
const { describeSiteSuite } = await import(at("src/lib/report/site-suite-text.ts"));
const { NextRequest } = await import(at("node_modules/next/server.js"));

const BASE = "http://localhost:4200";
const PATHS = ["/contact", "/auth/login"];
const post = (url: string, body: unknown) => new NextRequest(new URL(url), { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

const optIn = await settingsRoute.POST(post("http://localhost/api/site-settings", { baseUrl: BASE, gapWriter: "claude-code" }));
if (optIn.status !== 200) throw new Error(`opt-in failed: ${optIn.status}`);

const started = Date.now();
const inspected = await introspectRoute.POST(post("http://localhost/api/introspect", { baseUrl: BASE, paths: PATHS, namedFlows: [] }));
const profile = await inspected.json();
const inspectedAt = Date.now();
if (inspected.status !== 200) throw new Error(`introspect failed: ${inspected.status}`);
const response = await generateRoute.POST(post("http://localhost/api/generate", {
    baseUrl: BASE,
    description: "Check the pages.",
    selectedPractices: ["seo/content"],
    auditMode: "fast",
    contentRules: { paths: PATHS, requiredHeadings: [], requiredText: [], forbiddenText: [], selectedJourneyIds: [] },
    contentProfile: profile,
}));
const body = (await response.json()) as { siteSuite?: { gapTests?: unknown } };
const finished = Date.now();

const lines = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
const claude = lines(process.env.RECORD_CLAUDE_LOG);
const checks = lines(process.env.RECORD_SANDBOX_LOG);
const sum = (rows: Array<{ ms: number }>) => rows.reduce((total, row) => total + row.ms, 0);
const model = claude.filter((call) => call.kind === "model");
const otherCli = claude.filter((call) => call.kind !== "model");
// The checks and the model calls run one after another (write.ts); an overlap would be counted twice, so it is measured.
const overlapMs = model.reduce((total, call) => total + checks.reduce((inner, check) => inner + Math.max(0, Math.min(call.finished, check.finished) - Math.max(call.started, check.started)), 0), 0);
const totalMs = finished - started;
const summary = {
    started: new Date(started).toISOString(),
    finished: new Date(finished).toISOString(),
    status: response.status,
    totalMs,
    inspectionMs: inspectedAt - started,
    generateMs: finished - inspectedAt,
    modelCalls: model.length,
    modelMs: sum(model),
    otherCliCalls: otherCli.length,
    otherCliMs: sum(otherCli),
    sandboxChecks: checks.length,
    sandboxMs: sum(checks),
    sandboxStatuses: checks.map((check) => check.status),
    requests: checks.reduce((total, check) => total + (check.requests ?? 0), 0),
    retried: checks.reduce((total, check) => total + (check.retried ?? 0), 0),
    noConnect: checks.reduce((total, check) => total + (check.noConnect ?? 0), 0),
    connectionLogsRead: checks.filter((check) => check.connectionLog === "read").length,
    overlapMs,
    restMs: totalMs - sum(model) - sum(checks),
    gapTests: body.siteSuite?.gapTests ?? null,
    report: body.siteSuite ? describeSiteSuite(body.siteSuite as never) : null,
};
writeFileSync(join(out, "generation.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, gapTests: undefined, report: undefined }));
process.exit(0);
