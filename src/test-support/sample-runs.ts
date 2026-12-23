/**
 * Saved runs written as persistRunJob leaves them (runs/<folder>/: run.json, suite.spec.ts and evidence/), into the
 * runs folder the caller names. Shared by the unit tests (saved-runs.ts), the regression suite's evidence clean-up
 * screens and the owner's first look (scripts/first-look/evidence-cleanup.mts), so all three write one record shape.
 * Node's built-ins only, and no top-level await, so Playwright's transform can load it too.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";

export type Status = "Passed" | "Failed" | "Blocked" | "Flaky" | "Not run";
export interface SampleTest {
    title: string;
    status: Status;
    browser?: string;
    /** "on disk": listed and written under evidence/; "listed": in the record only; absent: no file. */
    file?: "on disk" | "listed";
    /** What the file is: a screenshot unless said (review item 22: Playwright's error-context.md isn't evidence). */
    kind?: "screenshot" | "video" | "error-context";
}
export interface SampleRun {
    folder?: string;
    /** The runId inside run.json; the folder's name unless an attack says otherwise. */
    runId?: string;
    site?: string;
    practices?: string[];
    auditMode?: string;
    interactive?: boolean;
    login?: { loginUrl: string; usernameEnv: string } | null;
    runMode?: unknown;
    /** Anything Date.parse can't read stands for an undated run. */
    finishedAt: string;
    pinned?: boolean;
    tests: SampleTest[];
    /** Extra files the record lists, by path, e.g. outside the run's folder. */
    extraArtifactPaths?: string[];
    /** Each evidence file's size in bytes (1,000 unless said). */
    fileBytes?: number;
    /**
     * Lists one more file under evidence/ by a path no file system accepts (a NUL in its name), so reading the run's
     * evidence fails and the rule keeps it as "evidence unreadable" (review item 25), on every platform.
     */
    unreadableEvidence?: boolean;
}

export const KINDS = {
    screenshot: { fileName: "test-failed-1.png", contentType: "image/png", label: "Screenshot", artifactType: "screenshot" },
    video: { fileName: "video.webm", contentType: "video/webm", label: "Video", artifactType: "video" },
    "error-context": { fileName: "error-context.md", contentType: "text/markdown", label: "error-context.md", artifactType: "file" },
} as const;

/** Writes runsRoot/<folder>/ and answers the folder's name. */
export async function writeSampleRun(runsRoot: string, spec: SampleRun): Promise<string> {
    const folder = spec.folder ?? randomUUID();
    const dir = join(runsRoot, folder);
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
            artifacts.push({ artifactId, filePath: join(dirname(runsRoot), ".playwright-runs", "old"), fileName: kind.fileName, label: kind.label, artifactType: kind.artifactType, contentType: kind.contentType });
            if (testSpec.file === "on disk") {
                await mkdir(join(dir, "evidence", `test-${index}`), { recursive: true });
                await writeFile(filePath, Buffer.alloc(spec.fileBytes ?? 1000, 1));
            }
        }
        execution.push({ id: `t${index}`, title: testSpec.title, browser: testSpec.browser ?? "chromium", status: testSpec.status, artifacts, suite: "s", area: "Functional", description: "", interactionType: null, duration: 1, remarks: "", rawMessage: "", reproductionSteps: [], order: index });
    }
    for (const [index, path] of (spec.extraArtifactPaths ?? []).entries()) {
        artifactFiles[`extra-${index}`] = { filePath: path, fileName: "x", contentType: "text/plain" };
    }
    if (spec.unreadableEvidence) {
        artifactFiles.unreadable = { filePath: join(dir, "evidence", "un\u0000readable.png"), fileName: "unreadable.png", contentType: "image/png" };
    }
    const record = {
        runId: spec.runId ?? folder,
        baseUrl: spec.site ?? "https://shop.example",
        description: "",
        selectedPractices: spec.practices ?? ["functional"],
        auditMode: spec.auditMode ?? "fast",
        createdAt: spec.finishedAt,
        finishedAt: spec.finishedAt,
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

/**
 * A run folder whose run.json is a folder: reading it fails with EISDIR, never "not there", so the rule counts the run
 * as one that couldn't be read (review item 19) and the clean-up removes nothing while it is there.
 */
export async function writeUnreadableRun(runsRoot: string, folder: string = randomUUID()): Promise<string> {
    await mkdir(join(runsRoot, folder, "run.json"), { recursive: true });
    return folder;
}
