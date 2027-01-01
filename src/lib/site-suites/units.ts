import ts from "typescript";

/**
 * Phase 42 (TFP-190): a generated suite read as test units, so each test can
 * be saved, matched and reused on its own. Parsed with the TypeScript
 * compiler, not by indentation: the templates close tests at differing
 * indents, so a `});` at some depth doesn't mark a test's end.
 *
 * A unit is one test declaration (`test(...)`, `test.only(...)`, and since TFP-323 (D78) a declared
 * `test.skip` / `.fixme` / `.fail` with a title and a body): its describe chain (the titles of the
 * `test.describe` blocks around it), its title without the `TFxx-NNN: ` id,
 * its exact text, and the pages it visits. Its key - the chain, the title,
 * the pages and an occurrence number for repeats - stays the same across runs
 * while ids are renumbered. The pages are in the key because the per-page
 * checks repeat one title for every page: by position alone, removing a page
 * would match the next page's test to the removed page's saved one.
 */
export interface TestUnit {
    key: string;
    describe: string[];
    title: string;
    /** The `TFxx-NNN` id the suite gave it, or "" when it has none. */
    id: string;
    /** The statement's text, from the start of its line to its end. */
    source: string;
    start: number;
    end: number;
    /** The pages it visits: string literals given to tfGoto / page.goto, and its `page` annotation; or the describe's "Page /x". */
    paths: string[];
    /** TFP-323: never runs: declared `test.skip` / `test.fixme`, or inside a `test.describe.skip` / `.fixme`. */
    skipped: boolean;
}

const ID = /^(TF[A-Z]+-\d+): /;

function literal(node: ts.Node | undefined): string | null {
    return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
}

// TFP-319: `test.only` and `test.describe.only` are units too, so a suite refused for its `.only` (forbidOnly) still
// lists every test Not run, the focused ones included.
// TFP-323 (D78): so are tests inside `test.describe.serial` / `.parallel` / `.skip` / `.fixme` (and their `.only`
// forms), and tests declared as `test.skip(title, fn)` / `.fixme` / `.fail`, so none drops out of the planned list
// or a Not-run report. A call of those names that doesn't declare a test (`test.skip(cond, 'why')`, `test.skip()`,
// `test.fixme(({ browserName }) => ..., 'why')`) is a modifier, never a unit.
const isOnly = (node: ts.Expression): node is ts.PropertyAccessExpression => ts.isPropertyAccessExpression(node) && node.name.text === "only";

const DESCRIBE_MODIFIERS = new Set(["only", "serial", "parallel", "skip", "fixme"]);
const DECLARING_MODIFIERS = new Set(["skip", "fixme", "fail"]);
/** The modifiers that keep a test or a describe's tests from running (`fail` runs, expecting a failure). */
const NEVER_RUNS = new Set(["skip", "fixme"]);

/** The names a call's callee chains after `test` (`test.describe.skip.only` gives describe, skip, only). */
function chainOf(call: ts.CallExpression): string[] {
    const names: string[] = [];
    for (let callee: ts.Expression = call.expression; ts.isPropertyAccessExpression(callee); callee = callee.expression) names.push(callee.name.text);
    return names;
}

function isTestCall(node: ts.Node): node is ts.CallExpression {
    if (!ts.isCallExpression(node)) return false;
    const callee = isOnly(node.expression) ? node.expression.expression : node.expression;
    if (ts.isIdentifier(callee)) return callee.text === "test";
    // TFP-323 (D78): `test.skip` / `.fixme` / `.fail` declare a test only with a title first and a function body.
    if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression) || callee.expression.text !== "test" || !DECLARING_MODIFIERS.has(callee.name.text)) return false;
    const [first] = node.arguments;
    const hasTitle = !!first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first) || ts.isTemplateExpression(first));
    return hasTitle && node.arguments.some((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument));
}

function isDescribeCall(node: ts.Node): node is ts.CallExpression {
    if (!ts.isCallExpression(node)) return false;
    // `test.describe` then any chain of modifiers; `test.describe.configure(...)` is not one.
    let callee: ts.Expression = node.expression;
    while (ts.isPropertyAccessExpression(callee) && DESCRIBE_MODIFIERS.has(callee.name.text)) callee = callee.expression;
    return ts.isPropertyAccessExpression(callee)
        && ts.isIdentifier(callee.expression)
        && callee.expression.text === "test"
        && callee.name.text === "describe";
}

