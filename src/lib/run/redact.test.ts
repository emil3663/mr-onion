/**
 * TFP-094: the run redactor - value-based scrubbing of text and trace zips,
 * the structural storageState drop, and failing closed.
 *
 * The end-to-end proof (a real authenticated run whose report, persisted
 * evidence and trace are grepped for the secrets) is
 * tests/regression/mr-onion.auth.spec.ts; these pin the redactor's own
 * properties, including the ones that would otherwise only show up as a leak.
 *
 * Run via:
 * node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test src/lib/run/redact.test.ts
 */
import assert from "node:assert";
import { createRequire } from "node:module";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildRedactor, readZipEntries, redactDeep, REDACTED, scrubArtifactDirectory, scrubZipBuffer, secretsFromStorageState } from "./redact.ts";

const SESSION = "s3ss10n-Token+with/odd=chars-9f8e7d";
const PASSWORD = 'p@ss"word\\with-quote';

function makeZip(entries: Record<string, Buffer | string>): Promise<Buffer> {
    const require = createRequire(import.meta.url);
    const { yazl } = require("playwright-core/lib/utilsBundle"); // TFP-284: was lib/zipBundle, gone from Playwright 1.62

    return new Promise((resolve, reject) => {
        const zip = new yazl.ZipFile();
        const chunks: Buffer[] = [];
        zip.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
        zip.outputStream.on("error", reject);
        zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
        for (const [name, data] of Object.entries(entries)) {
            zip.addBuffer(Buffer.isBuffer(data) ? data : Buffer.from(data), name, { mtime: new Date("2026-01-01T00:00:00Z") });
        }
        zip.end();
    });
}

test("a secret is redacted in every form it can be captured in: raw, JSON-escaped, and percent-encoded", () => {
    const { redact } = buildRedactor([SESSION, PASSWORD]);

    for (const text of [
        `token=${SESSION}`,
        `{"value":"${JSON.stringify(SESSION).slice(1, -1)}"}`,
        `Cookie: sid=${encodeURIComponent(SESSION)}`,
        `password is ${PASSWORD}`,
        `{"password":"${JSON.stringify(PASSWORD).slice(1, -1)}"}`,
    ]) {
        const out = redact(text);
        assert.ok(out.includes(REDACTED), text);
        for (const secret of [SESSION, PASSWORD, encodeURIComponent(SESSION), JSON.stringify(PASSWORD).slice(1, -1)]) {
            assert.ok(!out.includes(secret), `${secret} survived in: ${out}`);
        }
    }
});

test("a value too short to redact meaningfully is left alone, and nothing else is disturbed", () => {
    const { redact, isEmpty } = buildRedactor(["abc", ""]);

    assert.strictEqual(isEmpty, true);
    assert.strictEqual(redact("abc and everything else"), "abc and everything else");
});

test("a secret containing another is replaced whole, not left half-redacted", () => {
    const { redact } = buildRedactor(["session-1234", "session-1234-extended-value"]);

    assert.strictEqual(redact("x session-1234-extended-value y"), `x ${REDACTED} y`);
});

test("secretsFromStorageState collects cookie and web-storage values, never names", () => {
    const secrets = secretsFromStorageState({
        cookies: [{ name: "sid", value: "cookie-value-1" }],
        origins: [{ origin: "https://a.example", localStorage: [{ name: "jwt", value: "local-value-2" }] }],
    });

    assert.deepStrictEqual(secrets, ["cookie-value-1", "local-value-2"]);
    assert.deepStrictEqual(secretsFromStorageState(null), []);
    assert.deepStrictEqual(secretsFromStorageState({ cookies: "nope" }), []);
});

test("redactDeep scrubs nested strings and drops any storageState key outright, even one whose values were never registered", () => {
    const redactor = buildRedactor([SESSION]);
    const out = redactDeep(
        {
            message: `failed with ${SESSION}`,
            nested: [{ deep: `x${SESSION}y`, storageState: { cookies: [{ value: "never-registered-value" }] } }],
            storageState: { cookies: [] },
            number: 7,
        },
        redactor
    );

    assert.deepStrictEqual(out, { message: `failed with ${REDACTED}`, nested: [{ deep: `x${REDACTED}y` }], number: 7 });
});

