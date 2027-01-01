/**
 * A generated suite holds only the template's own statements, whatever text the page data, the content rules or the
 * run's settings carry. Each text is written in as data: inside one string, one regular expression or one comment.
 *
 * Every suite is generated twice from the same page data: once with a text added to its fields, once with that text's
 * plain twin (the same length, the characters special to a literal replaced). The two suites, parsed, must be the same tree but
 * for what their literals say: no statement more, none fewer, none different, and no parse error.
 *
 * ISTQB techniques:
 * - equivalence partitioning: one text for each way out of a literal (its quote, a backslash, a line break of each
 *   kind, a slash, a template's `${`), and for each pass over the written code (a replacement pattern, a placeholder);
 * - each field on its own as well as all together, so one that changes what is generated doesn't hide another.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/generate/page-text.test.ts
 */
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { selectComprehensivePages } from "../comprehensive/pages.ts";
import { normalizeRunMode, type ComprehensiveRunMode } from "../comprehensive/run-mode.ts";
import { appendToDescribes } from "../site-suites/reuse.ts";
import { buildComprehensiveSuite, mergeComprehensiveScenarios } from "./comprehensive.ts";
import { gateOpenAiSuite, mergeLocalSuite } from "./gap-fill.ts";
import { mockGenerate } from "./mock/index.ts";
import { BEST_PRACTICE_OPTIONS, type ContentProfile } from "./mock/types.ts";
import { normalizeBaseUrl, normalizeContentProfile, normalizeContentRules } from "./normalize.ts";

const RUNS = "tfPwned()";
/** One text for each way a value could end the literal or comment it is written in, or change as the code is assembled. */
const TEXTS: Record<string, string> = {
    "a slash": `x/,${RUNS},/x`,
    "a slash, as a tagged template": "x/,Function`tfPwned()```,/x",
    "a single quote": `'); ${RUNS}; ('`,
    "a backslash before the quote": `\\'); ${RUNS}; //`,
    "a double quote": `"); ${RUNS}; ("`,
    "a backtick and a placeholder": `\`); \${${RUNS}}; (\``,
    "a line feed": `x\n${RUNS};//`,
    "a carriage return": `x\r${RUNS};//`,
    "a line separator": `x\u2028${RUNS};//`,
    "a paragraph separator": `x\u2029${RUNS};//`,
    "a comment's end": `*/ ${RUNS}; /*`,
    "replacement patterns": "$& $' $` $1 $$",
    "the templates' placeholders": "__DETAILS__ __PATH__ __TAGS__ __SESSION_NAME__ __MAX_DAYS__",
    "a test's own opening": `', async ({ page }) => { ${RUNS}; }); test('x`,
    "a visit's own code": "await page.goto('/'); test.use({ baseURL: 'x' });",
};
/**
 * The same text with nothing special to a literal in it: its words, spaces and lengths stay, as what is generated can
 * depend on them (an undo/redo pair, a check that loads a page). In an address a slash stays, for the same reason.
 */
const twin = (text: string, address: boolean) => text.replace(/[\n\r\u2028\u2029]/g, " ").replace(/__/g, "--").replace(address ? /[\\'"`$]/g : /[\\'"`$/]/g, "-");

const isAddress = (value: string) => /^(\/|#|https?:)/.test(value);
/**
 * The text after an address, or before its last part when that is an id (so cards stay a group by the address they
 * share; an address with a line break is in no group, so it has none there); before anything else, as its own word (so a check that reads a description's start reads it).
 */
const added = (value: string, text: string) => (isAddress(value) && /[a-z]\/\d+$/.test(value) ? value.replace(/\/(\d+)$/, (_all, id: string) => `${twinOrText(text.replace(/[\n\r\u2028\u2029]/g, " "), true)}/${id}`) : isAddress(value) ? `${value}${twinOrText(text, true)}` : `${twinOrText(text, false)} ${value}`);
let useTwin = false;
const twinOrText = (text: string, address: boolean) => (useTwin ? twin(text, address) : text);

/** Values the page data may only take from a fixed list: normalising drops any other, and a change here changes what is generated. */
const FIXED = new Set(["category", "elementType", "linkType", "targetBehavior", "kind", "source", "scannedAt", "ariaPressed", "ariaSelected", "ariaChecked", "ariaExpanded"]);
/** Fields that must agree with each other, or the graph and its journeys are dropped. */
const TOGETHER = ["path", "from", "to", "declaredExitPath", "id:journey", "requestedPaths"];

type Json = { [key: string]: unknown };
/** `value` with the text added to every string of the chosen fields ("*" for all but the fixed ones). */
function withText(value: unknown, text: string, fields: Set<string> | "*", key = "", inJourney = false): unknown {
    if (typeof value === "string") {
        const name = key === "id" && inJourney ? "id:journey" : key;
        return (fields === "*" ? !FIXED.has(key) : fields.has(name)) ? added(value, text) : value;
    }
    if (Array.isArray(value)) return value.map((item) => withText(item, text, fields, key, inJourney));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, withText(item, text, fields, name, inJourney || name === "journeys")]));
    return value;
}

