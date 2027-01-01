#!/bin/bash
# cli.sh <label> <repo root> <url> <practices>: one report-only run with its own temporary data and out folders.
S="<scratch folder outside the repo>"; L=$1
unset MRONION_RUNS_ROOT MRONION_DATA_DIR TESTFORGE_RUNS_ROOT TESTFORGE_DATA_DIR
echo "$L start $(date +%T)" >> "$S/cli-status.txt"
(cd "$2" && node bin/mr-onion.mjs run --url "$3" --practices "$4" --report-only --data-dir "$S/cli/$L/data" --out "$S/cli/$L/out") > "$S/cli-$L.log" 2>&1
echo "$L exit $? $(date +%T)" >> "$S/cli-status.txt"
