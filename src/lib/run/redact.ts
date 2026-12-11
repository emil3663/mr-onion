import { createReadStream } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { chmod, lstat, readdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";

// Phase 20 (TFP-094): a run that logged in must not hand back its credentials
// or its session.
//
// Found while building this ticket, not assumed: a real authenticated run's
// trace.zip contained the full storageState - the session cookie and its
// value, recorded in the trace's context options - even though the login
// itself ran outside any traced context. So capture is not "excluded by
// default"; every artifact and report a run produces is scrubbed of the
// run's secret values before it can reach the result, the persisted
// evidence, or a download. Two independent layers: value-based redaction of
// everything text (including the contents of trace zips), and a structural
// pass that drops any storageState key outright.
//
// It fails closed: an artifact that cannot be scrubbed and might hold a
// secret is deleted, never kept.

export const REDACTED = "[redacted]";

// A value shorter than this is not redacted: replacing a 1-3 character
// string would shred every unrelated occurrence and prove nothing.
const MIN_SECRET_LENGTH = 4;

const BINARY_EXTENSIONS = new Set([
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp",
    ".webm", ".mp4", ".mov",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".pdf", ".wasm",
]);

const TEXT_EXTENSIONS = new Set([
    ".md", ".txt", ".json", ".log", ".html", ".htm", ".css", ".js", ".ts", ".xml", ".yml", ".yaml", ".csv", ".svg",
    ".trace", ".network", ".stacks", ".har",
]);

// Every form a secret can take in captured text: as-is, escaped for a JSON
// string (traces and reports are JSON), and percent-encoded/decoded (cookie
// and query values travel that way).
function variantsOf(secret: string) {
    const variants = new Set<string>([secret, JSON.stringify(secret).slice(1, -1)]);

    try {
        variants.add(encodeURIComponent(secret));
    } catch { /* lone surrogate: no encoded form */ }

    try {
        variants.add(decodeURIComponent(secret));
    } catch { /* not a percent-encoded string */ }

    return [...variants].filter((variant) => variant.length >= MIN_SECRET_LENGTH);
}

export function buildRedactor(secrets: Iterable<string>) {
    const variants = [...new Set([...secrets].filter((secret) => secret.length >= MIN_SECRET_LENGTH).flatMap(variantsOf))]
        // Longest first, so a secret containing another is replaced whole.
        .sort((left, right) => right.length - left.length);

    const redact = (text: string) => variants.reduce((current, variant) => current.split(variant).join(REDACTED), text);

    return {
        redact,
        // True when nothing needs redacting at all.
        isEmpty: variants.length === 0,
        // Bytes to look for in a file that cannot be scrubbed safely.
        variantBuffers: variants.map((variant) => Buffer.from(variant, "utf8")),
    };
}

export type Redactor = ReturnType<typeof buildRedactor>;

// The values inside a Playwright storageState: cookie values and web-storage
// values. Names are not secret.
export function secretsFromStorageState(state: unknown): string[] {
    if (!state || typeof state !== "object") {
        return [];
    }

    const { cookies, origins } = state as { cookies?: unknown; origins?: unknown };
    const values: string[] = [];

    for (const cookie of Array.isArray(cookies) ? cookies : []) {
        if (cookie && typeof cookie.value === "string") {
            values.push(cookie.value);
        }
    }

    for (const origin of Array.isArray(origins) ? origins : []) {
        for (const entry of Array.isArray(origin?.localStorage) ? origin.localStorage : []) {
            if (entry && typeof entry.value === "string") {
                values.push(entry.value);
            }
        }
    }

    return values;
}

// Deep-scrubs anything JSON-shaped: strings are redacted, and any key named
// storageState is dropped entirely (the structural layer, independent of
// knowing the values).
export function redactDeep<T>(value: T, redactor: Redactor): T {
    if (typeof value === "string") {
        return redactor.redact(value) as T;
    }

    if (Array.isArray(value)) {
        return value.map((item) => redactDeep(item, redactor)) as T;
    }

    if (value && typeof value === "object") {
        return Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
                .filter(([key]) => key !== "storageState")
                .map(([key, item]) => [key, redactDeep(item, redactor)])
        ) as T;
    }

    return value;
}

export interface ZipEntryData {
    name: string;
    data: Buffer;
    mtime: Date;
}

