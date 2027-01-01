import { routeAddedVisits, routePageVisits } from "./page-visits";
import { outsideOneFunctionBody, runsAtLoad } from "@/lib/gap-writer/code-check";
import { INTERACTIVE_ENV_VAR } from "@/lib/run/interactive";
import { gateDetails, MODEL_ACTIVE_REASON, MODEL_ACTIVE_SKIP, type TestGate } from "@/lib/run/test-gates";
import { commentText, escapeForSingleQuotedString } from "./mock/format";
import { SUITE_TITLES } from "./mock/suite";
import type { BestPracticeArea } from "./mock/types";

// Phase 21 TFP-100, Option B, built in Phase 34 (TFP-118, Decision 6): the
// template always generates; the local model is asked only for the areas the
// template left without a single executable test, and its tests are appended
// inside a block labelled with the model, so a run shows which generator
// wrote which test.

/** Never sent to the local model in this phase: GEN-32 (Phase 33) is still open. */
export const GAP_FILL_EXCLUDED_AREAS: readonly BestPracticeArea[] = ["reliability"];

/** Every local-model block's describe title starts with this. */
export const LOCAL_MODEL_SUITE_PREFIX = "Local model (";

/**
 * Selected or triggered areas where the template wrote zero tests, reliability
 * excluded - and, per GEN-43 (amended Decision 6), not an area the template
 * inspected and correctly found nothing to test: a gap is an area the template
 * could not test, not one where it looked and found nothing applicable.
 */
export function findGapAreas(
    areas: readonly BestPracticeArea[],
    testsByArea: Partial<Record<BestPracticeArea, number>>,
    notApplicable: Partial<Record<BestPracticeArea, string>> = {}
): BestPracticeArea[] {
    return areas.filter((area) => (testsByArea[area] ?? 0) === 0 && !GAP_FILL_EXCLUDED_AREAS.includes(area) && !notApplicable[area]);
}

/**
 * GEN-43 (amended Decision 6): the model's tests ignore the interactive rule -
 * live, one submitted a real login form with interactive tests off - and
 * gap-filling points it at the areas that submit forms. So the whole block is
 * skipped unless interactive tests are on, and reports as "Not run" with this
 * reason. Not per test: recognising a submit in model-written code is exactly
 * where a mistake writes data to a live site.
 */
export function gapFillSkipReason(model: string) {
    return `gap-fill test written by the local model (${model}): it may submit forms on the live site, so it only runs when ${INTERACTIVE_ENV_VAR}=1 is set for the run`;
}

/**
 * Phase 38 (TFP-146, owner decision, 2026-10-05): a suite written by OpenAI
 * sits at the interactive gate, like the local model's. It used to run in
 * full with interactive tests off, and nothing in it is checked for a submit.
 * When the run's areas include security it sits at the active gate instead,
 * as the local model's Comprehensive security scenarios do: a model's
 * security tests are expected to send script-shaped input (Mr Onion's own
 * quality check looks for it), and Decision 1 puts that at the active gate.
 */
export function openAiGate(areas: readonly string[]): TestGate {
    return areas.includes("security") ? "active" : "interactive";
}

export function openAiSkipReason(model: string) {
    return `test written by OpenAI (${model}): it may submit forms on the live site, so it only runs when ${INTERACTIVE_ENV_VAR}=1 is set for the run`;
}

/**
 * TFP-319 (planning session, 2026-12-11): a suite OpenAI wrote runs whole in the sandbox, and Playwright runs what its
 * describe holds outside its tests as it loads the file, which the describe's test.skip doesn't reach. So when its gate
 * is closed for the run it isn't loaded at all: each test is Not run with the gate's reason. `gates` is openAiGates'
 * reading of the suite (null for a describe with no gate); the server writes exactly one, and a suite OpenAI wrote
 * with none, or with a describe that has none, isn't loaded either. Null
 * when it may load: its gates all open.
 */
export function openAiSuiteNotLoaded(gates: ReadonlyArray<string | null>, interactiveOn: boolean, model: string): { reason: string; why: string } | null {
    // None at all, or a describe with none beside another's (the code review): no gate decides it, so it isn't loaded.
    if (gates.length === 0 || gates.includes(null)) return { reason: "a suite OpenAI wrote carries no gate: it isn't loaded", why: "a suite OpenAI wrote carries no gate" };
    if (gates.includes("active")) return { reason: MODEL_ACTIVE_REASON, why: "the suite OpenAI wrote is at the active gate, closed for this run (Decision 11)" };
    if (gates.includes("interactive") && !interactiveOn) return { reason: openAiSkipReason(model), why: "the suite OpenAI wrote is at the interactive gate, closed for this run" };
    return null;
}

