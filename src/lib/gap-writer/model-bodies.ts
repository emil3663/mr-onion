/**
 * TFP-292 (hardening of the model-written test check; owner ruling, 2026-11-21) held model-written test bodies back
 * until Phase 45's sandbox. Phase 45 (TFP-230, review item 6) ended that: there is no switch any more. A model-written
 * body runs in the sandbox (src/lib/run/split.ts sends it there) or, with no Docker, is Not run with Decision 5's
 * reason; no code path runs one on the host, at any setting.
 *
 * The reason stays, word for word, because runs saved while TFP-292 held them back carry it, and their reports still
 * read it (src/lib/report/comprehensive.ts).
 */
export const MODEL_BODIES_OFF = "model-written tests don't run until Phase 45's sandbox (TFP-292)";
