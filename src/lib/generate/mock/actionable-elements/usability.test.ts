/**
 * TFP-333 (D90): two usability checks that judged the wrong thing, and the role behind one of them.
 * - A labelled `role="switch"` checkbox was recorded as a checkbox, so its checks looked for one that isn't there.
 * - The guidance check read `textContent`, always empty for an input, so no field's generic label could fail it.
 * - The scrolling check took the first five form or action elements for the primary ones, and failed on them.
 *
 * ISTQB techniques: equivalence partitioning over what names a field (label, aria-label, placeholder), generic or not,
 * and over pages with a form's submit button (below the fold, above it), without one, and with one not rendered;
 * boundary values around the 900px fold.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/generate/mock/actionable-elements/usability.test.ts
 */
import assert from "node:assert";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { ExecutionRecord } from "../../../report/types.ts";

const { inspectPages } = await import("../../../introspect/inspector.ts");
const { mockGenerate } = await import("../index.ts");
const { normalizeContentProfile, normalizeContentRules, normalizeTestAuditMode } = await import("../../normalize.ts");
const { findTypeErrors } = await import("../../validate.ts");
const { flattenSuites } = await import("../../../report/execution.ts");
const { chromiumSkipReason } = await import("../../../../test-support/chromium.ts");
const { runPlaywrightSpec } = await import("../../../../test-support/playwright-cli.ts");
const needsChromium = await chromiumSkipReason();

const html = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Settings</title><style>body{margin:0}</style></head><body><main><h1>Settings</h1>${body}</main></body></html>`;

/** The page inspected, its page data normalised and its suite generated as a run's is, and run in a real browser. */
async function runPage(body: string, areas: string[], label: string, bodyAtRun = body): Promise<{ code: string; records: ExecutionRecord[] }> {
    let served = body;
    const server = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(html(served)));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
        const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const profile = normalizeContentProfile({ scannedAt: new Date().toISOString(), baseUrl: origin, ...(await inspectPages(origin, ["/"])) });
        const code = mockGenerate(origin, "Check the page.", areas as never, profile, normalizeContentRules({ paths: ["/"] }), normalizeTestAuditMode("fast"));
        assert.deepEqual(findTypeErrors(code), []);
        served = bodyAtRun;
        const { report } = await runPlaywrightSpec(code, `usability-unit-${label}`, ["--workers=2", "--timeout=8000"], { MRONION_INTERACTIVE: "0" });
        return { code, records: flattenSuites(report.suites) };
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
}

const say = (records: ExecutionRecord[]) => records.map((record) => `${record.status} ${record.title}: ${record.rawMessage.slice(0, 160)}`).join("\n");
const FOLD = /submit button is reachable without scrolling/;

test("in a real browser: a labelled switch with no id is found and passes; a generic label, aria-label or placeholder fails", { skip: needsChromium }, async () => {
    const { records } = await runPage(`
        <p><label><input type="checkbox" role="switch"> Open the report in a new page</label></p>
        <p><label>Click here <input type="text" name="a"></label></p>
        <p><input type="text" name="b" aria-label=" OK "></p>
        <p><input type="text" name="c" placeholder="Submit"></p>
        <p><label>Link to your shop <input type="text" name="d"></label></p>
        <p><label>Here <select name="e"><option>One</option></select></label></p>
        <p><input type="file" name="f" aria-label="Upload an invoice"></p>
        <form><input type="image" alt="Submit" aria-label="Submit" width="20" height="20"></form>`, ["functional", "usability"], "guidance");

    const onSwitch = records.filter((record) => /: on( \[[^\]]*\])* \[input\]/.test(record.title));
    assert.equal(onSwitch.length, 2, `its functional and its guidance check\n${say(records)}`);
    for (const record of onSwitch) assert.equal(record.status, "Passed", say([record]));

    const guidance = records.filter((record) => /uses non-generic guidance text/.test(record.title) && !onSwitch.includes(record));
    assert.deepEqual(guidance.map((record) => record.status), ["Failed", "Failed", "Failed", "Passed", "Failed", "Passed"], say(guidance));
    assert.match(guidance[0].rawMessage, /generic/i, say(guidance));
    assert.match(guidance[0].remarks, /accessible name/, "the report says it's the name, not that the field wasn't visible");
});

test("in a real browser: a long form's submit button below the fold, after more links than inspection keeps, is a finding, and the run still passes", { skip: needsChromium }, async () => {
    const { records } = await runPage(`
        ${Array.from({ length: 45 }, (_, index) => `<a style="display:block" href="/page-${index}">Page ${index}</a>`).join(" ")}
        <p><button type="button">Fast</button></p>
        <form action="/save" style="display:contents"><label>Name <input type="text" name="n"></label><div style="height:1500px"></div><button>Save settings</button></form>`, ["usability"], "below");
    const [fold] = records.filter((record) => FOLD.test(record.title));
    assert.equal(fold?.status, "Passed", say(records));
    assert.equal(fold.findings?.length, 1, JSON.stringify(fold.findings));
    assert.match(fold.findings?.[0] ?? "", /"Save settings".*\b2\d\d\d px/);
    assert.deepEqual(records.filter((record) => record.status === "Failed").map((record) => record.title), [], say(records));
});

test("in a real browser: the 900px fold's boundary, each form's own button, and a button that isn't rendered", { skip: needsChromium }, async () => {
    const at = (top: number, inner: string) => `<form style="position:absolute;top:${top}px;left:0;margin:0">${inner}</form>`;
    const { records } = await runPage([
        at(899, `<button style="position:absolute;top:0;margin:0">Above</button>`),
        at(900, `<input type="submit" value="Below" style="position:absolute;top:0;margin:0">`),
        // Not the form's submit button: a plain button, and a reset.
        at(1200, `<button type="button">Plain</button><button type="reset">Clear</button>`),
        // Associated by the form attribute, from outside the form.
        `<form id="far" style="position:absolute;top:300px"><input type="text" aria-label="Far away"></form><button form="far" style="position:absolute;top:1300px">Far</button>`,
    ].join(""), ["usability"], "boundary");
    const [fold] = records.filter((record) => FOLD.test(record.title));
    assert.equal(fold?.status, "Passed", say(records));
    assert.deepEqual((fold.findings ?? []).map((finding) => finding.match(/"([^"]+)"/)?.[1]), ["Below", "Far"], JSON.stringify(fold.findings));

    const shown = `<form><label>Name <input type="text"></label><button>Save</button></form>`;
    const hidden = await runPage(shown, ["usability"], "hidden", shown.replace("<button>", `<button style="display:none">`));
    const [notRun] = hidden.records.filter((record) => FOLD.test(record.title));
    assert.equal(notRun?.status, "Not run", say(hidden.records));
    assert.match(notRun.skipReason ?? "", /no form's submit button is shown/);
});

test("in a real browser: no form, or one with no submit button or a hidden one, gets no scrolling check", { skip: needsChromium }, async () => {
    const { code } = await runPage(`<p><button type="button">Fast</button></p><form><label>Find <input type="search"></label><button type="button">Go</button></form><form><button style="display:none">Later</button></form>`, ["usability"], "none");
    assert.doesNotMatch(code, /without scrolling/);
});
