/**
 * Saved runs for the Phase 49 retention tests (src/lib/run/retention*.test.ts): writes runs/<folder>/ as persistRunJob
 * leaves it, under the temporary RUNS_ROOT the test file sets (MRONION_RUNS_ROOT) before importing this.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { beforeEach } from "node:test";

if (!process.env.MRONION_RUNS_ROOT) throw new Error("set MRONION_RUNS_ROOT to a temporary folder before importing saved-runs.ts");
const { RUNS_ROOT } = await import("../lib/run/persistence.ts");
const { decideRetention } = await import("../lib/run/retention.ts");
const { readSavedRun } = await import("../lib/run/saved-run-reader.ts");
const scratchRoot = dirname(RUNS_ROOT);

export const DAY = 24 * 60 * 60 * 1000;
export const NOW = Date.parse("2026-12-22T14:00:00Z");
/** Real junctions on Windows (the review asked for them); a directory link elsewhere. */
export const LINK_TYPE = process.platform === "win32" ? "junction" : "dir";

/**
 * Gate A's first attempt (2026-12-22): a clean-up a test started and didn't wait for (one a saved run asks for, as
 * the app's doesn't wait either) was still writing into RUNS_ROOT when the next test emptied it: ENOTEMPTY. Waits
 * until no clean-up is working, nor asked to start once one ends (it starts on the next turn, after a setImmediate).
 * Reads only what evidence-cleanup.ts keeps on globalThis, so a test file that never loads it waits for nothing.
 */
async function noCleanupWorking(ms = 10_000) {
    for (const started = Date.now(); ; ) {
        await new Promise((resolve) => setImmediate(resolve));
        const state = (globalThis as { __mrOnionEvidenceCleanup?: { working: boolean; askedAgain?: boolean } }).__mrOnionEvidenceCleanup;
        if (!state?.working && !state?.askedAgain) return;
        if (Date.now() - started > ms) throw new Error(`an evidence clean-up a test started was still working after ${ms / 1000} s`);
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}

/** Each test starts from an empty RUNS_ROOT, once no clean-up an earlier test started is still working in it. */
export function emptyRunsRootBeforeEach() {
    beforeEach(async () => {
        await noCleanupWorking();
        await rm(RUNS_ROOT, { recursive: true, force: true });
        await mkdir(RUNS_ROOT, { recursive: true });
    });
}

export type Status = "Passed" | "Failed" | "Blocked" | "Flaky" | "Not run";
export interface TestSpec {
    title: string;
    status: Status;
    browser?: string;
    /** "on disk": listed and written under evidence/; "listed": in the record only; absent: no file. */
    file?: "on disk" | "listed";
    /** What the file is: a screenshot unless said (review item 22: Playwright's error-context.md isn't evidence). */
    kind?: "screenshot" | "video" | "error-context";
}
export interface RunSpec {
    folder?: string;
    /** The runId inside run.json; the folder's name unless an attack says otherwise. */
    runId?: string;
    site?: string;
    practices?: string[];
    auditMode?: string;
    interactive?: boolean;
    login?: { loginUrl: string; usernameEnv: string } | null;
    runMode?: unknown;
    daysOld?: number;
    finishedAt?: string;
    pinned?: boolean;
    tests: TestSpec[];
    /** Extra files the record lists, by path, e.g. outside the run's folder. */
    extraArtifactPaths?: string[];
}

export const KINDS = {
    screenshot: { fileName: "test-failed-1.png", contentType: "image/png", label: "Screenshot", artifactType: "screenshot" },
    video: { fileName: "video.webm", contentType: "video/webm", label: "Video", artifactType: "video" },
    "error-context": { fileName: "error-context.md", contentType: "text/markdown", label: "error-context.md", artifactType: "file" },
} as const;

/** Writes runs/<folder>/ as persistRunJob leaves it: run.json, suite.spec.ts and evidence/ when there are files. */
export async function saveRun(spec: RunSpec): Promise<string> {
    const folder = spec.folder ?? randomUUID();
    const dir = join(RUNS_ROOT, folder);
    await mkdir(dir, { recursive: true });
    const artifactFiles: Record<string, { filePath: string; fileName: string; contentType: string }> = {};
    const execution = [];
    for (const [index, testSpec] of spec.tests.entries()) {
        const artifactId = `artifact-${index}`;
        const artifacts = [];
        if (testSpec.file) {
            const kind = KINDS[testSpec.kind ?? "screenshot"];
            const filePath = join(dir, "evidence", `test-${index}`, kind.fileName);
            artifactFiles[artifactId] = { filePath, fileName: kind.fileName, contentType: kind.contentType };
            artifacts.push({ artifactId, filePath: join(scratchRoot, ".playwright-runs", "old"), fileName: kind.fileName, label: kind.label, artifactType: kind.artifactType, contentType: kind.contentType });
            if (testSpec.file === "on disk") {
                await mkdir(join(dir, "evidence", `test-${index}`), { recursive: true });
                await writeFile(filePath, Buffer.alloc(1000, 1));
            }
        }
        execution.push({ id: `t${index}`, title: testSpec.title, browser: testSpec.browser ?? "chromium", status: testSpec.status, artifacts, suite: "s", area: "Functional", description: "", interactionType: null, duration: 1, remarks: "", rawMessage: "", reproductionSteps: [], order: index });
    }
    for (const [index, path] of (spec.extraArtifactPaths ?? []).entries()) {
        artifactFiles[`extra-${index}`] = { filePath: path, fileName: "x", contentType: "text/plain" };
    }
    const finishedAt = spec.finishedAt ?? new Date(NOW - (spec.daysOld ?? 40) * DAY).toISOString();
    const record = {
        runId: spec.runId ?? folder,
        baseUrl: spec.site ?? "https://shop.example",
        description: "",
        selectedPractices: spec.practices ?? ["functional"],
        auditMode: spec.auditMode ?? "fast",
        createdAt: finishedAt,
        finishedAt,
        pinned: spec.pinned ?? false,
        retention: "full",
        lastAccessedAt: null,
        result: { runId: folder, runStatus: "failed", passed: false, output: "", duration: 1, report: { execution } },
        artifactFiles,
        contentProfile: null,
        enableInteractive: spec.interactive ?? false,
        login: spec.login ?? null,
        ...(spec.runMode ? { runMode: spec.runMode } : {}),
    };
    await writeFile(join(dir, "run.json"), JSON.stringify(record, null, 2), "utf8");
    await writeFile(join(dir, "suite.spec.ts"), `// suite of ${folder}\n`, "utf8");
    return folder;
}

/** The rule over the given folders: folder -> "clear" or the reason it's kept. */
export async function decide(folders: string[], now = NOW) {
    const runs = (await Promise.all(folders.map((folder) => readSavedRun(folder)))).filter((run) => run !== null);
    return new Map(decideRetention(runs, now).map((decision) => [decision.runId, decision.action === "keep" ? decision.reason : decision.action]));
}

export const evidenceOf = (folder: string) => join(RUNS_ROOT, folder, "evidence");
export const fileBytes = (path: string) => readFile(path).then((bytes) => bytes.toString("base64"), () => null);
