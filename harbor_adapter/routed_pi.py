"""Harbor agent adapter for Pi with the trp2 routing plugin.

Subclasses Harbor 0.28.0's built-in Pi adapter (harbor.agents.installed.pi.Pi) and changes only:

* configure(): uploads this repository's plugin (.pi/extensions, src, policy, prices) to
  /tmp/trp2 inside the task container when routing is on;
* build_cli_flags(): adds `--extension /tmp/trp2/.pi/extensions/trp2-router.ts` when routing is on;
* install(): the same steps as Harbor's Pi install (nvm, Node 22, `npm install -g` the pinned
  Pi), but nvm is fetched with curl (METHOD=script) instead of git, and the step is retried up
  to 3 times. On this machine git's TLS fails inside emulated x86 task containers ("GnuTLS recv
  error"), which made Harbor's own install fail;
* install(), when TRP2_PI_BUNDLE names a prebuilt Node 22 + Pi tarball: uploads and unpacks it
  instead of downloading anything (used after downloads inside emulated containers hung or
  failed on 2026-12-12);
* configure(): writes Pi retry settings (10 retries, 5 s base delay) for every configuration;
* exec_as_agent(): passes the provider keys and the TRP2_* settings from the host environment
  (loaded with `harbor run --env-file .env`) into the container, so no key is on a command line.

Everything else (installing Pi, running `pi --print --mode json`, collecting the session files and
token usage) is Harbor's own code.

Agent kwargs (`--ak key=value`):
  routing=on|off   on: load the plugin (configuration Best). off: plain pinned Pi (A and B).
  engine=rules|jev which decision engine the plugin uses (default rules).
"""

from __future__ import annotations

import json
import os
import shlex
from pathlib import Path, PurePosixPath

from typing import Literal

from pydantic import Field

from harbor.agents.installed.node_install import nvm_node_install_snippet
from harbor.agents.installed.pi import Pi, PiOptions
from harbor.environments.base import BaseEnvironment