test("a trace zip is rewritten with every text entry scrubbed, entries kept, and binary entries with no secret untouched", async () => {
    // TFP-319 (finding 18): a binary entry holding a secret isn't kept at all (the finding 18 test); one without is left alone.
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from("not a secret"), Buffer.from([0, 1, 2])]);
    const zip = await makeZip({
        "0-trace.trace": `{"type":"context-options","options":{"storageState":{"cookies":[{"value":"${SESSION}"}]}}}\n{"type":"input","params":{"value":"${JSON.stringify(PASSWORD).slice(1, -1)}"}}`,
        "0-trace.network": `{"headers":[{"name":"cookie","value":"sid=${encodeURIComponent(SESSION)}"}]}`,
        "resources/page.html": `<input value="${SESSION}">`,
        "resources/shot.png": png,
        "resources/clean.txt": "nothing secret here",
    });

    const { changed, buffer } = await scrubZipBuffer(zip, buildRedactor([SESSION, PASSWORD]));
    const entries = await readZipEntries(buffer);
    const byName = Object.fromEntries(entries.map((entry) => [entry.name, entry.data]));

    assert.strictEqual(changed, true);
    assert.deepStrictEqual(entries.map((entry) => entry.name).sort(), ["0-trace.network", "0-trace.trace", "resources/clean.txt", "resources/page.html", "resources/shot.png"]);
    for (const name of ["0-trace.trace", "0-trace.network", "resources/page.html"]) {
        const text = byName[name].toString("utf8");
        assert.ok(text.includes(REDACTED), name);
        assert.ok(!text.includes(SESSION) && !text.includes(encodeURIComponent(SESSION)) && !text.includes(JSON.stringify(PASSWORD).slice(1, -1)), `${name} still holds a secret`);
    }
    assert.strictEqual(byName["resources/clean.txt"].toString(), "nothing secret here");
    assert.ok(byName["resources/shot.png"].equals(png), "a binary entry must be left byte-for-byte alone");
});

test("a zip with nothing to scrub is returned unchanged", async () => {
    const zip = await makeZip({ "a.trace": "clean" });
    const result = await scrubZipBuffer(zip, buildRedactor([SESSION]));

    assert.strictEqual(result.changed, false);
    assert.ok(result.buffer.equals(zip));
});

