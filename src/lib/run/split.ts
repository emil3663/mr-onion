import { createHash } from "node:crypto";
import ts from "typescript";

/**
 * Phase 39 (TFP-155, Decision 8 as amended 2026-10-16): a suite is split into units, one file each, and Playwright hands
 * the files out to its workers from its own queue as each comes free. Before this a run was one file, and Playwright runs
 * one file's tests in order in one worker, so a run used one worker whatever it asked for.
 *
 * The units:
 * - **a page:** its shared visit with every area's read-only checks (a `Page /x` group, TFP-212);
 * - **each other top-level describe:** an area's tests that keep their own page or reach past one page (Decision 5's
 *   fresh-page list, site-wide checks), as the suite holds them;
 * - **the top-level tests,** if a suite has any, together;
 * - **the serial group (TFP-156, Decision 9):** every test that changes data - its gate, its own or a describe's, is
 *   interactive or active (journeys, the database round trip, form submissions, attack-shaped input) - in the suite's
 *   order, in one file the run executes after the others, on one worker;
 * - **the sandbox's unit (Phase 45, TFP-230, Decision 1):** every model-written test, which runs only in the Docker
 *   sandbox, never on the host: a model-written block by its describe (gap tests, candidates, a model's appended tests)
 *   and, by its own title or annotation, a gap test, a candidate or a promoted library entry wherever it sits (a
 *   promoted entry joins the template's own Functional describe; review item 4). A suite a model wrote whole (OpenAI's,
 *   review item 3) is the sandbox's unit entire, imports and top-level code included.
 *
 * A describe holding more than one kind is in each of their files, each copy with only its own kind's tests and all of
 * the describe's other statements (its helpers and hooks).
 *
 * Every unit file starts with everything at the suite's top level that isn't one of these (imports, `test.use`, the
 * helpers), in order, so each unit's tests see exactly what they saw in the one file, and their bodies are unchanged
 * (Decision 12). Files are numbered in the suite's order, so one worker runs them in the order the one file had. A suite
 * with fewer than two units and no serial group is left as one file.
 */
export type SuiteUnit = { name: string; kind: "page" | "describe" | "tests" | "serial" | "sandbox"; code: string; unrecorded?: true };

/** The serial group's file: kept apart from the other units, run after them (TFP-156). */
export const SERIAL_UNIT = "serial.spec.ts";

/** The model-written tests' file, run in the sandbox only (TFP-230). */
export const SANDBOX_UNIT = "sandbox.spec.ts";