/** The recorded page data, with one of each thing a builder writes from. */
function pageData(): Json {
    const profile = JSON.parse(readFileSync(join(process.cwd(), "benchmarks/2026-09-29/content-profile.json"), "utf8")) as Json & { pages: Json[]; dependencyMap: Json[]; siteGraph: { nodes: Json[]; edges: Json[] }; journeys: Json[] };
    const site = "http://127.0.0.1:4410";
    const element = (over: Json, locator: Json = {}) => ({ text: "", url: null, category: "action", elementType: "button", containerLabel: "Tools", expectedStatus: null, isVisible: true, ariaPressed: null, ariaSelected: null, ariaChecked: null, ariaExpanded: null, groupId: null, ...over, locator: { role: null, name: "", label: "", placeholder: "", id: "", inputType: "", ...locator } });
    const link = (over: Json) => ({ text: "", url: `${site}/a`, rawHref: "/a", category: "navigation", linkType: "internal", containerLabel: "Main", expectedStatus: null, isVisible: true, target: "", targetBehavior: "same-window", titleAttribute: "", downloadName: "", requiresAuth: false, isSecure: false, ...over });
    const [home, ...rest] = profile.pages;
    const first = {
        ...home,
        actionableElements: [
            ...(home.actionableElements as Json[]),
            element({ text: "undo" }), element({ text: "redo" }),
            element({ text: "List", groupId: "view", ariaPressed: "true" }), element({ text: "Grid", groupId: "view", ariaPressed: "false" }),
            element({ text: "bare" }), element({}, { id: "only-id" }), element({}, { role: "button", name: "named" }), element({ text: "gone", isVisible: false }),
            element({ elementType: "input", category: "form" }, { placeholder: "City" }), element({ elementType: "input", category: "form", url: "/f" }, { inputType: "search" }),
            element({ elementType: "select", category: "form", text: "One Two" }), element({ elementType: "textarea", category: "form", text: "Words" }),
            element({ elementType: "form", category: "form", text: "Join", url: `${site}/join`, form: { action: "/join", method: "post", occurrence: 0, fields: [{ tag: "input", type: "text", name: "who", id: "" }] } }),
            element({ elementType: "link", category: "api", text: "Feed", url: `${site}/api/feed`, expectedStatus: 302 }), element({ category: "api", text: "Load more" }), element({ category: "api", text: "Refresh", url: `${site}/api/refresh` }),
            element({ elementType: "link", category: "navigation", url: `${site}/plain`, text: "Plain" }),
            // A form whose fields are found by label, by placeholder and by name only.
            element({ elementType: "form", category: "form", text: "Write" }),
            element({ elementType: "input", category: "form" }, { role: "textbox", label: "Subject", inputType: "text" }), element({ elementType: "input", category: "form" }, { role: "textbox", placeholder: "Your town", inputType: "text" }),
            element({ elementType: "input", category: "form" }, { role: "textbox", name: "Nickname", inputType: "text" }), element({ category: "form", text: "Save" }),
        ],
        linkDetails: [
            ...(home.linkDetails as Json[]),
            link({ text: "Mail us", linkType: "mailto", url: "mailto:a@example.com", rawHref: "mailto:a@example.com" }),
            link({ text: "Guide", linkType: "download", url: `${site}/guide.pdf`, rawHref: "/guide.pdf", downloadName: "guide.pdf" }),
            link({ text: "Elsewhere", linkType: "external", url: "https://example.com/x", rawHref: "https://example.com/x", target: "_blank", targetBehavior: "new-tab", isSecure: true }),
            link({ text: "Down", linkType: "anchor", url: `${site}/#down`, rawHref: "#down" }), link({ text: "Account", requiresAuth: true, url: `${site}/account`, rawHref: "/account" }),
            link({ text: "Contact", url: `${site}/#/contact`, rawHref: "#/contact" }), link({ url: `${site}/icon`, rawHref: "/icon" }), link({ url: `${site}/no-href`, rawHref: "" }), link({ text: "Hidden", isVisible: false, url: `${site}/h`, rawHref: "/h" }), link({ isVisible: false, url: `${site}/i`, rawHref: "/i" }), link({ text: "Hidden route", isVisible: false, url: `${site}/#/h`, rawHref: "#/h" }),
            link({ text: "Status", category: "api", url: `${site}/api/status`, rawHref: "/api/status", expectedStatus: 200 }), link({ text: "Nothing", linkType: "inert", rawHref: "#", url: `${site}/#` }),
            ...[1, 2, 3, 4, 5].map((n) => link({ text: `Product ${n} $${n}.00`, url: `${site}/product/${n}`, rawHref: `/product/${n}`, containerLabel: "" })),
        ],
        dragDropTargets: [
            { text: "Card", containerLabel: "Board", isVisible: true, isDraggableSource: true, isDropTarget: false, tagName: "div", id: "card", className: "card", ariaLabel: "" },
            { text: "", containerLabel: "Board", isVisible: true, isDraggableSource: false, isDropTarget: true, tagName: "section", id: "", className: "zone", ariaLabel: "" },
            { text: "", containerLabel: "", isVisible: true, isDraggableSource: false, isDropTarget: true, tagName: "main", id: "", className: "", ariaLabel: "Canvas" },
            { text: "", containerLabel: "", isVisible: true, isDraggableSource: true, isDropTarget: true, tagName: "aside", id: "", className: "", ariaLabel: "" },
        ],
        storageUsage: { localStorage: true, sessionStorage: true, indexedDB: true },
    };
    const deps = ["xhr-fetch", "form-action", "third-party-script", "iframe", "redirect", "cookie"].map((kind) => ({ host: "api.example.com", kind, sampleUrl: "https://api.example.com/v1/items", sameOrigin: false, method: "GET", rawValue: "/v1/items", occurrences: 1, paths: ["/"] }));
    const steps = (profile.journeys.find((journey) => (journey.steps as Json[]).some((step) => step.kind === "form-submit")) ?? profile.journeys[0]) as Json;
    const edge = (kind: string) => ({ from: "/", to: "/notes", kind, text: "Go", rawValue: "/notes", tagName: "a", attributeName: "href", containerLabel: "Main" });
    const journeys = [
        ...profile.journeys,
        { ...steps, id: "named|Buy|x", source: "named", label: "Buy", declaredExitPath: "/done", exitInGraph: false },
        { ...steps, id: "named|Go|y", source: "named", label: "Go", path: ["/", "/notes"], steps: [edge("link")], declaredExitPath: "/done", exitInGraph: false },
        { ...steps, id: "named|Post|z", source: "named", label: "Post", path: ["/", "/notes"], steps: [{ ...edge("form-submit"), tagName: "button", attributeName: "formaction" }], declaredExitPath: null, exitInGraph: true },
    ];
    const edges = [...profile.siteGraph.edges, edge("link"), { ...edge("form-submit"), tagName: "button", attributeName: "formaction" }];
    return { ...profile, requestedPaths: ["/", "/notes"], failedPages: [{ path: "/gone", reason: "timeout" }], pages: [first, ...rest, { ...home, path: "/empty", url: `${site}/empty`, actionableElements: [], linkDetails: [] }], dependencyMap: [...profile.dependencyMap, ...deps], siteGraph: { ...profile.siteGraph, edges }, journeys };
}

