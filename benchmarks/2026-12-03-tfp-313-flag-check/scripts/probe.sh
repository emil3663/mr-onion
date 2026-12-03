#!/usr/bin/env bash
# The plugin probe as run (2026-12-03): the gap writer's five flags plus stream-json, from an empty folder,
# with and without --safe-mode. Claude Code 2.1.335, Ponytail 5.3.3 installed, mode off.
D=$(mktemp -d); cd "$D"
for SAFE in yes no; do
  F=""; [ $SAFE = yes ] && F="--safe-mode"
  echo "Reply with OK." | claude -p --output-format stream-json --verbose --include-hook-events --tools "" --disallowedTools "*" --strict-mcp-config --disable-slash-commands $F > "probe-safe-$SAFE.jsonl"
done
