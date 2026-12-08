// TFP-317: runs the real `claude` with exactly the arguments and stdin it was given, passes its output through
// unchanged, and appends { started, finished, ms, kind, code, costUsd } to RECORD_CLAUDE_LOG. Nothing is added or
// removed. Adapted from TFP-313's recorder; it keeps timings and the cost, not the prompt or the answer.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const kind = args.includes("--help") ? "help" : args.includes("--version") ? "version" : "model";
const stdin = kind !== "model" ? "" : await new Promise((done) => {
    let text = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (text += chunk));
    process.stdin.on("end", () => done(text));
});
const started = Date.now();
const child = spawn("claude", args, { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
child.stdin.end(stdin, "utf8");
let stdout = "";
child.stdout.on("data", (chunk) => {
    stdout += chunk;
    process.stdout.write(chunk);
});
child.on("close", (code) => {
    const finished = Date.now();
    let costUsd = null;
    try {
        costUsd = JSON.parse(stdout).total_cost_usd ?? null;
    } catch {}
    appendFileSync(process.env.RECORD_CLAUDE_LOG, `${JSON.stringify({ started, finished, ms: finished - started, kind, resumed: args.includes("--resume"), code, costUsd })}\n`);
    process.exit(code ?? 1);
});
