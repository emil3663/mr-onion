/**
 * TFP-322 (D79): the output folder's watchdog, on the host, without Docker. It counts each entry's own size (a link
 * the container made to a big host file counts as the link, not the file), stops a flood of small files by their
 * number, and reports going over once.
 *
 * ISTQB technique: boundary value analysis at the cap (at it; one byte or one entry past it).
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/sandbox/output-watch.test.ts
 */
import assert from "node:assert";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { describeCap, measureOutput, overCap as over, SANDBOX_OUTPUT_CAP, watchOutput } from "./output-watch.ts";

const scratch = mkdtempSync(join(tmpdir(), "mr-onion-output-watch-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
let folders = 0;
const folder = () => {
    const dir = join(scratch, `out-${++folders}`);
    mkdirSync(dir);
    return dir;
};

test("TFP-322: the cap is 2 GiB or 100,000 files and folders, and says so", () => {
    assert.deepEqual(SANDBOX_OUTPUT_CAP, { bytes: 2 * 1024 ** 3, entries: 100_000 });
    assert.equal(describeCap(SANDBOX_OUTPUT_CAP), "2 GiB or 100,000 files and folders");
    assert.equal(describeCap({ bytes: 64 * 1024 ** 2, entries: 10 }), "64 MiB or 10 files and folders");
});

test("TFP-322: bytes at the cap are within it; one byte past is over", async () => {
    const dir = folder();
    mkdirSync(join(dir, "artifacts"));
    writeFileSync(join(dir, "report.json"), "x".repeat(600));
    writeFileSync(join(dir, "artifacts", "trace.zip"), "x".repeat(400));
    const cap = { bytes: 1000, entries: 10 };
    assert.equal(over(await measureOutput(dir, cap), cap), false, "1,000 bytes in a 1,000-byte cap");
    writeFileSync(join(dir, "artifacts", "one-more"), "x");
    assert.equal(over(await measureOutput(dir, cap), cap), true, "1,001 bytes");
});

test("TFP-322: many small files pass the entry cap, though their bytes are nothing", async () => {
    const dir = folder();
    for (let i = 0; i < 11; i++) writeFileSync(join(dir, `f${i}`), "");
    const cap = { bytes: 1024 ** 3, entries: 10 };
    const size = await measureOutput(dir, cap);
    assert.equal(size.bytes, 0);
    assert.equal(over(size, cap), true, "11 entries in a 10-entry cap");
});

test("TFP-322: a link counts as itself, never as the file it points to", { skip: process.platform === "win32" ? "symbolic links need extra rights on Windows" : false }, async () => {
    const big = join(scratch, "big-host-file");
    writeFileSync(big, Buffer.alloc(1024 * 1024));
    const dir = folder();
    symlinkSync(big, join(dir, "link"));
    const size = await measureOutput(dir, { bytes: 1024, entries: 10 });
    assert.ok(size.bytes < 1024, `the link's own size, not the 1 MiB file's: ${size.bytes}`);
});

test("TFP-322: the watchdog reports going over once, with what it measured, and then stops walking", async () => {
    const dir = folder();
    const cap = { bytes: 100, entries: 10 };
    const seen: Array<{ bytes: number; entries: number }> = [];
    const watch = watchOutput(dir, cap, (size) => seen.push(size), 20);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(seen, [], "nothing while it's under the cap");
    writeFileSync(join(dir, "big"), "x".repeat(200));
    await new Promise((resolve) => setTimeout(resolve, 200));
    watch.stop();
    assert.equal(seen.length, 1, "reported once");
    assert.equal(seen[0].bytes, 200);
});
