import { spawn } from "node:child_process";

// Moved out of sandbox.ts unchanged (TFP-322, to keep that file within the line limit): running the Docker CLI.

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

/**
 * Removes the container if it's there; true once Docker says it's gone. A removal --rm already began is waited for.
 * At most five tries of 20 s, so an engine that went away costs under two minutes, not a hang.
 */
export async function removeContainer(docker: string, dockerEnv: NodeJS.ProcessEnv, name: string): Promise<boolean> {
    for (let attempt = 0; attempt < 5; attempt++) {
        const removed = await exec(docker, ["rm", "--force", name], dockerEnv, 20_000);
        if (removed.code === 0 || /no such container/i.test(removed.stderr)) return true;
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return false;
}