const RULES = { paths: ["/", "/notes", "/empty"], requiredHeadings: ["Welcome"], requiredText: ["Hello"], forbiddenText: ["Lorem"] };
type Inputs = { profile: ContentProfile; rules: Json; description: string; baseUrl: string };

function suites({ profile, rules, description, baseUrl }: Inputs): Record<string, string> {
    const address = normalizeBaseUrl(baseUrl);
    assert.ok(address.ok);
    const contentRules = normalizeContentRules({ ...rules, selectedJourneyIds: (profile.journeys ?? []).map((journey) => journey.id) });
    const comprehensive = (area: "security" | "accessibility") => {
        const mode = normalizeRunMode({ kind: "comprehensive", area }) as ComprehensiveRunMode;
        // A page cap of two, so the pages left out are named too.
        return buildComprehensiveSuite(address.value, mode, { ...selectComprehensivePages(profile, address.value, 2) });
    };
    return {
        standard: mockGenerate(address.value, description, [...BEST_PRACTICE_OPTIONS], profile, contentRules, "deep"),
        // Its start page couldn't be loaded, so the reason is written in.
        "standard, fast": mockGenerate(address.value, description, [...BEST_PRACTICE_OPTIONS], { ...profile, failedPages: (profile.failedPages ?? []).map((page) => ({ ...page, path: profile.requestedPaths?.[0] ?? "/" })) }, contentRules, "fast"),
        demoqa: mockGenerate("https://demoqa.com", description, [...BEST_PRACTICE_OPTIONS], profile, contentRules, "fast"),
        "comprehensive security": comprehensive("security"),
        "comprehensive accessibility": comprehensive("accessibility"),
    };
}

