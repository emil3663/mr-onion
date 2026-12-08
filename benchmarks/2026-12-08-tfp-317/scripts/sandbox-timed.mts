// TFP-317: the sandbox module as gap-run.ts sees it under sandbox-hook.mjs: everything re-exported, and runInSandbox
// wrapped to append one line per sandbox check to RECORD_SANDBOX_LOG: its start, end and time, its status, and from
// its connection log the requests, those retried (more than one connect attempt) and those with no connect.
import { appendFileSync } from "node:fs";
import { runInSandbox as realRunInSandbox, type SandboxRunOptions } from "../../../src/lib/sandbox/sandbox.ts";

export * from "../../../src/lib/sandbox/sandbox.ts";

export async function runInSandbox(options: SandboxRunOptions) {
    const started = Date.now();
    const result = await realRunInSandbox(options);
    const finished = Date.now();
    const line: Record<string, unknown> = { started, finished, ms: finished - started, status: result.status };
    if (result.status === "ran") {
        const requests = result.connections?.requests ?? [];
        Object.assign(line, {
            exitCode: result.exitCode,
            timedOut: result.timedOut,
            connectionLog: result.connections ? "read" : "none",
            requests: requests.length,
            retried: requests.filter((request) => (request.attempts?.length ?? 0) > 1).length,
            noConnect: requests.filter((request) => request.end === "no-connect").length,
            attempts: requests.map((request) => request.attempts?.length ?? 0).filter((count) => count > 1),
            ends: Object.fromEntries([...new Set(requests.map((request) => request.end))].map((end) => [end, requests.filter((request) => request.end === end).length])),
            refused: result.refused.length,
            networkProblem: result.networkProblem,
        });
    } else {
        line.detail = result.detail;
    }
    appendFileSync(process.env.RECORD_SANDBOX_LOG!, `${JSON.stringify(line)}\n`);
    return result;
}
