#!/usr/bin/env bash
# Usage: watch-run.sh <run-number> <projected-minutes>
# Reads only the run's log. Prints its PID first; a report every 150 s; driver lines at once.
RUN=$1; PROJ=$2; LOG="<home>/d66/run-$RUN.log"
echo "watch pid $$ (run $RUN)"
seen=0; last=0
while true; do
  [ -f "$LOG" ] || { sleep 5; continue; }
  n=$(grep -c '^\[driver' "$LOG")
  if [ "$n" -gt "$seen" ]; then grep '^\[driver' "$LOG" | tail -n $((n - seen)); seen=$n; fi
  grep -q 'claude exited' "$LOG" && exit 0
  # labels never printed: driver lines carry none, and this script prints no paths
  now=$(date +%s)
  if [ $((now - last)) -ge 150 ]; then
    last=$now
    start=$(grep -m1 '^\[driver' "$LOG" | sed -E 's/^\[driver ([^ ]+)\].*/\1/')
    el=$(( (now - $(date -d "$start" +%s)) / 60 ))
    tools=$(grep -o '"type":"tool_use"' "$LOG" | wc -l)
    lastTool=$(grep -o '"type":"tool_use","id":"[^"]*","name":"[^"]*"' "$LOG" | tail -1 | sed -E 's/.*"name":"([^"]*)"/\1/')
    age=$(( now - $(stat -c %Y "$LOG") ))
    flag=""; [ "$el" -ge $((PROJ * 3 / 2)) ] && flag=" OVER 1.5x PROJECTION: investigate"
    echo "run $RUN: elapsed ${el} min of ~${PROJ} projected; ${tools} tool calls, last ${lastTool:-none}; log quiet ${age}s${flag}"
  fi
  sleep 5
done
