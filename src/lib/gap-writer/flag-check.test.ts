/**
 * TFP-313 (D67): the gap writer proves its safety flags exist before it runs. Invariant: it never calls a `claude`
 * that lacks any flag in CLAUDE_NO_TOOLS. Each attack from the ticket is a case here, against the real help as
 * captured from Claude Code 2.1.335 (src/test-support/claude-help-2.1.335.txt) and edited copies of it, and against
 * a stand-in CLI (src/test-support/fake-claude.mjs) reached by the real call path (MRONION_CLAUDE_COMMAND).
 * Attack 6, the CLI changing between generations, is in gap-writer.test.ts, through POST /api/generate.
 *
 * ISTQB technique: error guessing, one case per attack, plus boundary cases on what counts as a flag.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/gap-writer/flag-check.test.ts
 */
import assert from "node:assert";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-flag-check-"));
const ENV = ["MRONION_CLAUDE_COMMAND", "FAKE_CLAUDE_LOG", "FAKE_CLAUDE_HELP", "FAKE_CLAUDE_HELP_LOG", "FAKE_CLAUDE_VERSION"];
const savedEnv = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const FAKE = join(process.cwd(), "src/test-support/fake-claude.mjs");
const STAND_IN = JSON.stringify([process.execPath, FAKE]);
process.env.MRONION_CLAUDE_COMMAND = STAND_IN;

const { CLAUDE_NO_TOOLS, ClaudeCliRefused, claudeCodeWriter } = await import("./writers.ts");
const { HELP_TIMEOUT_MS, checkClaudeFlags, missingFlags, noToolsFlags } = await import("./flag-check.ts");

const HELP = readFileSync(join(process.cwd(), "src/test-support/claude-help-2.1.335.txt"), "utf8");
const FLAGS = ["--tools", "--disallowedTools", "--strict-mcp-config", "--disable-slash-commands", "--safe-mode"];

after(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    rmSync(scratch, { recursive: true, force: true });
});

let files = 0;
/** A copy of the help for the stand-in to print, and its env set up for one case. */
function standIn(help: string | null, extra: Record<string, string> = {}) {
    const id = files++;
    process.env.MRONION_CLAUDE_COMMAND = STAND_IN;
    process.env.FAKE_CLAUDE_LOG = join(scratch, `calls-${id}.log`);
    process.env.FAKE_CLAUDE_HELP_LOG = join(scratch, `help-${id}.log`);
    delete process.env.FAKE_CLAUDE_VERSION;
    if (help === null) delete process.env.FAKE_CLAUDE_HELP;
    else {
        const file = join(scratch, `help-${id}.txt`);
        writeFileSync(file, help);
        process.env.FAKE_CLAUDE_HELP = file;
    }
    Object.assign(process.env, extra);
}
const helpCalls = () => (existsSync(process.env.FAKE_CLAUDE_HELP_LOG!) ? readFileSync(process.env.FAKE_CLAUDE_HELP_LOG!, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { args: string[]; pid: number; cwd: string }) : []);
const modelCalls = () => (existsSync(process.env.FAKE_CLAUDE_LOG!) ? readFileSync(process.env.FAKE_CLAUDE_LOG!, "utf8").trim().split("\n").filter(Boolean) : []);
const modelCallsParsed = () => modelCalls().map((line) => JSON.parse(line) as { cwd: string });

/** The help with one flag's own line removed (its description lines stay, as a wrapped description would). */
const withoutLine = (help: string, flag: string) => help.split("\n").filter((line) => !new RegExp(`^ {2}(-\\w, )?${flag}[ ,<\\[=]`).test(line) && line !== `  ${flag}`).join("\n");

test("the flags checked: the ones in CLAUDE_NO_TOOLS, not their values", () => {
    assert.deepEqual(noToolsFlags(), FLAGS);
    assert.ok(CLAUDE_NO_TOOLS.includes("") && CLAUDE_NO_TOOLS.includes("*"), "the values are in the call, but aren't flags");
});

test("the real help (2.1.335) lists every flag", () => {
    assert.deepEqual(missingFlags(HELP), []);
});

test("attack 1: a help without one flag - each flag in turn - names that flag", () => {
    for (const flag of FLAGS) {
        const help = withoutLine(HELP, flag);
        assert.notEqual(help, HELP, `${flag}'s line was found to remove`);
        assert.deepEqual(missingFlags(help), [flag], flag);
    }
});

