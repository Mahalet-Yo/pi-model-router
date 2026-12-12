#!/usr/bin/env bash
# Build the x86_64 Node 22 + Pi 1.8.0 bundle the Harbor adapter installs into task containers
# (harbor_adapter/routed_pi.py, _install_from_bundle). Optional: without it the adapter installs
# Pi with nvm and npm inside each container, which is slow and was unreliable under emulation.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$repo/.bundle"
MSYS_NO_PATHCONV=1 docker run --rm --platform linux/amd64 node:22-slim sh -c \
  'npm install -g --ignore-scripts @earendil-works/pi-coding-agent@1.8.0 >/dev/null 2>&1 && pi --version >&2 &&
   tar czf - -C /usr/local bin/node lib/node_modules/@earendil-works lib/node_modules/npm' \
  > "$repo/.bundle/node22-pi180-amd64.tgz"
ls -la "$repo/.bundle"
