#!/usr/bin/env bash
# Usage: review.sh <x|y>   Fresh headless /code-review of the build's branch; result to review-<L>.json
L=$1; U=$(echo "$L" | tr a-z A-Z); D="<home>/d66"; W="$D/tfp-296-$L"
read -r -d '' PROMPT <<EOF
/code-review high d66/tfp-296-$L

This is build $U. The change under review is the commits on branch d66/tfp-296-$L since 4001090 (its merge base with main). It was built against this brief, and only this brief:

## TFP-296 (C) — The projected time; "55 of 56" against "55 total"

- **Scope (the owner's words):** the projected remaining time counts down
  once a second, re-estimates as tests finish, and moves only when the
  new estimate differs by more than 10 seconds or 10%. Find and fix why
  progress showed "55 of 56" while the planned list said "55 total" on an
  active-switch run.

Review only; change nothing.
EOF
cd "$W" || exit 1
env $(env | grep -oE '^CLAUDE[A-Z_]*' | sed 's/^/-u /') claude -p --output-format stream-json --verbose --model claude-opus-5-5 --permission-mode auto "$PROMPT" > "$D/review-$L.log" 2> "$D/review-$L.err"
echo "review $U exit $?"
