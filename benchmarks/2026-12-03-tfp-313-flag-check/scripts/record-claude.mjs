// TFP-313 proof run: runs the real `claude` with exactly the arguments and stdin it was given, passes its output
// through unchanged, and appends { at, args, code, stdout } to RECORD_CLAUDE_LOG. Nothing is added or removed.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const stdin = args.includes("--help") || args.includes("--version") ? "" : await new Promise((done) => {
    let text = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (text += chunk));
    process.stdin.on("end", () => done(text));
});
const child = spawn("claude", args, { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
child.stdin.end(stdin, "utf8");
let stdout = "";
child.stdout.on("data", (chunk) => {
    stdout += chunk;
    process.stdout.write(chunk);
});
child.on("close", (code) => {
    appendFileSync(process.env.RECORD_CLAUDE_LOG, `${JSON.stringify({ at: new Date().toISOString(), args, code, promptStart: stdin.slice(0, 120), stdout })}\n`);
    process.exit(code ?? 1);
});

