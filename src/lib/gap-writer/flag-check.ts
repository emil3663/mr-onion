import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { CLAUDE_NO_TOOLS, claudeCommand, spawnClaude, stopClaude } from "./claude-cli";

/**
 * TFP-313 (D67): the gap writer proves its safety flags exist before it runs.
 * Invariant: it never calls a `claude` that lacks any flag in CLAUDE_NO_TOOLS.
 * The CLI updates itself, and one that dropped or renamed a flag would run
 * the gap writer with a tool, a skill or a plugin's hooks back on, saying
 * nothing. So before each generation's first call, the configured command
 * is run with `--help`, and every no-tools flag must be listed in it as a
 * flag. Anything else - a flag missing, `--help` failing, printing nothing
 * or taking more than 30 s, a command that can't be run - fails closed, and
 * the reason (with the CLI's version) goes into the run's output.
 */

export const HELP_TIMEOUT_MS = 30_000;
const VERSION_TIMEOUT_MS = 10_000;
const MAX_OUTPUT = 1024 * 1024;

/** The flags to look for: CLAUDE_NO_TOOLS's entries that are flags, not their values (`""`, `"*"`). */
export function noToolsFlags(): string[] {
    return CLAUDE_NO_TOOLS.filter((arg) => arg.startsWith("--"));
}

/**
 * The flags a help text lists as flags. In Claude Code's help (2.1.335,
 * src/test-support/claude-help-2.1.335.txt) a flag's own line, in its
 * Options section, starts with exactly two spaces, then perhaps a short
 * alias (`-c, `), then the flag and its aliases (`--disallowedTools,
 * --disallowed-tools`), each ending at a space, `<`, `[`, `=` or the end of
 * the line. Descriptions sit further in (column 40, or 6 spaces under a long
 * flag) and can start with a flag's name: `--strict-mcp-config` begins a
 * wrapped line of `--restricted`'s text. A mention there doesn't count, and a
 * longer name (`--tools-legacy`) isn't the flag it starts with.
 */
export function flagsInHelp(help: string): Set<string> {
    const lines = help.replace(/\u001b\[[0-9;]*m/g, "").split(/\r?\n/);
    const start = lines.findIndex((line) => /^Options:\s*$/.test(line));
    const end = start < 0 ? -1 : lines.findIndex((line, index) => index > start && /^\S/.test(line));
    const section = start < 0 ? lines : lines.slice(start + 1, end < 0 ? undefined : end);
    const flags = new Set<string>();
    for (const line of section) {
        const listed = /^ {2}(?:-[A-Za-z0-9], )?(--[A-Za-z0-9][\w-]*(?:, --[A-Za-z0-9][\w-]*)*)(?=[ <[=]|$)/.exec(line);
        for (const name of listed?.[1].split(", ") ?? []) flags.add(name);
    }
    return flags;
}

export function missingFlags(help: string, flags: string[] = noToolsFlags()): string[] {
    const listed = flagsInHelp(help);
    return flags.filter((flag) => !listed.has(flag));
}

interface Ran {
    code: number | null;
    stdout: string;
    timedOut: boolean;
    error: string | null;
}

/** The configured command with `args`, as the gap writer spawns it, settled by its end or by the timer - never by a CLI that won't exit. */
function run(args: string[], timeoutMs: number, cwd: string): Promise<Ran> {
    return new Promise((resolve) => {
        let settled = false;
        let stdout = "";
        const finish = (ran: Omit<Ran, "stdout">) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({ ...ran, stdout });
        };
        let child: ReturnType<typeof spawnClaude>;
        const timer = setTimeout(() => {
            stopClaude(child);
            finish({ code: null, timedOut: true, error: null });
        }, timeoutMs);
        try {
            child = spawnClaude(args, { cwd, stdio: ["ignore", "pipe", "ignore"], ownGroup: true });
        } catch (caught) {
            finish({ code: null, timedOut: false, error: caught instanceof Error ? caught.message : String(caught) });
            return;
        }
        child.stdout!.on("data", (chunk: Buffer) => {
            if (stdout.length < MAX_OUTPUT) stdout += chunk.toString();
        });
        child.on("error", (error) => finish({ code: null, timedOut: false, error: error.message }));
        child.on("close", (code) => finish({ code, timedOut: false, error: null }));
    });
}

const seconds = (ms: number) => `${ms / 1000} s`;

/** The CLI's version for the message, best-effort: `2.1.335`, or "version unknown". */
async function version(cwd: string): Promise<string> {
    const ran = await run(["--version"], VERSION_TIMEOUT_MS, cwd);
    return /\d+\.\d+\.\d+\S*/.exec(ran.stdout)?.[0] ?? "version unknown";
}

/**
 * Null when the configured CLI lists every no-tools flag; otherwise why not, as a phrase for the run's output
 * ("the Claude Code CLI (2.1.335) lacks --safe-mode, ..."). Never throws. `cwd` is the folder the calls run from
 * (the writer's empty one): through the Windows shell a program is looked for in the current folder first, so the
 * check must find the same `claude` the calls will. Without one, it uses an empty folder of its own.
 */
export async function checkClaudeFlags(options: { timeoutMs?: number; cwd?: string } = {}): Promise<string | null> {
    const timeoutMs = options.timeoutMs ?? HELP_TIMEOUT_MS;
    try {
        claudeCommand();
    } catch (caught) {
        return `the Claude Code CLI couldn't be checked: MRONION_CLAUDE_COMMAND isn't usable (${caught instanceof Error ? caught.message : String(caught)})`;
    }
    const own = options.cwd ? null : await mkdtemp(join(tmpdir(), "mr-onion-claude-check-"));
    const cwd = options.cwd ?? own!;
    try {
        const help = await run(["--help"], timeoutMs, cwd);
        let problem: string;
        if (help.error) problem = `couldn't run --help (${help.error})`;
        else if (help.timedOut) problem = `--help didn't answer within ${seconds(timeoutMs)}`;
        else if (help.code !== 0) problem = `--help exited with ${help.code}`;
        else if (!help.stdout.trim()) problem = "--help printed nothing";
        else {
            const missing = missingFlags(help.stdout);
            if (missing.length === 0) return null;
            problem = `lacks ${missing.join(", ")}, ${missing.length === 1 ? "one" : "some"} of the flags that keep the gap writer's calls from using tools, skills, plugins or hooks`;
        }
        // A CLI that didn't answer --help in time is not asked again: the check stays within its 30 s.
        return `the Claude Code CLI (${help.timedOut ? "version unknown" : await version(cwd)}) ${problem}`;
    } finally {
        if (own) await rm(own, { recursive: true, force: true });
    }
}
