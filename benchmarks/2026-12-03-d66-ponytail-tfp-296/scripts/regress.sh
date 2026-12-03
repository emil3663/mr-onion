#!/usr/bin/env bash
# Usage: regress.sh <x|y>   Unfiltered related unit run, then build:self-test and the affected regression specs.
L=$1; W="<home>/d66/tfp-296-$L"; OUT="<home>/d66/regress-$L.log"
cd "$W" || exit 1
COMMON="src/app/_lib/derive.test.ts src/app/_hooks/useRun.test.ts src/lib/run/output.test.ts src/lib/run/split.test.ts src/lib/run/selection.test.ts"
NEW=$(git diff --name-only --diff-filter=A 4001090..HEAD -- '*.test.ts' | grep -v "src/lib/run/output.test.ts" | tr '\n' ' ')
SPECS="tests/regression/mr-onion.sections.spec.ts $(git diff --name-only --diff-filter=A 4001090..HEAD -- 'tests/regression/*.spec.ts' | tr '\n' ' ')"
{
  echo "### start $(date -Iseconds)"
  echo "### unit (related, raw summary): $COMMON $NEW"
  rtk proxy node --import ./scripts/register-node-test-ts-resolver.mjs --experimental-strip-types --test --test-reporter=tap $COMMON $NEW > "$OUT.unit" 2>&1
  echo "### unit exit $?"
  grep -E '^# (tests|suites|pass|fail|cancelled|skipped|todo)|^not ok|# SKIP' "$OUT.unit"
  echo "### build:self-test $(date -Iseconds)"
  rtk proxy npm run -s build:self-test > "$OUT.build" 2>&1; echo "### build exit $? $(date -Iseconds)"
  echo "### regression specs: $SPECS"
  rtk proxy npx dotenv -e .env.development -o -- npx playwright test -c playwright.regression.config.ts $SPECS --reporter=list 2>&1 | grep -vE '^\s*$' | tail -40
  echo "### regression exit ${PIPESTATUS[0]}"
  echo "### end $(date -Iseconds)"
} > "$OUT" 2>&1
