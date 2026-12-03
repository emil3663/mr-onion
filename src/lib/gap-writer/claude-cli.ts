import { spawn, spawnSync, type ChildProcess, type StdioOptions } from "child_process";
import { setting } from "@/lib/settings";

/**
 * The Claude Code CLI as the gap writer runs it: which program, with which
 * no-tools flags, spawned how. One place, so TFP-313's flag check runs the
 * CLI exactly as the gap writer's calls do (writers.ts, flag-check.ts).
 *
 * TFP-202: Claude Code with nothing but its answer, from its CLI reference
 * (code.claude.com/docs/en/cli-reference, read 2026-10-14; Claude Code
 * 2.1.238 here):
 * - `--tools ""`: every built-in tool off;
 * - `--disallowedTools "*"`: every tool removed, MCP tools included (which
 *   `--tools` doesn't touch);
 * - `--strict-mcp-config` with no `--mcp-config`: no MCP server loaded;
 * - `--disable-slash-commands`: no skills or commands;
 * - `--safe-mode` (TFP-209; the same reference, read 2026-11-02, Claude Code
 *   2.1.311 here): the machine's CLAUDE.md, auto memory and hooks don't load,
 *   and sign-in works as normal. Hooks from managed policy still apply.
 * Not used: `--restricted` and `--permission-prompts none`, not revisited
 * since 2.1.238 (they needed 2.1.248 and 2.1.259); `--bare` reads only an API key, not a signed-in subscription; and
 * `--no-session-persistence` would stop `--resume`, which revisions need.
 * TFP-313: the CLI updates itself, so each generation checks that its help
 * still lists every one of these flags before the first call (flag-check.ts).
 */
export const CLAUDE_NO_TOOLS = ["--tools", "", "--disallowedTools", "*", "--strict-mcp-config", "--disable-slash-commands", "--safe-mode"];

/** `MRONION_CLAUDE_COMMAND` (a JSON array: the program and its first arguments) replaces `claude`; tests point it at a stand-in. */
export function claudeCommand(): string[] {
    const configured = setting("CLAUDE_COMMAND")?.trim();
    if (configured) {
        const parsed = JSON.parse(configured) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((part) => typeof part === "string")) return parsed as string[];
        throw new Error("MRONION_CLAUDE_COMMAND must be a JSON array of strings");
    }
    return ["claude"];
}

/**
 * The configured command with `args` after its own first arguments. An npm-installed `claude` on Windows is a .cmd
 * shim, run through the shell; there each argument is quoted, or the empty `--tools ""` would be dropped.
 */
export function spawnClaude(args: string[], options: { cwd?: string; stdio: StdioOptions; ownGroup?: boolean }): ChildProcess {
    const [program, ...first] = claudeCommand();
    const shell = process.platform === "win32" && (program === "claude" || /\.(cmd|bat)$/i.test(program));
    const all = [...first, ...args].map((arg) => (shell ? `"${arg}"` : arg));
    // ownGroup (off Windows): its own process group, so stopClaude can end whatever a wrapper (`npx claude`) started.
    const detached = Boolean(options.ownGroup) && process.platform !== "win32";
    return spawn(shell ? `"${program}"` : program, all, { cwd: options.cwd, windowsHide: true, stdio: options.stdio, shell, detached });
}

/**
 * TFP-313: stops a CLI and everything it started. Through the Windows shell, killing the shell alone leaves the CLI
 * running; elsewhere a wrapper's child outlives the wrapper, so a CLI spawned with `ownGroup` is ended by its group.
 */
export function stopClaude(child: ChildProcess): void {
    if (child.pid === undefined) return;
    if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        return;
    }
    try {
        process.kill(-child.pid, "SIGKILL");
    } catch {
        child.kill("SIGKILL");
    }
}
