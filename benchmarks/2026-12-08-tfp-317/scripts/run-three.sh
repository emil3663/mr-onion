#!/bin/bash
S="<home>/AppData/Local/Temp/claude/<session-id>/scratchpad/tfp317"
cd "<home>/source/repos/testforge"
export PLAYWRIGHT_BROWSERS_PATH="<home>/AppData/Local/ms-playwright"
for n in 1 2 3; do
  mkdir -p "$S/gen$n/localappdata"
  echo "gen$n start $(date +%H:%M:%S)"
  LOCALAPPDATA="$S/gen$n/localappdata" node --import ./scripts/register-node-test-ts-resolver.mjs --import ./benchmarks/2026-12-08-tfp-317/scripts/register-hook.mjs --experimental-strip-types benchmarks/2026-12-08-tfp-317/scripts/generation.mts "$S/gen$n/out" > "$S/gen$n/stdout.log" 2> "$S/gen$n/stderr.log"
  echo "gen$n exit $? $(date +%H:%M:%S)"
  tail -1 "$S/gen$n/stdout.log"
done
echo "all done $(date +%H:%M:%S)"