REPO = Path(__file__).resolve().parent.parent
REMOTE_PLUGIN_DIR = PurePosixPath("/tmp/trp2")
EXTENSION = REMOTE_PLUGIN_DIR / ".pi/extensions/trp2-router.ts"
PLUGIN_DIRS = (".pi/extensions", "src", "policy", "prices")
PASSED_ENV = ("NVIDIA_API_KEY", "CLOUDFLARE_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "GEMINI_API_KEY")


class RoutedPiOptions(PiOptions):
    routing: Literal["on", "off"] = Field(default="on", description="Load the trp2 plugin.")
    engine: Literal["rules", "jev"] = Field(default="rules", description="trp2 decision engine.")


class RoutedPi(Pi):
    options_model = RoutedPiOptions
    options: RoutedPiOptions

    @property
    def _routing(self) -> bool:
        return self.options.routing == "on"

    @property
    def _engine(self) -> str:
        return self.options.engine

    async def install(self, environment: BaseEnvironment) -> None:
        # The bundle holds Pi 1.8.0, so it is used only when that version is pinned.
        bundle = os.environ.get("TRP2_PI_BUNDLE") or str(REPO / ".bundle" / "node22-pi180-amd64.tgz")
        if Path(bundle).is_file() and self._version == "1.8.0":
            await self._install_from_bundle(environment, Path(bundle))
            return
        await self.ensure_system_dependencies(environment, ("curl",))
        nvm = nvm_node_install_snippet().replace(
            "env -u NODE_VERSION bash", "env -u NODE_VERSION METHOD=script bash"
        )
        version = self._version or "latest"
        step = (
            f"{nvm} && npm install -g --ignore-scripts "
            f"@earendil-works/pi-coding-agent@{shlex.quote(version)} && pi --version"
        )
        await self.exec_as_agent(
            environment,
            command=(
                # Each attempt gets a hard 10-minute limit inside the container: under emulation a
                # download or npm install can hang, and Harbor's own setup timeout did not stop a
                # hung exec (4 h on pyinfra-1679, 2026-12-12).
                "set -uo pipefail; for i in 1 2 3; do "
                f"timeout -k 15 600 bash -c {shlex.quote(step)} && exit 0; "
                "echo \"install attempt $i failed or timed out\" >&2; sleep 5; "
                "done; exit 1"
            ),
        )

    async def _install_from_bundle(self, environment: BaseEnvironment, bundle: Path) -> None:
        """Install a prebuilt x86_64 Node 22 + Pi bundle (built from node:22-slim with
        `npm install -g --ignore-scripts @earendil-works/pi-coding-agent@<version>`, see README).
        Same Node and Pi versions as the nvm path, without any download inside the container.
        Node lives in /opt/trp2node and only a `pi` wrapper goes on PATH, so the task's own node,
        if any, is untouched."""
        await environment.upload_file(bundle, "/tmp/trp2node.tgz")
        cli = "/opt/trp2node/lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js"
        wrapper = f'#!/bin/sh\nexec /opt/trp2node/bin/node {cli} "$@"\n'
        await self.exec_as_agent(
            environment,
            command=(
                "set -eu; mkdir -p /opt/trp2node && tar xzf /tmp/trp2node.tgz -C /opt/trp2node && "
                f"printf '%s' {shlex.quote(wrapper)} > /usr/local/bin/pi && chmod 755 /usr/local/bin/pi && "
                # Harbor's run command sources ~/.nvm/nvm.sh and then needs `node` on PATH (it
                # filters Pi's output with `node -e`). This file gives the agent's shell the same
                # PATH nvm would have, and nothing else.
                "mkdir -p \"$HOME/.nvm\" && "
                "printf '%s\\n' 'export PATH=\"/opt/trp2node/bin:$PATH\"' > \"$HOME/.nvm/nvm.sh\" && "
                ". \"$HOME/.nvm/nvm.sh\" && node --version && "
                "rm -f /tmp/trp2node.tgz && pi --version"
            ),
        )

    async def configure(self, environment: BaseEnvironment) -> None:
        await super().configure(environment)
        # Same for A, B and Best: more patient retries than Pi's default (3 retries from 2 s).
        # NVIDIA's free tier answers 429 when one Pi process makes fast calls, and with the
        # default the agent gave up within seconds (held-out runs on 2026-12-12).
        settings = json.dumps({"retry": {"enabled": True, "maxRetries": 10, "baseDelayMs": 5000, "maxAgentDelayMs": 60000}})
        await self.exec_as_agent(
            environment,
            command=f'mkdir -p "$HOME/.pi/agent" && printf %s {shlex.quote(settings)} > "$HOME/.pi/agent/settings.json"',
        )
        if not self._routing:
            return
        await self.exec_as_agent(
            environment, command=f"mkdir -p {shlex.quote(REMOTE_PLUGIN_DIR.as_posix())}"
        )
        for rel in PLUGIN_DIRS:
            await environment.upload_dir(REPO / rel, (REMOTE_PLUGIN_DIR / rel).as_posix())

    def build_cli_flags(self) -> str:
        flags = super().build_cli_flags()
        if self._routing:
            flags = f"{flags} --extension {shlex.quote(EXTENSION.as_posix())}".strip()
        return flags

    async def exec_as_agent(self, environment, command, env=None, cwd=None, timeout_sec=None):
        merged = {name: os.environ[name] for name in PASSED_ENV if os.environ.get(name)}
        merged.update(
            {
                "TRP2_ROUTING": "on" if self._routing else "off",
                "TRP2_ENGINE": self._engine,
                "TRP2_LOG_DIR": (self.environment_logs_dir / "trp2").as_posix(),
                "TRP2_POLICY": (REMOTE_PLUGIN_DIR / "policy/policy.json").as_posix(),
                "TRP2_PRICES": (REMOTE_PLUGIN_DIR / "prices/prices.json").as_posix(),
            }
        )
        merged.update(env or {})
        return await super().exec_as_agent(
            environment, command=command, env=merged, cwd=cwd, timeout_sec=timeout_sec
        )