// playwright-core bundles yauzl/yazl for its own trace handling; using them
// avoids adding a zip dependency. They are an internal export, so the
// regression test that greps a real trace for the secrets is what guards
// against an update moving them. TFP-284: Playwright 1.62 dropped the
// `lib/zipBundle` export, and they are now in `lib/utilsBundle`.
interface ZipReader {
    on(event: string, listener: (...args: never[]) => void): void;
    readEntry(): void;
    openReadStream(entry: unknown, callback: (error: Error | null, stream: NodeJS.ReadableStream) => void): void;
}

interface ZipWriter {
    outputStream: NodeJS.ReadableStream;
    addBuffer(buffer: Buffer, name: string, options: { mtime: Date }): void;
    end(): void;
}

function zipTools() {
    // Resolved from the working directory (the repo root, where node_modules
    // lives) rather than import.meta.url, which the Playwright test loader
    // (CommonJS) cannot compile.
    const require = createRequire(join(process.cwd(), "package.json"));
    return require("playwright-core/lib/utilsBundle") as {
        yauzl: {
            fromBuffer: (
                buffer: Buffer,
                options: { lazyEntries: boolean },
                callback: (error: Error | null, zip: ZipReader | undefined) => void
            ) => void;
        };
        yazl: { ZipFile: new () => ZipWriter };
    };
}

export async function readZipEntries(buffer: Buffer): Promise<ZipEntryData[]> {
    return readZip(buffer);
}

/**
 * TFP-319 (finding 6): the most a zip may unpack to, all its entries together. A zip is scanned in memory, so without
 * a limit on what it unpacks to (the 64 MiB cap is on its packed size) a small zip bomb in a trace takes the server
 * down. A trace is mostly JPEG screenshots, which unpack to about their packed size; one over this is removed, unread.
 */
export const MAX_UNPACKED_ZIP_BYTES = 256 * 1024 * 1024;

function readZip(buffer: Buffer): Promise<ZipEntryData[]> {
    const { yauzl } = zipTools();
    const tooBig = () => new Error(`it unpacks to more than ${MAX_UNPACKED_ZIP_BYTES} bytes`);

    return new Promise((resolve, reject) => {
        yauzl.fromBuffer(buffer, { lazyEntries: true }, (openError, zip) => {
            if (openError || !zip) {
                reject(openError ?? new Error("could not open zip"));
                return;
            }

            const entries: ZipEntryData[] = [];
            // What the entries say they unpack to, checked before each is opened; and what they do, counted as read
            // (yauzl also refuses an entry that unpacks past its stated size).
            let declared = 0;
            let unpacked = 0;
            zip.on("error", reject);
            zip.on("end", () => resolve(entries));
            zip.on("entry", (entry: { fileName: string; uncompressedSize: number; getLastModDate: () => Date }) => {
                if (entry.fileName.endsWith("/")) {
                    zip.readEntry();
                    return;
                }
                declared += entry.uncompressedSize;
                if (declared > MAX_UNPACKED_ZIP_BYTES) {
                    reject(tooBig());
                    return;
                }

                zip.openReadStream(entry, (streamError: Error | null, stream: NodeJS.ReadableStream) => {
                    if (streamError || !stream) {
                        reject(streamError ?? new Error("could not read zip entry"));
                        return;
                    }

                    const chunks: Buffer[] = [];
                    stream.on("data", (chunk: Buffer) => {
                        unpacked += chunk.length;
                        if (unpacked > MAX_UNPACKED_ZIP_BYTES) {
                            (stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
                            reject(tooBig());
                            return;
                        }
                        chunks.push(chunk);
                    });
                    stream.on("error", reject);
                    stream.on("end", () => {
                        entries.push({ name: entry.fileName, data: Buffer.concat(chunks), mtime: entry.getLastModDate() });
                        zip.readEntry();
                    });
                });
            });
            zip.readEntry();
        });
    });
}

function writeZip(entries: ZipEntryData[]): Promise<Buffer> {
    const { yazl } = zipTools();

    return new Promise((resolve, reject) => {
        const zip = new yazl.ZipFile();
        const chunks: Buffer[] = [];

        zip.outputStream.on("data", (chunk: Buffer) => chunks.push(chunk));
        zip.outputStream.on("error", reject);
        zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));

        for (const entry of entries) {
            zip.addBuffer(entry.data, entry.name, { mtime: entry.mtime });
        }

        zip.end();
    });
}

