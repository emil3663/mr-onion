# TFP-314 Step 1: the diagnostic, 2026-12-04

The diagnostic is ungated and changed no product code. It ran TFP-231's
harness under its rules: quiet windows under 15%, and a 20 s settle before
each pair's after-window. The harness was at commit `53a9b54` on branch
`tfp-314-diagnostic`.

It ran from 22:56:30 to 23:49:07 as one process, `overnight.ps1 -Cpus 2,4,6`,
with VS Code left open and idle. The machine had 12 logical CPUs, and Docker
29.4.0 reported 12. The target was the local Toolshop (sprint5), reset
before every side. The image was `mr-onion-sandbox:1.62.1-83f434a85c5d`.

## Raw medians

"Difference" is the sandbox's time minus the host's, on the same spec.

| Sandbox CPU limit | Pairs kept | Per check (median, min–max) | × 15 | Per run (median, min–max) | Readiness check (median) | Stale-network sweep (median) |
|---|---|---|---|---|---|---|
| 2 (today's) | 5 | **6.08 s** (5.26–6.50) | 91.2 s | 10.83 s (9.22–12.63) | 0.195 s | 0.052 s |
| 4 | 5 | **4.59 s** (4.13–6.00) | 68.8 s | 6.59 s (6.40–7.20) | 0.208 s | 0.052 s |
| 6 | **2, stopped** | 4.88 s and 3.70 s (no median of 5) | — | 6.67 s and 37.77 s | 0.206 s, 0.167 s | 0.057 s, 0.078 s |

- **4 CPUs needed no extra pairs:** 68.8 s is above the 54–66 s band.
- **The 6-CPU series stopped** with "3 pairs in a row had the CPU over 15% in
  the 10 s after them". Its third pair was repeated three times, with
  after-windows of 17.8%, 19.3% and 20.9%. That happened even after the 20 s
  settle.
  - The 2-CPU series also repeated three pairs (19.8%, 23.9%, 20.6%), but
    never three in a row.
  - The 4-CPU series repeated none.
- **Readiness and sweep were timed by the harness,** once per kept pair: the
  same two commands each sandbox call runs (`sandboxReady`,
  `sandboxPruneArgs`). The product's routes give no hook to time them inside
  a call.
- **Same results:** no pair at 2 or 4 CPUs gave different results on the two
  sides, and no host-side flake was recorded.
- **A sandbox-only timeout:** in the second 6-CPU pair, "stand-in: the sign-in
  page has its form" timed out (30 s) in the sandbox and passed on the host,
  with nothing refused. That timeout is the per-run 37.77 s.
  - The second sandbox-only timeout seen so far: TFP-231's ninth dry run had
    one on a different stand-in.
- **Today's limit measured higher than TFP-231's** at 2 CPUs: 6.08 s per check
  this session, against 5.72 s that morning.

### Where a check's time goes (sandbox side, medians)

| CPU limit | Network and proxy set-up | Container start | The tests' own time | Removal | Other |
|---|---|---|---|---|---|
| 2 | 1.02 s | 0.22 s | 6.44 s | 0.86 s | 0.79 s |
| 4 | 1.00 s | 0.22 s | 5.00 s | 0.88 s | 0.80 s |

## Which outcome the figures select

The record fixed four outcomes before measuring. The target is 3.6 s or
less per check.

1. **4 CPUs ≤ 3.6 s:** no. 4.59 s.
2. **6 CPUs ≤ 3.6 s:** not established. The series stopped after 2 pairs, so
   there is no median of 5. The two pairs gave 4.88 s and 3.70 s, both above
   3.6 s.
3. **The best CPU result less readiness and sweep ≤ 3.6 s:** no, on the
   complete series. 4.59 − 0.21 − 0.05 = 4.33 s.
   - On the 6-CPU pairs it would take a median of about 3.86 s or less.
   - Two pairs, 3.70 s and 4.88 s, don't settle that.
4. **Otherwise, no build:** this is what the complete series select.

The 6-CPU variant is the one gap. The complete figures select **outcome 4**,
but the 6-CPU series didn't finish under the rules, so outcomes 2 and 3
can't be ruled out at 6 by measurement. It needs a median of 5. Its two
pairs don't suggest it would reach 3.6 s, or 3.86 s once readiness and the
sweep are subtracted.

## Files

All in this folder:
- `overnight.log`: each step's start and exit;
- `cpus-N/results.json`: every kept and repeated pair, with each side's
  time, statuses, hashes, split, and readiness and sweep;
- `cpus-N/verdict.json` (2 and 4 only): the figures;
- `cpus-6/stopped.json`: why the 6-CPU series stopped;
- `cpus-N/set-up.json`: both sides' set-up;
- `cpus-N.log`: each step's console output.

Home paths are shown as `<home>` and the Windows username as `<user>`, as in
D66's pack; nothing else was changed.
