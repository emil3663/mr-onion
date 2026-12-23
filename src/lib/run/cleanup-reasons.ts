/**
 * Phase 49 (TFP-326, TFP-327): why a clean-up stopped early, as its result's stoppedEarly says it. Kept apart from
 * evidence-cleanup.ts so the card can tell a run's stop from the others without importing server code.
 */
export const RUN_STARTED = "A run started, so the clean-up stopped; it carries on once runs have finished.";
export const TURNED_OFF = "The clean-up was turned off, so it stopped; the rest stays.";
export const NOT_READ = "The clean-up's approval couldn't be read, so it stopped; the rest stays.";