const IMPORT_START = /^import\b/;
const IMPORT_END = /(from\s+['"][^'"]+['"]|^import\s+['"][^'"]+['"])\s*;?\s*$/;

/**
 * Wraps an OpenAI-written suite in one describe at its gate: interactive,
 * skipped unless interactive tests are on, or active, never run until the
 * ownership confirmation exists. Top-level imports (one or several
 * lines each) stay at the top, since a describe cannot hold them; the rest
 * is indented into the describe unchanged.
 */
export function gateOpenAiSuite(code: string, model: string, gate: TestGate = "interactive") {
    const imports: string[] = [];
    const body: string[] = [];
    let inImport = false;
    for (const line of code.split("\n")) {
        if (inImport || IMPORT_START.test(line)) {
            imports.push(line);
            inImport = !IMPORT_END.test(line);
        } else {
            body.push(line.trim() === "" ? "" : `    ${line}`);
        }
    }
    // TFP-168: its page visits wait for the page to draw, as the template's do (TFP-167).
    return routePageVisits(`${imports.join("\n")}

// Written by OpenAI (${commentText(model)}). Phase 38 (TFP-146): at the ${gate} gate.
test.describe('${escapeForSingleQuotedString(`OpenAI (${model})`)}', ${gateDetails(gate)}, () => {
    ${gate === "active" ? MODEL_ACTIVE_SKIP : `test.skip(process.env.${INTERACTIVE_ENV_VAR} !== '1', '${escapeForSingleQuotedString(openAiSkipReason(model))}');`}

${body.join("\n").replace(/^\n+|\n+$/g, "")}
});
`);
}

/** The merge refused the model's code: placed in its block, it could leave it (TFP-319, finding 10). */
export class ModelCodeOutsideBlock extends Error {}

/**
 * TFP-319 (finding 10): the block's `test.skip` reaches only the code inside it. The model's code is checked as it is
 * placed, after the merge has dropped its import lines and routed its visits: code that parsed on its own can change
 * shape there (a dropped line that closed a comment), close the block with its own `});`, and run with interactive
 * tests off. Placed code that is exactly one function body stays inside.
 */
export function assertInsideBlock(placed: string) {
    // Inside the block, the skip still reaches only its tests: what the block runs as the file loads is refused too.
    const why = outsideOneFunctionBody(placed) ?? runsAtLoad(placed);
    if (why) throw new ModelCodeOutsideBlock(why);
}

export function localModelSuiteTitle(model: string) {
    return `${LOCAL_MODEL_SUITE_PREFIX}${model})`;
}

/**
 * Appends the local model's suite to the template suite. Its
 * `@playwright/test` import is dropped (the template already has it) and the
 * rest is wrapped in a describe labelled with the model. With exactly one gap
 * area, an inner describe named after that area files its tests under it even
 * if the model forgot its own area block. The merged code is type-checked
 * again by the caller: anything the wrapping can't hold (another import, a
 * clashing top-level name) makes it fail and the template is used alone.
 * Throws ModelCodeOutsideBlock when the model's code could leave its block.
 */
export function mergeLocalSuite(templateCode: string, localCode: string, model: string, gapAreas: readonly BestPracticeArea[]) {
    const body = localCode
        .split("\n")
        .filter((line) => !/^\s*import\s+[^;]*from\s+['"]@playwright\/test['"];?\s*$/.test(line))
        .join("\n")
        .trim();
    const areaBlock = gapAreas.length === 1;
    const indent = areaBlock ? "        " : "    ";
    const indented = body
        .split("\n")
        .map((line) => (line.trim() === "" ? "" : `${indent}${line}`))
        .join("\n");
    const inner = areaBlock
        ? `    test.describe('${escapeForSingleQuotedString(SUITE_TITLES[gapAreas[0]])}', () => {\n${indented}\n    });`
        : indented;

    // TFP-168: the model's page visits go through tfGoto, defined once: the template's, or added here before the block.
    const routed = routeAddedVisits(templateCode, inner);
    assertInsideBlock(routed.code);
    return `${templateCode}
${routed.helper}
// Written by the local model (${commentText(model)}) for the selected areas the template
// generator left without tests: ${gapAreas.join(", ")}. Phase 34, Option B.
test.describe('${escapeForSingleQuotedString(localModelSuiteTitle(model))}', ${gateDetails("interactive")}, () => {
    test.skip(process.env.${INTERACTIVE_ENV_VAR} !== '1', '${escapeForSingleQuotedString(gapFillSkipReason(model))}');

${routed.code}
});
`;
}