function isBinaryName(name: string) {
    return BINARY_EXTENSIONS.has(extname(name).toLowerCase());
}

/**
 * TFP-319 (part 2's code review): an image, video, font or PDF is scanned only for secrets of at least this many bytes.
 * A login run's secrets include every cookie and storage value, everyday words among them (`true`, `dark`), which a
 * font or a PDF holds by chance: matching them cost a run its whole trace. Before finding 18 these types weren't
 * scanned at all; a session token or a password of 8 or more is.
 */
const MIN_BINARY_SECRET_LENGTH = 8;

function binarySecrets(redactor: Redactor) {
    return redactor.variantBuffers.filter((secret) => secret.length >= MIN_BINARY_SECRET_LENGTH);
}

function holdsASecret(data: Buffer, secrets: Buffer[]) {
    return secrets.some((secret) => data.includes(secret));
}

/** Whether a file holds one of `secrets`, read in chunks (a video can be large), each overlapping the last by a secret's length. */
async function fileHoldsASecret(file: string, secrets: Buffer[]) {
    if (secrets.length === 0) return false;
    const overlap = Math.max(0, ...secrets.map((secret) => secret.length)) - 1;
    let tail = Buffer.alloc(0);
    for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 })) {
        const window = Buffer.concat([tail, chunk as Buffer]);
        if (holdsASecret(window, secrets)) return true;
        tail = window.subarray(Math.max(0, window.length - overlap));
    }
    return false;
}

export async function scrubZipBuffer(buffer: Buffer, redactor: Redactor) {
    const entries = await readZip(buffer);
    let changed = false;

    const scrubbed = entries.map((entry) => {
        if (isBinaryName(entry.name)) {
            // TFP-319 (finding 18): an image, video or PDF can't be scrubbed without corrupting it, but it's still scanned:
            // one holding a secret takes its zip with it (the caller removes what can't be scrubbed).
            if (holdsASecret(entry.data, binarySecrets(redactor))) throw new Error(`${entry.name} holds a credential or session value and can't be scrubbed`);
            return entry;
        }

        const original = entry.data.toString("utf8");
        const redacted = redactor.redact(original);

        if (redacted === original) {
            return entry;
        }

        changed = true;
        return { ...entry, data: Buffer.from(redacted, "utf8") };
    });

    return { changed, buffer: changed ? await writeZip(scrubbed) : buffer };
}

export interface ScrubNote {
    file: string;
    action: "scrubbed" | "removed";
    reason?: string;
}

/**
 * Every regular file under `dir`, and every entry that is a link of any kind. Phase 45 (TFP-230, Gate A's condition 2):
 * a link is never followed. A symbolic link or junction is a link; so is a file with other names (a hard link), whose
 * other name may be outside the folder. Each is listed apart, to be removed, never read or written.
 */
async function listFiles(dir: string): Promise<{ files: string[]; links: string[]; unlisted: string[] }> {
    // TFP-319 (finding 21): it fails closed. A folder is made its owner's to list and enter first (the run's own
    // folders are Mr Onion's); one that still can't be listed is returned, to be taken out of the evidence; an entry it
    // can't look at is removed as an entry, never read. Before, both were skipped, and a file behind them kept unread.
    await chmod(dir, 0o700).catch(() => { });
    // A folder that isn't there holds nothing: Playwright makes a run's only when it writes (the code review).
    const entries = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => (error?.code === "ENOENT" ? [] : null));
    if (!entries) return { files: [], links: [], unlisted: [dir] };
    const files: string[] = [];
    const links: string[] = [];
    const unlisted: string[] = [];
    for (const entry of entries) {
        const path = join(dir, entry.name);
        const stats = await lstat(path).catch((error: NodeJS.ErrnoException) => (error?.code === "ENOENT" ? "gone" as const : null));
        // Gone since it was listed: nothing to read or remove.
        if (stats === "gone") continue;
        if (!stats || stats.isSymbolicLink() || (stats.isFile() && stats.nlink > 1)) links.push(path);
        else if (stats.isDirectory()) {
            const nested = await listFiles(path);
            files.push(...nested.files);
            links.push(...nested.links);
            unlisted.push(...nested.unlisted);
        } else if (stats.isFile()) files.push(path);
        // Anything else (a FIFO, a socket) is neither read nor kept.
        else links.push(path);
    }
    return { files, links, unlisted };
}

