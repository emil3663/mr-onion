/**
 * TFP-332 (Phase 49, items 55 and 56): `npm run app`, how a tester starts Mr Onion. It builds, then starts that build
 * on 127.0.0.1:3000, so it never starts an old build and never runs in development mode, where React's development
 * code follows every asynchronous step in the server (about three times slower counts, item 55).
 *
 * Both steps run with MRONION_APP_BUILD=1, which makes next.config.ts build into `.next-app`, not `.next`: the
 * regression suite, the self-test and `npm run build` build into `.next`, and a build there while the app runs used to
 * break its pages (their scripts answered 500) and then serve the other build's files.
 */
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const APP_BUILD_FOLDER = ".next-app";
/** RUN-43: this machine only. */
export const HOST = "127.0.0.1";
export const PORT = "3000";

const repoRoot = join(import.meta.dirname, "..", "..");
const nextBin = join(repoRoot, "node_modules", "next", "dist", "bin", "next");

/** Runs one `next` command in the repo, its output on this terminal; answers its exit code. */
function runStep(args, env) {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, args, { cwd: repoRoot, env, stdio: "inherit" });
        child.on("error", (error) => {
            console.error(`mr-onion app: couldn't start ${args.slice(1).join(" ")}: ${error.message}`);
            resolve(1);
        });
        child.on("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    });
}

/** Whether something accepts a connection on host:port now (a second `npm run app`, `npm run dev`, anything). */
export function portAnswers(host, port) {
    return new Promise((resolve) => {
        const socket = connect({ host, port: Number(port) });
        socket.setTimeout(1000);
        socket.once("connect", () => { socket.destroy(); resolve(true); });
        socket.once("timeout", () => { socket.destroy(); resolve(false); });
        socket.once("error", () => resolve(false));
    });
}

/**
 * Builds, then starts; a failed build starts nothing. With the port already answering, builds nothing either: a
 * second `npm run app` would rewrite `.next-app` under the one running, then fail to start. Answers the exit code.
 */
export async function runApp({ run = runStep, env = process.env, portInUse = () => portAnswers(HOST, PORT), say = console.error } = {}) {
    if (await portInUse()) {
        say(`mr-onion app: something is already answering on http://${HOST}:${PORT}, perhaps Mr Onion itself. Open that, or stop it first; nothing was built.`);
        return 1;
    }
    const childEnv = { ...env, MRONION_APP_BUILD: "1" };
    const built = await run([nextBin, "build"], childEnv);
    if (built !== 0) {
        say(`mr-onion app: the build failed (exit ${built}), so nothing was started.`);
        return built;
    }
    return run([nextBin, "start", "--hostname", HOST, "--port", PORT], childEnv);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await runApp();
