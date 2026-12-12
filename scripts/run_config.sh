#!/usr/bin/env bash
# Run one configuration through Harbor on a list of task ids, one task at a time, and collect each
# job into runs/<config>/<task>/ (and traces/ for Best).
#   scripts/run_config.sh <A|B|Best> <jobs-dir> <task-id>...
#   scripts/run_config.sh Best jobs $(grep -o '[a-z0-9_-]*__[A-Za-z0-9_.-]*' HELDOUT.md | sort -u)
set -uo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
cfg="${1:?A, B or Best}"; jobs="${2:?jobs dir}"; shift 2
mkdir -p "$jobs"
for t in "$@"; do
  name="$cfg-$t"
  bash "$repo/scripts/run.sh" "$cfg" "$t" "$jobs" "$name" > "$jobs/$name.log" 2>&1
  python "$repo/scripts/collect.py" --config "$cfg" --job "$jobs/$name" || echo "collect failed: $name"
done