test("scrubArtifactDirectory scrubs text in place, rewrites zips, removes what it cannot scrub, and fails closed on a corrupt zip", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-redact-"));

    try {
        const evidence = join(dir, "test-1");
        mkdirSync(evidence);
        writeFileSync(join(evidence, "error-context.md"), `snapshot ${SESSION} end`);
        writeFileSync(join(evidence, "trace.zip"), await makeZip({ "0-trace.trace": `{"v":"${SESSION}"}` }));
        writeFileSync(join(evidence, "shot.png"), Buffer.concat([Buffer.from(SESSION), Buffer.from([1, 2])]));
        writeFileSync(join(evidence, "data.bin"), Buffer.from(`xx${SESSION}xx`));
        writeFileSync(join(evidence, "clean.bin"), Buffer.from("no secret"));
        writeFileSync(join(evidence, "broken.zip"), Buffer.from("this is not a zip file"));

        const notes = await scrubArtifactDirectory(dir, buildRedactor([SESSION]));
        const byFile = Object.fromEntries(notes.map((note) => [note.file.split(/[\\/]/).pop(), note.action]));

        assert.deepStrictEqual(byFile, { "error-context.md": "scrubbed", "trace.zip": "scrubbed", "shot.png": "removed", "data.bin": "removed", "broken.zip": "removed" });
        assert.ok(!readFileSync(join(evidence, "error-context.md"), "utf8").includes(SESSION));
        assert.ok(!existsSync(join(evidence, "data.bin")), "an unscrubbable file holding a secret must not be kept");
        assert.ok(!existsSync(join(evidence, "broken.zip")), "a zip that cannot be read must not be kept unscrubbed");
        assert.ok(existsSync(join(evidence, "clean.bin")), "a clean file is left alone");
        assert.ok(!existsSync(join(evidence, "shot.png")), "TFP-319 (finding 18): a screenshot holding a secret can't be scrubbed, so it isn't kept");
        assert.ok(!(await readZipEntries(readFileSync(join(evidence, "trace.zip")))).some((entry) => entry.data.toString().includes(SESSION)));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("with nothing to redact, scrubArtifactDirectory touches nothing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-redact-"));

    try {
        writeFileSync(join(dir, "note.md"), "whatever");
        assert.deepStrictEqual(await scrubArtifactDirectory(dir, buildRedactor([])), []);
        assert.strictEqual(readFileSync(join(dir, "note.md"), "utf8"), "whatever");
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("TFP-230 (Gate A's condition 2): the scan never follows a link: a hard-linked or symbolically linked entry is removed, and the file it points to is left as it was", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-redact-links-"));
    const host = mkdtempSync(join(tmpdir(), "mr-onion-redact-host-"));
    try {
        // A file outside the artifacts, as a container could point at on a Linux engine.
        const hostFile = join(host, "settings.json");
        writeFileSync(hostFile, `{"token":"${SESSION}"}`);
        const evidence = join(dir, "test-1");
        mkdirSync(evidence);
        linkSync(hostFile, join(evidence, "hard.json"));
        let symlinked = false;
        try {
            symlinkSync(hostFile, join(evidence, "soft.json"));
            symlinked = true;
        } catch { /* Windows without Developer Mode: the hard link covers the case */ }
        // A junction to the host's folder needs no privilege on Windows.
        symlinkSync(host, join(evidence, "folder"), "junction");

        const notes = await scrubArtifactDirectory(dir, buildRedactor([SESSION]));
        assert.equal(readFileSync(hostFile, "utf8"), `{"token":"${SESSION}"}`, "the host's file wasn't read and rewritten through the link");
        assert.equal(existsSync(join(evidence, "hard.json")), false, "the hard link is removed");
        assert.equal(existsSync(join(evidence, "folder")), false, "the junction is removed");
        if (symlinked) assert.equal(existsSync(join(evidence, "soft.json")), false, "the symbolic link is removed");
        assert.ok(existsSync(hostFile), "the file it pointed to is still there");
        assert.ok(notes.every((note) => note.action === "removed" && /link/.test(note.reason ?? "")), JSON.stringify(notes));
    } finally {
        rmSync(dir, { recursive: true, force: true });
        rmSync(host, { recursive: true, force: true });
    }
});

test("TFP-319 (finding 6): a zip that unpacks past the limit is removed unread, never unpacked into memory (a zip bomb in a trace)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-redact-bomb-"));
    try {
        // 300 MiB of zeros, packed to well under 1 MiB, streamed in so the test itself never holds it.
        const require = createRequire(import.meta.url);
        const { yazl } = require("playwright-core/lib/utilsBundle");
        const { Readable } = await import("node:stream");
        const zip = new yazl.ZipFile();
        const chunk = Buffer.alloc(1024 * 1024);
        let left = 300;
        zip.addReadStream(new Readable({ read() { this.push(left-- > 0 ? chunk : null); } }), "trace.trace", { mtime: new Date("2026-01-01T00:00:00Z") });
        zip.end();
        const packed: Buffer[] = [];
        for await (const part of zip.outputStream) packed.push(part as Buffer);
        writeFileSync(join(dir, "trace.zip"), Buffer.concat(packed));

        const before = process.memoryUsage().arrayBuffers;
        let peak = before;
        const sampler = setInterval(() => { peak = Math.max(peak, process.memoryUsage().arrayBuffers); }, 5);
        const notes = await scrubArtifactDirectory(dir, buildRedactor([SESSION])).finally(() => clearInterval(sampler));
        const grew = Math.round((peak - before) / 1024 / 1024);
        assert.equal(existsSync(join(dir, "trace.zip")), false, `a zip that unpacks past the limit isn't kept (memory grew ${grew} MiB): ${JSON.stringify(notes)}`);
        assert.match(notes[0]?.reason ?? "", /unpacks to more than \d+ bytes/, JSON.stringify(notes));
        assert.ok(grew < 64, `it was refused before it was unpacked: memory grew ${grew} MiB`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("TFP-319 (finding 18): an image, video or PDF holding a secret is removed, as a file and as a zip entry: it can't be scrubbed, and it isn't skipped", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-redact-binary-"));
    try {
        // A test can write the cookie as plain bytes into any file it attaches.
        const holding = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from(`cookie=${SESSION};`), Buffer.alloc(64)]);
        writeFileSync(join(dir, "x.png"), holding);
        writeFileSync(join(dir, "page.pdf"), holding);
        writeFileSync(join(dir, "video.webm"), holding);
        writeFileSync(join(dir, "clean.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
        writeFileSync(join(dir, "trace.zip"), await makeZip({ "resources/shot.jpeg": holding, "trace.trace": "{}" }));

        const notes = await scrubArtifactDirectory(dir, buildRedactor([SESSION]));
        for (const name of ["x.png", "page.pdf", "video.webm", "trace.zip"]) {
            assert.equal(existsSync(join(dir, name)), false, `${name} holds the session and isn't kept: ${JSON.stringify(notes)}`);
        }
        assert.ok(existsSync(join(dir, "clean.png")), "an image with no secret in it is kept");
        assert.ok(notes.every((note) => note.action === "removed"), JSON.stringify(notes));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("TFP-319 (part 2 code review): a short everyday stored value (`true`, `dark`) doesn't cost a run its trace, fonts or images: binary files are scanned only for secrets long enough not to match by chance", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-redact-short-"));
    try {
        // A login run's secrets include every cookie and storage value: a consent cookie `true`, a theme `dark`.
        const redactor = buildRedactor([SESSION, "true", "dark"]);
        const font = Buffer.concat([Buffer.from("wOFF"), Buffer.from("true dark"), Buffer.alloc(16)]);
        writeFileSync(join(dir, "trace.zip"), await makeZip({ "resources/font.woff": font, "resources/shot.jpeg": font, "trace.trace": "{}" }));
        writeFileSync(join(dir, "page.pdf"), Buffer.from("%PDF-1.7 /Open true /Theme dark"));
        writeFileSync(join(dir, "shot.png"), font);

        const notes = await scrubArtifactDirectory(dir, redactor);
        for (const name of ["trace.zip", "page.pdf", "shot.png"]) assert.ok(existsSync(join(dir, name)), `${name} is kept: ${JSON.stringify(notes)}`);
        assert.deepEqual(notes, []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// Folder permissions decide what can be listed only on POSIX, and never for root.
const permissionsHold = process.platform !== "win32" && process.getuid?.() !== 0;

test("TFP-319 (finding 21): a folder the scan can't list, or whose entries it can't look at, is still scanned: nothing in the evidence escapes the scan unread", { skip: permissionsHold ? false : "folder permissions don't stop a read on Windows or for root: runs on Linux and macOS (CI)" }, async () => {
    const { chmodSync } = await import("node:fs");
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-redact-unlisted-"));
    // Write and run, no read: readdir fails, but a file inside is still reachable by its name (as the run's records name it).
    const unlisted = join(dir, "test-1");
    // Read, no run: its names are listed, but lstat on each fails.
    const unlooked = join(dir, "test-2");
    try {
        mkdirSync(unlisted);
        mkdirSync(unlooked);
        writeFileSync(join(unlisted, "trace.zip"), await makeZip({ "0-trace.trace": `{"v":"${SESSION}"}` }));
        writeFileSync(join(unlooked, "error-context.md"), `snapshot ${SESSION} end`);
        chmodSync(unlisted, 0o300);
        chmodSync(unlooked, 0o600);

        const notes = await scrubArtifactDirectory(dir, buildRedactor([SESSION]));
        chmodSync(unlisted, 0o700);
        chmodSync(unlooked, 0o700);
        const zip = join(unlisted, "trace.zip");
        assert.ok(!existsSync(zip) || !(await readZipEntries(readFileSync(zip))).some((entry) => entry.data.toString().includes(SESSION)), `the trace behind a folder it couldn't list holds no secret: ${JSON.stringify(notes)}`);
        const context = join(unlooked, "error-context.md");
        assert.ok(!existsSync(context) || !readFileSync(context, "utf8").includes(SESSION), `a file it couldn't look at holds no secret: ${JSON.stringify(notes)}`);
    } finally {
        for (const folder of [unlisted, unlooked]) try { chmodSync(folder, 0o700); } catch { /* already gone */ }
        rmSync(dir, { recursive: true, force: true });
    }
});

test("TFP-319 (finding 5): on a run with nothing to redact (no login), a link in the evidence is still removed, so /api/run can't serve a host file through it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mr-onion-redact-links-nologin-"));
    const host = mkdtempSync(join(tmpdir(), "mr-onion-redact-host-nologin-"));
    try {
        const hostFile = join(host, "settings.json");
        writeFileSync(hostFile, `{"token":"${SESSION}"}`);
        const evidence = join(dir, "test-1");
        mkdirSync(evidence);
        linkSync(hostFile, join(evidence, "hard.json"));
        symlinkSync(host, join(evidence, "folder"), "junction");
        writeFileSync(join(evidence, "note.md"), "whatever");

        const notes = await scrubArtifactDirectory(dir, buildRedactor([]));
        assert.equal(existsSync(join(evidence, "hard.json")), false, `the hard link is removed: ${JSON.stringify(notes)}`);
        assert.equal(existsSync(join(evidence, "folder")), false, "the junction is removed");
        assert.equal(readFileSync(hostFile, "utf8"), `{"token":"${SESSION}"}`, "the file it pointed to is left as it was");
        assert.equal(readFileSync(join(evidence, "note.md"), "utf8"), "whatever", "with nothing to redact, a plain file is left alone");
        assert.ok(notes.length === 2 && notes.every((note) => note.action === "removed" && /link/.test(note.reason ?? "")), JSON.stringify(notes));
    } finally {
        rmSync(dir, { recursive: true, force: true });
        rmSync(host, { recursive: true, force: true });
    }
});
