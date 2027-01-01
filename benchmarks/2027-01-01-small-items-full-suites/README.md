# The full suites for TFP-333 to TFP-336 (`b69edd8`), passed

`docs/decisions/small-items-2026-12-25.md` asks for the full suites once, after TFP-336 and before the merge. They ran
on `b69edd8`, the last commit of the four stacked pull requests (#195, #196, #197, #199), by the method of Gate B's
final run (`benchmarks/2026-12-25-phase-49-gate-b-final/`): one suite at a time, each its own process with its full
output in its own file outside the repo, no retries, carrying on after a failure, with nothing else running.

| Suite | Passed | Failed | Skipped | Exit code | Time |
| --- | --- | --- | --- | --- | --- |
| Unit (`npm run test:unit`) | 1,417 of 1,424 | 0 | 7 | 0 | 21.5 min (1,291 s) |
| Regression (`npm run test:regression`, its build included) | 194 of 194 | 0 | 0 | 0 | 13.1 min (785 s) |
| Template check against `v0.7.0` (`0ca554f`) | 172 of 172 inputs identical | 0 different | 0 | 0 | 4 s |

2027-01-01, 15:32 to 16:11 (+02:00), on Gate B's machine: Windows 11, 12 logical CPUs, Docker Desktop 29.4.0, Node
v24.14.1 (`environment.txt`). The tree was clean before and after, and no sandbox container was left.

- **The template check's limit:** its page data has no field or form on `/`, so it can't show TFP-333's changes to the
  two usability checks. `benchmarks/2027-01-01-tfp-333-live-runs/` compares those.
- **Against Gate B's final run (`4b5b2d4`), by test name:** none of its 1,411 unit tests is missing, and 13 are new: 6
  for TFP-333 (4 in `usability.test.ts`, 2 in `controls.test.ts`) and 7 for TFP-334 (`docker-refusal.test.ts`). The 194
  regression tests have the same titles.

## The 7 skips

The same 7 as Gate B's, by name and reason. All are in the unit suite (`unit.log`, by line).

| Line | Test | Reason it gives |
| --- | --- | --- |
| 594 | off Windows, a timeout ends whatever a wrapper command started (review finding 3) | POSIX only: on Windows the hang case above covers the shell |
| 1629 | TFP-319 (finding 21): a folder the scan can't list, or whose entries it can't look at, is still scanned: nothing in the evidence escapes the scan unread | folder permissions don't stop a read on Windows or for root: runs on Linux and macOS (CI) |
| 1647 | review item 20: 1,500 runs with a 60 KB run.json and 3 evidence files each are all read with 256 files open at most | a limit on open files (ulimit -n) is set on Linux and macOS only |
| 1899 | TFP-322: a link counts as itself, never as the file it points to | symbolic links need extra rights on Windows |
| 1907 | TFP-228: a symbolic link in the output folder is never followed, absolute or relative | this machine can't make a symbolic link (EPERM); on Windows that needs Developer Mode |
| 1913 | TFP-319 (finding 20): with a live writer swapping a folder on the path for a link to a host folder, the reader never reads the host's file (Linux, where the host can follow a container's links) | the race needs Linux: a Windows host can't follow a link the container makes, and macOS has no /proc to check against (output.ts says so) |
| 1950 | TFP-229: on the local with-bugs Toolshop, a sandboxed test reaches the app and its calls to localhost:8091, and passes as the same test does on the host | needs the local with-bugs Toolshop on localhost:4200 and localhost:8091 (...); it runs only on a developer's machine, never in CI (nightly has no Toolshop), so AC3's Toolshop half is local evidence only |

## The real `runs/`

Its manifest is **identical byte for byte before and after**, and the same as Gate B's: 3,779 run folders, 11,709
files, 822,191,726 bytes, SHA-256 `fd825471923f54d7c739ade194f2c18a06de3f931e59a95aff8622de935ebe62`
(`runs-before.txt.gz`, `runs-after.txt.gz`). `status.txt` says 3,780 folders on its two manifest lines: the runner's
count there takes in `runs/` itself. Its counts between the suites, and the manifests, have 3,779.

## The runner (`full-suites.sh`)

Gate B's own script was in a temporary folder and is gone, so this one was written again from its README. It is here
as it ran, with home paths redacted to `<home>`, as in the logs.

- **Each suite's own exit code:** the command's output goes straight to its file, with no pipe or `tee`, and its code is
  read on the next statement.
- **A failing command is recorded as failed, and the next one still runs.** Shown before the suites started, with
  `full-suites.sh <folder> --check`, which uses the same `step` function (`runner-check/`):

| Command | Recorded |
| --- | --- |
| `bash -c 'echo failing; exit 7'` | exit 7 |
| `npm run check:template-unchanged -- no-such-ref` | exit 2, the check's own code for "could not run", through npm |
| `node --test` on a test that fails (`failing.test.mjs.txt`) | exit 1 |
| `node -e 'console.log("fine")'`, last | exit 0 |