test("attack 2: a flag renamed counts as missing; so does a longer name that starts with it", () => {
    assert.deepEqual(missingFlags(HELP.replace("\n  --safe-mode ", "\n  --safe ")), ["--safe-mode"]);
    assert.deepEqual(missingFlags(HELP.replace("\n  --safe-mode ", "\n  --safe-mode-x ")), ["--safe-mode"]);
    assert.deepEqual(missingFlags(HELP.replace("\n  --tools <tools...>", "\n  --tools-legacy <tools...>")), ["--tools"]);
});

test("attack 3: a flag named in another flag's description isn't the flag (--strict-mcp-config in --restricted's text)", () => {
    // The real help names --strict-mcp-config at the start of a wrapped line of --restricted's description, and lists
    // it on its own line too. With its own line gone, the mention must not stand in for it.
    const mention = HELP.split("\n").filter((line) => line.trim().startsWith("--strict-mcp-config"));
    assert.equal(mention.length, 2, "the help names it twice: its own line and a description line");
    assert.ok(mention.some((line) => /^ {40}--strict-mcp-config to skip MCP servers/.test(line)), "the description line, as 2.1.335 prints it");
    assert.deepEqual(missingFlags(withoutLine(HELP, "--strict-mcp-config")), ["--strict-mcp-config"]);
    // A wrapped description of its own (--safe-mode's runs to several lines) doesn't hide the flag.
    assert.deepEqual(missingFlags(HELP), []);
});

test("an alias pair: either name counts, in either order; a short alias in front doesn't hide it", () => {
    assert.ok(HELP.includes("\n  --disallowedTools, --disallowed-tools <tools...>"), "2.1.335 lists it as a pair");
    assert.deepEqual(missingFlags(HELP.replace("--disallowedTools, --disallowed-tools", "--disallowed-tools, --disallowedTools")), []);
    assert.deepEqual(missingFlags(HELP.replace("--disallowedTools, --disallowed-tools", "--disallowed-tools")), ["--disallowedTools"]);
    assert.deepEqual(missingFlags(HELP.replace("\n  --safe-mode ", "\n  -s, --safe-mode ")), []);
});

test("Windows line ends and colour codes don't change the result", () => {
    const coloured = HELP.replace(/^( {2})(--[\w-]+)/gm, "$1\u001b[36m$2\u001b[39m").replace(/\n/g, "\r\n");
    assert.deepEqual(missingFlags(coloured), []);
    assert.deepEqual(missingFlags(withoutLine(HELP, "--safe-mode").replace(/\n/g, "\r\n")), ["--safe-mode"]);
});

test("the check, with the real help from the stand-in: passes, from the configured command with --help after its own arguments", async () => {
    standIn(null);
    assert.equal(await checkClaudeFlags(), null);
    const [call] = helpCalls();
    assert.deepEqual(call.args, ["--help"]);
    assert.deepEqual(modelCalls(), [], "--help isn't a model call");
});

test("attack 5: a different command in MRONION_CLAUDE_COMMAND - its help is the one checked", async () => {
    standIn(withoutLine(HELP, "--safe-mode"));
    const reason = await checkClaudeFlags();
    assert.match(reason ?? "", /lacks --safe-mode/);
    assert.match(reason ?? "", /\(2\.1\.335\)/, "the CLI's version, from its --version");
    assert.equal(helpCalls().length, 1, "the configured stand-in was asked, not claude");
    // Its first arguments go first, then --help.
    process.env.MRONION_CLAUDE_COMMAND = JSON.stringify([process.execPath, FAKE, "--first-argument"]);
    await checkClaudeFlags();
    assert.deepEqual(helpCalls()[1].args, ["--first-argument", "--help"]);
});

