"""Harbor agent adapter for Pi with the trp2 routing plugin.

Subclasses Harbor 0.28.0's built-in Pi adapter (harbor.agents.installed.pi.Pi) and changes only:

* configure(): uploads this repository's plugin (.pi/extensions, src, policy, prices) to
  /tmp/trp2 inside the task container when routing is on;
* build_cli_flags(): adds `--extension /tmp/trp2/.pi/extensions/trp2-router.ts` when routing is on;
* exec_as_agent(): passes the provider keys and the TRP2_* settings from the host environment
  (loaded with `harbor run --env-file .env`) into the container, so no key is on a command line.

Everything else (installing Pi, running `pi --print --mode json`, collecting the session files and
token usage) is Harbor's own code.

Agent kwargs (`--ak key=value`):
  routing=on|off   on: load the plugin (configuration Best). off: plain pinned Pi (A and B).
  engine=rules|jev which decision engine the plugin uses (default rules).
"""

from __future__ import annotations

import os
import shlex
from pathlib import Path, PurePosixPath

from typing import Literal

from pydantic import Field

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

    async def configure(self, environment: BaseEnvironment) -> None:
        await super().configure(environment)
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