/** The suite's tree: every node's kind, its names and operators, and for a literal only which kind it is. */
function treeOf(code: string, where: string): string[] {
    const file = ts.createSourceFile("suite.spec.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) as ts.SourceFile & { parseDiagnostics: ts.Diagnostic[] };
    assert.deepEqual(file.parseDiagnostics.map((problem) => ts.flattenDiagnosticMessageText(problem.messageText, " ")), [], `${where} parses`);
    const tree: string[] = [];
    const visit = (node: ts.Node) => {
        // A list of plain words (a check's hints, drawn from the page's text) may differ in length.
        if (ts.isArrayLiteralExpression(node) && node.elements.every(ts.isStringLiteral)) return void tree.push("words");
        const text = ts.isIdentifier(node) ? node.text : ts.isRegularExpressionLiteral(node) ? /[a-z]*$/.exec(node.text)![0] : ts.isNumericLiteral(node) ? node.text : "";
        tree.push(`${ts.SyntaxKind[node.kind]} ${text}`);
        ts.forEachChild(node, visit);
    };
    visit(file);
    return tree;
}

/** Every string and regular expression the suite holds, as it reads when run. */
function literalsOf(code: string): string {
    const texts: string[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isStringLiteralLike(node) || ts.isRegularExpressionLiteral(node)) texts.push(node.text);
        ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile("suite.spec.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS));
    return texts.join("\n");
}

function inputsWith(text: string, fields: Set<string> | "*", normalized: boolean): Inputs {
    const raw = withText(pageData(), text, fields) as Json;
    // Normalising drops a journey whose path has a line break, so its text has none there; not normalised, it keeps them.
    if (normalized) for (const part of ["siteGraph", "journeys"]) raw[part] = withText(pageData()[part], text.replace(/[\n\r\u2028\u2029]/g, " "), fields, part, part === "journeys");
    const all = fields === "*";
    // An address the URL parser accepts, as a run's must be. On its own, the first page is at it, so its elements are checked there.
    const baseUrl = all || fields.has("baseUrl") ? `http://127.0.0.1:4410/a${twinOrText(text, true)}` : "http://127.0.0.1:4410";
    if (!all && fields.has("baseUrl")) (raw.pages as Json[])[0].url = baseUrl;
    return {
        profile: (normalized ? normalizeContentProfile(raw) : raw) as ContentProfile,
        rules: (all || fields.has("rules") ? withText(RULES, text, "*") : RULES) as Json,
        description: all || fields.has("description") ? `${twinOrText(text, false)} Check the login.` : "Check the login.",
        baseUrl,
    };
}

/** The fields a text goes in: every one; every one but the addresses, which decide which page's elements are checked. */
const names = new Set<string>();
const collect = (value: unknown, key = "") => {
    if (typeof value === "string" && !FIXED.has(key) && !TOGETHER.includes(key)) names.add(key);
    else if (Array.isArray(value)) value.forEach((item) => collect(item, key));
    else if (value && typeof value === "object") for (const [inner, item] of Object.entries(value)) collect(item, inner);
};
collect(pageData());
const ALL_BUT_ADDRESSES = new Set([...names, "rules", "description"]);

/** Both generations of one text in the given fields, compared tree by tree. */
function assertOnlyTheTemplates(text: string, fields: Set<string> | "*", normalized: boolean, label: string): Record<string, string> {
    const generate = (plain: boolean) => {
        useTwin = plain;
        try {
            return suites(inputsWith(text, fields, normalized));
        } finally {
            useTwin = false;
        }
    };
    const written = generate(false);
    const expected = generate(true);
    for (const name of Object.keys(written)) {
        const where = `${name}, ${label}`;
        const tree = treeOf(written[name], where);
        const twins = treeOf(expected[name], `${where} (plain twin)`);
        const at = tree.findIndex((entry, index) => entry !== twins[index]);
        assert.ok(tree.length === twins.length && at < 0, `${where}: the suite has other statements than the template's: ${tree.slice(Math.max(0, at - 3), at + 3).join(" > ")} instead of ${twins.slice(Math.max(0, at - 3), at + 3).join(" > ")}`);
        assert.ok(!tree.includes("Identifier tfPwned"), `${where}: the text isn't code`);
    }
    return written;
}

for (const [name, text] of Object.entries(TEXTS)) {
    test(`${name} in every field at once stays data, in Standard and Comprehensive`, () => {
        for (const normalized of [true, false]) {
            assertOnlyTheTemplates(text, "*", normalized, `${name} in every field${normalized ? "" : ", not normalised"}`);
            assertOnlyTheTemplates(text, ALL_BUT_ADDRESSES, normalized, `${name} in every field but the pages' paths${normalized ? "" : ", not normalised"}`);
        }
    });
}

test("every text in each field on its own stays data", () => {
    // One text that holds every way out at once, less the line breaks' own copies.
    const all = `x/,${RUNS},/x '); ${RUNS}; \\'); "); \`\${${RUNS}}\`\n${RUNS};//\u2028${RUNS};//\u2029*/ $& __DETAILS__`;
    for (const fields of [...[...names].map((name) => [name]), TOGETHER, [...TOGETHER, "rules"], ["rules"], ["description"], ["baseUrl"]]) assertOnlyTheTemplates(all, new Set(fields), false, `the field ${fields.join(" + ")}`);
});

test("each field a builder writes reaches the suite in this test's page data, so none above is checked against nothing", () => {
    const missing: string[] = [];
    const reaches = (fields: string[], rawOnly = false) => {
        const mark = "tfmark";
        const written = Object.values(suites(inputsWith(mark, new Set(fields), !rawOnly))).map(literalsOf).join("\n");
        if (!written.includes(mark)) missing.push(fields.join(" + "));
    };
    for (const field of ["title", "metaDescription", "headings", "text", "url", "rawHref", "containerLabel", "role", "name", "label", "placeholder", "id", "inputType", "tagName", "className", "ariaLabel", "downloadName", "sampleUrl", "host", "rules", "baseUrl"]) reaches([field]);
    reaches(TOGETHER);
    reaches(["action"], true);
    assert.deepEqual(missing, []);
});

test("a value of the wrong type in a numeric or true/false field is never written as code", () => {
    const wrong = `0); ${RUNS}; (0`;
    const swap = (value: unknown, key = ""): unknown => {
        if (typeof value === "number" || typeof value === "boolean" || key === "expectedStatus") return wrong;
        if (Array.isArray(value)) return value.map((item) => swap(item, key));
        if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, swap(item, name)]));
        return value;
    };
    const profile = normalizeContentProfile(swap(pageData())) as ContentProfile;
    for (const [name, code] of Object.entries(suites({ profile, rules: RULES, description: "Check the site.", baseUrl: "http://127.0.0.1:4410" }))) {
        assert.ok(!treeOf(code, name).includes("Identifier tfPwned"), `${name}: the value isn't code`);
    }
});