function pathsIn(node: ts.Node, describe: string[]): string[] {
    const found = new Set<string>();
    const visit = (child: ts.Node) => {
        if (ts.isCallExpression(child)) {
            const callee = child.expression;
            const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
            // tfGoto(page, '/x') after TFP-167's routing; page.goto('/x') before it; tfShared.visit('/x') since TFP-212.
            const target = name === "tfGoto" ? literal(child.arguments[1]) : name === "goto" || name === "visit" ? literal(child.arguments[0]) : null;
            if (target !== null && (target.startsWith("/") || /^https?:\/\//.test(target))) found.add(target);
        }
        // The `page` annotation the shared and Comprehensive checks carry: { type: 'page', description: '/x' }.
        if (ts.isObjectLiteralExpression(child)) {
            const property = (name: string) => child.properties.find((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === name) as ts.PropertyAssignment | undefined;
            if (literal(property("type")?.initializer) === "page") {
                const page = literal(property("description")?.initializer);
                if (page && page.startsWith("/")) found.add(page);
            }
        }
        ts.forEachChild(child, visit);
    };
    visit(node);
    // Comprehensive's per-page describes: "Page /x".
    for (const title of describe) {
        const page = /^Page (\/.*)$/.exec(title)?.[1];
        if (page) found.add(page);
    }
    return [...found];
}

/** Every test unit in a suite, in source order. */
export function parseTestUnits(code: string): TestUnit[] {
    const file = ts.createSourceFile("suite.spec.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const units: TestUnit[] = [];
    const seen = new Map<string, number>();

    const walk = (statements: ts.NodeArray<ts.Statement>, describe: string[], skippedDescribe: boolean) => {
        for (const statement of statements) {
            if (!ts.isExpressionStatement(statement)) continue;
            const call = statement.expression;
            if (isDescribeCall(call)) {
                const title = literal(call.arguments[0]) ?? "";
                const body = call.arguments.find((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) as ts.ArrowFunction | ts.FunctionExpression | undefined;
                if (body && ts.isBlock(body.body)) walk(body.body.statements, [...describe, title], skippedDescribe || chainOf(call).some((name) => NEVER_RUNS.has(name)));
                continue;
            }
            if (!isTestCall(call)) continue;
            const skipped = skippedDescribe || chainOf(call).some((name) => NEVER_RUNS.has(name));
            const fullTitle = literal(call.arguments[0]) ?? "";
            const id = ID.exec(fullTitle)?.[1] ?? "";
            const title = fullTitle.replace(ID, "");
            const paths = pathsIn(statement, describe);
            const base = JSON.stringify([...describe, title, [...paths].sort()]);
            const occurrence = seen.get(base) ?? 0;
            seen.set(base, occurrence + 1);
            const start = code.lastIndexOf("\n", statement.getStart(file)) + 1;
            const end = statement.getEnd();
            units.push({ key: `${base}#${occurrence}`, describe, title, id, source: code.slice(start, end), start, end, paths, skipped });
        }
    };
    walk(file.statements, [], false);
    return units;
}

/** TFP-319 (finding 17): a unit's title as Playwright sees it, its `TFxx-NNN: ` id included (what a reporter sends). */
export function playwrightTitle(unit: Pick<TestUnit, "id" | "title">): string {
    return unit.id ? `${unit.id}: ${unit.title}` : unit.title;
}

/**
 * Whether two sources say the same thing but for the values they hold: the same statements, names and operators, with
 * a string, a number, a regular expression (but for its flags) or a list of plain data counted only as one. Text from a
 * page that got out of its string or expression makes them differ; a page's changed title doesn't.
 */
export function sameStatements(one: string, other: string): boolean {
    const isData = (node: ts.Node): boolean =>
        ts.isArrayLiteralExpression(node) ? node.elements.every(isData)
            : ts.isObjectLiteralExpression(node) ? node.properties.every((property) => ts.isPropertyAssignment(property) && isData(property.initializer))
                : ts.isStringLiteral(node) || ts.isNumericLiteral(node) || [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(node.kind);
    const shape = (source: string) => {
        const file = ts.createSourceFile("unit.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) as ts.SourceFile & { parseDiagnostics: readonly unknown[] };
        const parts = [String(file.parseDiagnostics.length)];
        const visit = (node: ts.Node) => {
            if (isData(node)) return void parts.push("data");
            parts.push(`${node.kind} ${ts.isIdentifier(node) ? node.text : ts.isRegularExpressionLiteral(node) ? node.text.slice(node.text.lastIndexOf("/")) : ""}`);
            ts.forEachChild(node, visit);
        };
        visit(file);
        return parts.join("\n");
    };
    return shape(one) === shape(other);
}

/** A unit's source with its id replaced by another (or left as it is when either has none). TFP-323 (D78): also in `test.skip` / `.fixme` / `.fail` / `.only` declarations. */
export function withId(source: string, id: string): string {
    if (!id) return source;
    return source.replace(/(\btest(?:\.(?:only|skip|fixme|fail))?\(\s*['"`])TF[A-Z]+-\d+: /, `$1${id}: `);
}