const DESCRIBE = /^test\.describe(\.(serial|parallel|only|skip|fixme))?$/;
const TEST = /^test(\.(skip|fixme|only|fail))?$/;
const GATE = /type:\s*'gate',\s*description:\s*'([a-z-]+)'/;
const SERIAL_GATES = new Set(["interactive", "active"]);
/** Decision 9's model-written blocks, by their describes' titles. */
const MODEL_WRITTEN = [/^Gap tests$/, /^Candidate tests$/, /^Local model \(/, /^OpenAI \(/];
/** A model-written test by its own title, wherever it sits: a gap test, a candidate, a promoted library entry. */
const MODEL_WRITTEN_TEST = /^(gap test: |candidate [^:\s]+: |library promoted\.)/;
/** Or by its annotation (composeGapTest, applyCandidates). */
const MODEL_WRITTEN_ANNOTATION = /type:\s*'(gap-test|candidate)'/;

type Place = "host" | "serial" | "sandbox";

type Call = { call: ts.CallExpression; statement: ts.Statement };

const partHash = (text: string) => createHash("sha256").update(tokensOf(text)).digest("hex").slice(0, 40);

/**
 * TFP-312: a part as its comments and tokens, each token marked by whether a line break comes before it (which can
 * change what code means), so whitespace alone doesn't count; any other change, any comment included (on its own line,
 * at a line's end, or inside a line), does (a hand edit, owner decision 1). A string, template or regular expression is
 * one token, spaces and all. Each part is taken from its full start (walkSuite), so the comments above a statement are
 * that statement's, and a describe's shell is the same part whether its tests were taken out of the suite or out of a
 * host unit, so a host unit can be checked against the record part by part (hostUnitRefusal).
 */
function tokensOf(text: string): string {
    const file = ts.createSourceFile("part.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const tokens: string[] = [];
    // Every comment in the whitespace before a token, read by the scanner (that stretch holds nothing else).
    const commentsIn = (trivia: string) => {
        const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, trivia);
        const comments: string[] = [];
        for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
            if (kind === ts.SyntaxKind.SingleLineCommentTrivia || kind === ts.SyntaxKind.MultiLineCommentTrivia) comments.push(scanner.getTokenText());
        }
        return comments;
    };
    const visit = (node: ts.Node) => {
        if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
        const children = node.getChildren(file);
        if (children.length > 0) return children.forEach(visit);
        // A zero-width node shares the next token's whitespace; only a real token, or the end, reads it.
        if (node.getWidth(file) === 0 && node.kind !== ts.SyntaxKind.EndOfFileToken) return;
        const before = text.slice(node.getFullStart(), node.getStart(file));
        for (const comment of commentsIn(before)) tokens.push(`\n${comment}`);
        if (node.kind === ts.SyntaxKind.EndOfFileToken) return;
        // The first token's line break is where the part sits, not what it says.
        const lineBreak = tokens.length > 0 && /[\n\r\u2028\u2029]/.test(before);
        tokens.push(`${lineBreak ? "\n" : " "}${node.getText(file)}`);
    };
    visit(file);
    return tokens.join("");
}

/**
 * Phase 45 (TFP-230, owner decision 2026-11-29): the parts of a suite, each hashed, so a run can tell whether each is
 * one the server generated (provenance.ts records them): every top-level statement that isn't a describe or test (the
 * header: imports, helpers, top-level code), each top-level describe's shell (its text with its tests taken out: its
 * helpers, hooks and nested describes' own statements), and each test.
 */
export function provenanceParts(code: string): string[] {
    const parts: string[] = [];
    walkSuite(code, (kind, text) => parts.push(`${kind}:${partHash(text)}`));
    return parts;
}

/**
 * The parts of the server's suite it records as its own (owner decision, 2026-12-01): only those the split puts on the
 * host. A test the split sends to the sandbox by its title, annotation or describe (a gap test, a candidate, a promoted
 * entry), and a model-written describe's shell, are left out, so a copy moved out of what marks it is still untrusted:
 * the record and the markers are two checks, not one. TFP-312: `code` is Mr Onion's own, before any model's text is
 * merged in; given the merged suite, this would record whatever a model's body left outside its test as the server's.
 */
export function hostParts(code: string): string[] {
    const file = ts.createSourceFile("suite.spec.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const route = routing(file, new Set());
    const sandboxed = new Set<number>();
    for (const statement of file.statements) {
        const entry = route.asCall(statement);
        if (!entry || !(route.isDescribe(entry.call) || route.isTest(entry.call))) continue;
        if (route.isDescribe(entry.call) && route.modelWrittenDescribe(entry.call)) sandboxed.add(statement.pos);
        for (const test of route.testsUnder(entry, { gate: null, modelWritten: false })) if (test.place === "sandbox") sandboxed.add(test.statement.pos);
    }
    const parts: string[] = [];
    walkSuite(code, (kind, text, statement) => {
        if (kind !== "header" && sandboxed.has(statement.pos)) return;
        parts.push(`${kind}:${partHash(text)}`);
    });
    return parts;
}

/** The split's rules for which tests run where, read by splitSuite and hostParts alike. */
function routing(file: ts.SourceFile, untrustedTests: Set<number>) {
    const titleOf = (call: ts.CallExpression) => {
        const first = call.arguments[0];
        return first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) ? first.text : null;
    };
    const asCall = (statement: ts.Statement): Call | null =>
        ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) ? { call: statement.expression, statement } : null;
    const isDescribe = (call: ts.CallExpression) => DESCRIBE.test(call.expression.getText(file)) && titleOf(call) !== null;
    const isTest = (call: ts.CallExpression) => TEST.test(call.expression.getText(file)) && titleOf(call) !== null && call.arguments.length >= 2;
    const gateOf = (call: ts.CallExpression) => (call.arguments.length >= 3 ? GATE.exec(call.arguments[1].getText(file))?.[1] ?? null : null);
    const bodyOf = (call: ts.CallExpression) => {
        const fn = call.arguments.find((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) as ts.ArrowFunction | ts.FunctionExpression | undefined;
        return fn && ts.isBlock(fn.body) ? fn.body.statements : [];
    };
    const markedModelWritten = (call: ts.CallExpression) =>
        MODEL_WRITTEN_TEST.test(titleOf(call) ?? "") || (call.arguments.length >= 3 && MODEL_WRITTEN_ANNOTATION.test(call.arguments[1].getText(file)));
    const modelWrittenDescribe = (call: ts.CallExpression) => MODEL_WRITTEN.some((pattern) => pattern.test(titleOf(call) ?? ""));
    /** Every test under a describe (or the test itself), with where it runs. */
    const testsUnder = (entry: Call, inherited: { gate: string | null; modelWritten: boolean }): Array<{ statement: ts.Statement; place: Place }> => {
        const gate = gateOf(entry.call) ?? inherited.gate;
        if (isTest(entry.call)) {
            const sandboxed = inherited.modelWritten || markedModelWritten(entry.call) || untrustedTests.has(entry.statement.pos);
            const place: Place = sandboxed ? "sandbox" : gate !== null && SERIAL_GATES.has(gate) ? "serial" : "host";
            return [{ statement: entry.statement, place }];
        }
        const modelWritten = inherited.modelWritten || modelWrittenDescribe(entry.call) || untrustedTests.has(entry.statement.pos);
        return bodyOf(entry.call).flatMap((statement) => {
            const inner = asCall(statement);
            return inner && (isDescribe(inner.call) || isTest(inner.call)) ? testsUnder(inner, { gate, modelWritten }) : [];
        });
    };
    return { titleOf, asCall, isDescribe, isTest, modelWrittenDescribe, testsUnder };
}

/** Calls `visit` for each part of the suite, as provenanceParts and splitSuite read them. */
function walkSuite(code: string, visit: (kind: "header" | "shell" | "test", text: string, statement: ts.Statement, describe: ts.Statement | null) => void) {
    const file = ts.createSourceFile("suite.spec.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const isCall = (statement: ts.Statement) => ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression);
    const calleeOf = (statement: ts.Statement) => (statement as ts.ExpressionStatement).expression as ts.CallExpression;
    // The same rules as splitSuite's isDescribe and isTest (a literal title; a test's body), so a part this marks
    // untrusted is one splitSuite routes: a call they don't count is part of its describe's shell, or the header
    // (TFP-230's review: a title that isn't a literal left an untrusted call in the host's code).
    const isEntry = (statement: ts.Statement, pattern: RegExp) => {
        if (!isCall(statement) || !pattern.test(calleeOf(statement).expression.getText(file))) return false;
        const call = calleeOf(statement);
        const first = call.arguments[0];
        const literal = first !== undefined && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first));
        return literal && (pattern !== TEST || call.arguments.length >= 2);
    };
    const testsIn = (statement: ts.Statement): ts.Statement[] => {
        if (isEntry(statement, TEST)) return [statement];
        if (!isEntry(statement, DESCRIBE)) return [];
        const fn = calleeOf(statement).arguments.find((argument) => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument)) as ts.ArrowFunction | ts.FunctionExpression | undefined;
        return fn && ts.isBlock(fn.body) ? fn.body.statements.flatMap(testsIn) : [];
    };
    for (const statement of file.statements) {
        if (!isEntry(statement, DESCRIBE) && !isEntry(statement, TEST)) {
            visit("header", code.slice(statement.getFullStart(), statement.getEnd()), statement, null);
            continue;
        }
        const tests = testsIn(statement);
        if (isEntry(statement, DESCRIBE)) {
            // Each part from its full start, comments above it included; each test taken out with them, as splitSuite
            // writes a host unit's copy (TFP-312).
            let shell = code.slice(statement.getFullStart(), statement.getEnd());
            for (const test of [...tests].sort((a, b) => b.getStart(file) - a.getStart(file))) {
                shell = shell.slice(0, test.getFullStart() - statement.getFullStart()) + shell.slice(test.getEnd() - statement.getFullStart());
            }
            visit("shell", shell, statement, statement);
        }
        for (const test of tests) visit("test", code.slice(test.getFullStart(), test.getEnd()), test, isEntry(statement, DESCRIBE) ? statement : null);
    }
}

