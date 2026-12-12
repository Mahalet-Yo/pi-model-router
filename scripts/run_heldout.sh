#!/usr/bin/env bash
# Run A, B and Best on every held-out task, one at a time (each task container asks for 8 GB),
# then collect each job into runs/ and traces/. Skips a job that already has a result.
#   scripts/run_heldout.sh <jobs-dir> [configs...]
set -uo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
jobs="${1:?jobs dir}"; shift || true
if [ $# -eq 0 ]; then configs=(A B Best); else configs=("$@"); fi
tasks=(
  nesquena__hermes-webui-330_interface
  pyinfra-dev__pyinfra-1679_interface
  copier-org__copier-2646
  olofk__fusesoc-776_interface
  sigma67__ytmusicapi-909_interface
)
mkdir -p "$jobs"
for t in "${tasks[@]}"; do
  for c in "${configs[@]}"; do
    name="$c-$t"
    if ls "$jobs/$name"/*/result.json >/dev/null 2>&1; then echo "skip $name (done)"; continue; fi
    rm -rf "$jobs/$name"
    echo "$(date -u +%FT%TZ) start $name"
    bash "$repo/scripts/run.sh" "$c" "$t" "$jobs" "$name" > "$jobs/$name.log" 2>&1
    python "$repo/scripts/collect.py" --config "$c" --job "$jobs/$name" || echo "collect failed: $name"
    echo "$(date -u +%FT%TZ) end $name"
  done
done
