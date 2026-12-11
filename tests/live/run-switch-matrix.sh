#!/bin/sh
# Which model switches survive inside one agent run? One Pi run per plan; see tests/live/out-matrix/.
set -eu
OUT="$(pwd)/tests/live/out-matrix-${TAG:-nemotron}"; rm -rf "$OUT"; mkdir -p "$OUT"
PROMPT='Run these four shell commands one at a time, each in its own bash tool call, waiting for each result before the next: echo one; echo two; echo three; echo four. Then reply with the single word DONE.'
STRONG="${PROBE_STRONG:-nvidia/nvidia/nemotron-3-ultra-550b-a55b}"
for plan in ${PLANS:-"gem,gem,oss,oss" "oss,oss,gem,gem" "gem,oss,gem,oss"}; do
  tag=$(echo "$plan" | tr ',:' '_-')
  MSYS_NO_PATHCONV=1 docker run --rm --env-file .env -v "$(pwd)":/repo:ro -v "$OUT":/out -e PROBE_LOG=/out/$tag.probe.jsonl -e PROBE_MODE=route -e PROBE_PLAN="$plan" -e PROBE_STRONG="$STRONG" trp2-pi:1.8.0 \
    sh -c "cd /tmp && pi -p --mode json --session-dir /out/sessions-$tag -e /repo/tests/live/model-change-probe.ts --model probe/switch \"$PROMPT\" > /out/$tag.jsonl 2>/out/$tag.err; echo $plan exit=\$?"
done
