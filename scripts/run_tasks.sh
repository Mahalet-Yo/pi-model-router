#!/usr/bin/env bash
# Run A, B and Best on the named tasks, one job at a time, then collect each job.
# Used to run a second sequence beside run_heldout.sh (each container used under 1 GB here).
#   scripts/run_tasks.sh <jobs-dir> <task-id>...
set -uo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
jobs="${1:?jobs dir}"; shift
mkdir -p "$jobs"
for t in "$@"; do
  for c in A B Best; do
    name="$c-$t"
    if ls "$jobs/$name"/*/result.json >/dev/null 2>&1; then echo "skip $name (done)"; continue; fi
    rm -rf "$jobs/$name"
    echo "$(date -u +%FT%TZ) start $name"
    bash "$repo/scripts/run.sh" "$c" "$t" "$jobs" "$name" > "$jobs/$name.log" 2>&1
    python "$repo/scripts/collect.py" --config "$c" --job "$jobs/$name" || echo "collect failed: $name"
    echo "$(date -u +%FT%TZ) end $name"
  done
done
