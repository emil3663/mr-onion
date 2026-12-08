// TFP-231: the harness's fixed rules, set before any number exists (the design check's invariant 3).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const SPECS_DIR = join(HERE, "specs");

/** The local Toolshop (sprint5), the only target (invariant 4). */
export const TOOLSHOP = "http://localhost:4200";
/** Its API, which its pages call: recorded as a crawl would record it, so both routes allow it. */
export const TOOLSHOP_API = "http://localhost:8091";
/** The refused-host spec's server: a spare port, not the Toolshop's and not one of Mr Onion's (second review, ruling 5). */
export const REFUSED_HOST_PORT = 4471;

/** Decision 6: at most 60 s more per run (second review, ruling 4). */
export const LIMIT_MS = 60_000;
/**
 * Decision 6, amended 2026-12-08 (TFP-317): per check, a regression gate. A median more than 10 % above this
 * machine's recorded baseline fails; another machine is recorded as its own baseline, never compared with this one.
 */
export const BASELINE_FILE = join(HERE, "baseline.json");
export const REGRESSION_MARGIN = 0.1;
/** A generation is judged at 15 checks: the defaults' 5 gaps × 3 attempts (ruling 3). */
export const CHECKS_PER_GENERATION = 15;
/** The median of 5 pairs; 10 when the figure being judged falls within 54-66 s (ruling 5; third review, ruling 2). */
export const PAIRS = 5;
export const MORE_PAIRS = 5;
export const BAND_MS: readonly [number, number] = [54_000, 66_000];

/** The load rule (ruling 5; second review, ruling 3). */
export const QUIET_BUSY_PERCENT = 15;
export const QUIET_WINDOW_MS = 10_000;
export const QUIET_WAIT_LIMIT_MS = 30 * 60_000;
export const MAX_REPEATS_IN_A_ROW = 3;
/** TFP-314: the window after a pair starts 20 s after it, so its own teardown isn't judged as background load (TFP-231). */
export const SETTLE_MS = 20_000;

/** The same timeouts on both sides (ruling 7): the product's 30 s per test; one worker, no retries. */
export const TEST_TIMEOUT_MS = 30_000;
/** A run pass's limit in the sandbox, as the product's sandbox default; a gap check keeps runGapSpec's own 3 minutes. */
export const RUN_PASS_TIMEOUT_MS = 10 * 60_000;
/** runGapSpec's own limit for one gap check (gap-run.ts), and the host side's for the same spec. */
export const GAP_CHECK_TIMEOUT_MS = 3 * 60_000;
