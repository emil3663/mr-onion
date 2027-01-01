import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { escapeForSingleQuotedString } from "@/lib/generate/mock/format";
import { READ_ONLY_GUARD_HELPER } from "@/lib/generate/read-only-guard";
import { findTypeErrors } from "@/lib/generate/validate";
import { originOf, urlsTheCrawlRecorded } from "@/lib/ownership/confirmation";
import { flattenSuites } from "@/lib/report/execution";
import { INTERACTIVE_ENV_VAR } from "@/lib/run/interactive";
import { mrOnionOwnPorts, sandboxAllowList } from "@/lib/sandbox/network";
import { sandboxEnv } from "@/lib/sandbox/run-pass";
import { runInSandbox } from "@/lib/sandbox/sandbox";
import { underBothNames } from "@/lib/settings";
import { forbiddenConstruct } from "./code-check";
import type { JsonReport } from "@/lib/report/types";
import type { GapTarget } from "./writers";

/**
 * Phase 42 (TFP-194, Decision 5): a written gap test, composed by Mr Onion
 * and run behind the gates before it can join a site suite.
 *
 * The writer gives only a test body. Mr Onion wraps it: a test at the
 * read-only gate, its whole body inside Phase 41's request guard, so any
 * request but GET, HEAD or QUERY and any form submission is aborted and
 * fails the test as a breach. A breach rejects the test outright.
 *
 * Before it runs, the body must type-check, and it must not reach for Node
 * (require, import(), process, the file system, child processes). A test
 * runs in Node, not only in the page, so model-written code is held to the
 * page and Playwright's API. This is a heuristic, not a sandbox.
 *
 * TFP-202: the check reads the body's syntax tree and covers the network and
 * code built at run time too (code-check.ts), and the test runs with only the
 * environment Playwright needs (src/lib/run/child-env.ts): no keys, tokens or
 * Mr Onion settings.
 */


export function gapTestTitle(target: GapTarget) {
    return `gap test: ${target.label ?? target.name} on ${target.page}`;
}

/**
 * The test as it is saved and run: title, the read-only gate, its page and target, and the body inside the guard.
 * TFP-203: a pool candidate bound as the gap's test also names the candidate, so its runs count as its evidence.
 */
export function composeGapTest(target: GapTarget, body: string, candidate?: string): string {
    const indented = body.split("\n").map((line) => (line.trim() ? `      ${line}` : "")).join("\n");
    return `  test('${escapeForSingleQuotedString(gapTestTitle(target))}', { annotation: [{ type: 'gate', description: 'read-only' }, { type: 'page', description: '${escapeForSingleQuotedString(target.page)}' }, { type: 'gap-test', description: '${escapeForSingleQuotedString(target.key)}' }${candidate ? `, { type: 'candidate', description: '${escapeForSingleQuotedString(candidate)}' }` : ""}] }, async ({ page }) => {
    await tfReadOnlyGuarded(page, async () => {
${indented}
    });
  });`;
}

export function gapSpec(baseUrl: string, tests: string[]): string {
    return `import { test, expect } from '@playwright/test';

test.use({ baseURL: '${escapeForSingleQuotedString(baseUrl)}' });

${READ_ONLY_GUARD_HELPER}

${tests.join("\n\n")}
`;
}

export type GapRunOutcome =
    | { verdict: "passed" }
    | { verdict: "failed"; message: string }
    | { verdict: "breach"; message: string }
    | { verdict: "invalid"; message: string };

/** The checks before a run: Node access, then the type check of the whole spec. */
export function checkGapBody(baseUrl: string, target: GapTarget, body: string): GapRunOutcome | null {
    if (!body.trim()) return { verdict: "invalid", message: "the answer held no test body" };
    const reached = forbiddenConstruct(body);
    if (reached) return { verdict: "invalid", message: `the body uses ${reached}, which a gap test may not; it may use only the page, expect and Playwright's API, with no imports, no Node and no requests but the page's own` };
    const errors = findTypeErrors(gapSpec(baseUrl, [composeGapTest(target, body)]));
    return errors.length > 0 ? { verdict: "invalid", message: `the test does not type-check: ${errors.slice(0, 5).join("; ")}` } : null;
}

/** Runs one composed test with the Playwright CLI: Chromium, one worker, interactive tests off. */
export async function runGapTest(baseUrl: string, target: GapTarget, body: string): Promise<GapRunOutcome> {
    const invalid = checkGapBody(baseUrl, target, body);
    if (invalid) return invalid;
    return runGapSpec(gapSpec(baseUrl, [composeGapTest(target, body)]));
}

/** The baseURL a gap spec sets (gapSpec), for the sandbox's allowed set. */
function baseUrlOf(spec: string): string | null {
    const match = /test\.use\(\{\s*baseURL:\s*'((?:\\.|[^'\\])*)'/.exec(spec);
    return match ? match[1].replace(/\\(.)/g, "$1") : null;
}

/**
 * Runs one spec as given, in the sandbox (Phase 45, TFP-230): a gap test is model-written, so it never runs on the host,
 * not even to be checked before it's saved. Only for a spec whose bodies have passed checkGapBody (runGapTest), or a
 * test's own. Its network is the allowed set for the spec's baseURL; with no Docker the outcome is "failed" with
 * Decision 5's reason, so a test that couldn't be checked is never saved.
 */
export async function runGapSpec(spec: string): Promise<GapRunOutcome> {
    const baseUrl = baseUrlOf(spec);
    const origin = baseUrl ? originOf(baseUrl) : null;
    const network = baseUrl
        ? sandboxAllowList({ target: baseUrl, ...(origin ? await urlsTheCrawlRecorded(origin) : {}), own: await mrOnionOwnPorts() })
        : undefined;
    const outputDir = await mkdtemp(join(tmpdir(), "mr-onion-gap-out-"));
    try {
        const result = await runInSandbox({
            specs: [{ name: "gap-test.spec.ts", content: spec }],
            outputDir,
            ...(network ? { network } : {}),
            timeoutMs: 3 * 60_000,
            env: sandboxEnv(underBothNames({ [INTERACTIVE_ENV_VAR]: "0" })),
        });
        if (result.status === "unavailable") return { verdict: "failed", message: (result.reason.includes(result.detail) ? result.reason : `${result.reason} (${result.detail})`).slice(0, 2000) };
        return gapOutcomeOf(result.report, result.reportProblem);
    } finally {
        await rm(outputDir, { recursive: true, force: true });
    }
}

/**
 * A gap check's outcome from the sandbox's report. A report cut short (the container ended at its limit) is no
 * result, never an error that ends the generation (TFP-230's review).
 */
export function gapOutcomeOf(report: string | null, reportProblem?: string | null): GapRunOutcome {
    let parsed: JsonReport | null = null;
    try {
        parsed = report ? (JSON.parse(report) as JsonReport) : null;
    } catch {
        return { verdict: "failed", message: "Playwright's report couldn't be read (cut short)" };
    }
    const [record] = parsed ? flattenSuites(parsed.suites ?? []) : [];
    if (!record) return { verdict: "failed", message: `Playwright reported no result${reportProblem ? ` (${reportProblem})` : ""}` };
    if (record.status === "Passed") return { verdict: "passed" };
    const message = (record.rawMessage || record.status).slice(0, 2000);
    return /read-only guard breach/.test(message) ? { verdict: "breach", message } : { verdict: "failed", message };
}
