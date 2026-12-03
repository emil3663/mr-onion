#!/usr/bin/env bash
# Usage: checks.sh <x|y>   Unit (related), tsc, eslint (changed files), old-name. Raw output to checks-<L>.log
L=$1; W="<home>/d66/tfp-296-$L"; OUT="<home>/d66/checks-$L.log"
cd "$W" || exit 1
COMMON="src/app/_lib/derive.test.ts src/app/_hooks/useRun.test.ts src/lib/run/output.test.ts src/lib/run/split.test.ts src/lib/run/selection.test.ts"
NEW=$(git diff --name-only --diff-filter=A 4001090..HEAD -- '*.test.ts' | tr '\n' ' ')
CHANGED=$(git diff --name-only --diff-filter=AM 4001090..HEAD -- '*.ts' '*.tsx' | grep -v '^tests/' | tr '\n' ' ')
{
  echo "### start $(date -Iseconds)"
  echo "### unit (related): $COMMON $NEW"
  rtk proxy node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test $COMMON $NEW 2>&1 | grep -E '^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)|^not ok|# SKIP'
  echo "### unit exit ${PIPESTATUS[0]}"
  echo "### tsc"; rtk proxy npx tsc --noEmit 2>&1 | tail -20; echo "### tsc exit ${PIPESTATUS[0]}"
  echo "### eslint: $CHANGED tests/regression"; rtk proxy npx eslint $CHANGED $(git diff --name-only --diff-filter=AM 4001090..HEAD -- 'tests/*.ts') 2>&1 | tail -20; echo "### eslint exit ${PIPESTATUS[0]}"
  echo "### old-name"; rtk proxy npm run -s check:old-name 2>&1 | tail -3; echo "### old-name exit ${PIPESTATUS[0]}"
  echo "### end $(date -Iseconds)"
} > "$OUT" 2>&1
