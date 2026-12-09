#!/usr/bin/env bash
# run-review.sh <zone 1-5> <ponytail|code-review> [extra claude args...]
# One fresh, read-only Claude Code session per review. Raw stream-json to out/z<zone>-<reviewer>.jsonl.
set -uo pipefail
B="C:/Users/MSI workstation/gate-b-review"
z=$1; who=$2; shift 2
R="$B/z$z/repo"; mkdir -p "$B/out"
if [ -n "${PROMPT_OVERRIDE:-}" ]; then prompt=$PROMPT_OVERRIDE; else
case $who in
  ponytail)    prompt="/ponytail:ponytail-review the uncommitted changes in this repository: zone $z's diff over v0.5.1 (f4020cf) to 398c9bf. Follow the review brief in your instructions." ;;
  code-review) prompt="/code-review high" ;;
esac; fi
args=(-p "$prompt" --output-format stream-json --verbose
  --setting-sources project --strict-mcp-config
  --plugin-dir "C:/Users/MSI workstation/.claude/plugins/cache/ponytail/ponytail/5.3.3"
  --append-system-prompt-file "$B/z$z/brief.md"
  --add-dir "$B/input"
  --permission-mode dontAsk
  --allowedTools Read Grep Glob Agent Task Skill TodoWrite ReportFindings
    "Bash(git diff:*)" "Bash(git status:*)" "Bash(git show:*)" "Bash(git grep:*)" "Bash(git ls-files:*)" "Bash(git blame:*)" "Bash(git log:*)"
  --disallowedTools Edit Write NotebookEdit WebFetch WebSearch PowerShell
    "Read(//c/Users/MSI workstation/source/**)" "Grep(//c/Users/MSI workstation/source/**)" "Glob(//c/Users/MSI workstation/source/**)"
    "Read(//c/Users/MSI workstation/.claude/projects/**)"
  "$@")
tag="z$z-$who"; [ -n "${TAG_SUFFIX:-}" ] && tag="$tag-$TAG_SUFFIX"
{ printf '%s  cwd=%q  PONYTAIL_DEFAULT_MODE=off claude' "$(date -Is)" "$R"; printf ' %q' "${args[@]}"; echo; } >> "$B/out/commands.txt"
cd "$R" && PONYTAIL_DEFAULT_MODE=off claude "${args[@]}" > "$B/out/$tag.jsonl" 2> "$B/out/$tag.err"
echo "$tag exit=$? $(date -Is)" >> "$B/out/done.txt"
