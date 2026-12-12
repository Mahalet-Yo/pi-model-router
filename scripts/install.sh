#!/usr/bin/env bash
# Install the pinned Pi (1.8.0) and this plugin as a global Pi extension.
#   scripts/install.sh
# Afterwards: `pi --model trp2/adaptive` in any project. `/route` explains decisions;
# `/route off` pins the strong model; TRP2_ROUTING=off starts with routing off.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
npm install -g --ignore-scripts @earendil-works/pi-coding-agent@1.8.0
dest="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/extensions/trp2-router"
rm -rf "$dest" && mkdir -p "$dest/.pi"
# Same layout as the repository, so the extension finds src/, policy/ and prices/ next to it.
cp -r "$repo/.pi/extensions" "$dest/.pi/extensions"
cp -r "$repo/src" "$repo/policy" "$repo/prices" "$dest/"
printf 'export { default } from "./.pi/extensions/trp2-router.ts";\n' > "$dest/index.ts"
pi --version
echo "installed trp2-router into $dest"
