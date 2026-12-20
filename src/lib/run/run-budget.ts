/**
 * How long a run may take: the executor's budgets, in one place, so the stale-folder sweep (run-folders.ts) is set
 * from them and can't fall behind one (TFP-322, D73 finding 1).
 */

/** Ruling 5: a run on a capped host gets 60 minutes, whatever the suite's size. */
export const CAPPED_RUN_BUDGET_MS = 3_600_000;
/** The most a fast (Standard) run's budget grows to with its suite's size (executor.ts, calculateRunTimeout). */
export const FAST_RUN_MAX_MS = 1_800_000;
/** The most a deep run's budget grows to. */
export const DEEP_RUN_MAX_MS = 2_700_000;
/** The longest any one run may take. A non-capped run's stale re-check gets its run's budget again, hence the sweep's two. */
export const LONGEST_RUN_BUDGET_MS = Math.max(CAPPED_RUN_BUDGET_MS, FAST_RUN_MAX_MS, DEEP_RUN_MAX_MS);