test("a model's name stays data in each block its tests are put in", () => {
    const suite = "import { test } from '@playwright/test';\n\ntest('a', async () => {});\n";
    const mode = normalizeRunMode({ kind: "comprehensive", area: "accessibility" }) as ComprehensiveRunMode;
    const blocks = (model: string) => ({
        openai: gateOpenAiSuite(suite, model),
        "the local model": mergeLocalSuite(suite, suite, model, ["seo/content"]),
        "the local model, comprehensive": mergeComprehensiveScenarios(suite, suite, model, mode),
    });
    for (const text of Object.values(TEXTS)) {
        const plain = blocks(twin(text, false));
        for (const [name, code] of Object.entries(blocks(text))) assert.deepEqual(treeOf(code, name), treeOf(plain[name as keyof typeof plain], name), `${name}: ${text}`);
    }
});

test("a describe written again around a kept test keeps its title as data", () => {
    const chain = [`x\n${RUNS};//`, `y\u2028${RUNS};//`];
    const suite = "import { test } from '@playwright/test';\n\ntest('a', async () => {});\n";
    const code = appendToDescribes(suite, new Map([[JSON.stringify(chain), ["  test('kept', async () => {});"]]]));
    assert.ok(!treeOf(code, "the suite").includes("Identifier tfPwned"));
    assert.ok(literalsOf(code).includes(chain[0]), "the describe still has its own title");
});
