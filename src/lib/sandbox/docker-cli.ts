import { spawn } from "node:child_process";
import { withoutPaths } from "./docker-words";

// Moved out of sandbox.ts (TFP-322, to keep that file within the line limit): running the Docker CLI.

export interface Exec {
    code: number | null;
    stdout: string;
    stderr: string;
    error?: string;
}

export function exec(command: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number, onTimeout?: () => void, onStdout?: (chunk: string) => void): Promise<Exec & { timedOut: boolean }> {
    return new Promise((resolve) => {
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        let child;
        try {
            child = spawn(command, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        } catch (error) {
            resolve({ code: null, stdout, stderr, error: error instanceof Error ? error.message : String(error), timedOut });
            return;
        }
        const timer = setTimeout(() => {
            timedOut = true;
            if (onTimeout) onTimeout();
            else child.kill();
        }, timeoutMs);
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
            stdout = (stdout + chunk).slice(-20_000);
            onStdout?.(chunk);
        });
        child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-20_000); });
        child.on("error", (error) => { clearTimeout(timer); resolve({ code: null, stdout, stderr, error: error.message, timedOut }); });
        child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut }); });
    });
}

/** Why Docker isn't answering, or null when it is. */
export async function dockerNotAnswering(docker: string, dockerEnv: NodeJS.ProcessEnv): Promise<string | null> {
    const version = await exec(docker, ["version", "--format", "{{.Server.Version}}"], dockerEnv, 20_000);
    return version.code === 0 ? null : withoutPaths(`Docker isn't answering (${(version.error ?? version.stderr.trim()) || `exit ${version.code}`})`).slice(0, 500);
}

/**
 * Removes the container if it's there; true once Docker says it's gone. A removal --rm already began is waited for.
 * At most five failed tries of 20 s, so an engine that went away costs under two minutes, not a hang.
 *
 * TFP-322 follow-up (D77 finding 26): while `starting` says `docker run` may still make the container, "no such
 * container" isn't gone: it may only be not made yet, so it's tried again every 250 ms until it's removed or the run
 * has ended. A container removed before it starts can't be started. Those tries aren't counted: they last as long as
 * `docker run` does, which its own time limit bounds (or, before that, an engine that never makes the container).
 */
export async function removeContainer(docker: string, dockerEnv: NodeJS.ProcessEnv, name: string, starting: () => boolean = () => false): Promise<boolean> {
    for (let attempt = 0; attempt < 5;) {
        const removed = await exec(docker, ["rm", "--force", name], dockerEnv, 20_000);
        // Checked before the exit code: `rm --force` exits 0 for a container that isn't there (Docker 29, seen here).
        if (/no such container/i.test(removed.stderr)) {
            if (!starting()) return true;
            await new Promise((resolve) => setTimeout(resolve, 250));
            continue;
        }
        if (removed.code === 0) return true;
        attempt++;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return false;
}