export function splitSuite(code: string, options: { wholeSuiteModelWritten?: boolean; trusted?: Set<string> } = {}): SuiteUnit[] {
    if (options.wholeSuiteModelWritten) return [{ name: SANDBOX_UNIT, kind: "sandbox", code }];
    // Provenance (owner decision, 2026-11-29): with the server's record given, a part it didn't generate runs in the
    // sandbox: a top-level statement it didn't write sends the whole suite there (that's where code that broke out of a
    // block lands); a describe whose shell it didn't write sends that describe's tests; a test it didn't write, itself.
    const untrustedTests = new Set<number>();
    if (options.trusted) {
        let wholeSuite = false;
        walkSuite(code, (kind, text, statement, describe) => {
            if (options.trusted!.has(`${kind}:${partHash(text)}`)) return;
            if (kind === "header") wholeSuite = true;
            else if (kind === "shell") untrustedTests.add(describe!.pos);
            else untrustedTests.add(statement.pos);
        });
        // TFP-319 (finding 31): marked, so a Not run for want of Docker says the record is why its own tests are in it.
        if (wholeSuite) return [{ name: SANDBOX_UNIT, kind: "sandbox", code, unrecorded: true }];
    }
    const file = ts.createSourceFile("suite.spec.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const { titleOf, asCall, isDescribe, isTest, testsUnder } = routing(file, untrustedTests);
    /** The statement's text without the given tests (each removed with the comments before it). */
    const without = (statement: ts.Statement, removed: ts.Statement[]) => {
        let text = code.slice(statement.getFullStart(), statement.getEnd());
        for (const test of [...removed].sort((a, b) => b.getFullStart() - a.getFullStart())) {
            text = text.slice(0, test.getFullStart() - statement.getFullStart()) + text.slice(test.getEnd() - statement.getFullStart());
        }
        return text;
    };

    const header: string[] = [];
    const units: Array<{ title: string; kind: SuiteUnit["kind"]; texts: string[] }> = [];
    const serial: string[] = [];
    const sandbox: string[] = [];
    let topTests: { title: string; kind: SuiteUnit["kind"]; texts: string[] } | null = null;
    for (const statement of file.statements) {
        const entry = asCall(statement);
        if (!entry || !(isDescribe(entry.call) || isTest(entry.call))) {
            header.push(code.slice(statement.getFullStart(), statement.getEnd()));
            continue;
        }
        const tests = testsUnder(entry, { gate: null, modelWritten: false });
        // A describe the server didn't write with no test to send (an expression body, no function): the whole suite
        // goes, as for a top-level statement, rather than its code staying behind in a host unit (TFP-230's review).
        if (untrustedTests.has(statement.pos) && tests.length === 0) return [{ name: SANDBOX_UNIT, kind: "sandbox", code, unrecorded: true }];
        const at = (place: Place) => tests.filter((test) => test.place === place).map((test) => test.statement);
        const others = (place: Place) => tests.filter((test) => test.place !== place).map((test) => test.statement);
        if (at("serial").length > 0) serial.push(without(statement, others("serial")));
        if (at("sandbox").length > 0) sandbox.push(without(statement, others("sandbox")));
        // A describe with no read-only host test (none, or all serial or sandboxed) makes no read-only file.
        if (at("host").length === 0) continue;
        const text = without(statement, others("host"));
        if (isTest(entry.call)) {
            if (!topTests) units.push((topTests = { title: "tests", kind: "tests", texts: [] }));
            topTests.texts.push(text);
        } else {
            const title = titleOf(entry.call)!;
            units.push({ title, kind: title.startsWith("Page /") ? "page" : "describe", texts: [text] });
        }
    }
    if (units.length < 2 && serial.length === 0 && sandbox.length === 0) return [{ name: "001-suite.spec.ts", kind: units[0]?.kind ?? "tests", code }];
    const head = header.join("").replace(/^\s+/, "");
    const width = Math.max(3, String(units.length).length);
    return [
        ...units.map((unit, index) => ({
            name: `${String(index + 1).padStart(width, "0")}-${slug(unit.title)}.spec.ts`,
            kind: unit.kind,
            code: `${head}\n${unit.texts.join("")}\n`,
        })),
        ...(serial.length > 0 ? [{ name: SERIAL_UNIT, kind: "serial" as const, code: `${head}\n${serial.join("")}\n` }] : []),
        ...(sandbox.length > 0 ? [{ name: SANDBOX_UNIT, kind: "sandbox" as const, code: `${head}\n${sandbox.join("")}\n` }] : []),
    ];
}

/**
 * TFP-319 (planning session, 2026-12-11): the gate of each top-level describe gateOpenAiSuite writes (`OpenAI (<model>)`),
 * as the split reads gates (GATE), or null for one that states no gate (the code review). The server writes exactly
 * one, with its gate.
 */
export function openAiGates(code: string): Array<string | null> {
    const file = ts.createSourceFile("suite.spec.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const { titleOf, asCall, isDescribe } = routing(file, new Set());
    return file.statements.flatMap((statement) => {
        const entry = asCall(statement);
        if (!entry || !isDescribe(entry.call) || !/^OpenAI \(/.test(titleOf(entry.call) ?? "")) return [];
        const gate = entry.call.arguments.length >= 3 ? GATE.exec(entry.call.arguments[1].getText(file))?.[1] : undefined;
        return [gate ?? null];
    });
}

/**
 * The last guard before a unit is written to a host folder (TFP-230, Decision 1; the executor's run and the stale
 * re-check): why the run is refused, or null when every host unit may run on the host. A host unit may hold no test a
 * marker names model-written and, since TFP-312, no part the server didn't record for the site (`trusted`, from
 * provenance.ts): the markers alone passed code that had closed its own test and sat in a describe or the header.
 * The split already routes by the record; this checks what it wrote, so a fault in the split can't put code on the host.
 */
export function hostUnitRefusal(units: SuiteUnit[], trusted: Set<string>): string | null {
    for (const unit of units.filter((part) => part.kind !== "sandbox")) {
        if (splitSuite(unit.code).some((part) => part.kind === "sandbox")) return `refused: the host's unit ${unit.name} holds a model-written test, which runs only in the sandbox`;
        if (provenanceParts(unit.code).some((part) => !trusted.has(part))) return `refused: the host's unit ${unit.name} holds code the server didn't generate for this site, which runs only in the sandbox`;
    }
    return null;
}

function slug(title: string) {
    return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "") || "unit";
}
