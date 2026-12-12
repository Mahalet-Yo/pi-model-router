#!/usr/bin/env bash
# Run one configuration on one SWE-rebench task through Harbor.
#   scripts/run.sh <A|B|Best> <task-id> [jobs-dir] [job-name]
# Keys come from .env (NVIDIA_API_KEY, CLOUDFLARE_API_KEY, CLOUDFLARE_ACCOUNT_ID); Harbor passes
# them into the task container. Pi runs only inside that container.
set -euo pipefail
cfg="$1"; task="$2"; jobs="${3:-jobs}"; name="${4:-$cfg-$task}"
repo="$(cd "$(dirname "$0")/.." && pwd)"
harbor="${HARBOR:-harbor}"
case "$cfg" in
  A)    model="nvidia/nvidia/nemotron-3-ultra-550b-a55b";    extra=(--ak routing=off) ;;
  B)    model="cloudflare-workers-ai/@cf/openai/gpt-oss-20b"; extra=(--ak routing=off) ;;
  Best) model="trp2/adaptive"; extra=(--ak routing=on --ak "engine=${TRP2_ENGINE:-rules}") ;;
  *) echo "config must be A, B or Best" >&2; exit 2 ;;
esac
cd "$repo"
PYTHONPATH="$repo" "$harbor" run \
  -a harbor_adapter.routed_pi:RoutedPi -m "$model" --ak version=1.8.0 "${extra[@]}" \
  -t "swe-rebench/$task" -n 1 \
  --env-file .env --skip-credential-checks \
  --environment-build-timeout-multiplier 3 --agent-setup-timeout-multiplier 4 \
  -o "$jobs" --job-name "$name" -y