test("attack 4: --help failing or printing nothing fails closed, and says so", async () => {
    standIn(null, { FAKE_CLAUDE_HELP: "fail" });
    assert.match((await checkClaudeFlags()) ?? "", /--help exited with 3/);
    standIn(null, { FAKE_CLAUDE_HELP: "empty" });
    assert.match((await checkClaudeFlags()) ?? "", /--help printed nothing/);
    standIn(null, { FAKE_CLAUDE_VERSION: "" });
    process.env.MRONION_CLAUDE_COMMAND = JSON.stringify([join(scratch, "no-such-claude.exe")]);
    assert.match((await checkClaudeFlags()) ?? "", /couldn't run --help|--help exited/);
    process.env.MRONION_CLAUDE_COMMAND = "not json";
    assert.match((await checkClaudeFlags()) ?? "", /MRONION_CLAUDE_COMMAND/, "a bad setting is a failed check, never a throw");
});

test("attack 4: --help taking too long fails closed, names the timeout, and leaves nothing running (through a .cmd shim on Windows)", async () => {
    standIn(null, { FAKE_CLAUDE_HELP: "hang" });
    if (process.platform === "win32") {
        // Through the Windows shell, as a real npm-installed claude is: killing cmd.exe alone would leave the stand-in
        // running and holding the pipe.
        const shim = join(scratch, "claude shim.cmd");
        writeFileSync(shim, `@"${process.execPath}" "${FAKE}" %*\r\n`);
        process.env.MRONION_CLAUDE_COMMAND = JSON.stringify([shim]);
    }
    assert.equal(HELP_TIMEOUT_MS, 30_000, "the owner's 30 s");
    const started = Date.now();
    const reason = await checkClaudeFlags({ timeoutMs: 1500 });
    const took = Date.now() - started;
    assert.match(reason ?? "", /--help didn't answer within 1\.5 s/);
    // Review finding 5: a CLI that didn't answer --help isn't asked for its version too, so the check stays within
    // its own timeout.
    assert.match(reason ?? "", /^the Claude Code CLI \(version unknown\) /);
    assert.ok(took < 10_000, `settled on the timer, not on the process: ${took} ms`);
    const [{ pid }] = helpCalls();
    await new Promise((done) => setTimeout(done, 500));
    assert.throws(() => process.kill(pid, 0), /ESRCH/, "the hung CLI itself was killed, not only its shell");
});

test("the check runs from the folder the calls run from, not Mr Onion's (review finding 2)", async () => {
    // Through the Windows shell a program is looked for in the current folder first, so a check run from Mr Onion's
    // folder could find a different claude from the one the calls run.
    standIn(null);
    const writer = claudeCodeWriter();
    try {
        assert.equal(await writer.preflight!(), null);
        await writer.write({ key: "k", page: "/", name: "n", kind: "element", locator: null }, "http://127.0.0.1:9");
        const [help] = helpCalls();
        const [first] = modelCallsParsed();
        assert.equal(help.cwd, first.cwd, "the check and the call ran from one folder");
        assert.notEqual(help.cwd, process.cwd());
    } finally {
        await writer.dispose!();
    }
    // Called on its own, the check uses an empty folder of its own, removed afterwards.
    standIn(null);
    assert.equal(await checkClaudeFlags(), null);
    const [alone] = helpCalls();
    assert.notEqual(alone.cwd, process.cwd());
    assert.ok(!existsSync(alone.cwd), "its own folder is removed");
});

test("off Windows, a timeout ends whatever a wrapper command started (review finding 3)", { skip: process.platform === "win32" && "POSIX only: on Windows the hang case above covers the shell" }, async () => {
    standIn(null, { FAKE_CLAUDE_HELP: "hang" });
    // A wrapper that starts the CLI as its own child, as `npx claude` does.
    const wrapper = join(scratch, "wrapper.sh");
    writeFileSync(wrapper, `#!/bin/sh\n"${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 });
    process.env.MRONION_CLAUDE_COMMAND = JSON.stringify(["/bin/sh", wrapper]);
    assert.match((await checkClaudeFlags({ timeoutMs: 1500 })) ?? "", /didn't answer within 1\.5 s/);
    const [{ pid }] = helpCalls();
    await new Promise((done) => setTimeout(done, 500));
    assert.throws(() => process.kill(pid, 0), /ESRCH/, "the wrapper's child was ended with it");
});

test("the writer won't call a CLI that failed the check, even when called directly", async () => {
    standIn(withoutLine(HELP, "--tools"));
    const writer = claudeCodeWriter();
    try {
        assert.match((await writer.preflight!()) ?? "", /lacks --tools/);
        await assert.rejects(writer.write({ key: "k", page: "/", name: "n", kind: "element", locator: null }, "http://127.0.0.1:9"), /lacks --tools/);
        assert.deepEqual(modelCalls(), [], "no model call was made");
        // A writer that skipped the preflight checks before its first call all the same, and says it was refused (review
        // finding 4), not that the call failed: write.ts tells the two apart.
        const direct = claudeCodeWriter();
        await assert.rejects(direct.write({ key: "k", page: "/", name: "n", kind: "element", locator: null }, "http://127.0.0.1:9"), (error: Error) => error instanceof ClaudeCliRefused && /lacks --tools/.test(error.message));
        await direct.dispose!();
        assert.deepEqual(modelCalls(), []);
    } finally {
        await writer.dispose!();
    }
});
