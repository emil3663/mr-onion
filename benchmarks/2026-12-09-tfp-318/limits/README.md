# Isolated, not used for limits

TFP-318, 2026-12-09. The active-guard test file alone, under the harness's load (6 of 12 logical CPUs busy),
stopped after 6 of 20 runs by the planning session's ruling (2026-12-09): it measured the wrong condition.

- Runs 1-5: about 62 s each, machine CPU 72-78 % median; the split halves 27-31 s each.
- The "before" runs were the full unit suite at a 100 % CPU median, with the unsplit test at 180-213 s.
  Limits set at 1.5 x these isolated times would fail the full suite.
- Run 6 (10:37-10:45 local): 492 s, the halves 202.6 s and 260.5 s, with CPU *lower* (42.65 % median).
  Something other than CPU slowed it; the logs don't say what.
- Run 7 was cut off when the runs were stopped: its log, no record.
- The routes runs never started.

The limits come from 20 full unit-suite runs under the same load instead.
