# TFP-317 Step 4: the per-check baseline at the product's CPU limit (2026-12-08)

Decision 6's regression baseline, as amended on 2026-12-08 (TFP-317's result). TFP-317 is in the Phase 45 record
(`docs/decisions/phase-45-docker-sandbox-decision-record.md`). The planning session verified it on 2026-12-08
against `gated/`.

## What ran
- **Mr Onion** with TFP-314's CPU fix, built in TFP-317 Step 3 and committed with this folder. The sandbox's limit is
  `min(4, max(2, NCPU − 2), NCPU)`, taken from Docker's own count. On this machine that is 4 of Docker's 12
  (`gated/set-up.json`: `sandboxCpus` 4; `gated/results.json`: `chosenCpus` 4).
- **The machine:** Windows, Docker Desktop (engine 29.4.0, 12 CPUs), a 12th Gen Intel Core i5-12450H. VS Code was
  open and idle, and nothing else ran.
- **TFP-231's harness as it stands** (`benchmarks/sandbox-measure/measure.mts`), under its rules:
  - 5 pairs, with 5 more when a judged figure is within 54–66 s;
  - the load rule (CPU under 15 % in the 10 s windows; it stops after 3 busy after-windows in a row);
  - the 20 s settle;
  - Decision 7 scored on the pairs.
- **The Toolshop:** the clean local copy (`http://localhost:4200`).
- **Its own process,** launched with `scripts/baseline.ps1`. That is overnight.ps1's gated step only, with a
  temporary `LOCALAPPDATA` and `PLAYWRIGHT_BROWSERS_PATH` set to the real browsers. It started at 17:39:42 and
  ended at 17:53:11, exit 0 (`baseline.log`).

## The first attempt, stopped
`attempt-1-stopped/` holds the first launch. The load rule stopped it with 0 pairs kept and 3 repeated:
`3 pairs in a row had the CPU over 15% in the 10 s after them`. The after-windows were 19.3 %, 17.3 % and 15.4 %.
The load came from this machine's own session (VS Code's renderer and GPU processes). The run was then started
again with the machine left alone. Nothing from that attempt counts.

## Result (`gated/verdict.json`)
Each figure is the sandbox side's wall time minus the host side's, on the same spec.

| Pair | Per run | Per check | CPU after |
| --- | --- | --- | --- |
| 1 | 7.75 s | 4.75 s | 10.8 % |
| 2 | 7.24 s | 4.86 s | 11.8 % |
| 3 | 8.22 s | 5.30 s | 8.9 % |
| 4 | 7.63 s | 4.69 s | 8.7 % |
| 5 | 7.44 s | 4.92 s | 10.4 % |

- **Per check: median 4.86 s (4.69–5.30).** This is the baseline, recorded in
  `benchmarks/sandbox-measure/baseline.json`.
- **Per run: median 7.63 s (7.24–8.22)**, within the 60 s limit.
- **Pairs:** 5 kept, 0 repeated, no host flakes. The band rule didn't apply: per run 7.63 s and per check × 15 =
  72.9 s, both outside 54–66 s.
- **Decision 7 passes on 5 pairs.** No differences and no flaky tests. The refused host was refused and named in
  the sandbox in every pair, and passed on the host.
- **A real generation's share:** TFP-317 Step 1's median generation took 208.1 s with a median of 10 checks
  (`benchmarks/2026-12-08-tfp-317/`). At 4.86 s that is 48.6 s, 23.4 % of the generation. At the 15 checks the
  rule counts, it is 72.9 s, 35.0 %.
- **Against TFP-314's diagnostic at exactly 4 CPUs** (4.59 s per check): 5.9 % higher. That is a different run on a
  different day, so it is recorded here, not judged.

`verdict.json`'s `decision6` was written before the regression gate existed. It still holds the old per-generation
field (`perGenerationPasses: false`, at the 60 s rule this baseline replaces). From the next run on, `measure.mts`
judges per check against `baseline.json` instead.

## Redaction
Home paths became `<home>` (286 in `gated/results.json`, mostly in the test output), with the D66 pack's script.
A scan for the username, `Users\` and the owner's name found nothing left.
