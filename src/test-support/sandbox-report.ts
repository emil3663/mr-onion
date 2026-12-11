/** The tests in a sandbox pass's stored report: each one's title, its result's status and its first annotation's type. */
import { readFileSync } from "node:fs";

export function sandboxResults(reportFile: string) {
    type Suite = { suites?: Suite[]; specs: Array<{ title: string; tests: Array<{ status: string; annotations?: Array<{ type: string; description?: string }>; results: Array<{ status: string }> }> }> };
    const walk = (suite: Suite): Array<{ title: string; status: string; annotation?: string }> => [
        ...suite.specs.map((spec) => ({ title: spec.title, status: spec.tests[0]?.results[0]?.status ?? "none", annotation: spec.tests[0]?.annotations?.[0]?.type })),
        ...(suite.suites ?? []).flatMap(walk),
    ];
    return (JSON.parse(readFileSync(reportFile, "utf8")) as { suites: Suite[] }).suites.flatMap(walk);
}
