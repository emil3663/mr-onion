#!/bin/bash
# The full suites, once, on the stack's final commit, by Gate B's final method (benchmarks/2026-12-25-phase-49-gate-b-final):
#   full-suites.sh <log folder>           the suites
#   full-suites.sh <log folder> --check   no suite: shows that a failing command is recorded as failed, and the next still runs
# one suite at a time, each its own process, full output to its own file outside the repo, no retries, on after a failure.
R="<home>/source/repos/testforge"; L="${1:?the folder for the logs, outside the repo}"; BASE=v0.7.0
cd "$R" || exit 1
unset MRONION_RUNS_ROOT MRONION_DATA_DIR TESTFORGE_RUNS_ROOT TESTFORGE_DATA_DIR
export PLAYWRIGHT_BROWSERS_PATH="$LOCALAPPDATA\\ms-playwright"
say() { echo "$(date -Iseconds) $*" >> "$L/status.txt"; }
manifest() { find runs -printf '%y %P %s %T@\n' | LC_ALL=C sort > "$L/$1"; say "runs/ $1: $(grep -cE '^d [^/]+ ' "$L/$1") run folders, $(grep -c '^f ' "$L/$1") files, $(awk '/^f /{s+=$(NF-1)} END{printf "%d", s}' "$L/$1") bytes, sha256 $(sha256sum < "$L/$1" | cut -d' ' -f1)"; }
step() { local name=$1; shift; local t=$SECONDS; say "start $name: $*"; "$@" > "$L/$name.log" 2>&1; local code=$?; say "end $name: exit $code in $((SECONDS - t)) s"; say "runs/ after $name: $(ls -d runs/*/ | wc -l) folders"; }
if [ "$2" = "--check" ]; then
    step check-exit-7 bash -c 'echo failing; exit 7'
    step check-npm-script npm run check:template-unchanged -- no-such-ref
    step check-failing-test node --test "$L/failing.test.mjs"
    step check-passes node -e 'console.log("fine")'
    exit
fi
{ echo "commit: $(git rev-parse HEAD)  branch: $(git branch --show-current)  $BASE: $(git rev-parse $BASE^{commit})"; echo "status: $(git status --porcelain | wc -l) changed files"; echo "node: $(node -v)  npm: $(npm -v)"; echo "docker: $(docker info --format '{{.ServerVersion}} {{.OperatingSystem}} cpus={{.NCPU}} mem={{.MemTotal}}')"; echo "PLAYWRIGHT_BROWSERS_PATH=$PLAYWRIGHT_BROWSERS_PATH"; echo "cpus: $NUMBER_OF_PROCESSORS"; } > "$L/environment.txt"
manifest runs-before.txt
step unit npm run test:unit
step regression npm run test:regression
step template npm run check:template-unchanged -- "$BASE" "$(git rev-parse --short HEAD)"
manifest runs-after.txt
cmp "$L/runs-before.txt" "$L/runs-after.txt" && say "runs/ manifests: identical" || say "runs/ manifests: DIFFER"
say "status afterwards: $(git status --porcelain | wc -l) changed files; sandbox containers: $(docker ps -a --filter label=mr-onion.sandbox=1 --format '{{.Names}}' | wc -l)"
say "all done"