async function scrubFile(file: string, redactor: Redactor): Promise<ScrubNote | null> {
    const extension = extname(file).toLowerCase();

    if (extension === ".zip") {
        const original = await readFile(file);
        const { changed, buffer } = await scrubZipBuffer(original, redactor);

        if (!changed) {
            return null;
        }

        // Write beside, then swap in, so a failure can't leave a half file.
        await writeFile(`${file}.scrubbed`, buffer);
        await rename(`${file}.scrubbed`, file);
        return { file, action: "scrubbed" };
    }

    // TFP-319 (finding 18): an image, video or PDF, and any type it doesn't know, can't be scrubbed without risking
    // corrupting it; so if it holds a secret it can't be kept. Before, images, video and PDF weren't scanned at all.
    if (!TEXT_EXTENSIONS.has(extension)) {
        // An unknown type keeps every secret, as before; the binary types, the long ones only (MIN_BINARY_SECRET_LENGTH).
        if (!(await fileHoldsASecret(file, BINARY_EXTENSIONS.has(extension) ? binarySecrets(redactor) : redactor.variantBuffers))) return null;
        await rm(file, { force: true });
        return { file, action: "removed", reason: BINARY_EXTENSIONS.has(extension) ? "an image, video, font or PDF that contains a credential or session value" : "an unrecognized file type that contains a credential or session value" };
    }

    const text = await readFile(file, "utf8");
    const redacted = redactor.redact(text);

    if (redacted === text) {
        return null;
    }

    await writeFile(file, redacted, "utf8");
    return { file, action: "scrubbed" };
}

// Scrubs every artifact a run produced, in place, before anything is
// collected, served, or persisted. Fails closed: a file that cannot be
// scrubbed is deleted.
export async function scrubArtifactDirectory(dir: string, redactor: Redactor): Promise<ScrubNote[]> {
    const notes: ScrubNote[] = [];
    const { files, links, unlisted } = await listFiles(dir);

    // A folder it can't list is removed; if it can't be, it's renamed, so no path the run recorded reaches into it.
    for (const folder of unlisted) {
        const gone = await rm(folder, { recursive: true, force: true }).then(() => true, () => false)
            || await rename(folder, `${folder}.unscanned-${randomUUID()}`).then(() => true, () => false);
        notes.push({ file: folder, action: "removed", reason: gone ? "a folder the scan couldn't list: never read, and left out of the run's evidence" : "a folder the scan couldn't list, remove or move: never read" });
    }

    // A link, or anything that isn't a regular file, is removed as an entry: unlink takes the link, not what it names.
    for (const link of links) {
        const removed = await unlink(link).then(() => true, () => rm(link, { force: true }).then(() => true, () => false));
        notes.push(removed
            ? { file: link, action: "removed", reason: "a link (or not a regular file): links in the evidence are never followed" }
            : { file: link, action: "removed", reason: "a link (or not a regular file) that couldn't be removed: never read, and left out of the run's evidence" });
    }

    // TFP-319 (finding 5): links go on every run, a run with no login included (/api/run would follow one); only the
    // scan for secrets needs a secret to look for.
    if (redactor.isEmpty) {
        return notes;
    }

    for (const file of files) {
        // Checked again just before it's read: an entry that became a link since it was listed isn't followed.
        const now = await lstat(file).catch(() => null);
        if (!now || !now.isFile() || now.nlink > 1) {
            await unlink(file).catch(() => { });
            notes.push({ file, action: "removed", reason: "it changed into a link (or not a regular file) while the evidence was scanned" });
            continue;
        }
        try {
            const note = await scrubFile(file, redactor);
            if (note) {
                notes.push(note);
            }
        } catch (error) {
            await rm(file, { force: true }).catch(() => { });
            await rm(`${file}.scrubbed`, { force: true }).catch(() => { });
            notes.push({
                file,
                action: "removed",
                reason: `it could not be scrubbed (${error instanceof Error ? error.message.split("\n")[0] : "unknown error"})`,
            });
        }
    }

    return notes;
}
