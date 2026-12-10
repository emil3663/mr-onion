# The limits' 20 runs: the full unit suite under load

TFP-318, 2026-12-10 01:05-08:49 local (7 h 44 min). The full unit suite 20 times in a row, 6 of 12 logical CPUs
busy (`scripts/under-load/run.mjs --runs 20 --label limits-full`), CPU median 100 % in every run. The tree was
902f17b plus two measurement changes, uncommitted then:

- active-guard's browser test split in two, each half at a 600 s limit (committed with its limits in 77b42bb);
- routes.test.ts' route-view `goto` timed: each one's milliseconds appended to `gotos.txt` as
  `<run> <ms>`, its 8 s timeout raised to 60 s for the measurement
  (`../limits/routes-measurement-only.diff`; never committed).

Each `run-<n>.json` lists every top-level test with its time (`tests`); `summary.json` gives each run and the
failing tests.

**Results**

- active-guard half A (TFP-220): 95.6-155.5 s, slowest 155.5 s (run 1) -> limit 240 s.
  Half B (TFP-297): 79.4-98.8 s, slowest 98.8 s (run 7) -> limit 150 s. Each at least 1.5 x its slowest.
- routes: 320 gotos, median 79 ms, slowest 751 ms (run 19; next 249 ms). Far under 8 s: load isn't D64's
  cause; the limit stays, D64 open.
- Failures, 4 in 3 runs, none retried:
  - run 2: `src/lib/sandbox/network.test.ts`, the file itself ('test failed', no error), after its plain-HTTP
    test; 7 of the suite's tests didn't run (1,174 of 1,181). Found under load; for TFP-319.
  - run 12: performance-bands, the clean site's LCP 3.56 s (h1 "Acme Notes"), "needs improvement".
  - run 12: `sandbox-network.test.ts:326` (TFP-230), Failed instead of Not run as starved: the sandboxed
    test's `#state` stayed "loading" past 5 s. Found under load; for TFP-319.
  - run 15: performance-bands, the 2.6 s image's LCP Failed, no finding; its reason wasn't recorded by the
    test. LCP's band moved to fixed-number tests in 7d11fc0.
