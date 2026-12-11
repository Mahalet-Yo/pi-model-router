#!/bin/sh
# Runs the model-change probe and a plugin smoke test in the pinned Pi 1.8.0 container.
# Usage (from the repository root): sh tests/live/run-model-change-probe.sh
# Output: tests/live/out/ (probe.jsonl, session files, plugin trace). Costs well under $0.05.
set -eu
OUT="$(pwd)/tests/live/out"
rm -rf "$OUT" && mkdir -p "$OUT"
PROMPT='Run these shell commands one at a time, each in its own bash tool call, waiting for each result before the next: `echo one`, `echo two`, `echo three`, `echo four`. Then reply with the single word DONE.'
run() { MSYS_NO_PATHCONV=1 docker run --rm --env-file .env -v "$(pwd)":/repo:ro -v "$OUT":/out -e PROBE_LOG=/out/probe.jsonl "$@"; }

# 1. route(): switch inside one agent run, then an effort change on the same model
run -e PROBE_MODE=route trp2-pi:1.8.0 sh -c "cd /tmp && pi -p --mode json --session-dir /out/sessions-route -e /repo/tests/live/model-change-probe.ts --model probe/switch \"$PROMPT\" > /out/route.jsonl 2>/out/route.err; echo exit=\$?"
# 2. pi.setModel() called from a tool_result handler while the run is going
run -e PROBE_MODE=setmodel trp2-pi:1.8.0 sh -c "cd /tmp && pi -p --mode json --session-dir /out/sessions-setmodel -e /repo/tests/live/model-change-probe.ts --provider cloudflare-workers-ai --model @cf/openai/gpt-oss-20b \"$PROMPT\" > /out/setmodel.jsonl 2>/out/setmodel.err; echo exit=\$?"
# 3. the plugin itself, loaded the way Harbor loads it, with trp2/adaptive
run -e TRP2_LOG_DIR=/out/trp2 trp2-pi:1.8.0 sh -c "cd /tmp && pi -p --mode json --session-dir /out/sessions-plugin -e /repo/.pi/extensions/trp2-router.ts --provider trp2 --model adaptive \"$PROMPT\" > /out/plugin.jsonl 2>/out/plugin.err; echo exit=\$?"
echo "done: $OUT"
