import { count, runsAndSize } from "@/app/_lib/evidence-words";
import type { CliConfig } from "@/cli/config";
import { clearOldEvidence, type CleanupResult } from "@/lib/run/retention";

/**
 * Phase 49 (TFP-328): `mr-onion run --clean-evidence`. After a run that ran (exit 0 or 1) and was saved, the data
 * folder's old evidence is cleared by the rule, through clearOldEvidence, so the rule stays in one place (review item
 * 37). Its own option, never the app's approval: it neither reads nor writes evidence-cleanup.json, and the shared run
 * code never asks for it (review item 10). It never changes the exit code (item 38), and says what it did in counts
 * and sizes only, naming no site or run (item 39).
 */

const EXITS_THAT_RAN = new Set([0, 1]);

/** Item 39: one line for each that applies. The first is said with "0 runs" too, so a pipeline's log shows it ran. */
export function cleanupLines(result: CleanupResult): string[] {
    const lines = [`Evidence clean-up: ${runsAndSize(result.clearedRuns, result.clearedBytes)} removed.`];
    if (result.notCleared.runs > 0) lines.push(`Evidence clean-up: ${runsAndSize(result.notCleared.runs, result.notCleared.bytes)} couldn't be removed; the next run tries again.`);
    if (result.notRead > 0) lines.push(`Evidence clean-up: ${count(result.notRead, "saved run", "saved runs")} couldn't be read, so nothing was cleared.`);
    if (result.evidenceUnreadable > 0) {
        lines.push(`Evidence clean-up: ${result.evidenceUnreadable === 1 ? "1 run kept because its evidence couldn't be read." : `${result.evidenceUnreadable} runs kept because their evidence couldn't be read.`}`);
    }
    return lines;
}

/** Item 40: without this run's result saved, a failure that has just come back would look fixed. */
export const SKIPPED_UNSAVED = "Evidence clean-up skipped: this run couldn't be saved.";

/**
 * With the option, after a run that ran and was saved: clears, and logs what it did. Answers `exitCode` as it was,
 * whatever the clean-up did; a clean-up that fails is one line, with the error's code only (its message can name a
 * run's folder). A run that couldn't be saved cleans nothing, in one line (item 40).
 */
export async function cleanEvidenceAfter<Code extends number>(config: CliConfig, exitCode: Code, saved: boolean, log: (line: string) => void, clear: () => Promise<CleanupResult> = () => clearOldEvidence(Date.now())): Promise<Code> {
    if (!config.cleanEvidence || !EXITS_THAT_RAN.has(exitCode)) return exitCode;
    if (!saved) {
        log(SKIPPED_UNSAVED);
        return exitCode;
    }
    try {
        cleanupLines(await clear()).forEach(log);
    } catch (error) {
        const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "an error";
        log(`Evidence clean-up couldn't finish (${code}); the next run tries again.`);
    }
    return exitCode;
}
