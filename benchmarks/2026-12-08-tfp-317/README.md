# TFP-317 Step 1: three real generations on the local Toolshop (2026-12-08)

Gate B's speed decision (Decision 6, amended 2026-12-08). TFP-317 is in the Phase 45 record
(`docs/decisions/phase-45-docker-sandbox-decision-record.md`).

## What ran
- **Mr Onion** at `ebac52b`, Windows, Docker Desktop (engine 29.4.0, 12 CPUs), with the sandbox at its product
  setting (2 CPUs). Claude Code 2.1.336 was the site's gap writer.
- **The product's defaults:** `MRONION_GAP_LIMIT` unset (5 gaps), 3 attempts.
- **The suite's generator:** Ollama had no model, so the product's template generator wrote the suite, its fallback
  on this machine.
- **The Toolshop:** the clean local copy (`http://localhost:4200`).
- **Each generation in its own process,** with its own data folder and its own temporary `LOCALAPPDATA`, and
  `PLAYWRIGHT_BROWSERS_PATH` set to the real browsers. VS Code was open and idle.
- **The request,** called in-process as TFP-313's proof run did:
  1. `POST /api/introspect`, then `POST /api/generate` with that profile, as the UI makes them.
  2. The request was TFP-313's own: "Check the pages.", `seo/content`, `/contact` and `/auth/login`, audit mode
     `fast`.
  3. Claude Code was opted in through `POST /api/site-settings`.

## How it was measured (the product's code unchanged)
- **The model calls:** `MRONION_CLAUDE_COMMAND` points at `scripts/record-claude.mjs`. It runs the real `claude` with
  the same arguments and stdin, passes the output through unchanged, and logs each call's start, end and cost. The
  flag check's `--help` call is counted apart, in the rest.
- **The sandbox checks:** `scripts/sandbox-hook.mjs` redirects only `gap-run.ts`'s import of `@/lib/sandbox/sandbox`
  to `scripts/sandbox-timed.mts`. That re-exports the module and wraps `runInSandbox`: each check's start, end and
  status, and from its connection log the requests, the retried ones (more than one connect attempt) and those
  with no connect.
- **The whole generation:** from the inspection's start to the generate call's answer.
- **The rest:** the whole time minus the model calls and the checks. The two never overlapped (`overlapMs` 0).
- **The smoke test, run first:** one trivial check through `runGapSpec`. It took 7.4 s and passed, with its log read.

## Results (raw, per generation: `genN/generation.json`, `genN/claude-calls.jsonl`, `genN/sandbox-checks.jsonl`)

| | Gen 1 | Gen 2 | Gen 3 |
|---|---|---|---|
| Whole generation | 208.1 s | 236.0 s | 206.7 s |
| Inspection (part of the whole) | 5.0 s | 4.5 s | 4.5 s |
| Model calls | 94.8 s (11) | 98.9 s (12) | 91.0 s (11) |
| Sandbox checks | 103.0 s (10) | 127.7 s (11) | 106.7 s (9) |
| Per check (whole check) | 10.30 s | 11.61 s | 11.86 s |
| Requests / retried / no connect | 700 / 0 / 0 | 770 / 0 / 0 | 630 / 0 / 0 |
| Rest | 10.3 s | 9.4 s | 9.0 s |
| Gaps asked / saved | 5 / 5 | 5 / 5 | 5 / 5 |
| Candidates added / not kept | 5 / 0 | 5 / 0 | 4 / 1 |
| Claude cost | $0.48 | $0.50 | $0.42 |

- **The connection logs:** every check's was read (10, 11 and 9).
- **Generation 3's 9 checks:** one candidate, bound back, failed the code check, so it never reached the sandbox.

## The limit, worked out before judging (`limit-and-step2.json`)
- **The median whole generation:** 208.1 s.
- **The limit:** min(120 s, 0.15 × 208.1 s) = **31.2 s**.

## Step 2, as the record writes it
- **The figure judged:** TFP-314's 2-CPU per-check overhead, 6.08 s × 15 = 91.2 s.
- **Against the limit:** 91.2 s is over 31.2 s, so outcome 1 doesn't hold.
- **The outcome:** **outcome 2, build TFP-314's CPU fix at 4.** Stopped before building, as instructed.

## Not judged here
- **The whole checks above aren't the overhead judged.** They include each test's own run; the overhead is the
  sandbox's extra over the host. Decision 6 judges the overhead.

## Scripts
`scripts/` holds the scripts as run, with paths replaced. Run them from the repository root, with the Toolshop up,
Docker running and Claude Code signed in.
