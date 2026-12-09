#!/usr/bin/env bash
# Builds one history-free review copy per zone from the temporary worktree at 398c9bf.
# Working tree = 398c9bf (minus excluded paths); HEAD = the same with the zone's focus files at f4020cf,
# so `git diff HEAD` is exactly the zone's diff over f4020cf..398c9bf.
set -euo pipefail
WT="C:/Users/MSI workstation/source/repos/mr-onion-gate-b-review"
BASE="C:/Users/MSI workstation/gate-b-review"
EXCL=(':!docs' ':!benchmarks' ':!CHANGELOG.md' ':!TEST_PLAN.md' ':!CLAUDE.md' ':!AGENTS.md' ':!.claude')
COMMON="package.json knip.jsonc"
declare -A F
F[1]="src/lib/run/split.ts src/lib/run/provenance.ts src/lib/run/executor.ts src/lib/run/stale-recheck.ts src/lib/run/jobs.ts src/lib/run/persistence.ts src/lib/gap-writer/code-check.ts src/lib/gap-writer/model-bodies.ts src/lib/gap-writer/gap-run.ts src/lib/gap-writer/write.ts src/lib/gap-writer/writers.ts src/lib/pipeline/generate.ts src/lib/site-suites/reuse.ts src/lib/site-suites/stale.ts src/lib/site-suites/store.ts src/lib/ownership/confirmation.ts src/app/api/run/route.ts src/lib/report/site-suite-text.ts src/app/api/generate/route.comprehensive.test.ts src/app/api/generate/route.held.test.ts src/app/api/generate/route.local.test.ts src/app/api/generate/route.test.ts src/app/api/run/route.test.ts src/lib/candidates/candidates.test.ts src/lib/gap-writer/flag-check.test.ts src/lib/gap-writer/gap-writer.test.ts src/lib/gap-writer/hardening.test.ts src/lib/gap-writer/model-bodies.test.ts src/lib/library/promoted.test.ts src/lib/pipeline/generate.test.ts src/lib/run/active-gate.run.test.ts src/lib/run/body-escape.test.ts src/lib/run/cap-arrivals.test.ts src/lib/run/cap-starved.test.ts src/lib/run/host-limits.test.ts src/lib/run/provenance.test.ts src/lib/run/proxy-redaction.test.ts src/lib/run/run-folders.test.ts src/lib/run/sandbox-route.test.ts src/lib/run/split.test.ts src/lib/site-suites/site-suites.test.ts src/lib/site-suites/stale.test.ts src/lib/version.test.ts src/test-support/recorded-run.ts scripts/template-unchanged/compare.mjs scripts/template-unchanged/compare.test.mjs tests/regression/mr-onion.request-guard.spec.ts $COMMON"
F[2]="src/lib/sandbox/sandbox.ts src/lib/sandbox/run-pass.ts src/lib/sandbox/image.ts src/lib/sandbox/cpu-limit.ts sandbox/Dockerfile sandbox/package.json sandbox/package-lock.json scripts/sandbox/sync-lock.mjs src/lib/run/child-env.ts src/lib/gap-writer/hardening.test.ts src/lib/run/proxy-redaction.test.ts src/lib/sandbox/connections.test.ts src/lib/sandbox/cpu-limit.test.ts src/lib/sandbox/run-pass.test.ts src/lib/sandbox/sandbox-network.test.ts src/lib/sandbox/sandbox.test.ts src/test-support/docker.ts $COMMON"
F[3]="sandbox/proxy.mjs sandbox/addresses.mjs sandbox/connect-retry.mjs sandbox/connection-log.mjs src/lib/sandbox/network.ts src/lib/sandbox/relay.ts src/lib/sandbox/proxy-container.ts src/lib/sandbox/connections.ts src/lib/run/request-cap-fixture.ts sandbox/Dockerfile src/lib/run/sandbox-route.test.ts src/lib/sandbox/connect-retry.test.ts src/lib/sandbox/connections.test.ts src/lib/sandbox/network.test.ts src/lib/sandbox/sandbox-network.test.ts src/test-support/comparison-fixture.ts tests/regression/mr-onion.request-guard.spec.ts $COMMON"
F[4]="src/lib/sandbox/output.ts src/lib/sandbox/progress.ts src/lib/run/progress-reporter.ts src/lib/run/redact.ts src/lib/run/redact.test.ts src/lib/sandbox/output.test.ts src/lib/sandbox/progress.test.ts tests/regression/mr-onion.run-progress-ui.spec.ts $COMMON"
F[5]="src/lib/gap-writer/claude-cli.ts src/lib/gap-writer/flag-check.ts src/test-support/claude-help-2.1.335.txt src/test-support/fake-claude.mjs src/lib/candidates/candidates.test.ts src/lib/gap-writer/flag-check.test.ts src/lib/gap-writer/gap-writer.test.ts src/lib/gap-writer/hardening.test.ts $COMMON"
put() { # put <rev> <file> <repo>: write the file as at <rev>, or remove it if absent there
  if git -C "$WT" cat-file -e "$1:$2" 2>/dev/null; then mkdir -p "$(dirname "$3/$2")"; git -C "$WT" show "$1:$2" > "$3/$2"; else rm -f "$3/$2"; fi
}
for z in 1 2 3 4 5; do
  R="$BASE/z$z/repo"; rm -rf "$BASE/z$z"; mkdir -p "$R"
  git -C "$WT" archive 398c9bf -- . "${EXCL[@]}" | tar -x -C "$R"
  echo "${F[$z]}" | tr ' ' '\n' | grep . > "$BASE/z$z/files.txt"
  git -C "$R" init -q -b review && git -C "$R" config core.autocrlf false
  while read -r f; do put f4020cf "$f" "$R"; done < "$BASE/z$z/files.txt"
  git -C "$R" add -A && git -C "$R" -c user.name=review -c user.email=review@localhost commit -q -m "review base: 398c9bf with this zone's files as at v0.5.1"
  while read -r f; do put 398c9bf "$f" "$R"; done < "$BASE/z$z/files.txt"
  # Check: the copy's uncommitted diff equals the zone's diff over the range.
  a=$(git -C "$R" add -A -n . >/dev/null; git -C "$R" add -A && git -C "$R" diff --cached HEAD | git patch-id --stable | cut -c1-40)
  git -C "$R" reset -q
  b=$(xargs git -C "$WT" diff f4020cf 398c9bf -- < "$BASE/z$z/files.txt" | git patch-id --stable | cut -c1-40)
  echo "zone $z: files=$(wc -l < "$BASE/z$z/files.txt") copy=$a range=$b $([ "$a" = "$b" ] && echo MATCH || echo DIFFERENT) $(git -C "$R" status --short | wc -l) changed"
done
