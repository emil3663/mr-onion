// TFP-313 proof run: one real gap-writer generation on the local Toolshop (clean, sprint5, http://localhost:4200),
// through POST /api/generate in-process (as the unit tests call it), with Claude Code as the site's writer and
// Ponytail installed (mode off). Its own data folder; MRONION_GAP_LIMIT=1. Run from the repo root:
// node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types <this file> <outDir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const out = process.argv[2];
mkdirSync(out, { recursive: true });
process.env.MRONION_DATA_DIR = join(out, "data");
process.env.MRONION_GAP_LIMIT = "1";
process.env.RECORD_CLAUDE_LOG = join(out, "claude-calls.jsonl");
process.env.MRONION_CLAUDE_COMMAND = JSON.stringify([process.execPath, join(import.meta.dirname, "record-claude.mjs")]);

const root = process.cwd();
const at = (path: string) => pathToFileURL(join(root, path)).href;
const generateRoute = await import(at("src/app/api/generate/route.ts"));
const settingsRoute = await import(at("src/app/api/site-settings/route.ts"));
const { describeSiteSuite } = await import(at("src/lib/report/site-suite-text.ts"));
const { NextRequest } = await import(at("node_modules/next/server.js"));

const BASE = "http://localhost:4200";
const post = (url: string, body: unknown) => new NextRequest(new URL(url), { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

const optIn = await settingsRoute.POST(post("http://localhost/api/site-settings", { baseUrl: BASE, gapWriter: "claude-code" }));
if (optIn.status !== 200) throw new Error(`opt-in failed: ${optIn.status}`);
const started = new Date().toISOString();
const response = await generateRoute.POST(post("http://localhost/api/generate", { baseUrl: BASE, description: "Check the pages.", selectedPractices: ["seo/content"], contentRules: { paths: ["contact", "auth/login"] } }));
const body = (await response.json()) as { siteSuite?: { gapTests?: unknown } };
const finished = new Date().toISOString();
writeFileSync(join(out, "generation.json"), JSON.stringify({ started, finished, status: response.status, gapTests: body.siteSuite?.gapTests ?? null, text: body.siteSuite ? describeSiteSuite(body.siteSuite as never) : null }, null, 2));
console.log(JSON.stringify({ status: response.status, gapTests: body.siteSuite?.gapTests ?? null }, null, 2));
process.exit(0);

